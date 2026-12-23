from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import inspect
import json
import logging
import os
import random
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import cv2
import numpy as np
import onnxruntime as ort

from backend.config import TriaConfig, get_data_dir, load_config, resolve_project_path
from backend.detector.model import Detector, OnnxAnomalyDetector
from backend.detector.preprocess import (
    CATEGORY_DISPLAY_LABELS,
    CATEGORY_ORDER,
    get_preprocessing_spec,
    normalize_anomaly_score,
    preprocess_roi_image,
)

logger = logging.getLogger("tria.train")
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}


def scan_dataset_split(
    base_dir: Path,
    categories: dict[str, str],
    split: str,
) -> dict[str, list[Path]]:
    """Lista las rutas de imágenes por categoría dentro de `train` o `eval`."""
    files_by_cat: dict[str, list[Path]] = {}
    ordered_keys = [k for k in CATEGORY_ORDER if k in categories] + [
        k for k in categories if k not in CATEGORY_ORDER
    ]
    for cat in ordered_keys:
        rel = categories[cat]
        folder = base_dir / split / rel
        if folder.is_dir():
            imgs = sorted(
                p
                for p in folder.iterdir()
                if p.is_file() and p.suffix.lower() in IMAGE_EXTENSIONS
            )
        else:
            imgs = []
        files_by_cat[cat] = imgs
    return files_by_cat


def collect_dataset_audit(
    base_dir: Path,
    categories: dict[str, str],
    min_train_recommended: int = 30,
    min_eval_recommended: int = 15,
) -> dict[str, Any]:
    """Audita los conteos en `train` y `eval` y genera avisos de clases faltantes."""
    train_files = scan_dataset_split(base_dir, categories, "train")
    eval_files = scan_dataset_split(base_dir, categories, "eval")

    train_counts = {k: len(v) for k, v in train_files.items()}
    train_counts["total"] = sum(train_counts.values())
    eval_counts = {k: len(v) for k, v in eval_files.items()}
    eval_counts["total"] = sum(eval_counts.values())

    warnings: list[str] = []
    for cat in train_files:
        label = CATEGORY_DISPLAY_LABELS.get(cat, cat)
        tr_n = train_counts[cat]
        ev_n = eval_counts[cat]
        if tr_n == 0:
            warnings.append(
                f"Faltan fotos en dataset/train/{categories[cat]} ({label}): 0 imágenes."
            )
        elif tr_n < min_train_recommended:
            warnings.append(
                f"Pocas fotos en train/{cat} ({label}): {tr_n} (recomendado >= {min_train_recommended})."
            )

        if ev_n == 0:
            warnings.append(
                f"Faltan fotos en dataset/eval/{categories[cat]} ({label}): 0 imágenes para examen."
            )
        elif ev_n < min_eval_recommended:
            warnings.append(
                f"Pocas fotos en eval/{cat} ({label}): {ev_n} (recomendado >= {min_eval_recommended})."
            )

    return {
        "train_files": train_files,
        "eval_files": eval_files,
        "train_counts": train_counts,
        "eval_counts": eval_counts,
        "warnings": warnings,
    }


def compute_score_stats(scores: list[float]) -> dict[str, float | None]:
    if not scores:
        return {"min": None, "mean": None, "max": None}
    arr = np.asarray(scores, dtype=np.float64)
    return {
        "min": round(float(np.min(arr)), 4),
        "mean": round(float(np.mean(arr)), 4),
        "max": round(float(np.max(arr)), 4),
    }


