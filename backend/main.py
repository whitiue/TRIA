from __future__ import annotations

import asyncio
import json
import logging
import os
import shutil
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Iterator

import cv2
import numpy as np
from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.api import (
    alerts_router,
    auth_router,
    config_router,
    lines_router,
    metrics_router,
    stops_router,
    ws_router,
)
from backend.api.lines import sync_pipeline_with_db
from backend.api.ws import ws_manager
from backend.camera.dataset import DatasetCategory, DatasetSplit
from backend.camera.discovery import (
    discover_tria_cameras,
    provision_camera_wifi,
    reset_camera_wifi,
    scan_camera_wifi,
)
from backend.camera.pipeline import VisionPipeline
from backend.camera.presence import PresenceResult
from backend.camera.stream import check_camera_health
from backend.config import (
    PresenceDetectorConfig,
    RoiConfig,
    ensure_runtime_config,
    get_data_dir,
    get_settings,
    is_frozen,
    resolve_detector_paths,
    resolve_project_path,
    save_config,
)
from backend.db.database import db_manager, get_db
from backend.db.models import LineModel, UserModel
from backend.db.repository import get_accessible_line_or_404, record_detected_bottle
from backend.db.storage import cleanup_old_snapshots
from backend.detector.model import DetectionResult
from backend.schemas.schemas import (
    DetectorImportOut,
    DetectorReloadOut,
    DetectorStorageOut,
    DetectorThresholdOut,
    DetectorThresholdUpdate,
    DevModeLockUpdate,
    DevModeStatusOut,
)
from backend.security import (
    hash_dev_pin,
    require_dev_access,
    require_mode_access,
    verify_dev_pin,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("tria.api")

MJPEG_BOUNDARY = b"123456789000000000000987654321"
MJPEG_CONTENT_TYPE = "multipart/x-mixed-replace;boundary=123456789000000000000987654321"

settings = get_settings()
pipeline = VisionPipeline(settings)

_counter_lock = threading.Lock()
_good_bottle_counter = 0
_pipeline_started_at = time.monotonic()


def _on_bottle_detected(
    line_id: str,
    presence_result: PresenceResult,
    _raw_frame: np.ndarray,
    detection: DetectionResult,
) -> None:
    global _good_bottle_counter  # noqa: PLW0603
    with _counter_lock:
        if not detection.is_defect:
            _good_bottle_counter += 1
        good_idx = _good_bottle_counter

    elapsed_seconds = int(max(0.0, time.monotonic() - _pipeline_started_at))
    try:
        with db_manager.session() as db:
            bottle_out, alert_out = record_detected_bottle(
                db,
                line_id=line_id,
                detection=detection,
                roi_image=presence_result.roi_crop,
                config=pipeline.config,
                good_sequence_index=good_idx,
                operation_seconds=elapsed_seconds,
            )
    except Exception as exc:  # noqa: BLE001
        logger.error("Error persistiendo botella detectada en SQLite: %s", exc)
        return

    ws_manager.broadcast_threadsafe(
        "bottle_detected", bottle_out.model_dump(), line_id=line_id
    )
    if alert_out is not None:
        ws_manager.broadcast_threadsafe(
            "alert_created", alert_out.model_dump(), line_id=line_id
        )


pipeline.register_detection_callback(_on_bottle_detected)


def _render_status_placeholder(status_text: str, detail: str = "") -> bytes:
    """Genera un frame JPEG ligero cuando aún no hay señal de la cámara."""
    canvas = np.zeros((360, 640, 3), dtype=np.uint8)
    canvas[:] = (22, 14, 9)
    cv2.putText(
        canvas,
        f"TRIA CAM: {status_text.upper()}",
        (36, 165),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.9,
        (56, 189, 248),
        2,
        cv2.LINE_AA,
    )
    if detail:
        cv2.putText(
            canvas,
            detail[:58],
            (36, 210),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.52,
            (180, 195, 215),
            1,
            cv2.LINE_AA,
        )
    ok, buf = cv2.imencode(".jpg", canvas, [int(cv2.IMWRITE_JPEG_QUALITY), 75])
    return buf.tobytes() if ok else b""


@asynccontextmanager
async def lifespan(fastapi_app: FastAPI):
    if is_frozen() or os.getenv("TRIA_DATA_DIR", "").strip():
        ensure_runtime_config()
    current_settings = get_settings()
    pipeline.config = current_settings
    pipeline.reload_detector()
    db_manager.init_db(current_settings)
    cleanup_old_snapshots(
        current_settings.storage.snapshots_dir,
        current_settings.storage.retention_days,
    )
    ws_manager.set_loop(asyncio.get_running_loop())
    with db_manager.session() as db:
        sync_pipeline_with_db(db, pipeline)

    fastapi_app.state.pipeline = pipeline
    pipeline.start()
    try:
        yield
    finally:
        pipeline.stop()


app = FastAPI(
    title="TRIA Local Vision Service",
    version="0.3.0",
    description="Servicio local-first de visión artificial, SQLite, auth y tiempo real.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(lines_router)
app.include_router(config_router)
app.include_router(alerts_router)
app.include_router(metrics_router)
app.include_router(stops_router)
app.include_router(ws_router)


class CameraUrlUpdate(BaseModel):
    stream_url: str = Field(min_length=1)


class PresenceUpdateRequest(BaseModel):
    roi: RoiConfig | None = None
    sensitivity: int | None = Field(default=None, ge=5, le=120)
    min_area_ratio: float | None = Field(default=None, gt=0.0, le=1.0)
    stability_seconds: float | None = Field(default=None, ge=0.0, le=10.0)
    stability_max_motion_ratio: float | None = Field(default=None, gt=0.0, le=1.0)


class AutoCaptureRequest(BaseModel):
    enabled: bool
    category: DatasetCategory = "good"
    split: DatasetSplit = "train"


class CameraWifiConnectRequest(BaseModel):
    ssid: str = Field(min_length=1)
    password: str = ""
    host: str = "192.168.4.1"


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/camera/status")
def camera_status(
    probe_device: bool = Query(default=False),
    _user: UserModel | None = Depends(require_mode_access),
) -> dict:
    status = pipeline.reader.get_status()
    if probe_device:
        status["device_health"] = check_camera_health(
            stream_url=pipeline.reader.stream_url,
            explicit_health_url=pipeline.config.camera.health_url,
            timeout=pipeline.config.camera.timeout_seconds,
        )
    return status


@app.put("/camera/url")
def update_camera_url(
    body: CameraUrlUpdate,
    _user: UserModel | None = Depends(require_mode_access),
    db: Session = Depends(get_db),
) -> dict:
    new_url = body.stream_url.strip()
    pipeline.config.camera.stream_url = new_url
    save_config(pipeline.config)
    pipeline.reader.update_stream_url(new_url)

    default_line = db.get(LineModel, pipeline.config.line.default_line_id)
    if default_line is not None:
        default_line.camera_url = new_url
        default_line.camera_mode = "ap" if "192.168.4.1" in new_url else "router"
        db.commit()

    return {"ok": True, "stream_url": new_url}


@app.post("/camera/background")
def capture_background(
    _user: UserModel | None = Depends(require_dev_access),
) -> dict:
    try:
        return pipeline.capture_background()
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/camera/discover")
def discover_cameras(
    _user: UserModel | None = Depends(require_mode_access),
) -> dict:
    return {"cameras": discover_tria_cameras()}


@app.get("/camera/wifi/scan")
def camera_wifi_scan(
    host: str = Query(default="192.168.4.1"),
    _user: UserModel | None = Depends(require_mode_access),
) -> dict:
    try:
        return {"networks": scan_camera_wifi(host=host)}
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status_code=503,
            detail=f"No se pudo comunicar con la cámara ({host}) para escanear redes Wi-Fi: {exc}",
        ) from exc


@app.post("/camera/wifi/connect")
def camera_wifi_connect(
    body: CameraWifiConnectRequest,
    _user: UserModel | None = Depends(require_mode_access),
) -> dict:
    try:
        return provision_camera_wifi(
            ssid=body.ssid.strip(),
            password=body.password,
            host=body.host,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status_code=503,
            detail=f"No se pudo enviar las credenciales a la cámara ({body.host}): {exc}",
        ) from exc


@app.post("/camera/wifi/reset")
def camera_wifi_reset(
    host: str = Query(default="192.168.4.1"),
    _user: UserModel | None = Depends(require_mode_access),
) -> dict:
    try:
        return reset_camera_wifi(host=host)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status_code=503,
            detail=f"No se pudo reiniciar el Wi-Fi de la cámara ({host}): {exc}",
        ) from exc


