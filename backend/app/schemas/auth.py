"""Authentication schemas."""

from uuid import UUID

from pydantic import BaseModel, EmailStr, Field


class AuthenticatedUser(BaseModel):
    """Identity extracted from a verified Supabase JWT."""

    id: UUID
    email: str | None = None
    role: str = "authenticated"
    access_token: str = Field(repr=False)


class UserProfileResponse(BaseModel):
    """Public profile returned by GET /auth/me."""

    id: UUID
    email: str | None = None
    role: str


class LoginRequest(BaseModel):
    """Credentials for obtaining a Supabase access token for Swagger testing."""

    email: EmailStr
    password: str = Field(min_length=1)


class TokenResponse(BaseModel):
    """Supabase session token payload."""

    access_token: str
    token_type: str = "bearer"
    expires_in: int | None = None
    refresh_token: str | None = None
    user_id: str | None = None
    email: str | None = None
