"""Unit tests for Supabase JWT authentication (HS256, RS256 JWKS, and Auth API fallback)."""

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4

import httpx
import jwt
import pytest
import respx
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import HTTPException

from app.core.config import Settings
from app.core.security import SupabaseJWTVerifier
from tests.conftest import TEST_JWT_SECRET, make_hs256_token


async def test_verify_hs256_token_success(test_settings: Settings) -> None:
    verifier = SupabaseJWTVerifier(test_settings)
    user_id = uuid4()
    token = make_hs256_token(user_id, email="alice@example.com")

    user = await verifier.verify_token(token)
    assert user.id == user_id
    assert user.email == "alice@example.com"
    assert user.role == "authenticated"


async def test_verify_expired_token_rejected(test_settings: Settings) -> None:
    verifier = SupabaseJWTVerifier(test_settings)
    token = make_hs256_token(uuid4(), expires_delta=timedelta(minutes=-5))

    with pytest.raises(HTTPException) as exc_info:
        await verifier.verify_token(token)
    assert exc_info.value.status_code == 401


async def test_verify_wrong_audience_rejected(test_settings: Settings) -> None:
    verifier = SupabaseJWTVerifier(test_settings)
    token = make_hs256_token(uuid4(), audience="wrong-aud")

    with pytest.raises(HTTPException) as exc_info:
        await verifier.verify_token(token)
    assert exc_info.value.status_code == 401


async def test_verify_rs256_jwks_token_success(test_settings: Settings) -> None:
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public_key = private_key.public_key()
    user_id = uuid4()
    now = datetime.now(timezone.utc)
    token = jwt.encode(
        {
            "sub": str(user_id),
            "email": "rsa@example.com",
            "role": "authenticated",
            "aud": "authenticated",
            "iat": int(now.timestamp()),
            "exp": int((now + timedelta(hours=1)).timestamp()),
        },
        private_key,
        algorithm="RS256",
        headers={"kid": "test-kid"},
    )

    verifier = SupabaseJWTVerifier(test_settings)
    verifier._jwks_client = SimpleNamespace(  # type: ignore[assignment]
        get_signing_key_from_jwt=lambda _tok: SimpleNamespace(key=public_key)
    )

    user = await verifier.verify_token(token)
    assert user.id == user_id
    assert user.email == "rsa@example.com"


@respx.mock
async def test_verify_fallback_auth_api() -> None:
    settings = Settings(
        _env_file=None,
        SUPABASE_URL="https://example-project.supabase.co",
        SUPABASE_ANON_KEY="anon-key",
        SUPABASE_JWT_SECRET="",
    )
    verifier = SupabaseJWTVerifier(settings)
    verifier._jwks_client = None  # force Auth API fallback

    user_id = uuid4()
    token = make_hs256_token(user_id, secret="remote-only-secret-at-least-32-bytes")

    respx.get("https://example-project.supabase.co/auth/v1/user").mock(
        return_value=httpx.Response(
            200,
            json={"id": str(user_id), "email": "remote@example.com", "role": "authenticated"},
        )
    )

    user = await verifier.verify_token(token)
    assert user.id == user_id
    assert user.email == "remote@example.com"


@respx.mock
async def test_verify_fallback_auth_api_rejected() -> None:
    settings = Settings(
        _env_file=None,
        SUPABASE_URL="https://example-project.supabase.co",
        SUPABASE_ANON_KEY="anon-key",
        SUPABASE_JWT_SECRET="",
    )
    verifier = SupabaseJWTVerifier(settings)
    verifier._jwks_client = None

    token = make_hs256_token(uuid4(), secret=TEST_JWT_SECRET)
    respx.get("https://example-project.supabase.co/auth/v1/user").mock(
        return_value=httpx.Response(401, json={"error": "invalid_token"})
    )

    with pytest.raises(HTTPException) as exc_info:
        await verifier.verify_token(token)
    assert exc_info.value.status_code == 401
