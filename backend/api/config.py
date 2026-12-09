from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from backend.config import get_settings
from backend.db.database import DEFAULT_ENABLED_METRICS, get_db
from backend.db.models import LineConfigModel, UserModel
from backend.db.repository import config_to_schema, get_accessible_line_or_404
from backend.db.storage import cleanup_old_snapshots, get_disk_space_status
from backend.schemas.schemas import LineConfigPayload, StorageStatusOut
from backend.security import require_mode_access

router = APIRouter(tags=["config"])


@router.get("/lines/{line_id}/config", response_model=LineConfigPayload | None)
def get_line_config(
    line_id: str,
    user: UserModel | None = Depends(require_mode_access),
    db: Session = Depends(get_db),
) -> LineConfigPayload | None:
    get_accessible_line_or_404(db, line_id, user)
    row = db.get(LineConfigModel, line_id)
    if row is None:
        return None
    return config_to_schema(row)


@router.put("/lines/{line_id}/config", response_model=LineConfigPayload)
def save_line_config(
    line_id: str,
    body: LineConfigPayload,
    user: UserModel | None = Depends(require_mode_access),
    db: Session = Depends(get_db),
) -> LineConfigPayload:
    if body.lineId != line_id:
        raise HTTPException(status_code=400, detail="El lineId del cuerpo no coincide con la ruta.")
    get_accessible_line_or_404(db, line_id, user)

    row = db.get(LineConfigModel, line_id)
    shifts_json = json.dumps([s.model_dump() for s in body.shifts])
    metrics_json = json.dumps(body.enabledMetrics.model_dump())

    if row is None:
        row = LineConfigModel(
            line_id=line_id,
            nominal_speed_per_min=body.nominalSpeedPerMin,
            cost_per_bottle=body.costPerBottle,
            currency=body.currency,
            stop_threshold_seconds=body.stopThresholdSeconds,
            shifts_json=shifts_json,
            enabled_metrics_json=metrics_json or json.dumps(DEFAULT_ENABLED_METRICS),
        )
        db.add(row)
    else:
        row.nominal_speed_per_min = body.nominalSpeedPerMin
        row.cost_per_bottle = body.costPerBottle
        row.currency = body.currency
        row.stop_threshold_seconds = body.stopThresholdSeconds
        row.shifts_json = shifts_json
        row.enabled_metrics_json = metrics_json

    db.commit()
    db.refresh(row)
    return config_to_schema(row)


@router.get("/storage/status", response_model=StorageStatusOut)
def storage_status(
    _user: UserModel | None = Depends(require_mode_access),
) -> StorageStatusOut:
    cfg = get_settings()
    disk = get_disk_space_status(
        cfg.storage.snapshots_dir, cfg.storage.min_free_disk_mb
    )
    return StorageStatusOut(
        freeMb=float(disk["free_mb"]),
        totalMb=float(disk["total_mb"]),
        minFreeDiskMb=int(disk["min_free_disk_mb"]),
        lowDiskSpace=bool(disk["low_disk_space"]),
        retentionDays=cfg.storage.retention_days,
        imagePolicy=cfg.storage.image_policy,
    )


@router.post("/storage/cleanup")
def storage_cleanup(
    _user: UserModel | None = Depends(require_mode_access),
) -> dict[str, int]:
    cfg = get_settings()
    return cleanup_old_snapshots(cfg.storage.snapshots_dir, cfg.storage.retention_days)
