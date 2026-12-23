from __future__ import annotations

import json
import logging
import os
import random
import sysconfig
from abc import ABC, abstractmethod
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import onnxruntime as ort

from backend.config import DetectorConfig, resolve_detector_paths, resolve_project_path
from backend.detector.preprocess import (
    CATEGORY_DISPLAY_LABELS,
    normalize_anomaly_score,
    preprocess_roi_image,
    softmax,
)

logger = logging.getLogger("tria.detector")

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
    """Detector simulado configurable para pruebas sin archivos ONNX."""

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


_CUDA_DLL_HANDLES: list[Any] = []


def _ensure_cuda_dll_paths() -> None:
    """Registra rutas de DLLs CUDA/cuDNN (p. ej. torch/lib en Windows) para ONNX Runtime."""
    if os.name != "nt":
        return
    purelib = sysconfig.get_path("purelib")
    if not purelib:
        return
    torch_lib = Path(purelib) / "torch" / "lib"
    if not torch_lib.is_dir():
        return
    torch_lib_str = str(torch_lib)
    if torch_lib_str not in os.environ.get("PATH", ""):
        os.environ["PATH"] = torch_lib_str + os.pathsep + os.environ.get("PATH", "")
    if hasattr(os, "add_dll_directory"):
        try:
            _CUDA_DLL_HANDLES.append(os.add_dll_directory(torch_lib_str))
        except OSError:
            pass


def _select_ort_providers() -> list[str]:
    available = set(ort.get_available_providers())
    providers: list[str] = []
    if "CUDAExecutionProvider" in available:
        _ensure_cuda_dll_paths()
        providers.append("CUDAExecutionProvider")
    providers.append("CPUExecutionProvider")
    return providers


def _extract_scalar_score(outputs: list[Any], output_names: list[str]) -> float:
    """Extrae el score escalar de las salidas del modelo ONNX de anomalías."""
    preferred_names = ("pred_score", "anomaly_score", "score")
    for idx, name in enumerate(output_names):
        if name.lower() in preferred_names and idx < len(outputs):
            arr = np.asarray(outputs[idx], dtype=np.float32).reshape(-1)
            if arr.size >= 1:
                return float(arr[0])

    for out in outputs:
        arr = np.asarray(out, dtype=np.float32)
        if arr.size == 1:
            return float(arr.reshape(-1)[0])

    first = np.asarray(outputs[0], dtype=np.float32)
    return float(np.max(first))


