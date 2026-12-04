from __future__ import annotations

import logging
import time
from contextlib import asynccontextmanager
from typing import Iterator, Literal

import cv2
import numpy as np
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from backend.camera.dataset import DatasetCategory
from backend.camera.pipeline import VisionPipeline
from backend.camera.stream import check_camera_health
from backend.config import (
    PresenceDetectorConfig,
    RoiConfig,
    get_settings,
    save_config,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("tria.api")

MJPEG_BOUNDARY = b"123456789000000000000987654321"
MJPEG_CONTENT_TYPE = "multipart/x-mixed-replace;boundary=123456789000000000000987654321"

settings = get_settings()
pipeline = VisionPipeline(settings)


def _render_status_placeholder(status_text: str, detail: str = "") -> bytes:
    """Genera un frame JPEG ligero cuando aún no hay señal de la cámara."""
    canvas = np.zeros((360, 640, 3), dtype=np.uint8)
    canvas[:] = (22, 14, 9)
    cv2.putText(
        canvas,
        f"TRIA CAM: {status_text.upper()}",
        (36, 165),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.9,
        (56, 189, 248),
        2,
        cv2.LINE_AA,
    )
    if detail:
        cv2.putText(
            canvas,
            detail[:58],
            (36, 210),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.52,
            (180, 195, 215),
            1,
            cv2.LINE_AA,
        )
    ok, buf = cv2.imencode(".jpg", canvas, [int(cv2.IMWRITE_JPEG_QUALITY), 75])
    return buf.tobytes() if ok else b""


@asynccontextmanager
async def lifespan(_app: FastAPI):
    pipeline.start()
    try:
        yield
    finally:
        pipeline.stop()


app = FastAPI(
    title="TRIA Local Vision Service",
    version="0.2.0",
    description="Servicio local de captura de cámara, detección de botellas y captura de dataset.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class CameraUrlUpdate(BaseModel):
    stream_url: str = Field(min_length=1)


class PresenceUpdateRequest(BaseModel):
    roi: RoiConfig | None = None
    sensitivity: int | None = Field(default=None, ge=5, le=120)
    min_area_ratio: float | None = Field(default=None, gt=0.0, le=1.0)
    stability_seconds: float | None = Field(default=None, ge=0.0, le=10.0)
    stability_max_motion_ratio: float | None = Field(default=None, gt=0.0, le=1.0)


class AutoCaptureRequest(BaseModel):
    enabled: bool
    category: DatasetCategory = "good"


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/camera/status")
def camera_status(probe_device: bool = Query(default=False)) -> dict:
    status = pipeline.reader.get_status()
    if probe_device:
        status["device_health"] = check_camera_health(
            stream_url=pipeline.reader.stream_url,
            explicit_health_url=settings.camera.health_url,
            timeout=settings.camera.timeout_seconds,
        )
    return status


@app.put("/camera/url")
def update_camera_url(body: CameraUrlUpdate) -> dict:
    new_url = body.stream_url.strip()
    settings.camera.stream_url = new_url
    save_config(settings)
    pipeline.reader.update_stream_url(new_url)
    return {"ok": True, "stream_url": new_url}


@app.post("/camera/background")
def capture_background() -> dict:
    try:
        return pipeline.capture_background()
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/pipeline/status")
def pipeline_status() -> dict:
    return pipeline.get_status()


@app.put("/presence/config")
def update_presence_config(body: PresenceUpdateRequest) -> dict:
    if body.roi is not None:
        settings.roi = body.roi
    p_cfg: PresenceDetectorConfig = settings.presence_detector
    if body.sensitivity is not None:
        p_cfg.sensitivity = body.sensitivity
    if body.min_area_ratio is not None:
        p_cfg.min_area_ratio = body.min_area_ratio
    if body.stability_seconds is not None:
        p_cfg.stability_seconds = body.stability_seconds
    if body.stability_max_motion_ratio is not None:
        p_cfg.stability_max_motion_ratio = body.stability_max_motion_ratio

    save_config(settings)
    pipeline.presence.update_config(roi=settings.roi, config=p_cfg)
    return {
        "ok": True,
        "roi": settings.roi.model_dump(),
        "presence_detector": settings.presence_detector.model_dump(),
    }


@app.get("/dataset/counts")
def dataset_counts() -> dict:
    return pipeline.get_dataset_state()


@app.post("/dataset/capture")
def dataset_capture(
    category: DatasetCategory = Query(...),
    allow_duplicate: bool = Query(default=False),
) -> dict:
    try:
        return pipeline.capture_dataset_sample(
            category=category, allow_duplicate=allow_duplicate
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/dataset/auto-capture")
def dataset_auto_capture(body: AutoCaptureRequest) -> dict:
    return pipeline.set_auto_capture(enabled=body.enabled, category=body.category)


@app.post("/dataset/reset")
def dataset_reset() -> dict:
    return pipeline.dataset.reset_dataset()


@app.get("/lines/{line_id}/stream-url")
def get_line_stream_url(line_id: str) -> dict[str, str | None]:
    if line_id != settings.line.default_line_id:
        return {"lineId": line_id, "streamUrl": None}
    return {"lineId": line_id, "streamUrl": f"/lines/{line_id}/stream"}


@app.get("/lines/{line_id}/stream")
def proxy_line_stream(line_id: str) -> StreamingResponse:
    if line_id != settings.line.default_line_id:
        raise HTTPException(
            status_code=404,
            detail=f"La línea {line_id} no tiene cámara asignada.",
        )

    def _mjpeg_generator() -> Iterator[bytes]:
        last_sent_frame_id = -1
        while True:
            cam_status = pipeline.reader.get_status()
            frame_id = cam_status["frame_id"]
            jpeg = pipeline.get_latest_jpeg()

            if jpeg is None or cam_status["status"] != "conectado":
                placeholder = _render_status_placeholder(
                    cam_status["status"],
                    cam_status.get("stream_url", ""),
                )
                if placeholder:
                    yield (
                        b"--" + MJPEG_BOUNDARY + b"\r\n"
                        b"Content-Type: image/jpeg\r\n"
                        + f"Content-Length: {len(placeholder)}\r\n\r\n".encode("ascii")
                        + placeholder
                        + b"\r\n"
                    )
                time.sleep(0.5)
                continue

            if frame_id == last_sent_frame_id:
                time.sleep(0.02)
                continue

            last_sent_frame_id = frame_id
            yield (
                b"--" + MJPEG_BOUNDARY + b"\r\n"
                b"Content-Type: image/jpeg\r\n"
                + f"Content-Length: {len(jpeg)}\r\n\r\n".encode("ascii")
                + jpeg
                + b"\r\n"
            )

    return StreamingResponse(
        _mjpeg_generator(),
        media_type=MJPEG_CONTENT_TYPE,
        headers={"Cache-Control": "no-store, no-cache, must-revalidate"},
    )
