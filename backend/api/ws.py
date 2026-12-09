from __future__ import annotations

import asyncio
import logging
from collections import defaultdict
from typing import Any

from fastapi import APIRouter, Depends, Query, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session

from backend.config import get_settings
from backend.db.database import get_db
from backend.db.models import LineModel
from backend.security import decode_access_token, get_user_from_token

logger = logging.getLogger("tria.ws")

router = APIRouter(tags=["websocket"])


class ConnectionManager:
    """Gestiona suscripciones WebSocket por línea y difunde eventos desde hilos."""

    def __init__(self) -> None:
        self._connections: dict[str, set[WebSocket]] = defaultdict(set)
        self._loop: asyncio.AbstractEventLoop | None = None

    def set_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    async def connect(self, websocket: WebSocket, line_id: str) -> None:
        await websocket.accept()
        self._connections[line_id].add(websocket)

    def disconnect(self, websocket: WebSocket, line_id: str) -> None:
        conns = self._connections.get(line_id)
        if conns:
            conns.discard(websocket)
            if not conns:
                self._connections.pop(line_id, None)

    async def broadcast(self, event_type: str, data: Any, line_id: str | None = None) -> None:
        payload = {"type": event_type, "lineId": line_id, "data": data}
        targets: list[tuple[str, WebSocket]] = []
        if line_id and line_id in self._connections:
            for ws in list(self._connections[line_id]):
                targets.append((line_id, ws))
        if "*" in self._connections:
            for ws in list(self._connections["*"]):
                targets.append(("*", ws))

        for key, ws in targets:
            try:
                await ws.send_json(payload)
            except Exception:  # noqa: BLE001
                self.disconnect(ws, key)

    def broadcast_threadsafe(
        self, event_type: str, data: Any, line_id: str | None = None
    ) -> None:
        if self._loop is None or self._loop.is_closed():
            return
        asyncio.run_coroutine_threadsafe(
            self.broadcast(event_type, data, line_id=line_id),
            self._loop,
        )


ws_manager = ConnectionManager()


def _extract_ws_token(websocket: WebSocket, token_query: str | None) -> str | None:
    if token_query:
        return token_query
    auth_header = websocket.headers.get("authorization", "")
    if auth_header.lower().startswith("bearer "):
        return auth_header[7:].strip()
    return None


@router.websocket("/ws")
async def websocket_endpoint(
    websocket: WebSocket,
    line_id: str = Query(default="*"),
    token: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> None:
    cfg = get_settings()
    raw_token = _extract_ws_token(websocket, token)

    if cfg.app.mode == "web":
        user = get_user_from_token(raw_token, db)
        if user is None:
            await websocket.close(code=4401, reason="Token requerido o inválido")
            return
        if line_id != "*" and user.role != "admin":
            line = db.get(LineModel, line_id)
            if line is None or line.owner_id != user.id:
                await websocket.close(code=4403, reason="Sin permiso para esta línea")
                return
    elif raw_token:
        decode_access_token(raw_token)

    await ws_manager.connect(websocket, line_id)
    try:
        await websocket.send_json(
            {"type": "connected", "lineId": line_id, "data": {"mode": cfg.app.mode}}
        )
        while True:
            msg = await websocket.receive_text()
            if msg == "ping":
                await websocket.send_json({"type": "pong", "lineId": line_id, "data": {}})
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket, line_id)
