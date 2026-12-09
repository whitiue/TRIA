from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class UserModel(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(32), default="operator", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )


class LineModel(Base):
    __tablename__ = "lines"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    product: Mapped[str] = mapped_column(String(160), nullable=False)
    camera_mode: Mapped[str] = mapped_column(String(16), default="ap", nullable=False)
    camera_ip: Mapped[str | None] = mapped_column(String(128), nullable=True)
    camera_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    camera_health_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    owner_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class LineConfigModel(Base):
    __tablename__ = "line_configs"

    line_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("lines.id", ondelete="CASCADE"), primary_key=True
    )
    nominal_speed_per_min: Mapped[float] = mapped_column(Float, default=120.0, nullable=False)
    cost_per_bottle: Mapped[float] = mapped_column(Float, default=4.5, nullable=False)
    currency: Mapped[str] = mapped_column(String(8), default="MXN", nullable=False)
    stop_threshold_seconds: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    shifts_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    enabled_metrics_json: Mapped[str] = mapped_column(
        Text,
        default='{"oee": true, "quality": true, "waste": true, "capacity": true, "stops": true, "times": true}',
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class BottleModel(Base):
    __tablename__ = "bottles"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    line_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("lines.id", ondelete="CASCADE"), index=True, nullable=False
    )
    timestamp: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, index=True, nullable=False
    )
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    defect_type: Mapped[str | None] = mapped_column(String(120), nullable=True)
    score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    snapshot_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    synced: Mapped[int] = mapped_column(Integer, default=0, index=True, nullable=False)


class AlertModel(Base):
    __tablename__ = "alerts"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    line_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("lines.id", ondelete="CASCADE"), index=True, nullable=False
    )
    bottle_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("bottles.id", ondelete="CASCADE"), nullable=False
    )
    type: Mapped[str] = mapped_column(String(120), nullable=False)
    detected_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, index=True, nullable=False
    )
    alerted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
    attended_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    operation_time: Mapped[str] = mapped_column(String(32), default="00:00:00", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="nueva", nullable=False)
    snapshot_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    synced: Mapped[int] = mapped_column(Integer, default=0, index=True, nullable=False)