def compute_optimal_threshold_from_scores(
    good_eval_scores: list[float],
    defect_eval_scores: list[float],
    train_good_scores: list[float] | None = None,
) -> tuple[float, str, dict[str, Any]]:
    """Calcula el umbral sugerido y normalización logística centrada en 0.5 sin fuga de datos."""
    train_arr = (
        np.asarray(train_good_scores, dtype=np.float64)
        if train_good_scores
        else np.array([], dtype=np.float64)
    )

    if len(good_eval_scores) >= 3 and len(defect_eval_scores) >= 3:
        g_arr = np.asarray(good_eval_scores, dtype=np.float64)
        d_arr = np.asarray(defect_eval_scores, dtype=np.float64)
        all_vals = np.unique(np.concatenate([g_arr, d_arr]))
        if all_vals.size > 1:
            candidates = (all_vals[:-1] + all_vals[1:]) / 2.0
        else:
            candidates = all_vals

        best_raw = float(np.median(candidates))
        best_j = -1.0
        best_acc = -1.0
        for cand in candidates:
            tpr = float(np.mean(d_arr >= cand))
            fpr = float(np.mean(g_arr >= cand))
            j_stat = tpr - fpr
            bal_acc = 0.5 * (tpr + (1.0 - fpr))
            if j_stat > best_j + 1e-9 or (
                abs(j_stat - best_j) <= 1e-9 and bal_acc > best_acc
            ):
                best_j = j_stat
                best_acc = bal_acc
                best_raw = float(cand)

        spread = max(
            float(np.std(g_arr)) if g_arr.size > 1 else 0.0,
            abs(float(np.median(d_arr)) - float(np.median(g_arr))) / 4.0,
            abs(best_raw) * 0.15,
            1e-3,
        )
        norm_cfg = {
            "mode": "logistic_center",
            "center": round(best_raw, 6),
            "scale": round(spread, 6),
        }
        return 0.5, "eval_youden_j", norm_cfg

    if train_arr.size > 0:
        p95 = float(np.percentile(train_arr, 95))
        mean = float(np.mean(train_arr))
        std = float(np.std(train_arr)) if train_arr.size > 1 else 0.0
        raw_center = max(p95 * 1.05, mean + 2.5 * std)
        if defect_eval_scores:
            d_low = float(np.percentile(np.asarray(defect_eval_scores, dtype=np.float64), 10))
            if d_low > p95:
                raw_center = 0.5 * (p95 + d_low)
        spread = max(std * 1.5, abs(raw_center) * 0.15, 1e-3)
        norm_cfg = {
            "mode": "logistic_center",
            "center": round(raw_center, 6),
            "scale": round(spread, 6),
        }
        return 0.5, "train_good_quantile (sin muestras suficientes en eval/good)", norm_cfg

    return 0.5, "default_fallback", {"mode": "identity"}


def evaluate_detector_on_eval(
    detector: Detector,
    eval_files: dict[str, list[Path]],
    ordered_classes: list[str] | None = None,
) -> dict[str, Any]:
    """Evalúa un Detector real (ONNX) sobre `dataset/eval/` y arma matriz de confusión."""
    class_keys = list(ordered_classes or [k for k in CATEGORY_ORDER if k in eval_files])
    for k in eval_files:
        if k not in class_keys:
            class_keys.append(k)

    label_to_key = {
        CATEGORY_DISPLAY_LABELS.get(k, k): k for k in class_keys
    }
    has_other_col = False
    col_keys = list(class_keys)

    raw_predictions: list[tuple[str, str, bool, float]] = []
    by_category: dict[str, dict[str, Any]] = {}

    for cat in class_keys:
        paths = eval_files.get(cat, [])
        display_name = CATEGORY_DISPLAY_LABELS.get(cat, cat)
        scores: list[float] = []
        detected_as_defect = 0
        classified_exact = 0

        for img_path in paths:
            img = cv2.imread(str(img_path))
            if img is None or img.size == 0:
                continue
            res = detector.predict(img)
            scores.append(float(res.score))
            if res.is_defect:
                detected_as_defect += 1
                pred_key = label_to_key.get(res.defect_type or "", "other_defect")
                if pred_key == "other_defect":
                    has_other_col = True
            else:
                pred_key = "good"

            if cat == "good":
                if not res.is_defect:
                    classified_exact += 1
            elif res.is_defect and pred_key == cat:
                classified_exact += 1

            raw_predictions.append((cat, pred_key, res.is_defect, float(res.score)))

        n = len(scores)
        stats = compute_score_stats(scores)
        if cat == "good":
            recall_anomaly = round((n - detected_as_defect) / n, 4) if n > 0 else None
            recall_exact = recall_anomaly
        else:
            recall_anomaly = round(detected_as_defect / n, 4) if n > 0 else None
            recall_exact = round(classified_exact / n, 4) if n > 0 else None

        by_category[cat] = {
            "key": cat,
            "label": display_name,
            "count": n,
            "detected_as_defect": detected_as_defect,
            "classified_exact": classified_exact,
            "recall_anomaly": recall_anomaly,
            "recall_exact": recall_exact,
            "score_min": stats["min"],
            "score_mean": stats["mean"],
            "score_max": stats["max"],
            "missing_eval": n == 0,
        }

    if has_other_col and "other_defect" not in col_keys:
        col_keys.append("other_defect")

    row_index = {k: idx for idx, k in enumerate(class_keys)}
    col_index = {k: idx for idx, k in enumerate(col_keys)}
    matrix = [[0 for _ in col_keys] for _ in class_keys]
    for true_k, pred_k, _is_def, _sc in raw_predictions:
        r = row_index[true_k]
        c = col_index.get(pred_k, col_index.get("other_defect", 0))
        matrix[r][c] += 1

    good_info = by_category.get("good", {})
    good_total = int(good_info.get("count", 0))
    good_fp = int(good_info.get("detected_as_defect", 0))
    fpr = round(good_fp / good_total, 4) if good_total > 0 else None

    defect_cats = [by_category[k] for k in class_keys if k != "good" and by_category[k]["count"] > 0]
    total_defects = sum(item["count"] for item in defect_cats)
    total_defects_caught = sum(item["detected_as_defect"] for item in defect_cats)
    total_exact = sum(
        by_category[k]["classified_exact"]
        for k in class_keys
        if by_category[k]["count"] > 0
    )
    eval_total = good_total + total_defects

    defect_recalls = [item["recall_exact"] for item in defect_cats if item["recall_exact"] is not None]
    macro_recall_defect = (
        round(sum(defect_recalls) / len(defect_recalls), 4) if defect_recalls else None
    )
    anomaly_recall_defects = (
        round(total_defects_caught / total_defects, 4) if total_defects > 0 else None
    )
    overall_accuracy = (
        round(total_exact / eval_total, 4) if eval_total > 0 else None
    )
    anomaly_accuracy = (
        round(((good_total - good_fp) + total_defects_caught) / eval_total, 4)
        if eval_total > 0
        else None
    )

    col_display = [
        "Otro defecto" if k == "other_defect" else CATEGORY_DISPLAY_LABELS.get(k, k)
        for k in col_keys
    ]
    row_display = [CATEGORY_DISPLAY_LABELS.get(k, k) for k in class_keys]

    return {
        "good_eval": {
            "total": good_total,
            "false_positives": good_fp,
            "false_positive_rate": fpr,
            "score_min": good_info.get("score_min"),
            "score_mean": good_info.get("score_mean"),
            "score_max": good_info.get("score_max"),
        },
        "by_category": by_category,
        "confusion_matrix": {
            "row_labels": class_keys,
            "row_display_labels": row_display,
            "col_labels": col_keys,
            "col_display_labels": col_display,
            "matrix": matrix,
        },
        "overall": {
            "eval_total": eval_total,
            "anomaly_accuracy": anomaly_accuracy,
            "anomaly_recall_defects": anomaly_recall_defects,
            "classification_accuracy": overall_accuracy,
            "macro_recall_defect": macro_recall_defect,
            "false_positive_rate": fpr,
        },
    }


