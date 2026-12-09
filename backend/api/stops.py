from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.api.metrics import _parse_iso_dt
from backend.db.database import get_db
from backend.db.models import BottleModel, LineConfigModel, UserModel
from backend.db.repository import get_accessible_line_or_404, to_iso_utc
from backend.schemas.schemas import StopOut
from backend.security import require_mode_access

router = APIRouter(prefix="/lines", tags=["stops"])


@router.get("/{line_id}/stops", response_model=list[StopOut])
def get_line_stops(
    line_id: str,
    start: str | None = Query(default=None),
    end: str | None = Query(default=None),
    user: UserModel | None = Depends(require_mode_access),
    db: Session = Depends(get_db),
) -> list[StopOut]:
    get_accessible_line_or_404(db, line_id, user)
    cfg = db.get(LineConfigModel, line_id)
    threshold_sec = cfg.stop_threshold_seconds if cfg else 30

    start_dt = _parse_iso_dt(start, "start")
    end_dt = _parse_iso_dt(end, "end")

    stmt = (
        select(BottleModel)
        .where(BottleModel.line_id == line_id)
        .order_by(BottleModel.timestamp.asc())
    )
    if start_dt is not None:
        stmt = stmt.where(BottleModel.timestamp >= start_dt)
    if end_dt is not None:
        stmt = stmt.where(BottleModel.timestamp <= end_dt)

    bottles = db.execute(stmt).scalars().all()
    if len(bottles) < 2:
        return []

    stops: list[StopOut] = []
    for idx in range(1, len(bottles)):
        prev_ts = bottles[idx - 1].timestamp
        curr_ts = bottles[idx].timestamp
        if prev_ts.tzinfo is None:
            prev_ts = prev_ts.replace(tzinfo=timezone.utc)
        if curr_ts.tzinfo is None:
            curr_ts = curr_ts.replace(tzinfo=timezone.utc)
        gap_sec = int(round((curr_ts - prev_ts).total_seconds()))
        if gap_sec >= threshold_sec:
            stops.append(
                StopOut(
                    id=f"stop-{line_id}-{idx}",
                    lineId=line_id,
                    startedAt=to_iso_utc(prev_ts),
                    endedAt=to_iso_utc(curr_ts),
                    durationSeconds=gap_sec,
                    ongoing=False,
                )
            )
    return stops
