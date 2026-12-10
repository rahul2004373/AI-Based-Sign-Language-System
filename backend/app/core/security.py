"""Supabase Auth JWT verification for protected FastAPI endpoints."""

import asyncio
import logging
from uuid import UUID

import httpx
import jwt
from fastapi import HTTPException, status
from jwt import PyJWKClient

from app.core.config import Settings
from app.schemas.auth import AuthenticatedUser

logger = logging.getLogger(__name__)

ASYMMETRIC_ALGS = ("RS256", "RS384", "RS512", "ES256", "ES384", "ES512", "EdDSA")


class SupabaseJWTVerifier:
    """Verifies Supabase access tokens via JWKS, HS256 secret, or Auth API fallback."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._jwks_client: PyJWKClient | None = (
            PyJWKClient(settings.supabase_jwks_url, cache_keys=True, lifespan=3600)
            if settings.supabase_jwks_url
            else None
        )

    def _unauthorized(self, detail: str = "Invalid or expired authentication token.") -> HTTPException:
        return HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=detail,
            headers={"WWW-Authenticate": "Bearer"},
        )

    async def verify_token(self, token: str) -> AuthenticatedUser:
        """Verify a Supabase JWT Bearer token and extract the authenticated user."""
        if not token or not token.strip():
            raise self._unauthorized("Missing bearer token.")

        try:
            header = jwt.get_unverified_header(token)
        except jwt.PyJWTError as exc:
            raise self._unauthorized(f"Malformed JWT header: {exc}") from exc

        alg = header.get("alg", "")

        try:
            if alg in ASYMMETRIC_ALGS and self._jwks_client is not None:
                signing_key = await asyncio.to_thread(
                    self._jwks_client.get_signing_key_from_jwt, token
                )
                payload = jwt.decode(
                    token,
                    signing_key.key,
                    algorithms=[alg],
                    audience="authenticated",
                )
                return self._build_user_from_payload(payload, token)

            if alg == "HS256" and self._settings.SUPABASE_JWT_SECRET:
                payload = jwt.decode(
                    token,
                    self._settings.SUPABASE_JWT_SECRET,
                    algorithms=["HS256"],
                    audience="authenticated",
                )
                return self._build_user_from_payload(payload, token)
        except jwt.PyJWTError as exc:
            raise self._unauthorized(f"Token validation failed: {exc}") from exc

        # Fallback: verify token remotely with Supabase Auth server
        return await self._verify_via_auth_api(token)

    def _build_user_from_payload(self, payload: dict, token: str) -> AuthenticatedUser:
        sub = payload.get("sub")
        if not sub:
            raise self._unauthorized("Token missing subject claim.")
        try:
            user_id = UUID(str(sub))
        except ValueError as exc:
            raise self._unauthorized("Token subject is not a valid UUID.") from exc

        return AuthenticatedUser(
            id=user_id,
            email=payload.get("email"),
            role=payload.get("role", "authenticated"),
            access_token=token,
        )

    async def _verify_via_auth_api(self, token: str) -> AuthenticatedUser:
        if not self._settings.SUPABASE_URL or not (
            self._settings.SUPABASE_ANON_KEY or self._settings.SUPABASE_SERVICE_ROLE_KEY
        ):
            raise self._unauthorized("Supabase Auth verification is not configured.")

        api_key = self._settings.SUPABASE_ANON_KEY or self._settings.SUPABASE_SERVICE_ROLE_KEY
        url = f"{self._settings.SUPABASE_URL.rstrip('/')}/auth/v1/user"

        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                response = await client.get(
                    url,
                    headers={
                        "apikey": api_key,
                        "Authorization": f"Bearer {token}",
                    },
                )
        except httpx.HTTPError as exc:
            logger.warning("Supabase Auth API check failed: %s", exc)
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Authentication service is temporarily unavailable.",
            ) from exc

        if response.status_code != status.HTTP_200_OK:
            raise self._unauthorized("Supabase rejected the authentication token.")

        data = response.json()
        try:
            user_id = UUID(str(data["id"]))
        except (KeyError, ValueError) as exc:
            raise self._unauthorized("Invalid user payload returned by Supabase Auth.") from exc

        return AuthenticatedUser(
            id=user_id,
            email=data.get("email"),
            role=data.get("role", "authenticated"),
            access_token=token,
        )
