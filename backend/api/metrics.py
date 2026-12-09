from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.db.database import get_db
from backend.db.models import BottleModel, UserModel
from backend.db.repository import bottle_to_schema, get_accessible_line_or_404
from backend.schemas.schemas import BottleOut
from backend.security import require_mode_access

router = APIRouter(prefix="/lines", tags=["metrics"])


def _parse_iso_dt(raw: str | None, param_name: str) -> datetime | None:
    if not raw:
        return None
    try:
        normalized = raw.strip().replace("Z", "+00:00")
        dt = datetime.fromisoformat(normalized)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except ValueError as exc:
        raise HTTPException(
            status_code=400, detail=f"Formato ISO inválido en parámetro '{param_name}'."
        ) from exc


@router.get("/{line_id}/bottles", response_model=list[BottleOut])
def get_line_bottles(
    line_id: str,
    start: str | None = Query(default=None),
    end: str | None = Query(default=None),
    user: UserModel | None = Depends(require_mode_access),
    db: Session = Depends(get_db),
) -> list[BottleOut]:
    get_accessible_line_or_404(db, line_id, user)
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

    rows = db.execute(stmt).scalars().all()
    return [bottle_to_schema(row) for row in rows]
