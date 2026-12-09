from __future__ import annotations

import random
from abc import ABC, abstractmethod
from dataclasses import dataclass

import numpy as np

from backend.config import DetectorConfig

MOCK_DEFECT_LABELS: tuple[str, ...] = (
    "Botella deformada",
    "Botella sin tapa",
    "Poco líquido",
    "Nulo líquido",
)


@dataclass(frozen=True, slots=True)
class DetectionResult:
    score: float
    is_defect: bool
    defect_type: str | None
    threshold: float

    def to_dict(self) -> dict[str, float | bool | str | None]:
        return {
            "score": self.score,
            "is_defect": self.is_defect,
            "defect_type": self.defect_type,
            "threshold": self.threshold,
        }


class Detector(ABC):
    """Interfaz abstracta para detectores de anomalías en botellas."""

    @abstractmethod
    def predict(self, image: np.ndarray) -> DetectionResult:
        """Evalúa una imagen recortada (ROI) y retorna score e indicador de defecto."""


class MockDetector(Detector):
    """Detector simulado configurable para Etapa 2 antes de entrenar PatchCore (Etapa 3)."""

    def __init__(
        self,
        threshold: float = 0.5,
        defect_probability: float = 0.15,
        seed: int | None = None,
    ) -> None:
        self.threshold = float(threshold)
        self.defect_probability = max(0.0, min(1.0, float(defect_probability)))
        self._rng = random.Random(seed)
        self._defect_cursor = 0

    def predict(self, image: np.ndarray) -> DetectionResult:
        if image is None or image.size == 0:
            raise ValueError("La imagen de entrada para el detector está vacía.")

        is_defect = self._rng.random() < self.defect_probability
        if is_defect:
            low = min(0.99, max(self.threshold + 0.05, 0.55))
            score = round(self._rng.uniform(low, 0.99), 4)
            defect_type = MOCK_DEFECT_LABELS[
                self._defect_cursor % len(MOCK_DEFECT_LABELS)
            ]
            self._defect_cursor += 1
        else:
            high = max(0.01, min(self.threshold - 0.05, 0.45))
            score = round(self._rng.uniform(0.01, high), 4)
            defect_type = None

        return DetectionResult(
            score=score,
            is_defect=is_defect,
            defect_type=defect_type,
            threshold=self.threshold,
        )


def create_detector(config: DetectorConfig) -> Detector:
    """Fábrica de detectores según `detector.type` en config.yaml."""
    if config.type == "mock":
        return MockDetector(
            threshold=config.threshold,
            defect_probability=config.mock_defect_probability,
        )
    if config.type == "onnx":
        raise NotImplementedError(
            "OnnxAnomalyDetector se implementa en la Etapa 3 tras entrenar train.py."
        )
    raise ValueError(f"Tipo de detector no soportado: {config.type}")
