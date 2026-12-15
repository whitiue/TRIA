from __future__ import annotations

import json
import time
from pathlib import Path

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from backend.camera.presence import (
    BottlePresenceDetector,
    PresenceResult,
    draw_presence_overlay,
)
from backend.config import (
    DetectorConfig,
    PresenceDetectorConfig,
    RoiConfig,
    TriaConfig,
    get_settings,
)
from backend.db.database import db_manager
from backend.db.models import AlertModel, BottleModel
from backend.detector.model import OnnxAnomalyDetector, create_detector
from backend.detector.preprocess import IMAGENET_MEAN, IMAGENET_STD, preprocess_roi_image
from backend.detector.train import (
    collect_dataset_audit,
    compute_optimal_threshold_from_scores,
    evaluate_detector_on_eval,
    save_model_meta,
)
from backend.main import app, pipeline


# ---------------------------------------------------------------------------
# Constructor ligero de modelos ONNX válidos en binario puro (sin torch/onnx)
# ---------------------------------------------------------------------------
def _varint(n: int) -> bytes:
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        if n:
            out.append(b | 0x80)
        else:
            out.append(b)
            break
    return bytes(out)


def _tag(field: int, wire: int) -> bytes:
    return _varint((field << 3) | wire)


def _ld(field: int, data: bytes) -> bytes:
    return _tag(field, 2) + _varint(len(data)) + data


def _vi(field: int, val: int) -> bytes:
    return _tag(field, 0) + _varint(val)


def _str(field: int, s: str) -> bytes:
    return _ld(field, s.encode("utf-8"))


def _tensor_proto(name: str, arr: np.ndarray) -> bytes:
    arr = np.ascontiguousarray(arr, dtype=np.float32)
    parts = [_vi(1, dim) for dim in arr.shape]
    parts.append(_vi(2, 1))  # FLOAT
    parts.append(_str(8, name))
    parts.append(_ld(9, arr.tobytes()))
    return b"".join(parts)


def _value_info_proto(name: str, dims: list[int | None]) -> bytes:
    dim_msgs = []
    for d in dims:
        if d is None:
            dim_msgs.append(_ld(1, _str(2, "batch")))
        else:
            dim_msgs.append(_ld(1, _vi(1, d)))
    shape_msg = _ld(2, b"".join(dim_msgs))
    tensor_type = _vi(1, 1) + shape_msg
    type_proto = _ld(1, tensor_type)
    return _str(1, name) + _ld(2, type_proto)


def _node_proto(op: str, inputs: list[str], outputs: list[str], name: str) -> bytes:
    return b"".join(
        [_str(1, i) for i in inputs]
        + [_str(2, o) for o in outputs]
        + [_str(3, name), _str(4, op)]
    )


def _write_linear_gap_onnx(
    path: Path,
    weights: np.ndarray,
    bias: np.ndarray,
    output_name: str,
) -> Path:
    """Genera un grafo ONNX mínimo: Input(N,3,224,224) -> GAP -> Flatten -> MatMul+Add."""
    nodes = [
        _node_proto("GlobalAveragePool", ["input"], ["pool"], "gap"),
        _node_proto("Flatten", ["pool"], ["flat"], "flt"),
        _node_proto("MatMul", ["flat", "W"], ["mm"], "mm1"),
        _node_proto("Add", ["mm", "B"], [output_name], "add1"),
    ]
    out_dim = int(bias.shape[0])
    graph = b"".join(
        [
            *[_ld(1, n) for n in nodes],
            _str(2, f"tria_test_{output_name}"),
            _ld(5, _tensor_proto("W", weights)),
            _ld(5, _tensor_proto("B", bias)),
            _ld(11, _value_info_proto("input", [None, 3, 224, 224])),
            _ld(12, _value_info_proto(output_name, [None, out_dim])),
        ]
    )
    opset = _vi(2, 17)
    model_bytes = _vi(1, 8) + _ld(7, graph) + _ld(8, opset)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(model_bytes)
    return path


