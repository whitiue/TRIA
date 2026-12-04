from __future__ import annotations

import numpy as np

from backend.camera.presence import BottlePresenceDetector
from backend.config import PresenceDetectorConfig, RoiConfig


def _make_blank_frame(width: int = 320, height: int = 240, value: int = 30) -> np.ndarray:
    return np.full((height, width, 3), value, dtype=np.uint8)


def _make_bottle_frame(
    width: int = 320,
    height: int = 240,
    offset_x: int = 0,
    offset_y: int = 0,
) -> np.ndarray:
    frame = _make_blank_frame(width, height, value=30)
    cx = width // 2 + offset_x
    cy = height // 2 + offset_y
    frame[cy - 45 : cy + 45, cx - 25 : cx + 25] = 220
    return frame


def test_presence_triggers_once_per_bottle(tmp_path) -> None:
    roi = RoiConfig(x=0.25, y=0.15, width=0.50, height=0.70)
    cfg = PresenceDetectorConfig(
        sensitivity=25,
        min_area_ratio=0.10,
        stability_seconds=0.30,
        stability_max_motion_ratio=0.05,
        center_tolerance_x=0.25,
        center_tolerance_y=0.25,
        empty_frames_required=2,
        background_path=str(tmp_path / "bg.jpg"),
    )
    detector = BottlePresenceDetector(roi=roi, config=cfg, auto_init_background=False)
    detector.set_background(_make_blank_frame(), save_to_disk=True)

    # Frame vacío -> EMPTY
    res0 = detector.process_frame(_make_blank_frame(), now=0.0)
    assert res0.state == "EMPTY"
    assert not res0.triggered

    # Entra botella centrada -> STABILIZING
    bottle = _make_bottle_frame()
    res1 = detector.process_frame(bottle, now=1.0)
    assert res1.has_bottle
    assert res1.is_centered
    assert not res1.triggered

    # Sigue estable antes de stability_seconds
    res2 = detector.process_frame(bottle, now=1.15)
    assert res2.state == "STABILIZING"
    assert not res2.triggered

    # Cumple stability_seconds -> TRIGGERED una sola vez (se estabilizó en t=1.15)
    res3 = detector.process_frame(bottle, now=1.50)
    assert res3.state == "TRIGGERED"
    assert res3.triggered is True

    # Siguiente frame con la misma botella -> CAPTURED, no vuelve a disparar
    res4 = detector.process_frame(bottle, now=1.65)
    assert res4.state == "CAPTURED"
    assert res4.triggered is False

    # ROI vacía durante 2 frames -> vuelve a EMPTY y permite nueva botella
    detector.process_frame(_make_blank_frame(), now=2.0)
    res_empty = detector.process_frame(_make_blank_frame(), now=2.1)
    assert res_empty.state == "EMPTY"

    # Segunda botella entra en 3.0, se estabiliza en 3.1 y dispara en 3.5
    detector.process_frame(bottle, now=3.0)
    detector.process_frame(bottle, now=3.1)
    res5 = detector.process_frame(bottle, now=3.5)
    assert res5.triggered is True


def test_presence_ignores_off_center_bottle(tmp_path) -> None:
    roi = RoiConfig(x=0.10, y=0.10, width=0.80, height=0.80)
    cfg = PresenceDetectorConfig(
        sensitivity=25,
        min_area_ratio=0.05,
        stability_seconds=0.10,
        center_tolerance_x=0.10,
        center_tolerance_y=0.10,
        background_path=str(tmp_path / "bg.jpg"),
    )
    detector = BottlePresenceDetector(roi=roi, config=cfg, auto_init_background=False)
    detector.set_background(_make_blank_frame(), save_to_disk=False)

    off_center = _make_bottle_frame(offset_x=-90)
    res1 = detector.process_frame(off_center, now=0.0)
    res2 = detector.process_frame(off_center, now=0.5)
    assert res1.has_bottle
    assert not res1.is_centered
    assert not res2.triggered
