from backend.api.alerts import router as alerts_router
from backend.api.auth import router as auth_router
from backend.api.config import router as config_router
from backend.api.lines import router as lines_router
from backend.api.metrics import router as metrics_router
from backend.api.stops import router as stops_router
from backend.api.ws import router as ws_router

__all__ = [
    "alerts_router",
    "auth_router",
    "config_router",
    "lines_router",
    "metrics_router",
    "stops_router",
    "ws_router",
]
