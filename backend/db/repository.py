from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone

import numpy as np
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.config import TriaConfig
from backend.db.database import DEFAULT_ENABLED_METRICS
from backend.db.models import (
    AlertModel,
    BottleModel,
    LineConfigModel,
    LineModel,
    UserModel,
)
from backend.db.storage import save_bottle_snapshot
from backend.detector.model import DetectionResult
from backend.schemas.schemas import (
    AlertOut,
    BottleOut,
    EnabledMetricsSchema,
    LineConfigPayload,
    ProductionLineOut,
    ShiftSchema,
    UserOut,
)
from backend.security import assert_line_access


def to_iso_utc(dt: datetime) -> str:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def format_operation_clock(seconds: int) -> str:
    safe = max(0, int(seconds))
    hrs = safe // 3600
    mins = (safe % 3600) // 60
    secs = safe % 60
    return f"{hrs:02d}:{mins:02d}:{secs:02d}"


def user_to_schema(user: UserModel) -> UserOut:
    role = user.role if user.role in ("admin", "supervisor", "operator") else "operator"
    return UserOut(
        id=user.id,
        email=user.email,
        name=user.name,
        role=role,  # type: ignore[arg-type]
    )


def line_to_schema(line: LineModel) -> ProductionLineOut:
    mode = "router" if line.camera_mode == "router" else "ap"
    return ProductionLineOut(
        id=line.id,
        name=line.name,
        product=line.product,
        status="activa" if line.is_active else "inactiva",
        isActive=line.is_active,
        cameraMode=mode,  # type: ignore[arg-type]
        cameraIp=line.camera_ip,
        cameraUrl=line.camera_url,
        cameraHealthUrl=line.camera_health_url,
        ownerId=line.owner_id,
    )


def bottle_to_schema(bottle: BottleModel) -> BottleOut:
    status = "defectuosa" if bottle.status == "defectuosa" else "correcta"
    return BottleOut(
        id=bottle.id,
        lineId=bottle.line_id,
        timestamp=to_iso_utc(bottle.timestamp),
        status=status,  # type: ignore[arg-type]
        defectType=bottle.defect_type,
        score=round(float(bottle.score), 4),
    )


def alert_to_schema(alert: AlertModel) -> AlertOut:
    detected = alert.detected_at
    if detected.tzinfo is None:
        detected = detected.replace(tzinfo=timezone.utc)
    snapshot_url = f"/snapshots/{alert.snapshot_path}" if alert.snapshot_path else None
    status = "atendida" if alert.status == "atendida" else "nueva"
    return AlertOut(
        id=alert.id,
        lineId=alert.line_id,
        type=alert.type,
        bottleId=alert.bottle_id,
        detectedAt=to_iso_utc(alert.detected_at),
        alertedAt=to_iso_utc(alert.alerted_at),
        attendedAt=to_iso_utc(alert.attended_at) if alert.attended_at else None,
        operationTime=alert.operation_time,
        timestamp=detected.astimezone().strftime("%H:%M:%S"),
        status=status,  # type: ignore[arg-type]
        snapshotUrl=snapshot_url,
    )


def config_to_schema(cfg: LineConfigModel) -> LineConfigPayload:
    try:
        raw_shifts = json.loads(cfg.shifts_json)
        shifts = [ShiftSchema.model_validate(item) for item in raw_shifts]
    except Exception:  # noqa: BLE001
        shifts = []

    try:
        raw_metrics = {**DEFAULT_ENABLED_METRICS, **json.loads(cfg.enabled_metrics_json)}
        enabled_metrics = EnabledMetricsSchema.model_validate(raw_metrics)
    except Exception:  # noqa: BLE001
        enabled_metrics = EnabledMetricsSchema()

    return LineConfigPayload(
        lineId=cfg.line_id,
        nominalSpeedPerMin=cfg.nominal_speed_per_min,
        costPerBottle=cfg.cost_per_bottle,
        currency="MXN",
        shifts=shifts,
        stopThresholdSeconds=cfg.stop_threshold_seconds,
        enabledMetrics=enabled_metrics,
    )


def get_accessible_line_or_404(
    db: Session, line_id: str, user: UserModel | None
) -> LineModel:
    line = db.get(LineModel, line_id)
    if line is None:
        raise HTTPException(status_code=404, detail=f"Línea {line_id} no encontrada.")
    assert_line_access(line, user)
    return line


def list_accessible_lines(db: Session, user: UserModel | None, mode: str) -> list[LineModel]:
    stmt = select(LineModel).order_by(LineModel.id.asc())
    if mode == "web" and user is not None and user.role != "admin":
        stmt = stmt.where(LineModel.owner_id == user.id)
    return list(db.execute(stmt).scalars().all())


def record_detected_bottle(
    db: Session,
    *,
    line_id: str,
    detection: DetectionResult,
    roi_image: np.ndarray | None,
    config: TriaConfig,
    good_sequence_index: int = 1,
    operation_seconds: int = 0,
    detected_at: datetime | None = None,
) -> tuple[BottleOut, AlertOut | None]:
    """Persiste una botella y, si es defecto, crea la alerta asociada en SQLite."""
    now = detected_at or datetime.now(timezone.utc)
    bottle_id = f"bot-{uuid.uuid4().hex[:12]}"
    snapshot_rel = save_bottle_snapshot(
        image=roi_image,
        bottle_id=bottle_id,
        is_defect=detection.is_defect,
        storage_cfg=config.storage,
        good_sequence_index=good_sequence_index,
        jpeg_quality=config.camera.jpeg_quality,
    )

    bottle = BottleModel(
        id=bottle_id,
        line_id=line_id,
        timestamp=now,
        status="defectuosa" if detection.is_defect else "correcta",
        defect_type=detection.defect_type if detection.is_defect else None,
        score=float(detection.score),
        snapshot_path=snapshot_rel,
        synced=0,
    )
    db.add(bottle)
    db.flush()

    alert_out: AlertOut | None = None
    if detection.is_defect:
        alert_id = f"alt-{uuid.uuid4().hex[:12]}"
        alert = AlertModel(
            id=alert_id,
            line_id=line_id,
            bottle_id=bottle_id,
            type=detection.defect_type or "Defecto detectado",
            detected_at=now,
            alerted_at=datetime.now(timezone.utc),
            attended_at=None,
            operation_time=format_operation_clock(operation_seconds),
            status="nueva",
            snapshot_path=snapshot_rel,
            synced=0,
        )
        db.add(alert)
        db.commit()
        db.refresh(bottle)
        db.refresh(alert)
        alert_out = alert_to_schema(alert)
    else:
        db.commit()
        db.refresh(bottle)

    return bottle_to_schema(bottle), alert_out
