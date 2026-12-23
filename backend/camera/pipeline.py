from __future__ import annotations

import logging
import threading
import time
from typing import Callable

import cv2
import numpy as np

from backend.camera.dataset import DatasetCaptureManager, DatasetCategory, DatasetSplit
from backend.camera.presence import BottlePresenceDetector, PresenceResult, draw_presence_overlay
from backend.camera.stream import CameraStreamReader
from backend.config import TriaConfig
from backend.detector.model import DetectionResult, Detector, create_detector_safe

logger = logging.getLogger("tria.pipeline")


class VisionPipeline:
    """Orquesta la lectura de cámara, detección de presencia en ROI y captura de dataset."""

    def __init__(self, config: TriaConfig) -> None:
        self._config = config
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
        (
            self.detector,
            self.active_detector_type,
            self.detector_fallback_active,
            self.detector_warning,
        ) = create_detector_safe(config.detector)

        self._lock = threading.Lock()
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None

        self._last_processed_frame_id: int = -1
        self._latest_result: PresenceResult | None = None
        self._latest_annotated_jpeg: bytes | None = None
        self._latest_raw_frame: np.ndarray | None = None
        self._last_label: str | None = None
        self._last_detection: DetectionResult | None = None
        self._active_line_id: str | None = config.line.default_line_id
        self._inspection_enabled: bool = True

        # Modo captura automática por botella nueva detectada
        self._auto_capture_enabled: bool = False
        self._auto_capture_category: DatasetCategory = "good"
        self._auto_capture_split: DatasetSplit = "train"

        # Hooks para Etapa 2+ (clasificación, BD y eventos WebSocket)
        self._bottle_callbacks: list[Callable[[PresenceResult, np.ndarray], None]] = []
        self._detection_callbacks: list[
            Callable[[str, PresenceResult, np.ndarray, DetectionResult], None]
        ] = []

    @property
    def config(self) -> TriaConfig:
        return self._config

    @config.setter
    def config(self, value: TriaConfig) -> None:
        self._config = value
        self.dataset._cfg = value.dataset  # noqa: SLF001
        self.presence.update_config(roi=value.roi, config=value.presence_detector)

    def register_bottle_callback(
        self, callback: Callable[[PresenceResult, np.ndarray], None]
    ) -> None:
        self._bottle_callbacks.append(callback)

    def register_detection_callback(
        self,
        callback: Callable[[str, PresenceResult, np.ndarray, DetectionResult], None],
    ) -> None:
        self._detection_callbacks.append(callback)

    def set_active_line(
        self, line_id: str | None, stream_url: str | None = None
    ) -> None:
        with self._lock:
            self._active_line_id = line_id
            self._inspection_enabled = bool(line_id and stream_url)
            if not self._inspection_enabled:
                self._last_label = None
                self._last_detection = None
        if stream_url and stream_url != self.reader.stream_url:
            self.reader.update_stream_url(stream_url)

    def set_inspection_enabled(self, enabled: bool) -> None:
        with self._lock:
            self._inspection_enabled = enabled
            if not enabled:
                self._last_label = None
                self._last_detection = None

    def reload_detector(self) -> None:
        """Recarga la instancia del detector a partir de la configuración actual."""
        new_detector, active_type, fallback_active, warning = create_detector_safe(
            self.config.detector
        )
        with self._lock:
            self.detector = new_detector
            self.active_detector_type = active_type
            self.detector_fallback_active = fallback_active
            self.detector_warning = warning
            self._last_label = None
            self._last_detection = None

    def update_detector_threshold(
        self,
        threshold: float,
        *,
        calibrated_threshold: float | None = None,
        sync_calibrated: bool = False,
    ) -> float:
        """Actualiza en caliente el umbral del detector sin reiniciar el pipeline."""
        val = round(float(threshold), 4)
        with self._lock:
            self._config.detector.threshold = val
            if hasattr(self.detector, "threshold"):
                self.detector.threshold = val
            if (
                sync_calibrated
                and hasattr(self.detector, "meta")
                and isinstance(self.detector.meta, dict)
            ):
                self.detector.meta["calibrated_threshold"] = calibrated_threshold
        return val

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

    def set_auto_capture(
        self,
        enabled: bool,
        category: DatasetCategory = "good",
        split: DatasetSplit = "train",
    ) -> dict:
        with self._lock:
            self._auto_capture_enabled = enabled
            self._auto_capture_category = category
            self._auto_capture_split = split
        logger.info(
            "Auto-captura de dataset: %s (split=%s, categoría=%s)",
            "ACTIVADA" if enabled else "DESACTIVADA",
            split,
            category,
        )
        return self.get_dataset_state(split=split)

    def get_dataset_state(self, split: DatasetSplit = "train") -> dict:
        with self._lock:
            enabled = self._auto_capture_enabled
            category = self._auto_capture_category
            auto_split = self._auto_capture_split
        counts_by_split = self.dataset.get_all_counts()
        return {
            "auto_capture_enabled": enabled,
            "auto_capture_category": category,
            "auto_capture_split": auto_split,
            "counts": counts_by_split[split],
            "counts_by_split": counts_by_split,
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
        self,
        category: DatasetCategory,
        allow_duplicate: bool = False,
        split: DatasetSplit = "train",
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
            roi_crop, category=category, allow_duplicate=allow_duplicate, split=split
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
            auto_split = self._auto_capture_split
            active_line_id = self._active_line_id
            inspection_enabled = self._inspection_enabled
            last_label = self._last_label
            last_detection = self._last_detection

        counts_by_split = self.dataset.get_all_counts()
        return {
            "active_line_id": active_line_id,
            "inspection_enabled": inspection_enabled,
            "detector_type": self.config.detector.type,
            "active_detector_type": self.active_detector_type,
            "detector_fallback_active": self.detector_fallback_active,
            "detector_warning": self.detector_warning,
            "last_label": last_label,
            "last_detection": last_detection.to_dict() if last_detection else None,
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
                "auto_capture_split": auto_split,
                "counts": counts_by_split[auto_split],
                "counts_by_split": counts_by_split,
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

    def process_triggered_bottle(
        self, result: PresenceResult, frame: np.ndarray
    ) -> DetectionResult | None:
        """Evalúa una botella disparada con el detector y notifica callbacks."""
        with self._lock:
            auto_enabled = self._auto_capture_enabled
            auto_cat = self._auto_capture_category
            auto_split = self._auto_capture_split
            inspection_enabled = self._inspection_enabled
            active_line_id = self._active_line_id

        logger.info(
            "Botella centrada y estable detectada en ROI (area=%.1f%%)",
            result.foreground_ratio * 100,
        )
        if auto_enabled:
            try:
                self.dataset.save_roi_image(
                    result.roi_crop,
                    category=auto_cat,
                    allow_duplicate=False,
                    split=auto_split,
                )
            except Exception as exc:  # noqa: BLE001
                logger.error("Error en auto-captura de dataset: %s", exc)

        for cb in list(self._bottle_callbacks):
            try:
                cb(result, frame)
            except Exception as exc:  # noqa: BLE001
                logger.error("Error en callback de botella: %s", exc)

        if not inspection_enabled or not active_line_id:
            return None

        detection = self.detector.predict(result.roi_crop)
        if detection.is_defect:
            defect_name = detection.defect_type or "Defecto"
            label = f"DEFECTO: {defect_name} ({detection.score:.2f})"
        else:
            label = f"OK ({detection.score:.2f})"

        with self._lock:
            self._last_label = label
            self._last_detection = detection

        for cb in list(self._detection_callbacks):
            try:
                cb(active_line_id, result, frame, detection)
            except Exception as exc:  # noqa: BLE001
                logger.error("Error en callback de detección: %s", exc)

        return detection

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
                last_is_defect = (
                    self._last_detection.is_defect
                    if self._last_detection is not None
                    else None
                )

            annotated = draw_presence_overlay(
                packet.frame,
                result,
                last_label=last_label,
                last_is_defect=last_is_defect,
            )
            jpeg = self._encode_jpeg(annotated)

            with self._lock:
                self._latest_result = result
                self._latest_raw_frame = packet.frame
                if jpeg is not None:
                    self._latest_annotated_jpeg = jpeg

            if result.triggered:
                detection = self.process_triggered_bottle(result, packet.frame)
                if detection is not None:
                    with self._lock:
                        updated_label = self._last_label
                    updated_annotated = draw_presence_overlay(
                        packet.frame,
                        result,
                        last_label=updated_label,
                        last_is_defect=detection.is_defect,
                    )
                    updated_jpeg = self._encode_jpeg(updated_annotated)
                    if updated_jpeg is not None:
                        with self._lock:
                            self._latest_annotated_jpeg = updated_jpeg
