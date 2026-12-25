"""Checks the server makes before it starts."""
from urllib.parse import urlparse

from app.core.config import Settings

# Keys anyone can read in this repository: the built-in default, the one in
# docker-compose.yml and the README's examples. An empty key is no better.
PUBLIC_KEYS = {
    "your-secret-key-here",
    "your-secret-key-change-in-production",
    "a-long-random-value",
    "<paste your own key here>",
    "",
}

THIS_COMPUTER = {"localhost", "127.0.0.1", "::1"}


def _is_local(settings: Settings) -> bool:
    return (
        settings.ENVIRONMENT == "local"
        and settings.DATABASE_URL.startswith("sqlite")
        and all(urlparse(origin).hostname in THIS_COMPUTER for origin in settings.ALLOWED_ORIGINS)
    )


def secret_key_problem(settings: Settings) -> str | None:
    """Why the secret key is unsafe here, or None. An example key is fine for local use."""
    if settings.SECRET_KEY.strip() not in PUBLIC_KEYS or _is_local(settings):
        return None
    return (
        "SECRET_KEY is still an example from the public repository. "
        "Set your own in backend/.env before anyone else can reach this server. "
        'To make one, run: python -c "import secrets; print(secrets.token_urlsafe(48))"'
    )
