from __future__ import annotations

import logging
import threading
from datetime import datetime
from pathlib import Path
from typing import Literal

import cv2
import numpy as np

from backend.config import DatasetConfig, resolve_project_path

logger = logging.getLogger("tria.dataset")

DatasetSplit = Literal["train", "eval"]
VALID_SPLITS: tuple[DatasetSplit, ...] = ("train", "eval")
DatasetCategory = Literal["good", "mal_estado", "sin_tapa", "sin_sello", "poco_liquido", "nulo_liquido"]
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}


class DatasetCaptureManager:
    """Gestiona la captura de imágenes recortadas de la ROI en splits `train` y `eval`."""

    def __init__(self, config: DatasetConfig) -> None:
        self._cfg = config
        self._lock = threading.Lock()
        self._last_saved_thumb: dict[str, np.ndarray] = {}
        self.ensure_directories()

    @property
    def base_dir(self) -> Path:
        return resolve_project_path(self._cfg.base_dir)

    def _validate_split(self, split: str) -> DatasetSplit:
        if split not in VALID_SPLITS:
            raise ValueError(f"Split inválido '{split}'. Válidos: train, eval")
        return split  # type: ignore[return-value]

    def category_dir(self, category: str, split: DatasetSplit = "train") -> Path:
        valid_split = self._validate_split(split)
        if category not in self._cfg.categories:
            valid = ", ".join(self._cfg.categories.keys())
            raise ValueError(f"Categoría inválida '{category}'. Válidas: {valid}")
        return self.base_dir / valid_split / self._cfg.categories[category]

    def ensure_directories(self) -> None:
        for split in VALID_SPLITS:
            for cat in self._cfg.categories:
                self.category_dir(cat, split=split).mkdir(parents=True, exist_ok=True)

    def get_counts(self, split: DatasetSplit = "train") -> dict[str, int]:
        valid_split = self._validate_split(split)
        counts: dict[str, int] = {}
        total = 0
        for cat in self._cfg.categories:
            folder = self.category_dir(cat, split=valid_split)
            if folder.exists():
                n = sum(
                    1
                    for p in folder.iterdir()
                    if p.is_file() and p.suffix.lower() in IMAGE_EXTENSIONS
                )
            else:
                n = 0
            counts[cat] = n
            total += n
        counts["total"] = total
        return counts

    def get_all_counts(self) -> dict[str, dict[str, int]]:
        return {split: self.get_counts(split=split) for split in VALID_SPLITS}

    def _compute_thumb(self, roi_bgr: np.ndarray) -> np.ndarray:
        gray = cv2.cvtColor(roi_bgr, cv2.COLOR_BGR2GRAY)
        return cv2.resize(gray, (128, 128), interpolation=cv2.INTER_AREA)

    def save_roi_image(
        self,
        roi_bgr: np.ndarray,
        category: DatasetCategory,
        allow_duplicate: bool = False,
        split: DatasetSplit = "train",
    ) -> dict:
        if roi_bgr is None or roi_bgr.size == 0:
            raise ValueError("La imagen de la ROI está vacía.")

        valid_split = self._validate_split(split)
        target_dir = self.category_dir(category, split=valid_split)
        target_dir.mkdir(parents=True, exist_ok=True)
        cache_key = f"{valid_split}:{category}"

        with self._lock:
            thumb = self._compute_thumb(roi_bgr)
            prev_thumb = self._last_saved_thumb.get(cache_key)
            if (
                not allow_duplicate
                and prev_thumb is not None
                and self._cfg.min_variation_diff > 0
            ):
                mad = float(np.mean(cv2.absdiff(thumb, prev_thumb)))
                if mad < self._cfg.min_variation_diff:
                    return {
                        "saved": False,
                        "reason": "duplicate_frame",
                        "message": (
                            "La imagen es casi idéntica a la anterior. "
                            "Mueve o cambia ligeramente la botella para capturar variación natural."
                        ),
                        "diff": round(mad, 2),
                        "split": valid_split,
                        "category": category,
                        "counts": self.get_counts(split=valid_split),
                        "counts_by_split": self.get_all_counts(),
                    }

            timestamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
            filename = f"{category}_{timestamp}.jpg"
            file_path = target_dir / filename
            ok = cv2.imwrite(str(file_path), roi_bgr)
            if not ok:
                raise RuntimeError(f"No se pudo guardar la imagen en {file_path}")

            self._last_saved_thumb[cache_key] = thumb
            counts = self.get_counts(split=valid_split)
            counts_by_split = self.get_all_counts()

        logger.info(
            "Dataset [%s/%s]: guardada %s (total=%d)",
            valid_split,
            category,
            filename,
            counts[category],
        )
        return {
            "saved": True,
            "split": valid_split,
            "category": category,
            "filename": filename,
            "path": str(file_path),
            "counts": counts,
            "counts_by_split": counts_by_split,
        }

    def reset_dataset(self, split: DatasetSplit | None = "train") -> dict:
        """Elimina imágenes del split indicado (`train` o `eval`) y reinicia a 0."""
        splits_to_clear: tuple[DatasetSplit, ...] = (
            VALID_SPLITS if split is None else (self._validate_split(split),)
        )
        deleted = 0
        with self._lock:
            for sp in splits_to_clear:
                for cat in self._cfg.categories:
                    folder = self.category_dir(cat, split=sp)
                    if folder.exists():
                        for p in folder.iterdir():
                            if p.is_file() and p.suffix.lower() in IMAGE_EXTENSIONS:
                                p.unlink()
                                deleted += 1
                    self._last_saved_thumb.pop(f"{sp}:{cat}", None)
            self.ensure_directories()
            counts_by_split = self.get_all_counts()
            active_split = splits_to_clear[0]
            counts = counts_by_split[active_split]

        logger.info(
            "Dataset [%s] reiniciado a 0 (%d imágenes eliminadas)",
            ",".join(splits_to_clear),
            deleted,
        )
        return {
            "ok": True,
            "split": active_split,
            "deleted": deleted,
            "counts": counts,
            "counts_by_split": counts_by_split,
        }