class OnnxAnomalyDetector(Detector):
    """Detector híbrido en producción offline con ONNX Runtime (PatchCore + clasificador)."""

    def __init__(
        self,
        onnx_model_path: str | Path,
        classifier_model_path: str | Path | None = None,
        model_meta_path: str | Path | None = None,
        *,
        threshold: float | None = None,
        input_size: tuple[int, int] = (224, 224),
        decision_strategy: str = "hybrid",
        classifier_override_threshold: float = 0.85,
        providers: list[str] | None = None,
    ) -> None:
        self.onnx_model_path = resolve_project_path(onnx_model_path)
        self.model_meta_path = (
            resolve_project_path(model_meta_path) if model_meta_path else None
        )
        self.meta: dict[str, Any] = self._load_meta(self.model_meta_path)

        # Resolver ruta de clasificador desde argumento explícito o metadata
        clf_raw = classifier_model_path or self.meta.get("classifier_model_path")
        self.classifier_model_path: Path | None = (
            resolve_project_path(clf_raw) if clf_raw else None
        )

        if not self.onnx_model_path.is_file():
            raise FileNotFoundError(
                f"Modelo ONNX de anomalías no encontrado: {self.onnx_model_path}. "
                "Ejecuta primero 'python train.py' tras capturar el dataset."
            )

        ort_providers = providers or _select_ort_providers()
        self._anomaly_session = ort.InferenceSession(
            str(self.onnx_model_path),
            providers=ort_providers,
        )
        self._anomaly_input_name = self._anomaly_session.get_inputs()[0].name
        self._anomaly_output_names = [
            out.name for out in self._anomaly_session.get_outputs()
        ]

        # Configuración de preprocesamiento compartida con train.py
        prep_meta = self.meta.get("preprocessing") or {}
        meta_size = self.meta.get("input_size") or prep_meta.get("input_size")
        if isinstance(meta_size, (list, tuple)) and len(meta_size) == 2:
            self.input_size: tuple[int, int] = (int(meta_size[0]), int(meta_size[1]))
        else:
            self.input_size = (int(input_size[0]), int(input_size[1]))
        self.normalize_input = bool(prep_meta.get("normalize_imagenet", True))
        self._score_norm: dict[str, Any] | None = self.meta.get("score_normalization")

        # Umbral: explícito > calibrado > sugerido > fallback 0.5
        if threshold is not None:
            self.threshold = float(threshold)
        elif self.meta.get("calibrated_threshold") is not None:
            self.threshold = float(self.meta["calibrated_threshold"])
        elif self.meta.get("suggested_threshold") is not None:
            self.threshold = float(self.meta["suggested_threshold"])
        else:
            self.threshold = 0.5

        self.decision_strategy = (
            str(self.meta.get("decision_strategy") or decision_strategy).strip().lower()
        )
        self.classifier_override_threshold = float(
            self.meta.get("classifier_override_threshold")
            if self.meta.get("classifier_override_threshold") is not None
            else classifier_override_threshold
        )

        self.classes: list[str] = [
            str(c) for c in (self.meta.get("classes") or [])
        ]
        self.display_labels: dict[str, str] = {
            **CATEGORY_DISPLAY_LABELS,
            **(self.meta.get("class_labels") or {}),
        }

        self._classifier_session: ort.InferenceSession | None = None
        self._classifier_input_name: str | None = None
        if (
            self.classifier_model_path is not None
            and self.classifier_model_path.is_file()
            and len(self.classes) > 0
        ):
            self._classifier_session = ort.InferenceSession(
                str(self.classifier_model_path),
                providers=ort_providers,
            )
            self._classifier_input_name = self._classifier_session.get_inputs()[0].name
            logger.info(
                "OnnxAnomalyDetector cargado con PatchCore (%s) + clasificador (%s, clases=%s)",
                self.onnx_model_path.name,
                self.classifier_model_path.name,
                self.classes,
            )
        else:
            logger.info(
                "OnnxAnomalyDetector cargado con PatchCore (%s) sin clasificador secundario.",
                self.onnx_model_path.name,
            )

    @staticmethod
    def _load_meta(meta_path: Path | None) -> dict[str, Any]:
        if meta_path is None or not meta_path.is_file():
            return {}
        try:
            with meta_path.open("r", encoding="utf-8") as fh:
                payload = json.load(fh)
            return payload if isinstance(payload, dict) else {}
        except Exception as exc:  # noqa: BLE001
            logger.warning("No se pudo leer %s: %s", meta_path, exc)
            return {}

    def _classify_defect(
        self, tensor: np.ndarray
    ) -> tuple[str | None, float, float]:
        """Retorna (mejor_clase_defecto, prob_mejor_defecto, prob_good)."""
        if self._classifier_session is None or self._classifier_input_name is None:
            return None, 0.0, 0.0

        clf_out = self._classifier_session.run(
            None, {self._classifier_input_name: tensor}
        )
        raw_vec = np.asarray(clf_out[0], dtype=np.float32).reshape(-1)
        if raw_vec.size != len(self.classes):
            return None, 0.0, 0.0

        # Si ya vienen probabilidades normalizadas (~suma 1, >=0), igual aplicar softmax si no
        if np.all(raw_vec >= 0.0) and abs(float(np.sum(raw_vec)) - 1.0) < 1e-3:
            probs = raw_vec
        else:
            probs = softmax(raw_vec)

        prob_good = 0.0
        best_defect_key: str | None = None
        best_defect_prob = -1.0
        for idx, cls_key in enumerate(self.classes):
            p = float(probs[idx])
            if cls_key == "good":
                prob_good = p
            elif p > best_defect_prob:
                best_defect_prob = p
                best_defect_key = cls_key

        if best_defect_key is None:
            return None, 0.0, prob_good
        return best_defect_key, max(0.0, best_defect_prob), prob_good

    def predict(self, image: np.ndarray) -> DetectionResult:
        tensor = preprocess_roi_image(
            image,
            input_size=self.input_size,
            normalize=self.normalize_input,
        )

        anomaly_outputs = self._anomaly_session.run(
            None, {self._anomaly_input_name: tensor}
        )
        raw_anomaly = _extract_scalar_score(anomaly_outputs, self._anomaly_output_names)
        anomaly_score = normalize_anomaly_score(raw_anomaly, self._score_norm)

        best_defect_key, best_defect_prob, prob_good = self._classify_defect(tensor)

        anomaly_triggered = anomaly_score >= self.threshold
        classifier_triggered = (
            self.decision_strategy == "hybrid"
            and best_defect_key is not None
            and best_defect_prob >= self.classifier_override_threshold
        )

        is_defect = anomaly_triggered or classifier_triggered
        if classifier_triggered and not anomaly_triggered:
            final_score = max(anomaly_score, best_defect_prob)
        else:
            final_score = anomaly_score

        defect_type: str | None = None
        if is_defect:
            if best_defect_key is not None:
                # Si PatchCore detectó anomalía pero el clasificador está muy seguro de "good",
                # probablemente sea un defecto nuevo/no entrenado aún (ej. mal_estado sin fotos)
                if anomaly_triggered and not classifier_triggered and prob_good > 0.85 and best_defect_prob < 0.10:
                    defect_type = "Anomalía detectada"
                else:
                    defect_type = self.display_labels.get(best_defect_key, best_defect_key)
            else:
                defect_type = "Defecto detectado"

        return DetectionResult(
            score=round(float(final_score), 4),
            is_defect=bool(is_defect),
            defect_type=defect_type,
            threshold=round(float(self.threshold), 4),
        )


