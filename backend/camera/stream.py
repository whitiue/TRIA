from __future__ import annotations

from typing import Iterator
from urllib.parse import urlparse, urlunparse
import requests


DEFAULT_MJPEG_CONTENT_TYPE = (
    "multipart/x-mixed-replace;boundary=123456789000000000000987654321"
)


def derive_health_url(stream_url: str, explicit_health_url: str = "") -> str:
    """Obtiene la URL /health en el puerto 80 de la ESP32-S3 a partir del stream."""
    if explicit_health_url.strip():
        return explicit_health_url.strip()

    parsed = urlparse(stream_url)
    host = parsed.hostname or ""
    if not host:
        return ""

    return urlunparse((parsed.scheme or "http", host, "/health", "", "", ""))


def check_camera_health(
    stream_url: str,
    explicit_health_url: str = "",
    timeout: float = 3.0,
) -> dict:
    """Consulta el endpoint /health de la ESP32-S3 para verificar si responde."""
    health_url = derive_health_url(stream_url, explicit_health_url)
    if not health_url:
        return {
            "connected": False,
            "stream_url": stream_url,
            "health_url": None,
            "error": "URL de cámara inválida o no configurada.",
        }

    try:
        response = requests.get(health_url, timeout=timeout)
        response.raise_for_status()
        payload = response.json()
        return {
            "connected": bool(payload.get("ok", True)),
            "stream_url": stream_url,
            "health_url": health_url,
            "device": payload,
        }
    except requests.RequestException as exc:
        return {
            "connected": False,
            "stream_url": stream_url,
            "health_url": health_url,
            "error": str(exc),
        }


def open_mjpeg_stream(
    stream_url: str,
    timeout: float = 5.0,
) -> tuple[str, Iterator[bytes]]:
    """Abre conexión continua al stream MJPEG de la cámara y entrega sus chunks."""
    response = requests.get(stream_url, stream=True, timeout=(timeout, 15.0))
    response.raise_for_status()
    content_type = response.headers.get("Content-Type", DEFAULT_MJPEG_CONTENT_TYPE)

    def _chunks() -> Iterator[bytes]:
        try:
            for chunk in response.iter_content(chunk_size=4096):
                if chunk:
                    yield chunk
        finally:
            response.close()

    return content_type, _chunks()
