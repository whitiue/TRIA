from __future__ import annotations

import math
from typing import Any

import cv2
import numpy as np

# Normalización estándar ImageNet compartida entre entrenamiento (train.py) e inferencia (ONNX)
IMAGENET_MEAN: tuple[float, float, float] = (0.485, 0.456, 0.406)
IMAGENET_STD: tuple[float, float, float] = (0.229, 0.224, 0.225)

_MEAN_ARRAY = np.array(IMAGENET_MEAN, dtype=np.float32).reshape(1, 1, 3)
_STD_ARRAY = np.array(IMAGENET_STD, dtype=np.float32).reshape(1, 1, 3)

CATEGORY_ORDER: tuple[str, ...] = (
    "good",
    "mal_estado",
    "sin_tapa",
    "sin_sello",
    "poco_liquido",
    "nulo_liquido",
)

DEFECT_CATEGORIES: tuple[str, ...] = (
    "mal_estado",
    "sin_tapa",
    "sin_sello",
    "poco_liquido",
    "nulo_liquido",
)

CATEGORY_DISPLAY_LABELS: dict[str, str] = {
    "good": "Buena",
    "mal_estado": "Mal estado",
    "sin_tapa": "Sin tapa",
    "sin_sello": "Sin sello",
    "poco_liquido": "Poco líquido",
    "nulo_liquido": "Nulo líquido",
}


def get_preprocessing_spec(
    input_size: tuple[int, int] = (224, 224),
    normalize: bool = True,
) -> dict[str, Any]:
    """Devuelve la especificación serializable del preprocesamiento para model_meta.json."""
    h, w = int(input_size[0]), int(input_size[1])
    return {
        "color_space": "RGB",
        "layout": "NCHW",
        "input_size": [h, w],
        "scale": 1.0 / 255.0,
        "normalize_imagenet": bool(normalize),
        "mean": list(IMAGENET_MEAN),
        "std": list(IMAGENET_STD),
    }


def preprocess_roi_image(
    image_bgr: np.ndarray,
    input_size: tuple[int, int] = (224, 224),
    *,
    normalize: bool = True,
) -> np.ndarray:
    """Convierte un recorte ROI (OpenCV BGR) en tensor float32 NCHW listo para ONNX y PyTorch.

    Args:
        image_bgr: Imagen numpy en BGR (o escala de grises / BGRA).
        input_size: Tupla (alto, ancho), p. ej. (224, 224).
        normalize: Si aplica media y desviación estándar ImageNet.
    """
    if image_bgr is None or image_bgr.size == 0:
        raise ValueError("La imagen de entrada para el detector está vacía.")

    if image_bgr.ndim == 2:
        rgb = cv2.cvtColor(image_bgr, cv2.COLOR_GRAY2RGB)
    elif image_bgr.ndim == 3 and image_bgr.shape[2] == 4:
        rgb = cv2.cvtColor(image_bgr, cv2.COLOR_BGRA2RGB)
    elif image_bgr.ndim == 3 and image_bgr.shape[2] == 3:
        rgb = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2RGB)
    else:
        raise ValueError(f"Formato de imagen no soportado: shape={image_bgr.shape}")

    target_h, target_w = int(input_size[0]), int(input_size[1])
    if target_h <= 0 or target_w <= 0:
        raise ValueError(f"input_size inválido: {input_size}")

    src_h, src_w = rgb.shape[:2]
    interp = cv2.INTER_AREA if (src_h > target_h or src_w > target_w) else cv2.INTER_LINEAR
    if (src_h, src_w) != (target_h, target_w):
        rgb = cv2.resize(rgb, (target_w, target_h), interpolation=interp)

    arr = rgb.astype(np.float32) / 255.0
    if normalize:
        arr = (arr - _MEAN_ARRAY) / _STD_ARRAY

    nchw = np.transpose(arr, (2, 0, 1))[np.newaxis, ...]
    return np.ascontiguousarray(nchw, dtype=np.float32)


def softmax(logits: np.ndarray) -> np.ndarray:
    """Calcula softmax numéricamente estable sobre un vector 1D de logits."""
    vec = np.asarray(logits, dtype=np.float32).reshape(-1)
    if vec.size == 0:
        return vec
    shifted = vec - float(np.max(vec))
    exp = np.exp(shifted)
    denom = float(np.sum(exp))
    if denom <= 0.0:
        return np.full_like(vec, 1.0 / vec.size)
    return exp / denom


def normalize_anomaly_score(
    raw_score: float,
    norm_cfg: dict[str, Any] | None = None,
) -> float:
    """Mapea el score crudo de anomalía a un rango consistente [0, 1] cuando existe calibración."""
    val = float(raw_score)
    if not norm_cfg:
        return val

    mode = norm_cfg.get("mode", "identity")
    if mode == "logistic_center":
        center = float(norm_cfg.get("center", 0.5))
        scale = max(1e-6, float(norm_cfg.get("scale", 1.0)))
        z = max(-30.0, min(30.0, (val - center) / scale))
        return 1.0 / (1.0 + math.exp(-z))

    if mode == "minmax":
        lo = float(norm_cfg.get("min", 0.0))
        hi = float(norm_cfg.get("max", 1.0))
        span = max(1e-6, hi - lo)
        return max(0.0, min(1.0, (val - lo) / span))

    return val