@app.get("/pipeline/status")
def pipeline_status(
    _user: UserModel | None = Depends(require_mode_access),
) -> dict:
    return pipeline.get_status()


@app.get("/presence/config")
def get_presence_config(
    _user: UserModel | None = Depends(require_mode_access),
) -> dict:
    return {
        "roi": pipeline.config.roi.model_dump(),
        "presence_detector": pipeline.config.presence_detector.model_dump(),
    }


@app.put("/presence/config")
def update_presence_config(
    body: PresenceUpdateRequest,
    _user: UserModel | None = Depends(require_dev_access),
) -> dict:
    if body.roi is not None:
        pipeline.config.roi = body.roi
    p_cfg: PresenceDetectorConfig = pipeline.config.presence_detector
    if body.sensitivity is not None:
        p_cfg.sensitivity = body.sensitivity
    if body.min_area_ratio is not None:
        p_cfg.min_area_ratio = body.min_area_ratio
    if body.stability_seconds is not None:
        p_cfg.stability_seconds = body.stability_seconds
    if body.stability_max_motion_ratio is not None:
        p_cfg.stability_max_motion_ratio = body.stability_max_motion_ratio

    save_config(pipeline.config)
    pipeline.presence.update_config(roi=pipeline.config.roi, config=p_cfg)
    return {
        "ok": True,
        "roi": pipeline.config.roi.model_dump(),
        "presence_detector": pipeline.config.presence_detector.model_dump(),
    }


