from __future__ import annotations

import os
import time
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from backend.camera.presence import PresenceResult
from backend.config import TriaConfig, get_settings
from backend.db.database import db_manager
from backend.db.models import AlertModel, BottleModel, LineModel
from backend.db.repository import record_detected_bottle
from backend.db.storage import (
    cleanup_old_snapshots,
    get_disk_space_status,
    save_bottle_snapshot,
)
from backend.detector.model import DetectionResult, MockDetector, create_detector
from backend.main import app, pipeline


def _setup_isolated_env(tmp_path: Path, mode: str = "desktop") -> TriaConfig:
    cfg = TriaConfig()
    cfg.app.mode = mode  # type: ignore[assignment]
    cfg.storage.database_path = str(tmp_path / "tria_test.db")
    cfg.storage.snapshots_dir = str(tmp_path / "snapshots")
    cfg.dataset.base_dir = str(tmp_path / "dataset")
    cfg.presence_detector.background_path = str(tmp_path / "bg.jpg")
    cfg.detector.type = "mock"
    cfg.detector.mock_defect_probability = 1.0

    pipeline.config = cfg
    pipeline.detector = create_detector(cfg.detector)
    pipeline.dataset.ensure_directories()
    db_manager.configure(cfg.storage.database_path)
    db_manager.init_db(cfg)
    return cfg


def test_mock_detector_and_factory() -> None:
    cfg = TriaConfig().detector
    cfg.type = "mock"
    cfg.mock_defect_probability = 1.0
    det = create_detector(cfg)
    assert isinstance(det, MockDetector)

    img = np.full((80, 80, 3), 128, dtype=np.uint8)
    res = det.predict(img)
    assert isinstance(res, DetectionResult)
    assert res.is_defect is True
    assert res.score >= cfg.threshold
    assert res.defect_type is not None

    clean_det = MockDetector(threshold=0.5, defect_probability=0.0, seed=42)
    clean_res = clean_det.predict(img)
    assert clean_res.is_defect is False
    assert clean_res.defect_type is None
    assert 0.0 <= clean_res.score < 0.5

    with pytest.raises(ValueError):
        clean_det.predict(np.array([], dtype=np.uint8))


def test_sqlite_bottles_alerts_synced_and_storage_policies(tmp_path: Path) -> None:
    cfg = _setup_isolated_env(tmp_path, mode="desktop")
    roi_img = np.full((64, 64, 3), 180, dtype=np.uint8)

    # Política defects_only: no guarda buena, sí guarda defecto
    cfg.storage.image_policy = "defects_only"
    with db_manager.session() as db:
        b_ok, a_ok = record_detected_bottle(
            db,
            line_id="1",
            detection=DetectionResult(score=0.12, is_defect=False, defect_type=None, threshold=0.5),
            roi_image=roi_img,
            config=cfg,
        )
        assert b_ok.status == "correcta"
        assert a_ok is None

        b_def, a_def = record_detected_bottle(
            db,
            line_id="1",
            detection=DetectionResult(
                score=0.92, is_defect=True, defect_type="Botella sin tapa", threshold=0.5
            ),
            roi_image=roi_img,
            config=cfg,
        )
        assert b_def.status == "defectuosa"
        assert a_def is not None
        assert a_def.snapshotUrl is not None

        db_bottle = db.get(BottleModel, b_def.id)
        db_alert = db.get(AlertModel, a_def.id)
        assert db_bottle is not None and db_bottle.synced == 0
        assert db_alert is not None and db_alert.synced == 0

    snapshots_dir = Path(cfg.storage.snapshots_dir)
    saved_files = list(snapshots_dir.glob("*.jpg"))
    assert len(saved_files) == 1

    # Política defects_and_sample
    cfg.storage.image_policy = "defects_and_sample"
    cfg.storage.good_sample_every_n = 2
    assert save_bottle_snapshot(roi_img, "g1", False, cfg.storage, good_sequence_index=1) is None
    assert save_bottle_snapshot(roi_img, "g2", False, cfg.storage, good_sequence_index=2) is not None

    # Limpieza por días de retención
    old_file = snapshots_dir / "old_bottle.jpg"
    old_file.write_bytes(b"old-jpeg")
    old_ts = time.time() - (20 * 86400)
    os.utime(old_file, (old_ts, old_ts))

    cleanup = cleanup_old_snapshots(snapshots_dir, retention_days=15)
    assert cleanup["deleted"] >= 1
    assert not old_file.exists()

    # Alerta de espacio en disco
    disk_ok = get_disk_space_status(snapshots_dir, min_free_disk_mb=1)
    assert disk_ok["low_disk_space"] is False
    disk_low = get_disk_space_status(snapshots_dir, min_free_disk_mb=999_999_999)
    assert disk_low["low_disk_space"] is True


