from __future__ import annotations

import logging
import os
import secrets
import shutil
import sys
from functools import lru_cache
from pathlib import Path
from typing import Any, Literal

import yaml
from dotenv import load_dotenv
from pydantic import BaseModel, Field

load_dotenv()

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CONFIG_PATH = Path(__file__).resolve().parent / "config.yaml"
logger = logging.getLogger("tria.config")

_EPHEMERAL_FALLBACK_SECRET = secrets.token_urlsafe(32)


class AppConfig(BaseModel):
    mode: Literal["desktop", "web"] = "desktop"
    jwt_expire_minutes_web: int = Field(default=480, ge=5)
    jwt_expire_minutes_desktop: int = Field(default=43200, ge=60)
    default_admin_email: str = "admin@tria.mx"
    default_admin_name: str = "Admin TRIA"
    dev_mode_locked: bool = False
    dev_mode_pin_hash: str | None = None


class SyncConfig(BaseModel):
    enabled: bool = False
    provider: Literal["none", "supabase", "custom"] = "none"


class CameraConfig(BaseModel):
    stream_url: str = "http://192.168.4.1:81/stream"
    health_url: str = ""
    timeout_seconds: float = 5.0
    reconnect_initial_delay_seconds: float = 1.0
    reconnect_max_delay_seconds: float = 10.0
    read_timeout_seconds: float = 8.0
    jpeg_quality: int = Field(default=80, ge=10, le=100)


class RoiConfig(BaseModel):
    x: float = Field(default=0.25, ge=0.0, lt=1.0)
    y: float = Field(default=0.15, ge=0.0, lt=1.0)
    width: float = Field(default=0.50, gt=0.05, le=1.0)
    height: float = Field(default=0.70, gt=0.05, le=1.0)


class PresenceDetectorConfig(BaseModel):
    sensitivity: int = Field(default=25, ge=5, le=120)
    min_area_ratio: float = Field(default=0.12, gt=0.0, le=1.0)
    stability_seconds: float = Field(default=0.45, ge=0.0, le=10.0)
    stability_max_motion_ratio: float = Field(default=0.03, gt=0.0, le=1.0)
    center_tolerance_x: float = Field(default=0.28, gt=0.0, le=0.5)
    center_tolerance_y: float = Field(default=0.28, gt=0.0, le=0.5)
    empty_frames_required: int = Field(default=3, ge=1, le=60)
    blur_kernel_size: int = Field(default=5, ge=1, le=31)
    background_path: str = "data/background_ref.jpg"


class DatasetConfig(BaseModel):
    base_dir: str = "dataset"
    categories: dict[str, str] = Field(
        default_factory=lambda: {
            "good": "good",
            "mal_estado": "defect/mal_estado",
            "sin_tapa": "defect/sin_tapa",
            "sin_sello": "defect/sin_sello",
            "poco_liquido": "defect/poco_liquido",
            "nulo_liquido": "defect/nulo_liquido",
        }
    )
    min_variation_diff: float = Field(default=4.0, ge=0.0)


class DetectorConfig(BaseModel):
    type: Literal["mock", "onnx"] = "mock"
    active_profile: str = "default"
    profiles_dir: str = "models"
    onnx_model_path: str = "models/patchcore.onnx"
    classifier_model_path: str = "models/defect_classifier.onnx"
    model_meta_path: str = "models/model_meta.json"
    threshold: float = Field(default=0.5, ge=0.0)
    decision_strategy: Literal["hybrid", "patchcore_gate"] = "hybrid"
    classifier_override_threshold: float = Field(default=0.85, ge=0.0, le=1.0)
    input_size: tuple[int, int] = (224, 224)
    mock_defect_probability: float = Field(default=0.15, ge=0.0, le=1.0)

    def resolve_profile_paths(self) -> tuple[str, str, str]:
        """Resuelve rutas de modelos según el perfil de producto activo."""
        profile = (self.active_profile or "default").strip()
        if not profile or profile == "default":
            return (
                self.onnx_model_path,
                self.classifier_model_path,
                self.model_meta_path,
            )
        base = Path(self.profiles_dir) / profile
        return (
            str(base / "patchcore.onnx"),
            str(base / "defect_classifier.onnx"),
            str(base / "model_meta.json"),
        )


class StorageConfig(BaseModel):
    database_path: str = "data/tria.db"
    snapshots_dir: str = "data/snapshots"
    image_policy: Literal["defects_only", "defects_and_sample", "all", "none"] = "defects_only"
    good_sample_every_n: int = Field(default=20, ge=1)
    retention_days: int = Field(default=15, ge=1)
    min_free_disk_mb: int = Field(default=1024, ge=50)


class LineDefaultsConfig(BaseModel):
    default_line_id: str = "1"
    name: str = "Línea 1"
    product: str = "Botella PET"


class ServerConfig(BaseModel):
    cors_origins: list[str] = Field(
        default_factory=lambda: [
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:8080",
            "http://127.0.0.1:8080",
            "tauri://localhost",
            "http://tauri.localhost",
        ]
    )


class TriaConfig(BaseModel):
    app: AppConfig = Field(default_factory=AppConfig)
    sync: SyncConfig = Field(default_factory=SyncConfig)
    camera: CameraConfig = Field(default_factory=CameraConfig)
    roi: RoiConfig = Field(default_factory=RoiConfig)
    presence_detector: PresenceDetectorConfig = Field(default_factory=PresenceDetectorConfig)
    dataset: DatasetConfig = Field(default_factory=DatasetConfig)
    detector: DetectorConfig = Field(default_factory=DetectorConfig)
    storage: StorageConfig = Field(default_factory=StorageConfig)
    line: LineDefaultsConfig = Field(default_factory=LineDefaultsConfig)
    server: ServerConfig = Field(default_factory=ServerConfig)

    # Propiedades de compatibilidad con configuración previa
    @property
    def camera_stream_url(self) -> str:
        return self.camera.stream_url

    @property
    def camera_health_url(self) -> str:
        return self.camera.health_url

    @property
    def camera_timeout_seconds(self) -> float:
        return self.camera.timeout_seconds

    @property
    def cors_origins(self) -> list[str]:
        return self.server.cors_origins


