"""Supabase database and storage helper for the Python FastAPI backend."""

from __future__ import annotations

from functools import lru_cache
from typing import Optional

from supabase import Client, create_client

from config import get_settings


class SupabaseNotConfiguredError(RuntimeError):
    """Raised when SUPABASE_URL or keys are missing in backend/.env."""


@lru_cache
def get_supabase_admin() -> Client:
    settings = get_settings()
    if not settings.supabase_url or not (settings.supabase_service_role_key or settings.supabase_anon_key):
        raise SupabaseNotConfiguredError(
            "Supabase is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in backend/.env."
        )
    key = settings.supabase_service_role_key or settings.supabase_anon_key
    return create_client(settings.supabase_url, key)


def verify_user_jwt(authorization_header: Optional[str]) -> Optional[dict]:
    """Validate a Bearer JWT issued by Supabase Auth and return user + profile role."""
    if not authorization_header or not authorization_header.startswith("Bearer "):
        return None
    token = authorization_header.split(" ", 1)[1].strip()
    if not token:
        return None

    client = get_supabase_admin()
    user_resp = client.auth.get_user(token)
    if not user_resp or not user_resp.user:
        return None

    user_id = user_resp.user.id
    profile_resp = (
        client.table("profiles")
        .select("id, email, full_name, role")
        .eq("id", user_id)
        .maybe_single()
        .execute()
    )
    return profile_resp.data or {"id": user_id, "email": user_resp.user.email, "role": "student"}
