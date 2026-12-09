from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.api.ws import ws_manager
from backend.camera.pipeline import VisionPipeline
from backend.config import get_settings, save_config
from backend.db.database import get_db
from backend.db.models import LineModel, UserModel
from backend.db.repository import (
    get_accessible_line_or_404,
    line_to_schema,
    list_accessible_lines,
)
from backend.schemas.schemas import LineCameraUpdate, ProductionLineOut
from backend.security import require_mode_access

router = APIRouter(prefix="/lines", tags=["lines"])


class LineToggleRequest(BaseModel):
    active: bool | None = None


def _normalize_url(url: str | None) -> str | None:
    if not url:
        return None
    cleaned = url.strip().rstrip("/").lower()
    return cleaned or None


def _resolve_camera_urls(body: LineCameraUpdate) -> tuple[str | None, str | None, str | None]:
    if body.cameraMode == "ap":
        ip = "192.168.4.1"
        stream = (body.cameraUrl or "").strip() or "http://192.168.4.1:81/stream"
        health = (body.cameraHealthUrl or "").strip() or "http://192.168.4.1/health"
        return ip, stream, health

    raw_ip = (body.cameraIp or "").strip()
    raw_url = (body.cameraUrl or "").strip()
    if raw_ip and not raw_url:
        host = raw_ip.replace("http://", "").replace("https://", "").rstrip("/")
        stream = f"http://{host}:81/stream"
        health = (body.cameraHealthUrl or "").strip() or f"http://{host}/health"
        return host, stream, health

    if raw_url:
        return raw_ip or None, raw_url, (body.cameraHealthUrl or "").strip() or None

    return None, None, None


def _enforce_shared_camera_exclusivity(db: Session, target_line: LineModel) -> list[str]:
    """Si otra línea activa usa exactamente la misma cámara física, la desactiva."""
    target_norm = _normalize_url(target_line.camera_url)
    if not target_line.is_active or not target_norm:
        return []

    disabled_ids: list[str] = []
    others = (
        db.execute(
            select(LineModel).where(
                LineModel.id != target_line.id,
                LineModel.is_active.is_(True),
            )
        )
        .scalars()
        .all()
    )
    for other in others:
        if _normalize_url(other.camera_url) == target_norm:
            other.is_active = False
            disabled_ids.append(other.id)
    return disabled_ids


def sync_pipeline_with_db(
    db: Session,
    pipeline: VisionPipeline,
    preferred_line_id: str | None = None,
) -> None:
    active_lines = (
        db.execute(
            select(LineModel)
            .where(LineModel.is_active.is_(True))
            .order_by(LineModel.id.asc())
        )
        .scalars()
        .all()
    )

    chosen: LineModel | None = None
    if preferred_line_id:
        for line in active_lines:
            if line.id == preferred_line_id and line.camera_url:
                chosen = line
                break
    if chosen is None:
        for line in active_lines:
            if line.camera_url:
                chosen = line
                break

    if chosen is not None and chosen.camera_url:
        pipeline.set_active_line(chosen.id, chosen.camera_url)
    else:
        pipeline.set_active_line(None, None)


def _get_pipeline(request: Request) -> VisionPipeline | None:
    return getattr(request.app.state, "pipeline", None)


@router.get("", response_model=list[ProductionLineOut])
def get_lines(
    user: UserModel | None = Depends(require_mode_access),
    db: Session = Depends(get_db),
) -> list[ProductionLineOut]:
    cfg = get_settings()
    rows = list_accessible_lines(db, user, cfg.app.mode)
    return [line_to_schema(row) for row in rows]


@router.get("/{line_id}", response_model=ProductionLineOut)
def get_line(
    line_id: str,
    user: UserModel | None = Depends(require_mode_access),
    db: Session = Depends(get_db),
) -> ProductionLineOut:
    line = get_accessible_line_or_404(db, line_id, user)
    return line_to_schema(line)


@router.patch("/{line_id}/toggle", response_model=list[ProductionLineOut])
def toggle_line_camera(
    line_id: str,
    request: Request,
    body: LineToggleRequest | None = None,
    user: UserModel | None = Depends(require_mode_access),
    db: Session = Depends(get_db),
) -> list[ProductionLineOut]:
    cfg = get_settings()
    line = get_accessible_line_or_404(db, line_id, user)
    next_active = (not line.is_active) if (body is None or body.active is None) else body.active

    if next_active and not line.camera_url:
        raise HTTPException(
            status_code=400,
            detail="Configura primero la red o URL de la cámara antes de habilitar esta línea.",
        )

    line.is_active = next_active
    _enforce_shared_camera_exclusivity(db, line)
    db.commit()

    pipeline = _get_pipeline(request)
    if pipeline is not None:
        sync_pipeline_with_db(db, pipeline, preferred_line_id=line.id if next_active else None)

    rows = list_accessible_lines(db, user, cfg.app.mode)
    serialized = [line_to_schema(row) for row in rows]
    ws_manager.broadcast_threadsafe(
        "lines_updated",
        [item.model_dump() for item in serialized],
        line_id=line.id,
    )
    return serialized


@router.put("/{line_id}/camera", response_model=ProductionLineOut)
def update_line_camera(
    line_id: str,
    body: LineCameraUpdate,
    request: Request,
    user: UserModel | None = Depends(require_mode_access),
    db: Session = Depends(get_db),
) -> ProductionLineOut:
    line = get_accessible_line_or_404(db, line_id, user)
    cam_ip, stream_url, health_url = _resolve_camera_urls(body)
    if body.cameraMode == "router" and not stream_url:
        raise HTTPException(
            status_code=400,
            detail="Ingresa la IP o URL de la cámara para el modo Red Local / Router.",
        )

    line.camera_mode = body.cameraMode
    line.camera_ip = cam_ip
    line.camera_url = stream_url
    line.camera_health_url = health_url

    _enforce_shared_camera_exclusivity(db, line)
    db.commit()
    db.refresh(line)

    cfg = get_settings()
    if line.is_active and stream_url:
        cfg.camera.stream_url = stream_url
        cfg.camera.health_url = health_url or ""
        save_config(cfg)

    pipeline = _get_pipeline(request)
    if pipeline is not None:
        sync_pipeline_with_db(db, pipeline, preferred_line_id=line.id if line.is_active else None)

    return line_to_schema(line)