@app.get("/dataset/counts")
def dataset_counts(
    split: DatasetSplit = Query(default="train"),
    _user: UserModel | None = Depends(require_dev_access),
) -> dict:
    return pipeline.get_dataset_state(split=split)


@app.post("/dataset/capture")
def dataset_capture(
    category: DatasetCategory = Query(...),
    split: DatasetSplit = Query(default="train"),
    allow_duplicate: bool = Query(default=False),
    _user: UserModel | None = Depends(require_dev_access),
) -> dict:
    try:
        return pipeline.capture_dataset_sample(
            category=category, allow_duplicate=allow_duplicate, split=split
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/dataset/auto-capture")
def dataset_auto_capture(
    body: AutoCaptureRequest,
    _user: UserModel | None = Depends(require_dev_access),
) -> dict:
    return pipeline.set_auto_capture(
        enabled=body.enabled, category=body.category, split=body.split
    )


@app.post("/dataset/reset")
def dataset_reset(
    split: DatasetSplit = Query(default="train"),
    _user: UserModel | None = Depends(require_dev_access),
) -> dict:
    return pipeline.dataset.reset_dataset(split=split)


ALLOWED_MODEL_FILES = frozenset(
    {"patchcore.onnx", "defect_classifier.onnx", "model_meta.json"}
)


def _assert_admin_in_web_mode(user: UserModel | None) -> None:
    if pipeline.config.app.mode == "web":
        if user is None or user.role != "admin":
            raise HTTPException(
                status_code=403,
                detail="Solo el rol admin puede realizar esta acción en modo web.",
            )


def _resolve_detector_artifacts(
    det_cfg,
) -> tuple[Path, Path, Path, Path, str, dict | None]:
    _onnx_raw, _clf_raw, meta_raw = det_cfg.resolve_profile_paths()
    onnx_path, clf_path, meta_path, models_dir = resolve_detector_paths(det_cfg)

    meta_payload: dict | None = None
    if meta_path.is_file():
        try:
            with meta_path.open("r", encoding="utf-8") as fh:
                loaded = json.load(fh)
            if isinstance(loaded, dict):
                meta_payload = loaded
        except Exception as exc:  # noqa: BLE001
            logger.warning("Error leyendo %s: %s", meta_path, exc)
    return onnx_path, clf_path, meta_path, models_dir, str(meta_raw), meta_payload


def _build_detector_storage_status() -> DetectorStorageOut:
    det_cfg = pipeline.config.detector
    onnx_path, clf_path, meta_path, models_dir, _meta_raw, _meta_payload = (
        _resolve_detector_artifacts(det_cfg)
    )
    active_threshold = getattr(pipeline.detector, "threshold", det_cfg.threshold)
    active_type = (
        "onnx"
        if getattr(pipeline, "active_detector_type", det_cfg.type) == "onnx"
        else "mock"
    )
    return DetectorStorageOut(
        data_dir=str(get_data_dir()),
        models_dir=str(models_dir),
        active_profile=det_cfg.active_profile,
        detector_type=det_cfg.type,
        active_detector_type=active_type,
        fallback_active=bool(getattr(pipeline, "detector_fallback_active", False)),
        warning=getattr(pipeline, "detector_warning", None),
        onnx_model_exists=onnx_path.is_file(),
        classifier_model_exists=clf_path.is_file(),
        meta_exists=meta_path.is_file(),
        threshold=float(active_threshold),
    )


@app.get("/dev-mode/status", response_model=DevModeStatusOut)
def get_dev_mode_status(
    _user: UserModel | None = Depends(require_mode_access),
) -> DevModeStatusOut:
    app_cfg = get_settings().app
    return DevModeStatusOut(
        locked=bool(app_cfg.dev_mode_locked),
        has_pin=bool(app_cfg.dev_mode_pin_hash),
    )


@app.put("/dev-mode/lock", response_model=DevModeStatusOut)
def update_dev_mode_lock(
    body: DevModeLockUpdate,
    user: UserModel | None = Depends(require_mode_access),
) -> DevModeStatusOut:
    _assert_admin_in_web_mode(user)
    app_cfg = pipeline.config.app
    has_pin = bool(app_cfg.dev_mode_pin_hash)
    changing_pin = body.new_pin is not None or body.clear_pin
    unlocking = bool(app_cfg.dev_mode_locked) and not body.locked

    if has_pin and (unlocking or changing_pin):
        if not body.pin or not verify_dev_pin(body.pin, app_cfg.dev_mode_pin_hash or ""):
            raise HTTPException(
                status_code=403,
                detail="PIN de Modo Dev incorrecto.",
            )

    if body.clear_pin:
        app_cfg.dev_mode_pin_hash = None
    elif body.new_pin is not None:
        cleaned_pin = body.new_pin.strip()
        if len(cleaned_pin) < 4 or len(cleaned_pin) > 16:
            raise HTTPException(
                status_code=422,
                detail="El PIN debe tener entre 4 y 16 caracteres.",
            )
        app_cfg.dev_mode_pin_hash = hash_dev_pin(cleaned_pin)

    app_cfg.dev_mode_locked = bool(body.locked)
    save_config(pipeline.config)
    return DevModeStatusOut(
        locked=bool(app_cfg.dev_mode_locked),
        has_pin=bool(app_cfg.dev_mode_pin_hash),
    )


@app.get("/detector/storage", response_model=DetectorStorageOut)
def get_detector_storage(
    _user: UserModel | None = Depends(require_mode_access),
) -> DetectorStorageOut:
    return _build_detector_storage_status()


@app.post("/detector/reload", response_model=DetectorReloadOut)
def reload_detector_endpoint(
    user: UserModel | None = Depends(require_mode_access),
) -> DetectorReloadOut:
    _assert_admin_in_web_mode(user)
    pipeline.reload_detector()
    status = _build_detector_storage_status()
    return DetectorReloadOut(ok=True, **status.model_dump())


@app.post("/detector/import-folder", response_model=DetectorImportOut)
def import_detector_folder(
    files: list[UploadFile] = File(...),
    profile: str = Form(default=""),
    user: UserModel | None = Depends(require_mode_access),
) -> DetectorImportOut:
    _assert_admin_in_web_mode(user)
    det_cfg = pipeline.config.detector
    target_profile = (profile or det_cfg.active_profile or "default").strip()
    if (
        not target_profile
        or Path(target_profile).name != target_profile
        or ".." in target_profile
        or "/" in target_profile
        or "\\" in target_profile
    ):
        raise HTTPException(status_code=400, detail="Nombre de perfil inválido.")

    if target_profile == "default":
        target_dir = resolve_project_path(det_cfg.onnx_model_path).parent
    else:
        target_dir = resolve_project_path(det_cfg.profiles_dir) / target_profile

    selected: list[tuple[str, UploadFile]] = []
    for upload in files:
        raw_name = (upload.filename or "").replace("\\", "/")
        base_name = Path(raw_name).name.lower()
        if base_name in ALLOWED_MODEL_FILES:
            selected.append((base_name, upload))

    if not selected:
        raise HTTPException(
            status_code=400,
            detail=(
                "No se encontraron archivos válidos de modelo "
                "(patchcore.onnx, defect_classifier.onnx o model_meta.json)."
            ),
        )

    target_dir.mkdir(parents=True, exist_ok=True)
    imported: list[str] = []
    for filename, upload in selected:
        dest = target_dir / filename
        tmp_dest = target_dir / f".{filename}.tmp"
        try:
            upload.file.seek(0)
            with tmp_dest.open("wb") as out_fh:
                shutil.copyfileobj(upload.file, out_fh, length=1024 * 1024)
            if filename == "model_meta.json":
                try:
                    with tmp_dest.open("r", encoding="utf-8") as check_fh:
                        parsed = json.load(check_fh)
                    if not isinstance(parsed, dict):
                        raise ValueError("El archivo JSON debe ser un objeto.")
                except Exception as exc:
                    tmp_dest.unlink(missing_ok=True)
                    raise HTTPException(
                        status_code=400,
                        detail=f"model_meta.json inválido: {exc}",
                    ) from exc
            os.replace(tmp_dest, dest)
            imported.append(filename)
        finally:
            tmp_dest.unlink(missing_ok=True)

    det_cfg.active_profile = target_profile
    if "patchcore.onnx" in imported or (target_dir / "patchcore.onnx").is_file():
        det_cfg.type = "onnx"
    save_config(pipeline.config)
    pipeline.reload_detector()

    status = _build_detector_storage_status()
    return DetectorImportOut(
        ok=True,
        imported_files=imported,
        profile=target_profile,
        **status.model_dump(),
    )


@app.get("/detector/meta")
def get_detector_meta(
    _user: UserModel | None = Depends(require_dev_access),
) -> dict:
    det_cfg = pipeline.config.detector
    onnx_path, clf_path, _meta_path, models_dir, meta_raw, meta_payload = (
        _resolve_detector_artifacts(det_cfg)
    )

    active_threshold = getattr(pipeline.detector, "threshold", det_cfg.threshold)
    suggested_raw = (
        meta_payload.get("suggested_threshold") if meta_payload is not None else None
    )
    calibrated_raw = (
        meta_payload.get("calibrated_threshold") if meta_payload is not None else None
    )
    return {
        "available": meta_payload is not None,
        "detector_type": det_cfg.type,
        "active_detector_type": getattr(pipeline, "active_detector_type", det_cfg.type),
        "fallback_active": bool(getattr(pipeline, "detector_fallback_active", False)),
        "warning": getattr(pipeline, "detector_warning", None),
        "data_dir": str(get_data_dir()),
        "models_dir": str(models_dir),
        "active_profile": det_cfg.active_profile,
        "threshold": float(active_threshold),
        "suggested_threshold": (
            float(suggested_raw) if suggested_raw is not None else None
        ),
        "calibrated_threshold": (
            float(calibrated_raw) if calibrated_raw is not None else None
        ),
        "decision_strategy": det_cfg.decision_strategy,
        "onnx_model_exists": onnx_path.is_file(),
        "classifier_model_exists": clf_path.is_file(),
        "meta_path": meta_raw,
        "dataset_counts": pipeline.dataset.get_all_counts(),
        "meta": meta_payload,
    }


@app.put("/detector/threshold", response_model=DetectorThresholdOut)
def update_detector_threshold(
    body: DetectorThresholdUpdate,
    _user: UserModel | None = Depends(require_dev_access),
) -> DetectorThresholdOut:
    det_cfg = pipeline.config.detector
    _onnx_path, _clf_path, meta_path, _models_dir, _meta_raw, meta_payload = (
        _resolve_detector_artifacts(det_cfg)
    )

    suggested_raw = (
        meta_payload.get("suggested_threshold") if meta_payload is not None else None
    )
    suggested_threshold = (
        round(float(suggested_raw), 4) if suggested_raw is not None else None
    )

    if body.threshold is None:
        calibrated_threshold: float | None = None
        target_threshold = (
            suggested_threshold if suggested_threshold is not None else 0.5
        )
    else:
        target_threshold = round(float(body.threshold), 4)
        calibrated_threshold = target_threshold

    active_threshold = pipeline.update_detector_threshold(
        target_threshold,
        calibrated_threshold=calibrated_threshold,
        sync_calibrated=True,
    )
    save_config(pipeline.config)

    if meta_payload is not None:
        meta_payload["calibrated_threshold"] = calibrated_threshold
        with meta_path.open("w", encoding="utf-8") as fh:
            json.dump(meta_payload, fh, ensure_ascii=False, indent=2)

    return DetectorThresholdOut(
        ok=True,
        threshold=active_threshold,
        calibrated_threshold=calibrated_threshold,
        suggested_threshold=suggested_threshold,
        detector_type=det_cfg.type,
        active_profile=det_cfg.active_profile,
    )


@app.get("/snapshots/{filename}")
def get_snapshot(
    filename: str,
    _user: UserModel | None = Depends(require_mode_access),
) -> FileResponse:
    if Path(filename).name != filename or ".." in filename:
        raise HTTPException(status_code=400, detail="Nombre de snapshot inválido.")
    snapshots_root = resolve_project_path(pipeline.config.storage.snapshots_dir).resolve()
    target = (snapshots_root / filename).resolve()
    if target.parent != snapshots_root or not target.is_file():
        raise HTTPException(status_code=404, detail="Snapshot no encontrado.")
    return FileResponse(target, media_type="image/jpeg")


@app.get("/lines/{line_id}/stream-url")
def get_line_stream_url(
    line_id: str,
    user: UserModel | None = Depends(require_mode_access),
    db: Session = Depends(get_db),
) -> dict[str, str | None]:
    line = get_accessible_line_or_404(db, line_id, user)
    if not line.is_active or not line.camera_url:
        return {"lineId": line_id, "streamUrl": None}
    return {"lineId": line_id, "streamUrl": f"/lines/{line_id}/stream"}


@app.get("/lines/{line_id}/stream")
def proxy_line_stream(
    line_id: str,
    user: UserModel | None = Depends(require_mode_access),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    line = get_accessible_line_or_404(db, line_id, user)
    if not line.is_active or not line.camera_url:
        raise HTTPException(
            status_code=409,
            detail=f"La cámara de la línea {line_id} está deshabilitada o sin URL.",
        )

    def _mjpeg_generator() -> Iterator[bytes]:
        last_sent_frame_id = -1
        while True:
            cam_status = pipeline.reader.get_status()
            frame_id = cam_status["frame_id"]
            jpeg = pipeline.get_latest_jpeg()

            if jpeg is None or cam_status["status"] != "conectado":
                placeholder = _render_status_placeholder(
                    cam_status["status"],
                    cam_status.get("stream_url", ""),
                )
                if placeholder:
                    yield (
                        b"--" + MJPEG_BOUNDARY + b"\r\n"
                        b"Content-Type: image/jpeg\r\n"
                        + f"Content-Length: {len(placeholder)}\r\n\r\n".encode("ascii")
                        + placeholder
                        + b"\r\n"
                    )
                time.sleep(0.5)
                continue

            if frame_id == last_sent_frame_id:
                time.sleep(0.02)
                continue

            last_sent_frame_id = frame_id
            yield (
                b"--" + MJPEG_BOUNDARY + b"\r\n"
                b"Content-Type: image/jpeg\r\n"
                + f"Content-Length: {len(jpeg)}\r\n\r\n".encode("ascii")
                + jpeg
                + b"\r\n"
            )

    return StreamingResponse(
        _mjpeg_generator(),
        media_type=MJPEG_CONTENT_TYPE,
        headers={"Cache-Control": "no-store, no-cache, must-revalidate"},
    )
