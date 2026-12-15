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
        self._swap_motion_streak: int = 0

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
                bg_changed = config.background_path != self._cfg.background_path
                self._cfg = config
                if bg_changed:
                    self._bg_gray = None
                    self._prev_roi_gray = None
                    self._reset_bottle_state_locked()
                    self._load_background_if_exists()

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
        self._swap_motion_streak = 0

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
                swap_threshold = max(0.14, self._cfg.stability_max_motion_ratio * 4.0)
                if motion_ratio >= swap_threshold:
                    self._swap_motion_streak += 1
                else:
                    self._swap_motion_streak = 0

                if self._swap_motion_streak >= 2:
                    # El operador sustituyó la botella directamente dentro de la ROI
                    self._triggered_current_bottle = False
                    self._stable_since = None
                    self._swap_motion_streak = 0
                else:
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
    last_is_defect: bool | None = None,
) -> np.ndarray:
    """Dibuja el recuadro de la ROI en verde oscuro de alto contraste, centroide y estado."""
    annotated = frame.copy()
    x1, y1, x2, y2 = result.roi_box
    frame_h, frame_w = annotated.shape[:2]

    # Verde oscuro de alto contraste para estados activos/listos de la ROI
    dark_green = (18, 120, 28)
    color_map = {
        "EMPTY": (190, 140, 20),           # Azul petróleo oscuro en BGR
        "PRESENT_UNSTABLE": (0, 165, 220), # Ámbar intenso
        "STABILIZING": (0, 125, 235),      # Naranja profundo
        "TRIGGERED": dark_green,           # Verde oscuro contrastado
        "CAPTURED": dark_green,            # Verde oscuro contrastado
    }
    color = color_map.get(result.state, dark_green)

    # Contorno oscuro exterior + borde principal grueso para destacar sobre fondos claros u oscuros
    cv2.rectangle(annotated, (x1, y1), (x2, y2), (10, 14, 18), 5)
    cv2.rectangle(annotated, (x1, y1), (x2, y2), color, 3)

    # Esquinas reforzadas para lectura rápida del encuadre ROI
    corner_len = max(10, min(22, (x2 - x1) // 6, (y2 - y1) // 6))
    for cx, cy, dx, dy in (
        (x1, y1, 1, 1),
        (x2, y1, -1, 1),
        (x1, y2, 1, -1),
        (x2, y2, -1, -1),
    ):
        cv2.line(annotated, (cx, cy), (cx + dx * corner_len, cy), color, 4)
        cv2.line(annotated, (cx, cy), (cx, cy + dy * corner_len), color, 4)

    if result.centroid is not None:
        cx_px = int(x1 + result.centroid[0] * (x2 - x1))
        cy_px = int(y1 + result.centroid[1] * (y2 - y1))
        cv2.circle(annotated, (cx_px, cy_px), 6, (10, 14, 18), -1)
        cv2.circle(annotated, (cx_px, cy_px), 4, color, -1)

    label = f"ROI: {result.state} ({result.foreground_ratio * 100:.0f}%)"
    if last_label:
        label = f"{label} | {last_label}"

    font = cv2.FONT_HERSHEY_SIMPLEX
    font_scale = 0.52
    thickness = 1
    (text_w, text_h), baseline = cv2.getTextSize(label, font, font_scale, thickness)

    pad_x = 6
    pad_y = 4
    box_w = min(frame_w - 4, text_w + pad_x * 2)
    box_h = text_h + baseline + pad_y * 2
    box_x1 = max(2, min(x1, frame_w - box_w - 2))
    box_y1 = max(2, y1 - box_h - 6)
    if y1 - box_h - 6 < 2:
        box_y1 = min(frame_h - box_h - 2, y1 + 6)
    box_x2 = min(frame_w - 2, box_x1 + box_w)
    box_y2 = min(frame_h - 2, box_y1 + box_h)

    badge_border = color
    text_color = (240, 246, 252)
    if last_is_defect is True:
        badge_border = (73, 81, 248)  # Rojo carmesí #F85149 en BGR
        text_color = (140, 155, 255)
    elif last_is_defect is False:
        badge_border = dark_green
        text_color = (130, 235, 145)

    cv2.rectangle(annotated, (box_x1, box_y1), (box_x2, box_y2), (13, 17, 23), -1)
    cv2.rectangle(annotated, (box_x1, box_y1), (box_x2, box_y2), badge_border, 1)
    cv2.putText(
        annotated,
        label,
        (box_x1 + pad_x, box_y2 - baseline - pad_y),
        font,
        font_scale,
        text_color,
        thickness,
        cv2.LINE_AA,
    )
    return annotated
