from __future__ import annotations

import multiprocessing
import os

import uvicorn

from backend.config import ensure_runtime_config, get_data_dir, get_settings


def main() -> None:
    multiprocessing.freeze_support()
    data_dir = get_data_dir()
    data_dir.mkdir(parents=True, exist_ok=True)
    (data_dir / "models").mkdir(parents=True, exist_ok=True)
    (data_dir / "data").mkdir(parents=True, exist_ok=True)
    ensure_runtime_config()
    get_settings.cache_clear()

    from backend.main import app

    host = os.getenv("TRIA_HOST", "127.0.0.1").strip() or "127.0.0.1"
    port_raw = os.getenv("TRIA_PORT", "8000").strip() or "8000"
    try:
        port = int(port_raw)
    except ValueError:
        port = 8000

    uvicorn.run(app, host=host, port=port, log_level="info")


if __name__ == "__main__":
    main()
