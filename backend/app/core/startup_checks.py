"""Checks the server makes before it starts."""
from urllib.parse import urlparse

from app.core.config import Settings

# Keys anyone can read in this repository or its history. The shorter ones, and an
# empty key, are refused for their length.
PUBLIC_KEYS = {
    "your-secret-key-change-in-production",
    "<your own key, see Configuration>",
}
SHORTEST_KEY = 32

THIS_COMPUTER = {"localhost", "127.0.0.1", "::1"}


def _is_local(settings: Settings) -> bool:
    return (
        settings.ENVIRONMENT == "local"
        and settings.DATABASE_URL.startswith("sqlite")
        and all(urlparse(origin).hostname in THIS_COMPUTER for origin in settings.ALLOWED_ORIGINS)
    )


def secret_key_problem(settings: Settings) -> str | None:
    """Why the secret key is unsafe here, or None. Any key is fine for local use."""
    key = settings.SECRET_KEY.strip()
    if _is_local(settings) or (len(key) >= SHORTEST_KEY and key not in PUBLIC_KEYS):
        return None
    return (
        f"SECRET_KEY is an example from the public repository, or shorter than {SHORTEST_KEY} characters. "
        "Set your own in backend/.env before anyone else can reach this server. "
        'To make one, run: python -c "import secrets; print(secrets.token_urlsafe(48))"'
    )
