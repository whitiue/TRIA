from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from backend.config import get_settings, load_config
from backend.detector.model import DetectionResult, Detector
from backend.main import app, pipeline


class _ScoreFixedDetector(Detector):
    """Detector determinista en memoria para verificar cambio de umbral en caliente."""

    def __init__(self, threshold: float, fixed_score: float, meta: dict) -> None:
        self.threshold = float(threshold)
        self.fixed_score = float(fixed_score)
        self.meta = meta

    def predict(self, image: np.ndarray) -> DetectionResult:
        is_defect = self.fixed_score >= self.threshold
        return DetectionResult(
            score=self.fixed_score,
            is_defect=is_defect,
            defect_type="Sin tapa" if is_defect else None,
            threshold=self.threshold,
        )


def _write_isolated_config(
    tmp_path: Path,
    *,
    mode: str = "desktop",
    meta_path: Path,
    initial_threshold: float = 0.5,
) -> Path:
    cfg_file = tmp_path / "config.yaml"
    cfg_file.write_text(
        f"""
app:
  mode: "{mode}"
  jwt_expire_minutes_web: 480
  jwt_expire_minutes_desktop: 43200
  default_admin_email: "admin@tria.mx"
  default_admin_name: "Admin TRIA"
storage:
  database_path: "{(tmp_path / 'etapa4.db').as_posix()}"
  snapshots_dir: "{(tmp_path / 'snapshots').as_posix()}"
dataset:
  base_dir: "{(tmp_path / 'dataset').as_posix()}"
detector:
  type: "mock"
  threshold: {initial_threshold}
  model_meta_path: "{meta_path.as_posix()}"
presence_detector:
  background_path: "{(tmp_path / 'bg.jpg').as_posix()}"
""",
        encoding="utf-8",
    )
    return cfg_file


