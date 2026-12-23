from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

import bcrypt
from fastapi import Depends, HTTPException, Query, Request, status
from jose import JWTError, jwt
from sqlalchemy.orm import Session

from backend.config import get_auth_secret, get_settings
from backend.db.database import get_db
from backend.db.models import LineModel, UserModel

ALGORITHM = "HS256"


def create_access_token(user: UserModel, mode: str) -> str:
    cfg = get_settings()
    expire_minutes = (
        cfg.app.jwt_expire_minutes_web
        if mode == "web"
        else cfg.app.jwt_expire_minutes_desktop
    )
    now = datetime.now(timezone.utc)
    payload: dict[str, Any] = {
        "sub": user.id,
        "email": user.email,
        "role": user.role,
        "mode": mode,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=expire_minutes)).timestamp()),
    }
    return jwt.encode(payload, get_auth_secret(), algorithm=ALGORITHM)


def decode_access_token(token: str) -> dict[str, Any] | None:
    try:
        payload = jwt.decode(token, get_auth_secret(), algorithms=[ALGORITHM])
        if not isinstance(payload, dict) or "sub" not in payload:
            return None
        return payload
    except JWTError:
        return None


def extract_request_token(request: Request, token_query: str | None = None) -> str | None:
    auth_header = request.headers.get("authorization", "")
    if auth_header.lower().startswith("bearer "):
        return auth_header[7:].strip()
    if token_query:
        return token_query.strip()
    return None


def get_user_from_token(token: str | None, db: Session) -> UserModel | None:
    if not token:
        return None
    payload = decode_access_token(token)
    if payload is None:
        return None
    user_id = str(payload["sub"])
    return db.get(UserModel, user_id)


def get_optional_user(
    request: Request,
    token: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> UserModel | None:
    raw = extract_request_token(request, token)
    return get_user_from_token(raw, db)


def require_authenticated_user(
    request: Request,
    token: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> UserModel:
    raw = extract_request_token(request, token)
    user = get_user_from_token(raw, db)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sesión inválida o expirada. Inicia sesión nuevamente.",
        )
    return user


def require_mode_access(
    request: Request,
    token: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> UserModel | None:
    """En modo `web` exige JWT válido; en `desktop` valida el token si está presente."""
    cfg = get_settings()
    raw = extract_request_token(request, token)
    user = get_user_from_token(raw, db)
    if cfg.app.mode == "web" and user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Autenticación requerida en modo web.",
        )
    return user


def hash_dev_pin(pin: str) -> str:
    return bcrypt.hashpw(pin.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_dev_pin(pin: str, pin_hash: str) -> bool:
    try:
        return bcrypt.checkpw(pin.encode("utf-8"), pin_hash.encode("utf-8"))
    except ValueError:
        return False


def require_dev_access(
    user: UserModel | None = Depends(require_mode_access),
) -> UserModel | None:
    """Restringe endpoints de dev cuando Modo Dev está bloqueado o en modo `web` si no es `admin`."""
    cfg = get_settings()
    if cfg.app.dev_mode_locked:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Modo Dev está bloqueado. Desbloquéalo desde Configuración para continuar.",
        )
    if cfg.app.mode == "web":
        if user is None or user.role != "admin":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Solo el rol admin puede acceder a herramientas de desarrollo en modo web.",
            )
    return user


def assert_line_access(line: LineModel, user: UserModel | None) -> None:
    cfg = get_settings()
    if cfg.app.mode != "web":
        return
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Autenticación requerida.",
        )
    if user.role != "admin" and line.owner_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No tienes permisos para acceder a esta línea.",
        )
