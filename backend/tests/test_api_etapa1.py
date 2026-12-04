from __future__ import annotations

import numpy as np
from fastapi.testclient import TestClient

from backend.main import app, pipeline


def test_etapa1_api_endpoints(tmp_path) -> None:
    pipeline.config.dataset.base_dir = str(tmp_path / "dataset")
    pipeline.dataset.ensure_directories()

    with TestClient(app) as client:
        r = client.get("/health")
        assert r.status_code == 200
        assert r.json() == {"status": "ok"}

        r_status = client.get("/pipeline/status")
        assert r_status.status_code == 200
        data = r_status.json()
        assert "camera" in data
        assert "presence" in data
        assert "dataset" in data

        r_counts = client.get("/dataset/counts")
        assert r_counts.status_code == 200
        assert r_counts.json()["counts"]["total"] == 0

        # Simular frame recibido en memoria para probar captura sin cámara física
        with pipeline._lock:  # noqa: SLF001
            pipeline._latest_raw_frame = np.full((240, 320, 3), 120, dtype=np.uint8)  # noqa: SLF001
            pipeline._latest_result = None  # noqa: SLF001

        r_cap = client.post("/dataset/capture?category=good")
        assert r_cap.status_code == 200
        cap_data = r_cap.json()
        assert cap_data["saved"] is True
        assert cap_data["counts"]["good"] == 1
