from __future__ import annotations

import logging
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

import cv2
import numpy as np

from backend.config import PresenceDetectorConfig, RoiConfig, resolve_project_path

logger = logging.getLogger("tria.presence")

PresenceState = Literal[
    "EMPTY",
    "PRESENT_UNSTABLE",
    "STABILIZING",
    "TRIGGERED",
    "CAPTURED",
]


@dataclass
class PresenceResult:
    state: PresenceState
    triggered: bool
    has_bottle: bool
    is_centered: bool
    is_stable: bool
    foreground_ratio: float
    motion_ratio: float
    centroid: tuple[float, float] | None
    roi_box: tuple[int, int, int, int]  # x1, y1, x2, y2
    roi_crop: np.ndarray
    timestamp: float


class BottlePresenceDetector:
    """Detecta presencia, centrado y estabilidad de una botella en la ROI usando OpenCV."""

    def __init__(
        self,
        roi: RoiConfig,
        config: PresenceDetectorConfig,
        auto_init_background: bool = True,
    ) -> None:
        self._lock = threading.Lock()
        self._roi = roi
        self._cfg = config
        self._auto_init_background = auto_init_background

        self._bg_gray: np.ndarray | None = None
        self._prev_roi_gray: np.ndarray | None = None
        self._state: PresenceState = "EMPTY"
        self._empty_streak: int = 0
        self._stable_since: float | None = None
        self._triggered_current_bottle: bool = False

        self._load_background_if_exists()

    @property
    def has_background(self) -> bool:
        with self._lock:
            return self._bg_gray is not None

    def update_config(
        self,
        roi: RoiConfig | None = None,
        config: PresenceDetectorConfig | None = None,
    ) -> None:
        with self._lock:
            if roi is not None and roi != self._roi:
                self._roi = roi
                self._bg_gray = None
                self._prev_roi_gray = None
                self._reset_bottle_state_locked()
            if config is not None:
                self._cfg = config

    def _load_background_if_exists(self) -> None:
        bg_path = resolve_project_path(self._cfg.background_path)
        if bg_path.exists():
            img = cv2.imread(str(bg_path), cv2.IMREAD_GRAYSCALE)
            if img is not None and img.size > 0:
                self._bg_gray = img
                logger.info("Referencia de fondo cargada desde %s", bg_path)

    def _compute_roi_box(self, frame_shape: tuple[int, ...]) -> tuple[int, int, int, int]:
        h, w = frame_shape[:2]
        x1 = max(0, min(w - 2, int(round(self._roi.x * w))))
        y1 = max(0, min(h - 2, int(round(self._roi.y * h))))
        x2 = max(x1 + 2, min(w, int(round((self._roi.x + self._roi.width) * w))))
        y2 = max(y1 + 2, min(h, int(round((self._roi.y + self._roi.height) * h))))
        return x1, y1, x2, y2

    def _preprocess_roi(self, roi_bgr: np.ndarray) -> np.ndarray:
        gray = cv2.cvtColor(roi_bgr, cv2.COLOR_BGR2GRAY)
        k = self._cfg.blur_kernel_size
        if k % 2 == 0:
            k += 1
        if k >= 3:
            gray = cv2.GaussianBlur(gray, (k, k), 0)
        return gray

    def _reset_bottle_state_locked(self) -> None:
        self._state = "EMPTY"
        self._empty_streak = 0
        self._stable_since = None
        self._triggered_current_bottle = False

    def set_background(self, frame: np.ndarray, save_to_disk: bool = True) -> tuple[int, int, int, int]:
        """Guarda el frame actual (recortado a la ROI) como referencia de fondo vacío."""
        with self._lock:
            x1, y1, x2, y2 = self._compute_roi_box(frame.shape)
            roi_bgr = frame[y1:y2, x1:x2]
            roi_gray = self._preprocess_roi(roi_bgr)
            self._bg_gray = roi_gray
            self._prev_roi_gray = None
            self._reset_bottle_state_locked()

            if save_to_disk:
                bg_path = resolve_project_path(self._cfg.background_path)
                bg_path.parent.mkdir(parents=True, exist_ok=True)
                cv2.imwrite(str(bg_path), roi_gray)
                logger.info("Nueva referencia de fondo guardada en %s", bg_path)

            return x1, y1, x2, y2

    def process_frame(self, frame: np.ndarray, now: float | None = None) -> PresenceResult:
        """Analiza un frame BGR y devuelve el estado de presencia/disparo único."""
        ts = time.monotonic() if now is None else now

        with self._lock:
            x1, y1, x2, y2 = self._compute_roi_box(frame.shape)
            roi_crop = frame[y1:y2, x1:x2].copy()
            roi_gray = self._preprocess_roi(roi_crop)

            if self._bg_gray is None:
                if self._auto_init_background:
                    self._bg_gray = roi_gray.copy()
                    logger.info("Fondo inicializado automáticamente con el primer frame de la ROI")
                else:
                    return PresenceResult(
                        state="EMPTY",
                        triggered=False,
                        has_bottle=False,
                        is_centered=False,
                        is_stable=False,
                        foreground_ratio=0.0,
                        motion_ratio=0.0,
                        centroid=None,
                        roi_box=(x1, y1, x2, y2),
                        roi_crop=roi_crop,
                        timestamp=ts,
                    )

            bg_gray = self._bg_gray
            if bg_gray.shape != roi_gray.shape:
                bg_gray = cv2.resize(bg_gray, (roi_gray.shape[1], roi_gray.shape[0]))
                self._bg_gray = bg_gray

            diff = cv2.absdiff(roi_gray, bg_gray)
            _, fg_mask = cv2.threshold(diff, self._cfg.sensitivity, 255, cv2.THRESH_BINARY)
            kernel = np.ones((3, 3), np.uint8)
            fg_mask = cv2.morphologyEx(fg_mask, cv2.MORPH_OPEN, kernel)
            fg_mask = cv2.morphologyEx(fg_mask, cv2.MORPH_CLOSE, kernel)

            total_pixels = float(fg_mask.size) if fg_mask.size > 0 else 1.0
            fg_pixels = int(cv2.countNonZero(fg_mask))
            fg_ratio = fg_pixels / total_pixels

            motion_ratio = 0.0
            if self._prev_roi_gray is not None and self._prev_roi_gray.shape == roi_gray.shape:
                motion_diff = cv2.absdiff(roi_gray, self._prev_roi_gray)
                motion_pixels = int(cv2.countNonZero(motion_diff > self._cfg.sensitivity))
                motion_ratio = motion_pixels / total_pixels
            self._prev_roi_gray = roi_gray

            if fg_ratio < self._cfg.min_area_ratio:
                self._empty_streak += 1
                if self._empty_streak >= self._cfg.empty_frames_required:
                    self._reset_bottle_state_locked()
                return PresenceResult(
                    state=self._state if self._triggered_current_bottle else "EMPTY",
                    triggered=False,
                    has_bottle=False,
                    is_centered=False,
                    is_stable=False,
                    foreground_ratio=fg_ratio,
                    motion_ratio=motion_ratio,
                    centroid=None,
                    roi_box=(x1, y1, x2, y2),
                    roi_crop=roi_crop,
                    timestamp=ts,
                )

            self._empty_streak = 0
            moments = cv2.moments(fg_mask, binaryImage=True)
            centroid: tuple[float, float] | None = None
            is_centered = False
            if moments["m00"] > 0:
                roi_h, roi_w = fg_mask.shape[:2]
                cx = float(moments["m10"] / moments["m00"]) / max(1, roi_w)
                cy = float(moments["m01"] / moments["m00"]) / max(1, roi_h)
                centroid = (cx, cy)
                is_centered = (
                    abs(cx - 0.5) <= self._cfg.center_tolerance_x
                    and abs(cy - 0.5) <= self._cfg.center_tolerance_y
                )

            is_stable = motion_ratio <= self._cfg.stability_max_motion_ratio

            if self._triggered_current_bottle:
                self._state = "CAPTURED"
                return PresenceResult(
                    state="CAPTURED",
                    triggered=False,
                    has_bottle=True,
                    is_centered=is_centered,
                    is_stable=is_stable,
                    foreground_ratio=fg_ratio,
                    motion_ratio=motion_ratio,
                    centroid=centroid,
                    roi_box=(x1, y1, x2, y2),
                    roi_crop=roi_crop,
                    timestamp=ts,
                )

            if is_centered and is_stable:
                if self._stable_since is None:
                    self._stable_since = ts
                if ts - self._stable_since >= self._cfg.stability_seconds:
                    self._triggered_current_bottle = True
                    self._state = "TRIGGERED"
                    return PresenceResult(
                        state="TRIGGERED",
                        triggered=True,
                        has_bottle=True,
                        is_centered=True,
                        is_stable=True,
                        foreground_ratio=fg_ratio,
                        motion_ratio=motion_ratio,
                        centroid=centroid,
                        roi_box=(x1, y1, x2, y2),
                        roi_crop=roi_crop,
                        timestamp=ts,
                    )
                self._state = "STABILIZING"
            else:
                self._stable_since = None
                self._state = "PRESENT_UNSTABLE"

            return PresenceResult(
                state=self._state,
                triggered=False,
                has_bottle=True,
                is_centered=is_centered,
                is_stable=is_stable,
                foreground_ratio=fg_ratio,
                motion_ratio=motion_ratio,
                centroid=centroid,
                roi_box=(x1, y1, x2, y2),
                roi_crop=roi_crop,
                timestamp=ts,
            )


