"""Authentication helper routes for Swagger testing and identity verification."""

import httpx
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordRequestForm

from app.api.deps import get_app_settings, get_current_user
from app.core.config import Settings
from app.schemas.auth import (
    AuthenticatedUser,
    LoginRequest,
    TokenResponse,
    UserProfileResponse,
)

router = APIRouter(prefix="/auth", tags=["Authentication"])


async def _exchange_password_for_token(
    *, email: str, password: str, settings: Settings
) -> TokenResponse:
    """Authenticate email/password against Supabase Auth and return JWT session."""
    if not settings.SUPABASE_URL or not settings.SUPABASE_ANON_KEY:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="SUPABASE_URL and SUPABASE_ANON_KEY must be configured in .env.",
        )

    url = f"{settings.SUPABASE_URL.rstrip('/')}/auth/v1/token?grant_type=password"
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                url,
                headers={
                    "apikey": settings.SUPABASE_ANON_KEY,
                    "Content-Type": "application/json",
                },
                json={"email": email, "password": password},
            )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Failed to reach Supabase Auth: {exc}",
        ) from exc

    if resp.status_code != status.HTTP_200_OK:
        detail = "Invalid email or password."
        try:
            err_json = resp.json()
            detail = err_json.get("error_description") or err_json.get("msg") or detail
        except ValueError:
            pass
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=detail)

    data = resp.json()
    user_obj = data.get("user") or {}
    return TokenResponse(
        access_token=data["access_token"],
        token_type=data.get("token_type", "bearer"),
        expires_in=data.get("expires_in"),
        refresh_token=data.get("refresh_token"),
        user_id=user_obj.get("id"),
        email=user_obj.get("email"),
    )


@router.post(
    "/token",
    response_model=TokenResponse,
    summary="Sign in with Supabase email/password (JSON)",
    description=(
        "Exchanges JSON email and password with Supabase Auth and returns a Bearer access_token."
    ),
)
async def login_for_token(
    payload: LoginRequest,
    settings: Settings = Depends(get_app_settings),
) -> TokenResponse:
    """Authenticate using JSON email and password."""
    return await _exchange_password_for_token(
        email=payload.email,
        password=payload.password,
        settings=settings,
    )


@router.post(
    "/oauth2-token",
    response_model=TokenResponse,
    include_in_schema=False,
)
async def login_for_swagger_oauth2(
    form_data: OAuth2PasswordRequestForm = Depends(),
    settings: Settings = Depends(get_app_settings),
) -> TokenResponse:
    """OAuth2 password flow backing Swagger UI's Authorize modal (username=email)."""
    return await _exchange_password_for_token(
        email=form_data.username,
        password=form_data.password,
        settings=settings,
    )


@router.get(
    "/me",
    response_model=UserProfileResponse,
    summary="Verify current Bearer token",
    description="Validates the Bearer JWT and returns the authenticated Supabase user identity.",
)
async def read_current_user(
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> UserProfileResponse:
    """Return authenticated user ID, email, and role."""
    return UserProfileResponse(
        id=current_user.id,
        email=current_user.email,
        role=current_user.role,
    )
