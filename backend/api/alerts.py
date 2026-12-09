from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.api.ws import ws_manager
from backend.config import get_settings
from backend.db.database import get_db
from backend.db.models import AlertModel, LineModel, UserModel
from backend.db.repository import (
    alert_to_schema,
    get_accessible_line_or_404,
    list_accessible_lines,
    record_detected_bottle,
)
from backend.detector.model import MOCK_DEFECT_LABELS, DetectionResult
from backend.schemas.schemas import AlertOut
from backend.security import assert_line_access, require_mode_access

router = APIRouter(prefix="/alerts", tags=["alerts"])

_SIM_COUNTER = 0


@router.get("", response_model=list[AlertOut])
def get_alerts(
    line_id: str | None = Query(default=None),
    user: UserModel | None = Depends(require_mode_access),
    db: Session = Depends(get_db),
) -> list[AlertOut]:
    cfg = get_settings()
    stmt = select(AlertModel).order_by(AlertModel.detected_at.desc())

    if line_id:
        get_accessible_line_or_404(db, line_id, user)
        stmt = stmt.where(AlertModel.line_id == line_id)
    elif cfg.app.mode == "web" and user is not None and user.role != "admin":
        allowed_ids = [line.id for line in list_accessible_lines(db, user, cfg.app.mode)]
        if not allowed_ids:
            return []
        stmt = stmt.where(AlertModel.line_id.in_(allowed_ids))

    rows = db.execute(stmt).scalars().all()
    return [alert_to_schema(row) for row in rows]


@router.patch("/{alert_id}/attend", response_model=AlertOut)
def mark_alert_attended(
    alert_id: str,
    user: UserModel | None = Depends(require_mode_access),
    db: Session = Depends(get_db),
) -> AlertOut:
    alert = db.get(AlertModel, alert_id)
    if alert is None:
        raise HTTPException(status_code=404, detail=f"Alerta no encontrada: {alert_id}")

    line = db.get(LineModel, alert.line_id)
    if line is not None:
        assert_line_access(line, user)

    if alert.status != "atendida":
        alert.status = "atendida"
        alert.attended_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(alert)

    out = alert_to_schema(alert)
    ws_manager.broadcast_threadsafe(
        "alert_attended", out.model_dump(), line_id=alert.line_id
    )
    return out


@router.post("/simulate", response_model=AlertOut)
def simulate_alert(
    line_id: str = Query(default="1"),
    user: UserModel | None = Depends(require_mode_access),
    db: Session = Depends(get_db),
) -> AlertOut:
    global _SIM_COUNTER  # noqa: PLW0603
    get_accessible_line_or_404(db, line_id, user)
    cfg = get_settings()

    defect_label = MOCK_DEFECT_LABELS[_SIM_COUNTER % len(MOCK_DEFECT_LABELS)]
    _SIM_COUNTER += 1

    detection = DetectionResult(
        score=0.91,
        is_defect=True,
        defect_type=defect_label,
        threshold=cfg.detector.threshold,
    )
    bottle_out, alert_out = record_detected_bottle(
        db,
        line_id=line_id,
        detection=detection,
        roi_image=None,
        config=cfg,
    )
    assert alert_out is not None
    ws_manager.broadcast_threadsafe(
        "bottle_detected", bottle_out.model_dump(), line_id=line_id
    )
    ws_manager.broadcast_threadsafe(
        "alert_created", alert_out.model_dump(), line_id=line_id
    )
    return alert_out