def get_auth_secret() -> str:
    """Obtiene el secreto JWT desde .env/variables de entorno; nunca se persiste en config.yaml."""
    env_secret = os.getenv("TRIA_AUTH_SECRET", "").strip()
    if env_secret:
        return env_secret
    logger.warning(
        "TRIA_AUTH_SECRET no configurado en .env; usando secreto efímero en memoria."
    )
    return _EPHEMERAL_FALLBACK_SECRET


def is_frozen() -> bool:
    return bool(getattr(sys, "frozen", False))


def get_bundle_root() -> Path:
    """Raíz de recursos empaquetados (PyInstaller `_MEIPASS` o raíz del repositorio)."""
    meipass = getattr(sys, "_MEIPASS", None)
    if meipass:
        return Path(meipass)
    return PROJECT_ROOT


def get_data_dir() -> Path:
    """Directorio raíz editable para config.yaml, data/, dataset/ y models/."""
    env_dir = os.getenv("TRIA_DATA_DIR", "").strip()
    if env_dir:
        return Path(env_dir).expanduser()
    if is_frozen():
        if os.name == "nt":
            base = os.getenv("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
            return Path(base) / "TRIA"
        return Path.home() / ".local" / "share" / "TRIA"
    return PROJECT_ROOT


def get_config_path() -> Path:
    env_path = os.getenv("TRIA_CONFIG_PATH", "").strip()
    if env_path:
        return Path(env_path)
    if os.getenv("TRIA_DATA_DIR", "").strip() or is_frozen():
        return get_data_dir() / "config.yaml"
    return DEFAULT_CONFIG_PATH


def ensure_runtime_config(config_path: Path | None = None) -> Path:
    """Asegura que exista `config.yaml` en el directorio editable al correr empaquetado."""
    path = config_path or get_config_path()
    if path.is_file():
        return path
    path.parent.mkdir(parents=True, exist_ok=True)
    template = get_bundle_root() / "backend" / "config.yaml"
    if template.is_file() and template.resolve() != path.resolve():
        shutil.copy2(template, path)
    else:
        save_config(TriaConfig(), path)
    return path


def resolve_project_path(raw_path: str | Path) -> Path:
    path = Path(raw_path)
    if path.is_absolute():
        return path
    return get_data_dir() / path


def find_portable_models_dir() -> Path | None:
    """Detecta una carpeta `models/` con `patchcore.onnx` colocada junto al ejecutable."""
    if not is_frozen():
        return None
    candidate = Path(sys.executable).resolve().parent / "models"
    if (candidate / "patchcore.onnx").is_file():
        return candidate
    return None


def resolve_detector_paths(det_cfg: DetectorConfig) -> tuple[Path, Path, Path, Path]:
    """Devuelve `(onnx_path, clf_path, meta_path, models_dir)` considerando fallback portable."""
    onnx_raw, clf_raw, meta_raw = det_cfg.resolve_profile_paths()
    onnx_path = resolve_project_path(onnx_raw)
    clf_path = resolve_project_path(clf_raw)
    meta_path = resolve_project_path(meta_raw)
    models_dir = onnx_path.parent

    profile = (det_cfg.active_profile or "default").strip()
    if (not profile or profile == "default") and not onnx_path.is_file():
        portable = find_portable_models_dir()
        if portable is not None:
            onnx_path = portable / "patchcore.onnx"
            clf_path = portable / "defect_classifier.onnx"
            meta_path = portable / "model_meta.json"
            models_dir = portable

    return onnx_path, clf_path, meta_path, models_dir


def load_config(config_path: Path | None = None) -> TriaConfig:
    path = config_path or get_config_path()
    data: dict[str, Any] = {}
    if path.exists():
        with path.open("r", encoding="utf-8") as fh:
            loaded = yaml.safe_load(fh)
            if isinstance(loaded, dict):
                data = loaded

    cfg = TriaConfig.model_validate(data)

    # Overrides opcionales desde variables de entorno (.env)
    env_stream = os.getenv("CAMERA_STREAM_URL", "").strip()
    if env_stream:
        cfg.camera.stream_url = env_stream
    env_health = os.getenv("CAMERA_HEALTH_URL", "").strip()
    if env_health:
        cfg.camera.health_url = env_health
    env_detector = os.getenv("TRIA_DETECTOR_TYPE", "").strip().lower()
    if env_detector in ("mock", "onnx"):
        cfg.detector.type = env_detector  # type: ignore[assignment]
    env_mode = os.getenv("TRIA_APP_MODE", "").strip().lower()
    if env_mode in ("desktop", "web"):
        cfg.app.mode = env_mode  # type: ignore[assignment]

    return cfg


def save_config(cfg: TriaConfig, config_path: Path | None = None) -> Path:
    path = config_path or get_config_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = cfg.model_dump(mode="json")
    with path.open("w", encoding="utf-8") as fh:
        yaml.safe_dump(payload, fh, allow_unicode=True, sort_keys=False)
    get_settings.cache_clear()
    return path


@lru_cache
def get_settings() -> TriaConfig:
    return load_config()