def _build_synthetic_onnx_suite(
    models_dir: Path,
    *,
    anomaly_weights: np.ndarray | None = None,
    anomaly_bias: np.ndarray | None = None,
    clf_weights: np.ndarray | None = None,
    clf_bias: np.ndarray | None = None,
    classes: list[str] | None = None,
    suggested_threshold: float = 0.5,
    calibrated_threshold: float | None = None,
) -> tuple[Path, Path, Path]:
    """Crea patchcore.onnx + defect_classifier.onnx + model_meta.json en `models_dir`.

    Por defecto:
    - Imagen verde BGR(40, 220, 40) -> score bajo (<0.5) y clase 'good'.
    - Imagen roja BGR(40, 40, 220) -> score alto (>0.5) y clase 'sin_tapa'.
    - Imagen azul BGR(220, 40, 40) -> score alto (>0.5) y clase 'poco_liquido'.
    """
    a_w = (
        anomaly_weights
        if anomaly_weights is not None
        else np.array([[0.35], [-0.45], [0.35]], dtype=np.float32)
    )
    a_b = anomaly_bias if anomaly_bias is not None else np.array([0.45], dtype=np.float32)
    c_w = (
        clf_weights
        if clf_weights is not None
        else np.array(
            [
                [-1.5, 2.5, -1.5],  # R -> sin_tapa
                [2.5, -1.5, -1.5],  # G -> good
                [-1.5, -1.5, 2.5],  # B -> poco_liquido
            ],
            dtype=np.float32,
        )
    )
    c_b = clf_bias if clf_bias is not None else np.array([0.0, 0.0, 0.0], dtype=np.float32)
    cls_list = classes or ["good", "sin_tapa", "poco_liquido"]

    patchcore_path = _write_linear_gap_onnx(
        models_dir / "patchcore.onnx", a_w, a_b, "pred_score"
    )
    clf_path = _write_linear_gap_onnx(
        models_dir / "defect_classifier.onnx", c_w, c_b, "logits"
    )
    meta_path = models_dir / "model_meta.json"
    save_model_meta(
        meta_path,
        {
            "trained_at": "2026-12-14T22:00:00Z",
            "profile": "default",
            "device_used": "cpu",
            "classes": cls_list,
            "input_size": [224, 224],
            "preprocessing": {"normalize_imagenet": True, "input_size": [224, 224]},
            "suggested_threshold": suggested_threshold,
            "calibrated_threshold": calibrated_threshold,
            "decision_strategy": "hybrid",
            "classifier_override_threshold": 0.85,
            "train_counts": {"good": 10, "sin_tapa": 10, "poco_liquido": 10, "total": 30},
            "eval_counts": {"good": 4, "sin_tapa": 4, "poco_liquido": 4, "total": 12},
        },
    )
    return patchcore_path, clf_path, meta_path


# ---------------------------------------------------------------------------
# Pruebas de preprocesamiento, OnnxAnomalyDetector y fábrica
# ---------------------------------------------------------------------------
def test_preprocess_roi_image_consistency() -> None:
    # Imagen BGR uniforme: B=30, G=120, R=210
    bgr = np.full((336, 320, 3), (30, 120, 210), dtype=np.uint8)
    tensor = preprocess_roi_image(bgr, input_size=(224, 224), normalize=True)

    assert tensor.shape == (1, 3, 224, 224)
    assert tensor.dtype == np.float32
    assert tensor.flags["C_CONTIGUOUS"]

    # Canal 0 debe ser R (210), canal 1 G (120), canal 2 B (30) normalizados con ImageNet
    expected_r = (210.0 / 255.0 - IMAGENET_MEAN[0]) / IMAGENET_STD[0]
    expected_g = (120.0 / 255.0 - IMAGENET_MEAN[1]) / IMAGENET_STD[1]
    expected_b = (30.0 / 255.0 - IMAGENET_MEAN[2]) / IMAGENET_STD[2]
    assert np.isclose(float(tensor[0, 0, 0, 0]), expected_r, atol=1e-4)
    assert np.isclose(float(tensor[0, 1, 0, 0]), expected_g, atol=1e-4)
    assert np.isclose(float(tensor[0, 2, 0, 0]), expected_b, atol=1e-4)

    # También soporta escala de grises
    gray = np.full((100, 100), 128, dtype=np.uint8)
    assert preprocess_roi_image(gray, input_size=(224, 224)).shape == (1, 3, 224, 224)

    with pytest.raises(ValueError):
        preprocess_roi_image(np.array([], dtype=np.uint8))


