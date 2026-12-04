from __future__ import annotations

import logging
import threading
import time
from typing import Callable

import cv2
import numpy as np

from backend.camera.dataset import DatasetCaptureManager, DatasetCategory
from backend.camera.presence import BottlePresenceDetector, PresenceResult, draw_presence_overlay
from backend.camera.stream import CameraStreamReader
from backend.config import TriaConfig

logger = logging.getLogger("tria.pipeline")


class VisionPipeline:
    """Orquesta la lectura de cámara, detección de presencia en ROI y captura de dataset."""

    def __init__(self, config: TriaConfig) -> None:
        self.config = config
        self.reader = CameraStreamReader(
            stream_url=config.camera.stream_url,
            reconnect_initial_delay=config.camera.reconnect_initial_delay_seconds,
            reconnect_max_delay=config.camera.reconnect_max_delay_seconds,
            read_timeout_seconds=config.camera.read_timeout_seconds,
        )
        self.presence = BottlePresenceDetector(
            roi=config.roi,
            config=config.presence_detector,
        )
        self.dataset = DatasetCaptureManager(config=config.dataset)

        self._lock = threading.Lock()
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None

        self._last_processed_frame_id: int = -1
        self._latest_result: PresenceResult | None = None
        self._latest_annotated_jpeg: bytes | None = None
        self._latest_raw_frame: np.ndarray | None = None
        self._last_label: str | None = None

        # Modo captura automática por botella nueva detectada
        self._auto_capture_enabled: bool = False
        self._auto_capture_category: DatasetCategory = "good"

        # Hook para Etapa 2+ (clasificación, BD y eventos WebSocket)
        self._bottle_callbacks: list[Callable[[PresenceResult, np.ndarray], None]] = []

    def register_bottle_callback(
        self, callback: Callable[[PresenceResult, np.ndarray], None]
    ) -> None:
        self._bottle_callbacks.append(callback)

    def start(self) -> None:
        self.reader.start()
        if self._thread is not None and self._thread.is_alive():
            return
        self._stop_event.clear()
        self._thread = threading.Thread(
            target=self._process_loop,
            name="tria-vision-pipeline",
            daemon=True,
        )
        self._thread.start()
        logger.info("Pipeline de visión iniciado")

    def stop(self) -> None:
        self._stop_event.set()
        if self._thread is not None and self._thread.is_alive():
            self._thread.join(timeout=3.0)
        self._thread = None
        self.reader.stop()
        logger.info("Pipeline de visión detenido")

    def set_auto_capture(self, enabled: bool, category: DatasetCategory = "good") -> dict:
        with self._lock:
            self._auto_capture_enabled = enabled
            self._auto_capture_category = category
        logger.info(
            "Auto-captura de dataset: %s (categoría=%s)",
            "ACTIVADA" if enabled else "DESACTIVADA",
            category,
        )
        return self.get_dataset_state()

    def get_dataset_state(self) -> dict:
        with self._lock:
            enabled = self._auto_capture_enabled
            category = self._auto_capture_category
        return {
            "auto_capture_enabled": enabled,
            "auto_capture_category": category,
            "counts": self.dataset.get_counts(),
        }

    def capture_background(self) -> dict:
        packet = self.reader.get_latest_frame()
        if packet is None:
            raise RuntimeError("No hay frame disponible de la cámara para capturar el fondo.")
        box = self.presence.set_background(packet.frame, save_to_disk=True)
        return {
            "ok": True,
            "roi_box": list(box),
            "message": "Referencia de fondo vacío actualizada.",
        }

    def capture_dataset_sample(
        self, category: DatasetCategory, allow_duplicate: bool = False
    ) -> dict:
        with self._lock:
            latest_result = self._latest_result
            raw_frame = None if self._latest_raw_frame is None else self._latest_raw_frame.copy()

        if latest_result is not None:
            roi_crop = latest_result.roi_crop
        elif raw_frame is not None:
            x1, y1, x2, y2 = self.presence._compute_roi_box(raw_frame.shape)  # noqa: SLF001
            roi_crop = raw_frame[y1:y2, x1:x2]
        else:
            raise RuntimeError("No hay frame disponible de la cámara para capturar muestra.")

        return self.dataset.save_roi_image(
            roi_crop, category=category, allow_duplicate=allow_duplicate
        )

    def get_latest_jpeg(self) -> bytes | None:
        with self._lock:
            return self._latest_annotated_jpeg

    def get_status(self) -> dict:
        cam = self.reader.get_status()
        with self._lock:
            res = self._latest_result
            auto_enabled = self._auto_capture_enabled
            auto_cat = self._auto_capture_category

        return {
            "camera": cam,
            "presence": {
                "has_background": self.presence.has_background,
                "state": res.state if res else "EMPTY",
                "has_bottle": res.has_bottle if res else False,
                "is_centered": res.is_centered if res else False,
                "is_stable": res.is_stable if res else False,
                "foreground_ratio": round(res.foreground_ratio, 4) if res else 0.0,
                "motion_ratio": round(res.motion_ratio, 4) if res else 0.0,
                "roi_box": list(res.roi_box) if res else None,
            },
            "dataset": {
                "auto_capture_enabled": auto_enabled,
                "auto_capture_category": auto_cat,
                "counts": self.dataset.get_counts(),
            },
        }

    def _encode_jpeg(self, frame: np.ndarray) -> bytes | None:
        ok, buf = cv2.imencode(
            ".jpg",
            frame,
            [int(cv2.IMWRITE_JPEG_QUALITY), self.config.camera.jpeg_quality],
        )
        if not ok:
            return None
        return buf.tobytes()

    def _process_loop(self) -> None:
        while not self._stop_event.is_set():
            packet = self.reader.get_latest_frame()
            if packet is None or packet.frame_id == self._last_processed_frame_id:
                time.sleep(0.015)
                continue

            self._last_processed_frame_id = packet.frame_id
            result = self.presence.process_frame(packet.frame)

            with self._lock:
                last_label = self._last_label
                auto_enabled = self._auto_capture_enabled
                auto_cat = self._auto_capture_category

            annotated = draw_presence_overlay(packet.frame, result, last_label=last_label)
            jpeg = self._encode_jpeg(annotated)

            with self._lock:
                self._latest_result = result
                self._latest_raw_frame = packet.frame
                if jpeg is not None:
                    self._latest_annotated_jpeg = jpeg

            if result.triggered:
                logger.info(
                    "Botella centrada y estable detectada en ROI (area=%.1f%%)",
                    result.foreground_ratio * 100,
                )
                if auto_enabled:
                    try:
                        self.dataset.save_roi_image(
                            result.roi_crop, category=auto_cat, allow_duplicate=False
                        )
                    except Exception as exc:  # noqa: BLE001
                        logger.error("Error en auto-captura de dataset: %s", exc)

                for cb in list(self._bottle_callbacks):
                    try:
                        cb(result, packet.frame)
                    except Exception as exc:  # noqa: BLE001
                        logger.error("Error en callback de botella: %s", exc)