def test_pipeline_triggered_bottle_persists_to_sqlite(tmp_path: Path) -> None:
    _setup_isolated_env(tmp_path, mode="desktop")
    pipeline.set_active_line("1", "http://192.168.4.1:81/stream")

    roi_crop = np.full((100, 100, 3), 200, dtype=np.uint8)
    raw_frame = np.full((240, 320, 3), 120, dtype=np.uint8)
    presence = PresenceResult(
        state="TRIGGERED",
        has_bottle=True,
        is_centered=True,
        is_stable=True,
        triggered=True,
        foreground_ratio=0.35,
        motion_ratio=0.005,
        roi_box=(80, 40, 180, 140),
        centroid=(130, 90),
        roi_crop=roi_crop,
        timestamp=time.time(),
    )

    det = pipeline.process_triggered_bottle(presence, raw_frame)
    assert det is not None and det.is_defect is True
    assert pipeline.get_status()["last_label"] is not None

    with db_manager.session() as db:
        bottles = db.query(BottleModel).all()
        alerts = db.query(AlertModel).all()
        assert len(bottles) == 1
        assert len(alerts) == 1


def test_auth_lines_exclusivity_alerts_and_ws_desktop_and_web(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cfg_file = tmp_path / "config.yaml"
    cfg_file.write_text(
        f"""
app:
  mode: "web"
  jwt_expire_minutes_web: 60
  jwt_expire_minutes_desktop: 1440
  default_admin_email: "admin@tria.mx"
  default_admin_name: "Admin TRIA"
storage:
  database_path: "{(tmp_path / 'web_test.db').as_posix()}"
  snapshots_dir: "{(tmp_path / 'snapshots').as_posix()}"
  image_policy: "defects_only"
  retention_days: 15
  min_free_disk_mb: 100
detector:
  type: "mock"
  mock_defect_probability: 1.0
dataset:
  base_dir: "{(tmp_path / 'dataset').as_posix()}"
presence_detector:
  background_path: "{(tmp_path / 'bg.jpg').as_posix()}"
""",
        encoding="utf-8",
    )
    monkeypatch.setenv("TRIA_CONFIG_PATH", str(cfg_file))
    monkeypatch.setenv("TRIA_APP_MODE", "web")
    monkeypatch.setenv("TRIA_AUTH_SECRET", "test-secret-key-etapa-2-min-32-chars")
    monkeypatch.setenv("TRIA_ADMIN_PASSWORD", "admin1234")
    get_settings.cache_clear()

    try:
        with TestClient(app) as client:
            # Sin token en modo web debe rechazar rutas protegidas
            assert client.get("/lines").status_code == 401
            assert client.get("/lines/1/stream-url").status_code == 401
            assert client.get("/lines/1/stream").status_code == 401

            # WebSocket sin token en modo web falla
            with pytest.raises(Exception):
                with client.websocket_connect("/ws?line_id=1"):
                    pass

            # Login inválido
            bad_login = client.post(
                "/auth/login",
                json={"email": "admin@tria.mx", "password": "wrong"},
            )
            assert bad_login.status_code == 401

            # Login admin válido
            ok_login = client.post(
                "/auth/login",
                json={"email": "admin@tria.mx", "password": "admin1234"},
            )
            assert ok_login.status_code == 200
            admin_token = ok_login.json()["access_token"]
            admin_headers = {"Authorization": f"Bearer {admin_token}"}

            assert client.get("/auth/me", headers=admin_headers).json()["role"] == "admin"

            # Líneas iniciales: 1 activa, 2 y 3 deshabilitadas
            lines = client.get("/lines", headers=admin_headers).json()
            assert len(lines) == 3
            assert lines[0]["id"] == "1" and lines[0]["isActive"] is True
            assert lines[1]["id"] == "2" and lines[1]["isActive"] is False
            assert lines[2]["id"] == "3" and lines[2]["isActive"] is False

            # Exclusividad de cámara física compartida
            cam_upd = client.put(
                "/lines/3/camera",
                headers=admin_headers,
                json={"cameraMode": "ap"},
            )
            assert cam_upd.status_code == 200
            toggled = client.patch("/lines/3/toggle", headers=admin_headers).json()
            by_id = {item["id"]: item for item in toggled}
            assert by_id["3"]["isActive"] is True
            assert by_id["1"]["isActive"] is False

            # Regresar línea 1 activa
            client.patch("/lines/1/toggle", headers=admin_headers)

            # Crear supervisor sin líneas asignadas -> solo ve sus líneas y no accede a Dev
            reg = client.post(
                "/auth/register",
                headers=admin_headers,
                json={
                    "email": "pablo@tria.mx",
                    "name": "Pablo",
                    "password": "pass1234",
                    "role": "supervisor",
                },
            )
            assert reg.status_code == 201
            pablo_token = reg.json()["access_token"]
            pablo_headers = {"Authorization": f"Bearer {pablo_token}"}

            assert client.get("/lines", headers=pablo_headers).json() == []
            assert client.get("/lines/1", headers=pablo_headers).status_code == 403
            assert client.get("/dataset/counts", headers=pablo_headers).status_code == 403
            assert client.post("/camera/background", headers=pablo_headers).status_code == 403

            # WebSocket con token admin + simular alerta + atender alerta
            with client.websocket_connect(f"/ws?line_id=1&token={admin_token}") as ws:
                hello = ws.receive_json()
                assert hello["type"] == "connected"

                sim = client.post("/alerts/simulate?line_id=1", headers=admin_headers)
                assert sim.status_code == 200
                alert_data = sim.json()
                assert alert_data["status"] == "nueva"

                msg1 = ws.receive_json()
                msg2 = ws.receive_json()
                event_types = {msg1["type"], msg2["type"]}
                assert "bottle_detected" in event_types
                assert "alert_created" in event_types

                attend = client.patch(
                    f"/alerts/{alert_data['id']}/attend", headers=admin_headers
                )
                assert attend.status_code == 200
                assert attend.json()["status"] == "atendida"
                assert attend.json()["attendedAt"] is not None

            # Consultar botellas y almacenamiento
            bottles = client.get("/lines/1/bottles", headers=admin_headers).json()
            assert len(bottles) >= 1
            storage = client.get("/storage/status", headers=admin_headers).json()
            assert "freeMb" in storage
    finally:
        get_settings.cache_clear()
        with db_manager.session() as db:
            db.query(LineModel).count()


def test_camera_wifi_discovery_and_provisioning_endpoints(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _setup_isolated_env(tmp_path, mode="desktop")

    monkeypatch.setattr(
        "backend.main.discover_tria_cameras",
        lambda: [
            {
                "ip": "192.168.1.77",
                "host": "tria-cam.local",
                "mode": "STA",
                "ssid": "CasaWiFi",
                "mdns": "tria-cam.local",
                "streamUrl": "http://192.168.1.77:81/stream",
                "healthUrl": "http://192.168.1.77/health",
                "ok": True,
            }
        ],
    )
    monkeypatch.setattr(
        "backend.main.scan_camera_wifi",
        lambda host="192.168.4.1": [
            {"ssid": "CasaWiFi", "rssi": -48, "secure": True},
        ],
    )
    monkeypatch.setattr(
        "backend.main.provision_camera_wifi",
        lambda ssid, password, host="192.168.4.1": {
            "ok": True,
            "mode": "STA",
            "ip": "192.168.1.77",
            "mdns": "tria-cam.local",
            "ssid": ssid,
            "stream_url": "http://192.168.1.77:81/stream",
        },
    )

    with TestClient(app) as client:
        r_disc = client.get("/camera/discover")
        assert r_disc.status_code == 200
        assert r_disc.json()["cameras"][0]["ip"] == "192.168.1.77"

        r_scan = client.get("/camera/wifi/scan?host=192.168.4.1")
        assert r_scan.status_code == 200
        assert r_scan.json()["networks"][0]["ssid"] == "CasaWiFi"

        r_conn = client.post(
            "/camera/wifi/connect",
            json={"ssid": "CasaWiFi", "password": "secret", "host": "192.168.4.1"},
        )
        assert r_conn.status_code == 200
        assert r_conn.json()["ip"] == "192.168.1.77"
