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

DatasetCategory = Literal["good", "mal_estado", "sin_tapa", "poco_liquido", "nulo_liquido"]
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}


class DatasetCaptureManager:
    """Gestiona la captura de imágenes recortadas de la ROI para el dataset."""

    def __init__(self, config: DatasetConfig) -> None:
        self._cfg = config
        self._lock = threading.Lock()
        self._last_saved_thumb: dict[str, np.ndarray] = {}
        self.ensure_directories()

    @property
    def base_dir(self) -> Path:
        return resolve_project_path(self._cfg.base_dir)

    def category_dir(self, category: str) -> Path:
        if category not in self._cfg.categories:
            valid = ", ".join(self._cfg.categories.keys())
            raise ValueError(f"Categoría inválida '{category}'. Válidas: {valid}")
        return self.base_dir / self._cfg.categories[category]

    def ensure_directories(self) -> None:
        for cat in self._cfg.categories:
            self.category_dir(cat).mkdir(parents=True, exist_ok=True)

    def get_counts(self) -> dict[str, int]:
        counts: dict[str, int] = {}
        total = 0
        for cat in self._cfg.categories:
            folder = self.category_dir(cat)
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

    def _compute_thumb(self, roi_bgr: np.ndarray) -> np.ndarray:
        gray = cv2.cvtColor(roi_bgr, cv2.COLOR_BGR2GRAY)
        return cv2.resize(gray, (128, 128), interpolation=cv2.INTER_AREA)

    def save_roi_image(
        self,
        roi_bgr: np.ndarray,
        category: DatasetCategory,
        allow_duplicate: bool = False,
    ) -> dict:
        if roi_bgr is None or roi_bgr.size == 0:
            raise ValueError("La imagen de la ROI está vacía.")

        target_dir = self.category_dir(category)
        target_dir.mkdir(parents=True, exist_ok=True)

        with self._lock:
            thumb = self._compute_thumb(roi_bgr)
            prev_thumb = self._last_saved_thumb.get(category)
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
                        "category": category,
                        "counts": self.get_counts(),
                    }

            timestamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
            filename = f"{category}_{timestamp}.jpg"
            file_path = target_dir / filename
            ok = cv2.imwrite(str(file_path), roi_bgr)
            if not ok:
                raise RuntimeError(f"No se pudo guardar la imagen en {file_path}")

            self._last_saved_thumb[category] = thumb
            counts = self.get_counts()

        logger.info("Dataset [%s]: guardada %s (total=%d)", category, filename, counts[category])
        return {
            "saved": True,
            "category": category,
            "filename": filename,
            "path": str(file_path),
            "counts": counts,
        }

    def reset_dataset(self) -> dict:
        """Elimina todas las imágenes del dataset y reinicia los contadores a 0."""
        deleted = 0
        with self._lock:
            for cat in self._cfg.categories:
                folder = self.category_dir(cat)
                if folder.exists():
                    for p in folder.iterdir():
                        if p.is_file() and p.suffix.lower() in IMAGE_EXTENSIONS:
                            p.unlink()
                            deleted += 1
            self._last_saved_thumb.clear()
            self.ensure_directories()
            counts = self.get_counts()
        logger.info("Dataset reiniciado a 0 (%d imágenes eliminadas)", deleted)
        return {"ok": True, "deleted": deleted, "counts": counts}
