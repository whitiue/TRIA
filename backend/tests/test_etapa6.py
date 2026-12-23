from __future__ import annotations

import io
import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.config import get_data_dir, get_settings, load_config
from backend.main import app, pipeline


def _write_cfg(
    tmp_path: Path,
    *,
    mode: str = "desktop",
    detector_type: str = "mock",
    data_dir: Path | None = None,
) -> Path:
    base = data_dir or tmp_path
    cfg_file = tmp_path / "config.yaml"
    cfg_file.write_text(
        f"""
app:
  mode: "{mode}"
  jwt_expire_minutes_web: 480
  jwt_expire_minutes_desktop: 43200
  default_admin_email: "admin@tria.mx"
  default_admin_name: "Admin TRIA"
  dev_mode_locked: false
  dev_mode_pin_hash: null
storage:
  database_path: "{(base / 'data' / 'etapa6.db').as_posix()}"
  snapshots_dir: "{(base / 'data' / 'snapshots').as_posix()}"
dataset:
  base_dir: "{(base / 'dataset').as_posix()}"
detector:
  type: "{detector_type}"
  active_profile: "default"
  profiles_dir: "models"
  onnx_model_path: "models/patchcore.onnx"
  classifier_model_path: "models/defect_classifier.onnx"
  model_meta_path: "models/model_meta.json"
  threshold: 0.5
presence_detector:
  background_path: "{(base / 'data' / 'bg.jpg').as_posix()}"
""",
        encoding="utf-8",
    )
    return cfg_file


def test_dev_mode_lock_and_optional_pin_blocks_dev_endpoints(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    data_dir = tmp_path / "tria_local"
    cfg_file = _write_cfg(tmp_path, mode="desktop", detector_type="mock", data_dir=data_dir)
    monkeypatch.setenv("TRIA_DATA_DIR", str(data_dir))
    monkeypatch.setenv("TRIA_CONFIG_PATH", str(cfg_file))
    monkeypatch.setenv("TRIA_DETECTOR_TYPE", "mock")
    monkeypatch.setenv("TRIA_APP_MODE", "desktop")
    get_settings.cache_clear()

    try:
        with TestClient(app) as client:
            # Inicialmente habilitado y sin PIN
            st = client.get("/dev-mode/status")
            assert st.status_code == 200
            assert st.json() == {"locked": False, "has_pin": False}
            assert client.get("/detector/meta").status_code == 200

            # Configurar PIN y bloquear Modo Dev (no expone el PIN en texto plano ni hash)
            lock_res = client.put(
                "/dev-mode/lock",
                json={"locked": True, "new_pin": "1234"},
            )
            assert lock_res.status_code == 200
            assert lock_res.json() == {"locked": True, "has_pin": True}

            persisted = load_config(cfg_file)
            assert persisted.app.dev_mode_locked is True
            assert persisted.app.dev_mode_pin_hash is not None
            assert persisted.app.dev_mode_pin_hash != "1234"

            # Con Modo Dev bloqueado, endpoints dev responden 403 incluso en desktop
            assert client.get("/detector/meta").status_code == 403
            assert client.put("/detector/threshold", json={"threshold": 0.6}).status_code == 403
            assert client.get("/dataset/counts").status_code == 403

            # Storage read-only sigue accesible para Configuración
            assert client.get("/detector/storage").status_code == 200

            # Desbloquear sin PIN o con PIN incorrecto -> 403
            assert client.put("/dev-mode/lock", json={"locked": False}).status_code == 403
            assert (
                client.put("/dev-mode/lock", json={"locked": False, "pin": "9999"}).status_code
                == 403
            )

            # Desbloquear con PIN correcto -> 200 y acceso restaurado
            unlock_res = client.put(
                "/dev-mode/lock", json={"locked": False, "pin": "1234"}
            )
            assert unlock_res.status_code == 200
            assert unlock_res.json() == {"locked": False, "has_pin": True}
            assert client.get("/detector/meta").status_code == 200

            # Quitar PIN requiere PIN actual válido
            assert client.put("/dev-mode/lock", json={"locked": False, "clear_pin": True}).status_code == 403
            clr = client.put(
                "/dev-mode/lock",
                json={"locked": False, "pin": "1234", "clear_pin": True},
            )
            assert clr.status_code == 200
            assert clr.json() == {"locked": False, "has_pin": False}
    finally:
        get_settings.cache_clear()


def test_safe_startup_without_models_and_import_folder_reload(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    data_dir = tmp_path / "app_data"
    cfg_file = _write_cfg(tmp_path, mode="desktop", detector_type="onnx", data_dir=data_dir)
    monkeypatch.setenv("TRIA_DATA_DIR", str(data_dir))
    monkeypatch.setenv("TRIA_CONFIG_PATH", str(cfg_file))
    monkeypatch.setenv("TRIA_DETECTOR_TYPE", "onnx")
    monkeypatch.setenv("TRIA_APP_MODE", "desktop")
    get_settings.cache_clear()

    try:
        assert get_data_dir() == data_dir
        with TestClient(app) as client:
            # Debe arrancar sin caerse aunque falte models/patchcore.onnx
            assert client.get("/health").status_code == 200

            storage = client.get("/detector/storage").json()
            assert storage["detector_type"] == "onnx"
            assert storage["active_detector_type"] == "mock"
            assert storage["fallback_active"] is True
            assert storage["onnx_model_exists"] is False
            assert storage["warning"] is not None
            assert Path(storage["models_dir"]) == data_dir / "models"

            # En modo seguro no genera falsas alarmas
            assert pipeline.detector.defect_probability == 0.0  # type: ignore[attr-defined]

            # Subir carpeta sin archivos válidos -> 400
            bad = client.post(
                "/detector/import-folder",
                files=[("files", ("notes.txt", io.BytesIO(b"hola"), "text/plain"))],
            )
            assert bad.status_code == 400

            # Subir model_meta.json inválido -> 400
            bad_json = client.post(
                "/detector/import-folder",
                files=[
                    ("files", ("model_meta.json", io.BytesIO(b"{invalido"), "application/json"))
                ],
            )
            assert bad_json.status_code == 400

            # Importar archivos desde ruta tipo webkitdirectory (con subcarpeta)
            meta_bytes = json.dumps(
                {"suggested_threshold": 0.44, "calibrated_threshold": None}
            ).encode("utf-8")
            imp = client.post(
                "/detector/import-folder",
                files=[
                    (
                        "files",
                        ("models/model_meta.json", io.BytesIO(meta_bytes), "application/json"),
                    ),
                ],
            )
            assert imp.status_code == 200
            imp_data = imp.json()
            assert imp_data["ok"] is True
            assert imp_data["imported_files"] == ["model_meta.json"]
            assert imp_data["meta_exists"] is True
            assert (data_dir / "models" / "model_meta.json").is_file()

            # Reload sigue funcionando cleanly
            rel = client.post("/detector/reload")
            assert rel.status_code == 200
            assert rel.json()["ok"] is True
    finally:
        get_settings.cache_clear()
