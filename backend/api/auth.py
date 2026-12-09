from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.config import get_settings
from backend.db.database import get_db, hash_password, verify_password
from backend.db.models import UserModel
from backend.db.repository import user_to_schema
from backend.schemas.schemas import AuthResponse, LoginRequest, RegisterRequest, UserOut
from backend.security import (
    create_access_token,
    get_optional_user,
    require_authenticated_user,
)

router = APIRouter(prefix="/auth", tags=["auth"])


@router.get("/mode")
def get_auth_mode() -> dict[str, str]:
    cfg = get_settings()
    return {"app_mode": cfg.app.mode}


@router.post("/login", response_model=AuthResponse)
def login(body: LoginRequest, db: Session = Depends(get_db)) -> AuthResponse:
    cfg = get_settings()
    email = body.email.strip().lower()
    user = db.execute(select(UserModel).where(UserModel.email == email)).scalar_one_or_none()
    if user is None or not verify_password(body.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Correo o contraseña incorrectos.",
        )

    token = create_access_token(user, cfg.app.mode)
    return AuthResponse(
        access_token=token,
        app_mode=cfg.app.mode,
        user=user_to_schema(user),
    )


@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def register(
    body: RegisterRequest,
    current_user: UserModel | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> AuthResponse:
    cfg = get_settings()
    if cfg.app.mode == "web":
        if current_user is None or current_user.role != "admin":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Solo un administrador puede registrar usuarios en modo web.",
            )

    email = body.email.strip().lower()
    existing = db.execute(select(UserModel).where(UserModel.email == email)).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Ya existe una cuenta registrada con ese correo.",
        )

    user = UserModel(
        id=f"usr-{uuid.uuid4().hex[:10]}",
        email=email,
        name=body.name.strip(),
        password_hash=hash_password(body.password),
        role=body.role if (current_user and current_user.role == "admin") else "operator",
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    token = create_access_token(user, cfg.app.mode)
    return AuthResponse(
        access_token=token,
        app_mode=cfg.app.mode,
        user=user_to_schema(user),
    )


@router.get("/me", response_model=UserOut)
def me(user: UserModel = Depends(require_authenticated_user)) -> UserOut:
    return user_to_schema(user)


@router.post("/logout")
def logout() -> dict[str, bool]:
    return {"ok": True}
