from __future__ import annotations

import multiprocessing
import os
import secrets
import sys

import uvicorn

from backend.config import ensure_runtime_config, get_data_dir, get_settings


def _secret_from_file(path, size: int) -> str:
    if not path.is_file() or not path.read_text(encoding="utf-8").strip():
        path.write_text(secrets.token_urlsafe(size), encoding="utf-8")
    return path.read_text(encoding="utf-8").strip()


def main() -> None:
    # Con --noconsole no hay stdout/stderr y el logging de uvicorn truena.
    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w", encoding="utf-8")
    if sys.stderr is None:
        sys.stderr = open(os.devnull, "w", encoding="utf-8")
    multiprocessing.freeze_support()
    data_dir = get_data_dir()
    data_dir.mkdir(parents=True, exist_ok=True)
    (data_dir / "models").mkdir(parents=True, exist_ok=True)
    (data_dir / "data").mkdir(parents=True, exist_ok=True)
    ensure_runtime_config()
    get_settings.cache_clear()

    if not os.getenv("TRIA_AUTH_SECRET", "").strip():
        os.environ["TRIA_AUTH_SECRET"] = _secret_from_file(data_dir / "auth_secret.txt", 48)
    if not os.getenv("TRIA_ADMIN_PASSWORD", "").strip():
        db_exists = (data_dir / "data" / "tria.db").is_file()
        password_file = data_dir / "admin_password.txt"
        if password_file.is_file() or not db_exists:
            os.environ["TRIA_ADMIN_PASSWORD"] = _secret_from_file(password_file, 12)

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