def test_onnx_detector_and_factory_with_meta(tmp_path: Path) -> None:
    patchcore_path, clf_path, meta_path = _build_synthetic_onnx_suite(
        tmp_path / "models",
        suggested_threshold=0.5,
    )

    cfg = DetectorConfig(
        type="onnx",
        onnx_model_path=str(patchcore_path),
        classifier_model_path=str(clf_path),
        model_meta_path=str(meta_path),
        threshold=0.5,
    )
    detector = create_detector(cfg)
    assert isinstance(detector, OnnxAnomalyDetector)
    assert detector.threshold == 0.5

    good_img = np.full((240, 220, 3), (40, 220, 40), dtype=np.uint8)
    sin_tapa_img = np.full((240, 220, 3), (40, 40, 220), dtype=np.uint8)
    poco_liq_img = np.full((240, 220, 3), (220, 40, 40), dtype=np.uint8)

    res_good = detector.predict(good_img)
    assert res_good.is_defect is False
    assert res_good.defect_type is None
    assert res_good.score < 0.5

    res_tapa = detector.predict(sin_tapa_img)
    assert res_tapa.is_defect is True
    assert res_tapa.defect_type == "Sin tapa"
    assert res_tapa.score >= 0.5

    res_liq = detector.predict(poco_liq_img)
    assert res_liq.is_defect is True
    assert res_liq.defect_type == "Poco líquido"
    assert res_liq.score >= 0.5

    # calibrated_threshold tiene prioridad sobre suggested_threshold
    save_model_meta(
        meta_path,
        {
            "classes": ["good", "sin_tapa", "poco_liquido"],
            "input_size": [224, 224],
            "suggested_threshold": 0.5,
            "calibrated_threshold": 0.72,
        },
    )
    det_cal = create_detector(cfg)
    assert isinstance(det_cal, OnnxAnomalyDetector)
    assert det_cal.threshold == 0.72

    # Si falta archivo .onnx debe fallar de forma clara
    missing_cfg = DetectorConfig(
        type="onnx",
        onnx_model_path=str(tmp_path / "models" / "no_existe.onnx"),
    )
    with pytest.raises(FileNotFoundError):
        create_detector(missing_cfg)


def test_onnx_hybrid_override_and_novel_anomaly_fallback(tmp_path: Path) -> None:
    # Caso A: PatchCore da score bajo (0.1), pero clasificador está >85% seguro de 'sin_tapa'
    patch_low, clf_high, meta_low = _build_synthetic_onnx_suite(
        tmp_path / "override",
        anomaly_weights=np.zeros((3, 1), dtype=np.float32),
        anomaly_bias=np.array([0.15], dtype=np.float32),
    )
    det_hybrid = OnnxAnomalyDetector(
        patch_low, clf_high, meta_low, threshold=0.5, decision_strategy="hybrid"
    )
    sin_tapa_img = np.full((120, 120, 3), (30, 30, 230), dtype=np.uint8)
    res_hybrid = det_hybrid.predict(sin_tapa_img)
    assert res_hybrid.is_defect is True
    assert res_hybrid.defect_type == "Sin tapa"
    assert res_hybrid.score >= 0.85

    # Caso B: PatchCore detecta anomalía (0.95) pero clasificador predice 'good' >85%
    # (ej. defecto nuevo sin fotos de entrenamiento como mal_estado)
    patch_high, clf_good, meta_novel = _build_synthetic_onnx_suite(
        tmp_path / "novel",
        anomaly_weights=np.zeros((3, 1), dtype=np.float32),
        anomaly_bias=np.array([0.95], dtype=np.float32),
    )
    det_novel = OnnxAnomalyDetector(
        patch_high, clf_good, meta_novel, threshold=0.5, decision_strategy="hybrid"
    )
    good_tinted = np.full((120, 120, 3), (40, 220, 40), dtype=np.uint8)
    res_novel = det_novel.predict(good_tinted)
    assert res_novel.is_defect is True
    assert res_novel.defect_type == "Anomalía detectada"


