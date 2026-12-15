from __future__ import annotations

import numpy as np

from backend.camera.dataset import DatasetCaptureManager
from backend.config import DatasetConfig


def test_dataset_capture_folders_and_duplicate_guard(tmp_path) -> None:
    cfg = DatasetConfig(
        base_dir=str(tmp_path / "dataset"),
        min_variation_diff=3.0,
    )
    manager = DatasetCaptureManager(cfg)

    counts = manager.get_counts()
    assert counts == {
        "good": 0,
        "mal_estado": 0,
        "sin_tapa": 0,
        "sin_sello": 0,
        "poco_liquido": 0,
        "nulo_liquido": 0,
        "total": 0,
    }

    img1 = np.full((120, 120, 3), 50, dtype=np.uint8)
    r1 = manager.save_roi_image(img1, "good")
    assert r1["saved"] is True
    assert r1["counts"]["good"] == 1

    # Imagen idéntica debe rechazarse para fomentar variación natural
    r_dup = manager.save_roi_image(img1.copy(), "good")
    assert r_dup["saved"] is False
    assert r_dup["reason"] == "duplicate_frame"
    assert r_dup["counts"]["good"] == 1

    # Imagen con variación natural debe guardarse
    img2 = np.full((120, 120, 3), 110, dtype=np.uint8)
    r2 = manager.save_roi_image(img2, "good")
    assert r2["saved"] is True
    assert r2["counts"]["good"] == 2

    # Categorías de defecto
    r3 = manager.save_roi_image(img1, "sin_tapa")
    assert r3["saved"] is True
    assert r3["counts"]["sin_tapa"] == 1
    assert r3["counts"]["total"] == 3

    # Split de examen (eval) independiente del de entrenamiento (train)
    r_eval = manager.save_roi_image(img1, "good", split="eval")
    assert r_eval["saved"] is True
    assert r_eval["split"] == "eval"
    assert manager.get_counts("eval")["good"] == 1
    assert manager.get_counts("train")["good"] == 2
    assert (tmp_path / "dataset" / "eval" / "good").exists()
    assert (tmp_path / "dataset" / "train" / "good").exists()

    # Reiniciar solo eval no borra train
    manager.reset_dataset(split="eval")
    assert manager.get_counts("eval")["total"] == 0
    assert manager.get_counts("train")["total"] == 3