def create_detector(config: DetectorConfig) -> Detector:
    """Fábrica de detectores según `detector.type` en config.yaml."""
    if config.type == "mock":
        return MockDetector(
            threshold=config.threshold,
            defect_probability=config.mock_defect_probability,
        )
    if config.type == "onnx":
        onnx_path, clf_path, meta_path, _models_dir = resolve_detector_paths(config)
        meta = OnnxAnomalyDetector._load_meta(meta_path)  # noqa: SLF001
        if meta.get("calibrated_threshold") is not None:
            resolved_threshold = float(meta["calibrated_threshold"])
        elif abs(float(config.threshold) - 0.5) > 1e-6:
            resolved_threshold = float(config.threshold)
        elif meta.get("suggested_threshold") is not None:
            resolved_threshold = float(meta["suggested_threshold"])
        else:
            resolved_threshold = float(config.threshold)
        return OnnxAnomalyDetector(
            onnx_model_path=onnx_path,
            classifier_model_path=clf_path,
            model_meta_path=meta_path,
            threshold=resolved_threshold,
            input_size=config.input_size,
            decision_strategy=config.decision_strategy,
            classifier_override_threshold=config.classifier_override_threshold,
        )
    raise ValueError(f"Tipo de detector no soportado: {config.type}")


def create_detector_safe(
    config: DetectorConfig,
) -> tuple[Detector, str, bool, str | None]:
    """Crea el detector y cae a modo seguro (sin falsas alarmas) si faltan modelos ONNX."""
    if config.type != "onnx":
        det = create_detector(config)
        return det, "mock", False, None
    try:
        det = create_detector(config)
        return det, "onnx", False, None
    except FileNotFoundError:
        onnx_path, _clf_path, _meta_path, models_dir = resolve_detector_paths(config)
        warning = (
            f"No se encontró el modelo en {onnx_path}. "
            f"Copia o carga la carpeta models/ en {models_dir}."
        )
        logger.warning("%s Operando en modo seguro sin alertas falsas.", warning)
        return (
            MockDetector(threshold=config.threshold, defect_probability=0.0),
            "mock",
            True,
            warning,
        )
    except Exception as exc:  # noqa: BLE001
        warning = f"No se pudo cargar el detector ONNX: {exc}"
        logger.error("%s Operando en modo seguro sin alertas falsas.", warning)
        return (
            MockDetector(threshold=config.threshold, defect_probability=0.0),
            "mock",
            True,
            warning,
        )