def test_pipeline_integration_with_onnx_detector(tmp_path: Path) -> None:
    patchcore_path, clf_path, meta_path = _build_synthetic_onnx_suite(tmp_path / "models")

    cfg = TriaConfig()
    cfg.app.mode = "desktop"
    cfg.storage.database_path = str(tmp_path / "tria_etapa3.db")
    cfg.storage.snapshots_dir = str(tmp_path / "snapshots")
    cfg.dataset.base_dir = str(tmp_path / "dataset")
    cfg.presence_detector.background_path = str(tmp_path / "bg.jpg")
    cfg.detector.type = "onnx"
    cfg.detector.onnx_model_path = str(patchcore_path)
    cfg.detector.classifier_model_path = str(clf_path)
    cfg.detector.model_meta_path = str(meta_path)

    pipeline.config = cfg
    pipeline.reload_detector()
    pipeline.dataset.ensure_directories()
    db_manager.configure(cfg.storage.database_path)
    db_manager.init_db(cfg)
    pipeline.set_active_line("1", "http://192.168.4.1:81/stream")

    roi_crop = np.full((160, 160, 3), (30, 30, 230), dtype=np.uint8)  # Roja -> Sin tapa
    raw_frame = np.full((240, 320, 3), 120, dtype=np.uint8)
    presence = PresenceResult(
        state="TRIGGERED",
        triggered=True,
        has_bottle=True,
        is_centered=True,
        is_stable=True,
        foreground_ratio=0.42,
        motion_ratio=0.002,
        centroid=(0.5, 0.5),
        roi_box=(80, 40, 240, 200),
        roi_crop=roi_crop,
        timestamp=time.time(),
    )

    det = pipeline.process_triggered_bottle(presence, raw_frame)
    assert det is not None
    assert det.is_defect is True
    assert det.defect_type == "Sin tapa"

    status = pipeline.get_status()
    assert status["detector_type"] == "onnx"
    assert "Sin tapa" in (status["last_label"] or "")
    assert status["last_detection"]["defect_type"] == "Sin tapa"

    with db_manager.session() as db:
        bottles = db.query(BottleModel).all()
        alerts = db.query(AlertModel).all()
        assert len(bottles) == 1
        assert bottles[0].defect_type == "Sin tapa"
        assert len(alerts) == 1
        assert alerts[0].type == "Sin tapa"


def test_dark_green_roi_overlay_and_direct_swap_retrigger(tmp_path: Path) -> None:
    roi = RoiConfig(x=0.25, y=0.15, width=0.50, height=0.70)
    cfg = PresenceDetectorConfig(
        sensitivity=25,
        min_area_ratio=0.10,
        stability_seconds=0.20,
        stability_max_motion_ratio=0.03,
        center_tolerance_x=0.25,
        center_tolerance_y=0.25,
        empty_frames_required=3,
        background_path=str(tmp_path / "bg.jpg"),
    )
    detector = BottlePresenceDetector(roi=roi, config=cfg, auto_init_background=False)
    blank = np.full((240, 320, 3), 30, dtype=np.uint8)
    detector.set_background(blank, save_to_disk=False)

    bottle_a = blank.copy()
    bottle_a[60:180, 125:195] = (40, 200, 40)

    detector.process_frame(bottle_a, now=0.0)
    detector.process_frame(bottle_a, now=0.05)
    trig1 = detector.process_frame(bottle_a, now=0.35)
    assert trig1.triggered is True

    # Verificar que el recuadro dibujado usa verde oscuro (no neón 255) con alto contraste
    annotated = draw_presence_overlay(
        bottle_a, trig1, last_label="DEFECTO: Sin tapa (0.91)", last_is_defect=True
    )
    x1, y1, _x2, _y2 = trig1.roi_box
    pixel_bgr = annotated[y1 + 20, x1]
    assert int(pixel_bgr[1]) > int(pixel_bgr[0])
    assert int(pixel_bgr[1]) > int(pixel_bgr[2])
    assert int(pixel_bgr[1]) < 160  # Verde oscuro, no (0, 255, 0)

    # Cambio directo de botella en ROI con fuerte movimiento por 2 frames sin vaciar
    bottle_b_move1 = blank.copy()
    bottle_b_move1[50:190, 110:210] = (30, 30, 230)
    bottle_b_move2 = blank.copy()
    bottle_b_move2[65:175, 130:190] = (230, 230, 230)

    detector.process_frame(bottle_b_move1, now=0.45)
    detector.process_frame(bottle_b_move2, now=0.50)
    # Se estabiliza la nueva botella -> vuelve a disparar
    detector.process_frame(bottle_b_move2, now=0.55)
    trig2 = detector.process_frame(bottle_b_move2, now=0.85)
    assert trig2.triggered is True