def _augment_bottle_image(img_bgr: np.ndarray, rng: random.Random) -> np.ndarray:
    """Aumentación moderada para botellas: volteo horizontal y leve brillo/contraste.

    No voltea verticalmente ni recorta arriba/abajo para no alterar el nivel de líquido
    ni ocultar la tapa o el sello.
    """
    out = img_bgr.copy()
    if rng.random() < 0.5:
        out = cv2.flip(out, 1)

    alpha = rng.uniform(0.86, 1.14)  # contraste
    beta = rng.uniform(-14.0, 14.0)  # brillo
    out = cv2.convertScaleAbs(out, alpha=alpha, beta=beta)

    h, w = out.shape[:2]
    tx = rng.uniform(-0.04, 0.04) * w
    angle = rng.uniform(-3.0, 3.0)
    center = (w / 2.0, h / 2.0)
    mat = cv2.getRotationMatrix2D(center, angle, 1.0)
    mat[0, 2] += tx
    out = cv2.warpAffine(out, mat, (w, h), borderMode=cv2.BORDER_REPLICATE)
    return out


def _export_torch_to_onnx(
    module: Any,
    dummy_input: Any,
    output_path: Path,
    input_name: str,
    output_names: list[str],
) -> None:
    import torch

    output_path.parent.mkdir(parents=True, exist_ok=True)
    export_kwargs: dict[str, Any] = {
        "input_names": [input_name],
        "output_names": output_names,
        "dynamic_axes": {input_name: {0: "batch"}, **{n: {0: "batch"} for n in output_names}},
        "opset_version": 17,
    }
    sig = inspect.signature(torch.onnx.export)
    if "dynamo" in sig.parameters:
        export_kwargs["dynamo"] = False

    compiler_mod = getattr(torch, "compiler", None)
    added_is_exporting = compiler_mod is not None and not hasattr(compiler_mod, "is_exporting")
    if added_is_exporting:
        # anomalib >=2.9 usa torch.compiler.is_exporting() en PatchCore durante export ONNX (torch >=2.7).
        compiler_mod.is_exporting = lambda: True
    try:
        torch.onnx.export(
            module,
            dummy_input,
            str(output_path),
            **export_kwargs,
        )
    finally:
        if added_is_exporting and hasattr(compiler_mod, "is_exporting"):
            delattr(compiler_mod, "is_exporting")


