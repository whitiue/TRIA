from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

CameraMode = Literal["ap", "router"]
UserRole = Literal["admin", "supervisor", "operator"]
LineStatus = Literal["activa", "inactiva"]
BottleStatus = Literal["correcta", "defectuosa"]
AlertStatus = Literal["nueva", "atendida"]


class LoginRequest(BaseModel):
    email: str = Field(min_length=3)
    password: str = Field(min_length=1)


class RegisterRequest(BaseModel):
    email: str = Field(min_length=3)
    name: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=4, max_length=128)
    role: UserRole = "operator"


class UserOut(BaseModel):
    id: str
    email: str
    name: str
    role: UserRole


class AuthResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    app_mode: Literal["desktop", "web"]
    user: UserOut


class ShiftSchema(BaseModel):
    id: str
    name: str
    startTime: str
    endTime: str
    days: list[int]


class EnabledMetricsSchema(BaseModel):
    oee: bool = True
    quality: bool = True
    waste: bool = True
    capacity: bool = True
    stops: bool = True
    times: bool = True


class LineCameraUpdate(BaseModel):
    cameraMode: CameraMode = "ap"
    cameraIp: str | None = None
    cameraUrl: str | None = None
    cameraHealthUrl: str | None = None


class ProductionLineOut(BaseModel):
    id: str
    name: str
    product: str
    status: LineStatus
    isActive: bool
    cameraMode: CameraMode = "ap"
    cameraIp: str | None = None
    cameraUrl: str | None = None
    cameraHealthUrl: str | None = None
    ownerId: str | None = None


class LineConfigPayload(BaseModel):
    lineId: str
    nominalSpeedPerMin: float = Field(gt=0)
    costPerBottle: float = Field(ge=0)
    currency: Literal["MXN"] = "MXN"
    shifts: list[ShiftSchema] = Field(default_factory=list)
    stopThresholdSeconds: int = Field(gt=0)
    enabledMetrics: EnabledMetricsSchema = Field(default_factory=EnabledMetricsSchema)


class BottleOut(BaseModel):
    id: str
    lineId: str
    timestamp: str
    status: BottleStatus
    defectType: str | None = None
    score: float = 0.0


class AlertOut(BaseModel):
    id: str
    lineId: str
    type: str
    bottleId: str
    detectedAt: str
    alertedAt: str
    attendedAt: str | None = None
    operationTime: str
    timestamp: str
    status: AlertStatus
    snapshotUrl: str | None = None


class StopOut(BaseModel):
    id: str
    lineId: str
    startedAt: str
    endedAt: str | None = None
    durationSeconds: int
    ongoing: bool


class StorageStatusOut(BaseModel):
    freeMb: float
    totalMb: float
    minFreeDiskMb: int
    lowDiskSpace: bool
    retentionDays: int
    imagePolicy: str


class DetectorThresholdUpdate(BaseModel):
    threshold: float | None = Field(ge=0.0, le=1.0, allow_inf_nan=False)


class DetectorThresholdOut(BaseModel):
    ok: bool = True
    threshold: float
    calibrated_threshold: float | None = None
    suggested_threshold: float | None = None
    detector_type: str
    active_profile: str


class DevModeStatusOut(BaseModel):
    locked: bool
    has_pin: bool


class DevModeLockUpdate(BaseModel):
    locked: bool
    pin: str | None = None
    new_pin: str | None = None
    clear_pin: bool = False


class DetectorStorageOut(BaseModel):
    data_dir: str
    models_dir: str
    active_profile: str
    detector_type: Literal["mock", "onnx"]
    active_detector_type: Literal["mock", "onnx"]
    fallback_active: bool = False
    warning: str | None = None
    onnx_model_exists: bool
    classifier_model_exists: bool
    meta_exists: bool
    threshold: float


class DetectorReloadOut(DetectorStorageOut):
    ok: bool = True


class DetectorImportOut(DetectorReloadOut):
    imported_files: list[str]
    profile: str
