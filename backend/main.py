from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
import requests

from backend.camera.stream import check_camera_health, open_mjpeg_stream
from backend.config import get_settings

settings = get_settings()

app = FastAPI(
    title="TRIA Camera Bridge",
    version="0.1.0",
    description="Servicio mínimo para verificar y retransmitir la cámara ESP32-S3.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/camera/status")
def camera_status() -> dict:
    return check_camera_health(
        stream_url=settings.camera_stream_url,
        explicit_health_url=settings.camera_health_url,
        timeout=settings.camera_timeout_seconds,
    )


@app.get("/lines/{line_id}/stream-url")
def get_line_stream_url(line_id: str) -> dict[str, str | None]:
    if line_id != "1":
        return {"lineId": line_id, "streamUrl": None}
    return {"lineId": line_id, "streamUrl": f"/lines/{line_id}/stream"}


@app.get("/lines/{line_id}/stream")
def proxy_line_stream(line_id: str) -> StreamingResponse:
    if line_id != "1":
        raise HTTPException(
            status_code=404,
            detail=f"La línea {line_id} no tiene cámara asignada.",
        )

    try:
        content_type, chunks = open_mjpeg_stream(
            stream_url=settings.camera_stream_url,
            timeout=settings.camera_timeout_seconds,
        )
    except requests.RequestException as exc:
        raise HTTPException(
            status_code=503,
            detail=f"No se pudo conectar con la cámara ESP32-S3: {exc}",
        ) from exc

    return StreamingResponse(
        chunks,
        media_type=content_type,
        headers={"Cache-Control": "no-store, no-cache, must-revalidate"},
    )