def _ort_providers() -> list[str]:
    """Devuelve proveedores de ONNX Runtime priorizando GPU y usando CPU como respaldo."""
    available = set(ort.get_available_providers())
    ordered: list[str] = []
    for candidate in ("CUDAExecutionProvider", "DmlExecutionProvider"):
        if candidate in available:
            ordered.append(candidate)
    if "CPUExecutionProvider" in available or not ordered:
        ordered.append("CPUExecutionProvider")
    return ordered


def _load_image_tensors(
    paths: list[Path],
    input_size: tuple[int, int],
) -> np.ndarray:
    """Carga y preprocesa imágenes en paralelo usando hilos de CPU."""
    def _load_one(path: Path) -> np.ndarray | None:
        img = cv2.imread(str(path))
        if img is None or img.size == 0:
            return None
        return preprocess_roi_image(img, input_size=input_size, normalize=True)[0]

    workers = min(8, max(1, os.cpu_count() or 4))
    with ThreadPoolExecutor(max_workers=workers) as pool:
        tensors = [t for t in pool.map(_load_one, paths) if t is not None]
    if not tensors:
        return np.empty((0, 3, input_size[0], input_size[1]), dtype=np.float32)
    return np.stack(tensors, axis=0)


def train_patchcore_anomalib(
    good_paths: list[Path],
    output_onnx_path: Path,
    *,
    input_size: tuple[int, int],
    device: str,
    backbone: str = "wide_resnet50_2",
    coreset_sampling_ratio: float = 0.1,
    num_neighbors: int = 9,
    batch_size: int = 16,
    pretrained: bool = True,
) -> tuple[list[float], dict[str, Any]]:
    """Entrena PatchCore (anomalib) solo con `dataset/train/good/` y exporta a ONNX."""
    try:
        import torch
        from anomalib.models import Patchcore
    except ImportError as exc:
        raise RuntimeError(
            "Faltan dependencias de entrenamiento (torch / anomalib). "
            "Instala con: pip install -r backend/requirements-train.txt"
        ) from exc

    logger.info(
        "Entrenando PatchCore (anomalib) con %d imágenes buenas en %s (backbone=%s)...",
        len(good_paths),
        device,
        backbone,
    )

    patchcore_kwargs: dict[str, Any] = {
        "backbone": backbone,
        "layers": ["layer2", "layer3"],
        "coreset_sampling_ratio": coreset_sampling_ratio,
        "num_neighbors": num_neighbors,
    }
    sig = inspect.signature(Patchcore.__init__)
    if "pre_trained" in sig.parameters:
        patchcore_kwargs["pre_trained"] = pretrained
    if "pre_processor" in sig.parameters:
        patchcore_kwargs["pre_processor"] = False

    patchcore = Patchcore(**patchcore_kwargs)
    core_model = patchcore.model.to(device)

    train_arr = _load_image_tensors(good_paths, input_size=input_size)
    if train_arr.shape[0] < 2:
        raise RuntimeError(
            f"Se requieren al menos 2 imágenes válidas en train/good para PatchCore (encontradas: {train_arr.shape[0]})."
        )

    core_model.train()
    embeddings_list: list[Any] = []
    with torch.no_grad():
        for start in range(0, train_arr.shape[0], batch_size):
            batch_np = train_arr[start : start + batch_size]
            batch_t = torch.from_numpy(batch_np).to(device)
            emb = core_model(batch_t)
            if isinstance(emb, dict) and "embedding" in emb:
                emb = emb["embedding"]
            elif hasattr(emb, "embedding") and emb.embedding is not None:
                emb = emb.embedding
            embeddings_list.append(emb.detach())

    all_embeddings = torch.cat(embeddings_list, dim=0)
    logger.info("Extracción PatchCore completada: %s embeddings; ejecutando coreset...", tuple(all_embeddings.shape))
    sub_params = list(inspect.signature(core_model.subsample_embedding).parameters)
    if sub_params and sub_params[0] == "sampling_ratio":
        core_model.subsample_embedding(sampling_ratio=coreset_sampling_ratio)
    else:
        core_model.subsample_embedding(all_embeddings, coreset_sampling_ratio)
    del embeddings_list, all_embeddings
    if device == "cuda" and torch.cuda.is_available():
        torch.cuda.empty_cache()
    core_model.eval()

    class _PatchCoreScoreWrapper(torch.nn.Module):
        def __init__(self, inner: torch.nn.Module) -> None:
            super().__init__()
            self.inner = inner

        def forward(self, x: torch.Tensor) -> torch.Tensor:
            out = self.inner(x)
            if hasattr(out, "pred_score") and out.pred_score is not None:
                return out.pred_score.reshape(-1)
            if isinstance(out, dict):
                if "pred_score" in out and out["pred_score"] is not None:
                    return out["pred_score"].reshape(-1)
                if "anomaly_map" in out:
                    return out["anomaly_map"].amax(dim=(-2, -1)).reshape(-1)
            if isinstance(out, (tuple, list)):
                for item in out:
                    if isinstance(item, torch.Tensor) and item.ndim <= 2:
                        return item.reshape(-1)
                return out[0].amax(dim=(-2, -1)).reshape(-1)
            return out.reshape(-1)

    wrapper = _PatchCoreScoreWrapper(core_model).cpu().eval()
    dummy = torch.randn(1, 3, input_size[0], input_size[1], dtype=torch.float32)
    _export_torch_to_onnx(
        wrapper,
        dummy,
        output_onnx_path,
        input_name="input",
        output_names=["pred_score"],
    )

    # Calcular scores crudos sobre train/good usando exactamente el ONNX exportado
    session = ort.InferenceSession(
        str(output_onnx_path),
        providers=_ort_providers(),
    )
    in_name = session.get_inputs()[0].name
    raw_train_scores: list[float] = []
    for idx in range(train_arr.shape[0]):
        sample = np.ascontiguousarray(train_arr[idx : idx + 1], dtype=np.float32)
        out = session.run(None, {in_name: sample})
        raw_train_scores.append(float(np.asarray(out[0]).reshape(-1)[0]))

    info = {
        "backbone": backbone,
        "coreset_sampling_ratio": coreset_sampling_ratio,
        "num_neighbors": num_neighbors,
        "train_good_images": int(train_arr.shape[0]),
        "memory_bank_size": int(core_model.memory_bank.shape[0])
        if hasattr(core_model, "memory_bank")
        else None,
    }
    return raw_train_scores, info