def test_train_evaluation_metrics_and_detector_meta_endpoint(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    dataset_dir = tmp_path / "dataset"
    categories = {
        "good": "good",
        "mal_estado": "defect/mal_estado",
        "sin_tapa": "defect/sin_tapa",
        "sin_sello": "defect/sin_sello",
        "poco_liquido": "defect/poco_liquido",
        "nulo_liquido": "defect/nulo_liquido",
    }
    for split in ("train", "eval"):
        for rel in categories.values():
            (dataset_dir / split / rel).mkdir(parents=True, exist_ok=True)

    # Poblar muestras sintéticas en eval (dejando mal_estado y sin_sello vacíos para probar avisos)
    good_img = np.full((120, 120, 3), (40, 220, 40), dtype=np.uint8)
    tapa_img = np.full((120, 120, 3), (40, 40, 220), dtype=np.uint8)
    liq_img = np.full((120, 120, 3), (220, 40, 40), dtype=np.uint8)

    for i in range(4):
        cv2.imwrite(str(dataset_dir / "train" / "good" / f"g_{i}.jpg"), good_img)
        cv2.imwrite(str(dataset_dir / "eval" / "good" / f"eg_{i}.jpg"), good_img)
        cv2.imwrite(str(dataset_dir / "eval" / "defect" / "sin_tapa" / f"st_{i}.jpg"), tapa_img)
        cv2.imwrite(str(dataset_dir / "eval" / "defect" / "poco_liquido" / f"pl_{i}.jpg"), liq_img)

    audit = collect_dataset_audit(dataset_dir, categories)
    assert audit["train_counts"]["good"] == 4
    assert audit["eval_counts"]["sin_tapa"] == 4
    assert audit["eval_counts"]["sin_sello"] == 0
    assert any("sin_sello" in w for w in audit["warnings"])

    patch_path, clf_path, meta_path = _build_synthetic_onnx_suite(tmp_path / "models")
    detector = OnnxAnomalyDetector(patch_path, clf_path, meta_path, threshold=0.5)

    eval_metrics = evaluate_detector_on_eval(detector, audit["eval_files"])
    assert eval_metrics["good_eval"]["total"] == 4
    assert eval_metrics["good_eval"]["false_positives"] == 0
    assert eval_metrics["by_category"]["sin_tapa"]["recall_exact"] == 1.0
    assert eval_metrics["by_category"]["poco_liquido"]["recall_exact"] == 1.0
    assert eval_metrics["by_category"]["sin_sello"]["missing_eval"] is True
    assert eval_metrics["overall"]["classification_accuracy"] == 1.0

    # Probar cálculo de umbral óptimo con scores sintéticos
    thr, src, norm = compute_optimal_threshold_from_scores(
        [0.1, 0.2, 0.25], [0.8, 0.9, 1.1], train_good_scores=[0.1, 0.15, 0.2]
    )
    assert thr == 0.5
    assert src == "eval_youden_j"
    assert norm["mode"] == "logistic_center"

    # Configurar backend aislado y probar GET /detector/meta (sin archivo y con archivo)
    cfg_file = tmp_path / "config.yaml"
    cfg_file.write_text(
        f"""
app:
  mode: "desktop"
storage:
  database_path: "{(tmp_path / 'meta_test.db').as_posix()}"
  snapshots_dir: "{(tmp_path / 'snaps').as_posix()}"
dataset:
  base_dir: "{dataset_dir.as_posix()}"
detector:
  type: "mock"
  onnx_model_path: "{patch_path.as_posix()}"
  classifier_model_path: "{clf_path.as_posix()}"
  model_meta_path: "{(tmp_path / 'models' / 'not_created_yet.json').as_posix()}"
presence_detector:
  background_path: "{(tmp_path / 'bg.jpg').as_posix()}"
""",
        encoding="utf-8",
    )
    monkeypatch.setenv("TRIA_CONFIG_PATH", str(cfg_file))
    get_settings.cache_clear()
    try:
        with TestClient(app) as client:
            r_empty = client.get("/detector/meta")
            assert r_empty.status_code == 200
            d_empty = r_empty.json()
            assert d_empty["available"] is False
            assert d_empty["dataset_counts"]["eval"]["sin_tapa"] == 4

            # Guardar model_meta.json con eval_metrics en la ruta configurada
            target_meta = tmp_path / "models" / "not_created_yet.json"
            save_model_meta(
                target_meta,
                {
                    "trained_at": "2026-12-14T22:15:00Z",
                    "profile": "default",
                    "device_used": "cpu",
                    "classes": ["good", "sin_tapa", "poco_liquido"],
                    "input_size": [224, 224],
                    "suggested_threshold": 0.5,
                    "calibrated_threshold": None,
                    "train_counts": audit["train_counts"],
                    "eval_counts": audit["eval_counts"],
                    "eval_metrics": eval_metrics,
                },
            )
            r_ok = client.get("/detector/meta")
            assert r_ok.status_code == 200
            d_ok = r_ok.json()
            assert d_ok["available"] is True
            assert d_ok["meta"]["eval_metrics"]["good_eval"]["false_positives"] == 0
            assert d_ok["meta"]["eval_metrics"]["overall"]["classification_accuracy"] == 1.0
    finally:
        get_settings.cache_clear()