def draw_presence_overlay(
    frame: np.ndarray,
    result: PresenceResult,
    last_label: str | None = None,
) -> np.ndarray:
    """Dibuja el recuadro de la ROI, centroide y estado sobre el frame."""
    annotated = frame.copy()
    x1, y1, x2, y2 = result.roi_box

    color_map = {
        "EMPTY": (255, 191, 0),            # Cian/azul claro en BGR
        "PRESENT_UNSTABLE": (0, 200, 255), # Amarillo
        "STABILIZING": (0, 165, 255),      # Naranja
        "TRIGGERED": (0, 255, 0),          # Verde
        "CAPTURED": (80, 220, 100),        # Verde suave
    }
    color = color_map.get(result.state, (255, 191, 0))
    cv2.rectangle(annotated, (x1, y1), (x2, y2), color, 2)

    if result.centroid is not None:
        cx_px = int(x1 + result.centroid[0] * (x2 - x1))
        cy_px = int(y1 + result.centroid[1] * (y2 - y1))
        cv2.circle(annotated, (cx_px, cy_px), 5, color, -1)

    label = f"ROI: {result.state} ({result.foreground_ratio * 100:.0f}%)"
    if last_label:
        label = f"{label} | {last_label}"

    text_y = max(24, y1 - 10)
    cv2.putText(
        annotated,
        label,
        (x1, text_y),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.55,
        color,
        2,
        cv2.LINE_AA,
    )
    return annotated
