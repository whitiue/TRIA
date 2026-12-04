from __future__ import annotations

import logging
import threading
import time
from dataclasses import dataclass
from typing import Literal
from urllib.parse import urlparse, urlunparse

import cv2
import numpy as np
import requests

logger = logging.getLogger("tria.camera")

CameraStatus = Literal["conectado", "reconectando", "sin_senal"]


def derive_health_url(stream_url: str, explicit_health_url: str = "") -> str:
    """Obtiene la URL /health en el puerto 80 de la ESP32-S3 a partir del stream."""
    if explicit_health_url.strip():
        return explicit_health_url.strip()

    parsed = urlparse(stream_url)
    host = parsed.hostname or ""
    if not host:
        return ""

    return urlunparse((parsed.scheme or "http", host, "/health", "", "", ""))


def check_camera_health(
    stream_url: str,
    explicit_health_url: str = "",
    timeout: float = 3.0,
) -> dict:
    """Consulta el endpoint /health de la ESP32-S3 para verificar si responde."""
    health_url = derive_health_url(stream_url, explicit_health_url)
    if not health_url:
        return {
            "connected": False,
            "stream_url": stream_url,
            "health_url": None,
            "error": "URL de cámara inválida o no configurada.",
        }

    try:
        response = requests.get(health_url, timeout=timeout)
        response.raise_for_status()
        payload = response.json()
        return {
            "connected": bool(payload.get("ok", True)),
            "stream_url": stream_url,
            "health_url": health_url,
            "device": payload,
        }
    except requests.RequestException as exc:
        return {
            "connected": False,
            "stream_url": stream_url,
            "health_url": health_url,
            "error": str(exc),
        }


@dataclass(frozen=True)
class FramePacket:
    frame: np.ndarray
    frame_id: int
    captured_at: float


class CameraStreamReader:
    """Lector de video con OpenCV en hilo dedicado que conserva solo el frame más reciente."""

    def __init__(
        self,
        stream_url: str,
        reconnect_initial_delay: float = 1.0,
        reconnect_max_delay: float = 10.0,
        read_timeout_seconds: float = 8.0,
    ) -> None:
        self._stream_url = stream_url
        self._reconnect_initial_delay = max(0.2, reconnect_initial_delay)
        self._reconnect_max_delay = max(self._reconnect_initial_delay, reconnect_max_delay)
        self._read_timeout_seconds = max(1.0, read_timeout_seconds)

        self._lock = threading.Lock()
        self._stop_event = threading.Event()
        self._reconnect_event = threading.Event()
        self._thread: threading.Thread | None = None

        self._latest_frame: np.ndarray | None = None
        self._frame_id: int = 0
        self._last_frame_at: float = 0.0
        self._status: CameraStatus = "sin_senal"
        self._last_error: str | None = None
        self._reconnect_attempts: int = 0
        self._fps: float = 0.0

    @property
    def stream_url(self) -> str:
        with self._lock:
            return self._stream_url

    def start(self) -> None:
        if self._thread is not None and self._thread.is_alive():
            return
        self._stop_event.clear()
        self._set_status("reconectando", None)
        self._thread = threading.Thread(
            target=self._run_loop,
            name="tria-camera-reader",
            daemon=True,
        )
        self._thread.start()
        logger.info("Hilo de captura de cámara iniciado para %s", self._stream_url)

    def stop(self) -> None:
        self._stop_event.set()
        self._reconnect_event.set()
        if self._thread is not None and self._thread.is_alive():
            self._thread.join(timeout=3.0)
        self._thread = None
        self._set_status("sin_senal", None)
        logger.info("Hilo de captura de cámara detenido")

    def update_stream_url(self, new_url: str) -> None:
        with self._lock:
            if new_url == self._stream_url:
                return
            self._stream_url = new_url
            self._latest_frame = None
        logger.info("URL de cámara actualizada a %s; reconectando...", new_url)
        self._reconnect_event.set()

    def get_latest_frame(self) -> FramePacket | None:
        with self._lock:
            if self._latest_frame is None:
                return None
            return FramePacket(
                frame=self._latest_frame.copy(),
                frame_id=self._frame_id,
                captured_at=self._last_frame_at,
            )

    def get_status(self) -> dict:
        with self._lock:
            return {
                "status": self._status,
                "stream_url": self._stream_url,
                "frame_id": self._frame_id,
                "last_frame_at": self._last_frame_at if self._last_frame_at > 0 else None,
                "reconnect_attempts": self._reconnect_attempts,
                "fps": round(self._fps, 1),
                "last_error": self._last_error,
            }

    def _set_status(self, status: CameraStatus, error: str | None) -> None:
        with self._lock:
            changed = self._status != status
            self._status = status
            self._last_error = error
        if changed:
            logger.info("Estado de cámara -> %s%s", status, f" ({error})" if error else "")

    def _open_capture(self, url: str) -> cv2.VideoCapture:
        source: str | int = int(url) if url.isdigit() else url
        cap = cv2.VideoCapture(source, cv2.CAP_FFMPEG) if isinstance(source, str) else cv2.VideoCapture(source)
        if not cap.isOpened():
            cap.release()
            cap = cv2.VideoCapture(source)
        # Reducir buffer interno de OpenCV al mínimo posible para evitar latencia acumulada
        cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        return cap

    def _run_loop(self) -> None:
        delay = self._reconnect_initial_delay

        while not self._stop_event.is_set():
            self._reconnect_event.clear()
            url = self.stream_url
            cap: cv2.VideoCapture | None = None

            try:
                cap = self._open_capture(url)
                if not cap.isOpened():
                    raise RuntimeError(f"No se pudo abrir el stream: {url}")

                with self._lock:
                    self._reconnect_attempts = 0
                delay = self._reconnect_initial_delay

                fps_counter = 0
                fps_window_start = time.monotonic()
                last_ok_read = time.monotonic()

                while not self._stop_event.is_set() and not self._reconnect_event.is_set():
                    ok, frame = cap.read()
                    now = time.monotonic()

                    if not ok or frame is None:
                        if now - last_ok_read >= self._read_timeout_seconds:
                            raise RuntimeError("Timeout leyendo frames del stream")
                        time.sleep(0.01)
                        continue

                    last_ok_read = now
                    fps_counter += 1
                    elapsed = now - fps_window_start
                    if elapsed >= 1.0:
                        with self._lock:
                            self._fps = fps_counter / elapsed
                        fps_counter = 0
                        fps_window_start = now

                    with self._lock:
                        self._latest_frame = frame
                        self._frame_id += 1
                        self._last_frame_at = time.time()
                        self._status = "conectado"
                        self._last_error = None

            except Exception as exc:  # noqa: BLE001
                with self._lock:
                    self._reconnect_attempts += 1
                    attempts = self._reconnect_attempts

                next_status: CameraStatus = "sin_senal" if attempts >= 3 else "reconectando"
                self._set_status(next_status, str(exc))
                logger.warning(
                    "Fallo en stream (%s). Reintento #%d en %.1fs",
                    exc,
                    attempts,
                    delay,
                )
                self._stop_event.wait(timeout=delay)
                delay = min(delay * 1.5, self._reconnect_max_delay)
            finally:
                if cap is not None:
                    cap.release()