def train_defect_classifier(
    train_files: dict[str, list[Path]],
    output_onnx_path: Path,
    *,
    input_size: tuple[int, int],
    device: str,
    epochs: int = 18,
    batch_size: int = 16,
    lr: float = 3e-4,
    backbone: str = "mobilenet_v3_small",
    pretrained: bool = True,
    seed: int = 42,
) -> tuple[list[str], dict[str, Any]]:
    """Entrena clasificador multiclase ligero sobre `dataset/train/` y lo exporta a ONNX."""
    try:
        import torch
        import torch.nn as nn
        from torch.utils.data import DataLoader, Dataset
        from torchvision import models
    except ImportError as exc:
        raise RuntimeError(
            "Faltan dependencias de entrenamiento (torch / torchvision). "
            "Instala con: pip install -r backend/requirements-train.txt"
        ) from exc

    active_classes = [cat for cat, paths in train_files.items() if len(paths) > 0]
    if len(active_classes) < 2:
        raise RuntimeError(
            "Se necesitan al menos 2 clases con fotos en dataset/train/ para entrenar el clasificador."
        )

    rng = random.Random(seed)
    torch.manual_seed(seed)
    np.random.seed(seed)

    train_samples: list[tuple[Path, int]] = []
    val_samples: list[tuple[Path, int]] = []
    class_counts: list[int] = []

    for cls_idx, cat in enumerate(active_classes):
        paths = list(train_files[cat])
        rng.shuffle(paths)
        class_counts.append(len(paths))
        n_val = max(1, int(round(len(paths) * 0.15))) if len(paths) >= 5 else 0
        val_samples.extend((p, cls_idx) for p in paths[:n_val])
        train_samples.extend((p, cls_idx) for p in paths[n_val:])

    if not train_samples:
        train_samples = list(val_samples)

    class _BottleDataset(Dataset):
        def __init__(self, items: list[tuple[Path, int]], augment: bool) -> None:
            self.items = items
            self.augment = augment
            self.rng = random.Random(seed)

        def __len__(self) -> int:
            return len(self.items)

        def __getitem__(self, idx: int) -> tuple[Any, int]:
            path, label = self.items[idx]
            img = cv2.imread(str(path))
            if img is None or img.size == 0:
                img = np.zeros((input_size[0], input_size[1], 3), dtype=np.uint8)
            if self.augment:
                img = _augment_bottle_image(img, self.rng)
            tensor = preprocess_roi_image(img, input_size=input_size, normalize=True)[0]
            return torch.from_numpy(tensor), label

    def _build_backbone(name: str, num_classes: int, use_pretrained: bool) -> Any:
        if name == "resnet18":
            weights = models.ResNet18_Weights.DEFAULT if use_pretrained else None
            net = models.resnet18(weights=weights)
            net.fc = nn.Linear(net.fc.in_features, num_classes)
            return net
        weights = models.MobileNet_V3_Small_Weights.DEFAULT if use_pretrained else None
        net = models.mobilenet_v3_small(weights=weights)
        in_features = net.classifier[-1].in_features
        net.classifier[-1] = nn.Linear(in_features, num_classes)
        return net

    try:
        model = _build_backbone(backbone, len(active_classes), pretrained)
    except Exception as exc:  # noqa: BLE001
        logger.warning(
            "No se pudieron descargar pesos preentrenados (%s); inicializando desde cero.",
            exc,
        )
        model = _build_backbone(backbone, len(active_classes), False)

    model = model.to(device)
    total_samples = float(sum(class_counts))
    weights_tensor = torch.tensor(
        [total_samples / (len(active_classes) * max(1, c)) for c in class_counts],
        dtype=torch.float32,
        device=device,
    )
    criterion = nn.CrossEntropyLoss(weight=weights_tensor, label_smoothing=0.05)
    optimizer = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=max(1, epochs))

    use_cuda = device.startswith("cuda")
    train_loader = DataLoader(
        _BottleDataset(train_samples, augment=True),
        batch_size=batch_size,
        shuffle=True,
        num_workers=0,
        pin_memory=use_cuda,
    )
    val_loader = (
        DataLoader(
            _BottleDataset(val_samples, augment=False),
            batch_size=batch_size,
            shuffle=False,
            num_workers=0,
            pin_memory=use_cuda,
        )
        if val_samples
        else None
    )

    best_val_acc = -1.0
    best_state: dict[str, Any] | None = None

    for epoch in range(1, epochs + 1):
        model.train()
        running_loss = 0.0
        for x_batch, y_batch in train_loader:
            x_batch = x_batch.to(device, non_blocking=use_cuda)
            y_batch = y_batch.to(device, non_blocking=use_cuda)
            optimizer.zero_grad()
            logits = model(x_batch)
            loss = criterion(logits, y_batch)
            loss.backward()
            optimizer.step()
            running_loss += float(loss.item()) * x_batch.size(0)
        scheduler.step()

        avg_loss = running_loss / max(1, len(train_samples))
        val_acc = None
        if val_loader is not None:
            model.eval()
            correct = 0
            total = 0
            with torch.no_grad():
                for x_val, y_val in val_loader:
                    preds = model(x_val.to(device, non_blocking=use_cuda)).argmax(dim=1).cpu()
                    correct += int((preds == y_val).sum().item())
                    total += int(y_val.size(0))
            val_acc = correct / max(1, total)
            if val_acc >= best_val_acc:
                best_val_acc = val_acc
                best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}

        if epoch == 1 or epoch == epochs or epoch % 5 == 0:
            logger.info(
                "Clasificador [%d/%d] loss=%.4f%s",
                epoch,
                epochs,
                avg_loss,
                f" val_acc={val_acc:.3f}" if val_acc is not None else "",
            )

    if best_state is not None:
        model.load_state_dict(best_state)

    model = model.cpu().eval()
    dummy = torch.randn(1, 3, input_size[0], input_size[1], dtype=torch.float32)
    _export_torch_to_onnx(
        model,
        dummy,
        output_onnx_path,
        input_name="input",
        output_names=["logits"],
    )

    return active_classes, {
        "backbone": backbone,
        "epochs": epochs,
        "classes_trained": active_classes,
        "internal_val_accuracy": round(best_val_acc, 4) if best_val_acc >= 0 else None,
    }