def test_put_detector_threshold_hot_update_persistence_and_reset(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    meta_path = tmp_path / "models" / "model_meta.json"
    meta_path.parent.mkdir(parents=True, exist_ok=True)
    initial_meta = {
        "trained_at": "2026-12-20T12:00:00Z",
        "profile": "default",
        "classes": ["good", "sin_tapa"],
        "input_size": [224, 224],
        "suggested_threshold": 0.42,
        "calibrated_threshold": None,
    }
    meta_path.write_text(json.dumps(initial_meta, indent=2), encoding="utf-8")

    cfg_file = _write_isolated_config(
        tmp_path, mode="desktop", meta_path=meta_path, initial_threshold=0.42
    )
    monkeypatch.setenv("TRIA_CONFIG_PATH", str(cfg_file))
    monkeypatch.setenv("TRIA_DETECTOR_TYPE", "mock")
    monkeypatch.setenv("TRIA_APP_MODE", "desktop")
    get_settings.cache_clear()

    try:
        with TestClient(app) as client:
            # Simular detector con score fijo 0.55 para comprobar cambio en caliente sin reiniciar
            pipeline.detector = _ScoreFixedDetector(
                threshold=0.42, fixed_score=0.55, meta=dict(initial_meta)
            )
            sample = np.full((64, 64, 3), 120, dtype=np.uint8)
            assert pipeline.detector.predict(sample).is_defect is True

            # 1. Guardar umbral calibrado 0.72
            r_upd = client.put("/detector/threshold", json={"threshold": 0.72})
            assert r_upd.status_code == 200
            body = r_upd.json()
            assert body["ok"] is True
            assert body["threshold"] == pytest.approx(0.72)
            assert body["calibrated_threshold"] == pytest.approx(0.72)
            assert body["suggested_threshold"] == pytest.approx(0.42)
            assert body["detector_type"] == "mock"
            assert body["active_profile"] == "default"

            # En caliente: el detector activo ya clasifica 0.55 como buena (< 0.72)
            assert pipeline.detector.threshold == pytest.approx(0.72)
            assert pipeline.config.detector.threshold == pytest.approx(0.72)
            assert pipeline.detector.predict(sample).is_defect is False

            # Persistencia en model_meta.json y config.yaml
            persisted_meta = json.loads(meta_path.read_text(encoding="utf-8"))
            assert persisted_meta["calibrated_threshold"] == pytest.approx(0.72)
            persisted_cfg = load_config(cfg_file)
            assert persisted_cfg.detector.threshold == pytest.approx(0.72)

            # GET /detector/meta refleja el nuevo estado
            r_meta = client.get("/detector/meta")
            assert r_meta.status_code == 200
            meta_res = r_meta.json()
            assert meta_res["threshold"] == pytest.approx(0.72)
            assert meta_res["calibrated_threshold"] == pytest.approx(0.72)
            assert meta_res["suggested_threshold"] == pytest.approx(0.42)

            # 2. Restablecer al sugerido enviando null
            r_reset = client.put("/detector/threshold", json={"threshold": None})
            assert r_reset.status_code == 200
            reset_body = r_reset.json()
            assert reset_body["threshold"] == pytest.approx(0.42)
            assert reset_body["calibrated_threshold"] is None
            assert reset_body["suggested_threshold"] == pytest.approx(0.42)

            assert pipeline.detector.threshold == pytest.approx(0.42)
            assert pipeline.detector.predict(sample).is_defect is True
            persisted_meta_after = json.loads(meta_path.read_text(encoding="utf-8"))
            assert persisted_meta_after["calibrated_threshold"] is None
            assert load_config(cfg_file).detector.threshold == pytest.approx(0.42)
    finally:
        get_settings.cache_clear()


def test_put_detector_threshold_validation_and_without_meta_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    missing_meta = tmp_path / "models" / "does_not_exist.json"
    cfg_file = _write_isolated_config(
        tmp_path, mode="desktop", meta_path=missing_meta, initial_threshold=0.5
    )
    monkeypatch.setenv("TRIA_CONFIG_PATH", str(cfg_file))
    monkeypatch.setenv("TRIA_DETECTOR_TYPE", "mock")
    monkeypatch.setenv("TRIA_APP_MODE", "desktop")
    get_settings.cache_clear()

    try:
        with TestClient(app) as client:
            assert client.put("/detector/threshold", json={"threshold": -0.05}).status_code == 422
            assert client.put("/detector/threshold", json={"threshold": 1.05}).status_code == 422
            assert client.put("/detector/threshold", json={}).status_code == 422

            # Valores frontera válidos (0.0 y 1.0) sin crear model_meta.json inexistente
            r_zero = client.put("/detector/threshold", json={"threshold": 0.0})
            assert r_zero.status_code == 200
            assert r_zero.json()["threshold"] == pytest.approx(0.0)
            assert not missing_meta.exists()

            r_one = client.put("/detector/threshold", json={"threshold": 1.0})
            assert r_one.status_code == 200
            assert r_one.json()["threshold"] == pytest.approx(1.0)

            # Sin model_meta.json, restablecer vuelve a 0.5
            r_reset = client.put("/detector/threshold", json={"threshold": None})
            assert r_reset.status_code == 200
            assert r_reset.json()["threshold"] == pytest.approx(0.5)
            assert r_reset.json()["calibrated_threshold"] is None
            assert r_reset.json()["suggested_threshold"] is None
    finally:
        get_settings.cache_clear()


def test_put_detector_threshold_web_mode_permissions(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    meta_path = tmp_path / "models" / "model_meta.json"
    meta_path.parent.mkdir(parents=True, exist_ok=True)
    meta_path.write_text(
        json.dumps({"suggested_threshold": 0.48, "calibrated_threshold": None}),
        encoding="utf-8",
    )
    cfg_file = _write_isolated_config(
        tmp_path, mode="web", meta_path=meta_path, initial_threshold=0.5
    )
    monkeypatch.setenv("TRIA_CONFIG_PATH", str(cfg_file))
    monkeypatch.setenv("TRIA_DETECTOR_TYPE", "mock")
    monkeypatch.setenv("TRIA_APP_MODE", "web")
    monkeypatch.setenv("TRIA_AUTH_SECRET", "test-secret-key-etapa-4-min-32-chars")
    monkeypatch.setenv("TRIA_ADMIN_PASSWORD", "admin1234")
    get_settings.cache_clear()

    try:
        with TestClient(app) as client:
            # Sin token -> 401
            assert client.put("/detector/threshold", json={"threshold": 0.6}).status_code == 401

            # Login admin
            admin_login = client.post(
                "/auth/login",
                json={"email": "admin@tria.mx", "password": "admin1234"},
            )
            assert admin_login.status_code == 200
            admin_headers = {
                "Authorization": f"Bearer {admin_login.json()['access_token']}"
            }

            # Crear operador -> 403 al intentar calibrar
            reg = client.post(
                "/auth/register",
                headers=admin_headers,
                json={
                    "email": "operador@tria.mx",
                    "name": "Operador",
                    "password": "op123456",
                    "role": "operator",
                },
            )
            assert reg.status_code == 201
            op_headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

            r_op = client.put(
                "/detector/threshold",
                headers=op_headers,
                json={"threshold": 0.65},
            )
            assert r_op.status_code == 403

            # Admin sí puede actualizar umbral
            r_adm = client.put(
                "/detector/threshold",
                headers=admin_headers,
                json={"threshold": 0.61},
            )
            assert r_adm.status_code == 200
            assert r_adm.json()["threshold"] == pytest.approx(0.61)
    finally:
        get_settings.cache_clear()
