from __future__ import annotations

import json
import logging
import os
import secrets
from collections.abc import Iterator
from pathlib import Path

import bcrypt
from sqlalchemy import Engine, create_engine, event, select
from sqlalchemy.orm import Session, sessionmaker

from backend.config import TriaConfig, get_settings, resolve_project_path
from backend.db.models import (
    Base,
    LineConfigModel,
    LineModel,
    UserModel,
)

logger = logging.getLogger("tria.db")

DEFAULT_ENABLED_METRICS = {
    "oee": True,
    "quality": True,
    "waste": True,
    "capacity": True,
    "stops": True,
    "times": True,
}

DEFAULT_LINE_1_SHIFTS = [
    {
        "id": "shift-matutino",
        "name": "Turno matutino",
        "startTime": "07:00",
        "endTime": "15:00",
        "days": [1, 2, 3, 4, 5],
    }
]


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except ValueError:
        return False


def _infer_camera_fields(stream_url: str | None) -> tuple[str, str | None, str | None]:
    if not stream_url:
        return "ap", None, None
    if "192.168.4.1" in stream_url:
        return "ap", "192.168.4.1", "http://192.168.4.1/health"
    return "router", None, None


class DatabaseManager:
    """Administra el motor SQLite, sesiones y semilla inicial de TRIA."""

    def __init__(self, db_path: str | Path | None = None) -> None:
        self.engine: Engine | None = None
        self.SessionLocal: sessionmaker[Session] | None = None
        self.db_path: Path | None = None
        if db_path is not None:
            self.configure(db_path)

    def configure(self, db_path: str | Path) -> None:
        if self.engine is not None:
            self.engine.dispose()

        raw_str = str(db_path)
        is_memory = raw_str == ":memory:"
        if is_memory:
            url = "sqlite:///:memory:"
            self.db_path = None
        else:
            resolved = resolve_project_path(db_path)
            resolved.parent.mkdir(parents=True, exist_ok=True)
            self.db_path = resolved
            url = f"sqlite:///{resolved.as_posix()}"

        self.engine = create_engine(
            url,
            connect_args={"check_same_thread": False},
            future=True,
        )

        @event.listens_for(self.engine, "connect")
        def _set_sqlite_pragmas(dbapi_connection, _connection_record) -> None:
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            if not is_memory:
                cursor.execute("PRAGMA journal_mode=WAL")
            cursor.close()

        self.SessionLocal = sessionmaker(
            bind=self.engine,
            autoflush=False,
            autocommit=False,
            expire_on_commit=False,
        )

    def ensure_configured(self, config: TriaConfig | None = None) -> None:
        if self.engine is None or self.SessionLocal is None:
            cfg = config or get_settings()
            self.configure(cfg.storage.database_path)

    def create_tables(self, config: TriaConfig | None = None) -> None:
        self.ensure_configured(config)
        assert self.engine is not None
        Base.metadata.create_all(bind=self.engine)

    def init_db(self, config: TriaConfig | None = None) -> None:
        cfg = config or get_settings()
        raw_path = str(cfg.storage.database_path)
        target_path = None if raw_path == ":memory:" else resolve_project_path(raw_path)
        if self.engine is None or (target_path is not None and self.db_path != target_path):
            self.configure(cfg.storage.database_path)
        self.create_tables(cfg)
        self.seed_defaults(cfg)

    def session(self) -> Session:
        self.ensure_configured()
        assert self.SessionLocal is not None
        return self.SessionLocal()

    def seed_defaults(self, config: TriaConfig) -> None:
        with self.session() as db:
            admin = db.execute(select(UserModel).limit(1)).scalar_one_or_none()
            if admin is None:
                admin_email = (
                    os.getenv("TRIA_ADMIN_EMAIL", "").strip()
                    or config.app.default_admin_email
                ).lower()
                admin_name = (
                    os.getenv("TRIA_ADMIN_NAME", "").strip()
                    or config.app.default_admin_name
                )
                admin_password = os.getenv("TRIA_ADMIN_PASSWORD", "").strip()
                if not admin_password:
                    admin_password = secrets.token_urlsafe(16)
                    logger.warning(
                        "TRIA_ADMIN_PASSWORD no configurado en .env; se generó contraseña temporal en memoria para %s.",
                        admin_email,
                    )
                admin = UserModel(
                    id="usr-admin",
                    email=admin_email,
                    name=admin_name,
                    password_hash=hash_password(admin_password),
                    role="admin",
                )
                db.add(admin)
                db.flush()

            existing_lines = {
                row.id: row
                for row in db.execute(select(LineModel)).scalars().all()
            }

            cam_mode, cam_ip, cam_health = _infer_camera_fields(config.camera.stream_url)
            seed_lines = [
                {
                    "id": config.line.default_line_id or "1",
                    "name": "Empresa de botellas de plástico",
                    "product": "Botellas de plástico",
                    "camera_mode": cam_mode,
                    "camera_ip": cam_ip,
                    "camera_url": config.camera.stream_url,
                    "camera_health_url": config.camera.health_url or cam_health,
                    "is_active": True,
                },
                {
                    "id": "2",
                    "name": "Empresa de creación de ruedas",
                    "product": "Llantas",
                    "camera_mode": "ap",
                    "camera_ip": None,
                    "camera_url": None,
                    "camera_health_url": None,
                    "is_active": False,
                },
                {
                    "id": "3",
                    "name": "Empresa de creación de refrescos",
                    "product": "Refrescos",
                    "camera_mode": "ap",
                    "camera_ip": None,
                    "camera_url": None,
                    "camera_health_url": None,
                    "is_active": False,
                },
            ]

            for item in seed_lines:
                if item["id"] not in existing_lines:
                    db.add(
                        LineModel(
                            id=item["id"],
                            name=item["name"],
                            product=item["product"],
                            camera_mode=item["camera_mode"],
                            camera_ip=item["camera_ip"],
                            camera_url=item["camera_url"],
                            camera_health_url=item["camera_health_url"],
                            is_active=item["is_active"],
                            owner_id=admin.id,
                        )
                    )

            db.flush()

            line_1_id = config.line.default_line_id or "1"
            existing_cfg_ids = set(
                db.execute(select(LineConfigModel.line_id)).scalars().all()
            )
            for item in seed_lines:
                lid = item["id"]
                if lid not in existing_cfg_ids:
                    shifts = DEFAULT_LINE_1_SHIFTS if lid == line_1_id else []
                    db.add(
                        LineConfigModel(
                            line_id=lid,
                            nominal_speed_per_min=120.0,
                            cost_per_bottle=4.5,
                            currency="MXN",
                            stop_threshold_seconds=30,
                            shifts_json=json.dumps(shifts),
                            enabled_metrics_json=json.dumps(DEFAULT_ENABLED_METRICS),
                        )
                    )

            db.commit()


db_manager = DatabaseManager()


def get_db() -> Iterator[Session]:
    db_manager.ensure_configured()
    with db_manager.session() as db:
        yield db