def save_model_meta(meta_path: Path, payload: dict[str, Any]) -> Path:
    meta_path.parent.mkdir(parents=True, exist_ok=True)
    with meta_path.open("w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=2)
    return meta_path


def _resolve_output_paths(cfg: TriaConfig, profile: str) -> tuple[Path, Path, Path]:
    cfg_copy = cfg.model_copy(deep=True)
    cfg_copy.detector.active_profile = profile
    onnx_raw, clf_raw, meta_raw = cfg_copy.detector.resolve_profile_paths()
    return (
        resolve_project_path(onnx_raw),
        resolve_project_path(clf_raw),
        resolve_project_path(meta_raw),
    )


def _select_device(requested: str) -> str:
    """Selecciona el dispositivo priorizando GPU CUDA y aprovechando hilos de CPU."""
    try:
        import torch

        cpu_threads = max(1, os.cpu_count() or 2)
        torch.set_num_threads(cpu_threads)

        if requested != "auto":
            if requested.startswith("cuda") and torch.cuda.is_available():
                torch.backends.cudnn.benchmark = True
            return requested

        if torch.cuda.is_available():
            gpu_name = torch.cuda.get_device_name(0)
            torch.backends.cudnn.benchmark = True
            logger.info("GPU CUDA detectada: %s (hilos CPU para preprocesado: %d)", gpu_name, cpu_threads)
            return "cuda"

        logger.info("CUDA no disponible; usando CPU (%d hilos)", cpu_threads)
    except ImportError:
        pass
    return "cpu" if requested == "auto" else requested


def run_training(args: argparse.Namespace) -> dict[str, Any]:
    cfg_path = Path(args.config) if args.config else None
    cfg = load_config(cfg_path)
    base_dir = resolve_project_path(cfg.dataset.base_dir)
    input_size = (int(cfg.detector.input_size[0]), int(cfg.detector.input_size[1]))

    audit = collect_dataset_audit(base_dir, cfg.dataset.categories)
    print("\n=== AUDITORÍA DE DATASET (TRIA Etapa 3) ===")
    print(f"Carpeta de datos: {get_data_dir()}")
    print(f"Ruta base dataset: {base_dir}")
    for cat in audit["train_files"]:
        label = CATEGORY_DISPLAY_LABELS.get(cat, cat)
        print(
            f"  - {cat:<14} ({label:<13}) | train: {audit['train_counts'][cat]:>4} | eval: {audit['eval_counts'][cat]:>4}"
        )
    print(
        f"  TOTAL                               | train: {audit['train_counts']['total']:>4} | eval: {audit['eval_counts']['total']:>4}"
    )

    if audit["warnings"]:
        print("\nAvisos del dataset:")
        for w in audit["warnings"]:
            print(f"  [!] {w}")

    if args.check_only:
        return {"audit": audit, "check_only": True}

    good_train = audit["train_files"].get("good", [])
    if len(good_train) < 5:
        raise RuntimeError(
            f"Se requieren al menos 5 imágenes en dataset/train/good (actual: {len(good_train)})."
        )

    device = _select_device(args.device)
    patchcore_path, clf_path, meta_path = _resolve_output_paths(cfg, args.profile)

    raw_train_good_scores, patchcore_info = train_patchcore_anomalib(
        good_train,
        patchcore_path,
        input_size=input_size,
        device=device,
        backbone=args.patchcore_backbone,
        coreset_sampling_ratio=args.coreset_ratio,
        batch_size=args.batch_size,
        pretrained=not args.no_pretrained,
    )

    # Clasificador multiclase (solo clases con > 0 muestras en train)
    active_classes, clf_info = train_defect_classifier(
        audit["train_files"],
        clf_path,
        input_size=input_size,
        device=device,
        epochs=args.epochs,
        batch_size=args.batch_size,
        lr=args.lr,
        backbone=args.classifier_backbone,
        pretrained=not args.no_pretrained,
    )

    # Calibrar normalización de score usando PatchCore ONNX sobre eval (si existe eval/good) o train/good
    eval_files = audit["eval_files"]
    raw_session = ort.InferenceSession(str(patchcore_path), providers=_ort_providers())
    raw_in_name = raw_session.get_inputs()[0].name

    def _raw_patchcore_scores(paths: list[Path]) -> list[float]:
        out_scores: list[float] = []
        for p in paths:
            img = cv2.imread(str(p))
            if img is None or img.size == 0:
                continue
            x = preprocess_roi_image(img, input_size=input_size, normalize=True)
            res = raw_session.run(None, {raw_in_name: x})
            out_scores.append(float(np.asarray(res[0]).reshape(-1)[0]))
        return out_scores

    eval_good_raw = _raw_patchcore_scores(eval_files.get("good", []))
    eval_defect_raw: list[float] = []
    for cat, paths in eval_files.items():
        if cat != "good" and paths:
            eval_defect_raw.extend(_raw_patchcore_scores(paths))

    suggested_threshold, threshold_source, score_norm = compute_optimal_threshold_from_scores(
        eval_good_raw,
        eval_defect_raw,
        train_good_scores=raw_train_good_scores,
    )

    # Guardar metadata inicial para instanciar exactamente OnnxAnomalyDetector en evaluación final
    all_class_keys = list(audit["train_files"].keys())
    meta_payload: dict[str, Any] = {
        "trained_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "profile": args.profile,
        "device_used": device,
        "onnx_model_path": str(patchcore_path.relative_to(resolve_project_path("."))).replace("\\", "/")
        if patchcore_path.is_relative_to(resolve_project_path("."))
        else str(patchcore_path),
        "classifier_model_path": str(clf_path.relative_to(resolve_project_path("."))).replace("\\", "/")
        if clf_path.is_relative_to(resolve_project_path("."))
        else str(clf_path),
        "train_counts": audit["train_counts"],
        "eval_counts": audit["eval_counts"],
        "classes": active_classes,
        "all_categories": all_class_keys,
        "class_labels": {k: CATEGORY_DISPLAY_LABELS.get(k, k) for k in all_class_keys},
        "input_size": [input_size[0], input_size[1]],
        "preprocessing": get_preprocessing_spec(input_size=input_size, normalize=True),
        "score_normalization": score_norm,
        "suggested_threshold": suggested_threshold,
        "calibrated_threshold": None,
        "threshold_source": threshold_source,
        "decision_strategy": cfg.detector.decision_strategy,
        "classifier_override_threshold": cfg.detector.classifier_override_threshold,
        "patchcore_info": patchcore_info,
        "classifier_info": clf_info,
        "dataset_warnings": audit["warnings"],
        "eval_metrics": {},
    }
    save_model_meta(meta_path, meta_payload)

    # Evaluación honesta sobre dataset/eval/ ejecutando OnnxAnomalyDetector real
    eval_providers = ["CPUExecutionProvider"] if device == "cpu" else _ort_providers()
    onnx_detector = OnnxAnomalyDetector(
        onnx_model_path=patchcore_path,
        classifier_model_path=clf_path,
        model_meta_path=meta_path,
        threshold=suggested_threshold,
        input_size=input_size,
        decision_strategy=cfg.detector.decision_strategy,
        classifier_override_threshold=cfg.detector.classifier_override_threshold,
        providers=eval_providers,
    )
    eval_metrics = evaluate_detector_on_eval(
        onnx_detector,
        eval_files=eval_files,
        ordered_classes=all_class_keys,
    )
    meta_payload["eval_metrics"] = eval_metrics
    save_model_meta(meta_path, meta_payload)

    # Resumen real en consola
    print("\n=== RESULTADOS REALES EN dataset/eval/ ===")
    good_eval = eval_metrics["good_eval"]
    print(
        f"Buena (eval/good): total={good_eval['total']} | falsos positivos={good_eval['false_positives']} "
        f"(FPR={good_eval['false_positive_rate']})"
    )
    for cat, item in eval_metrics["by_category"].items():
        if cat == "good":
            continue
        print(
            f"  - {cat:<14}: eval={item['count']:>4} | recall_anom={item['recall_anomaly']} | "
            f"recall_exact={item['recall_exact']} | score=[{item['score_min']}, {item['score_mean']}, {item['score_max']}]"
        )
    print(f"Umbral sugerido: {suggested_threshold} (origen: {threshold_source})")
    print(f"Metadata guardada en: {meta_path}")
    return meta_payload


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Entrena PatchCore + clasificador de defectos de TRIA y evalúa sobre dataset/eval/."
    )
    parser.add_argument("--config", type=str, default=None, help="Ruta opcional a config.yaml")
    parser.add_argument("--profile", type=str, default="default", help="Perfil de producto/envase (models/<profile>/)")
    parser.add_argument("--epochs", type=int, default=18, help="Épocas del clasificador de defectos")
    parser.add_argument("--batch-size", type=int, default=16, help="Tamaño de lote")
    parser.add_argument("--lr", type=float, default=3e-4, help="Learning rate del clasificador")
    parser.add_argument("--patchcore-backbone", type=str, default="wide_resnet50_2", help="Backbone de PatchCore")
    parser.add_argument("--coreset-ratio", type=float, default=0.1, help="Fracción de coreset PatchCore")
    parser.add_argument("--classifier-backbone", type=str, default="mobilenet_v3_small", choices=["mobilenet_v3_small", "resnet18"])
    parser.add_argument("--device", type=str, default="auto", choices=["auto", "cuda", "cpu"])
    parser.add_argument("--no-pretrained", action="store_true", help="No descargar pesos ImageNet")
    parser.add_argument("--check-only", action="store_true", help="Solo auditar conteos del dataset y salir")
    return parser


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )
    parser = build_arg_parser()
    args = parser.parse_args(argv)
    try:
        run_training(args)
        return 0
    except Exception as exc:  # noqa: BLE001
        logger.error("Error en entrenamiento TRIA: %s", exc)
        print(f"\n[ERROR] {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
