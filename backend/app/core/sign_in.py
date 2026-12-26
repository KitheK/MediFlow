"""Who may sign in, and when an account is locked."""
from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from app.core.security import get_password_hash, verify_password
from app.models.user import User

MAX_TRIES = 5
LOCK_FOR = timedelta(minutes=15)

# One reply for every refusal, so it never reveals whether an account exists.
REFUSED = (
    "Incorrect username or password. "
    f"After {MAX_TRIES} wrong tries, an account is locked for {LOCK_FOR.seconds // 60} minutes."
)

# Checked when there is no usable account, so every refusal takes as long.
_NOBODY = get_password_hash("nobody has this password")


def _utc(moment: datetime) -> datetime:
    """SQLite returns times without a zone. They are stored in UTC."""
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def check_sign_in(db: Session, username: str, password: str) -> User | None:
    """The user if the password is right and the account isn't locked, otherwise None."""
    # The row stays reserved until commit, so tries sent at once are all counted.
    user = db.query(User).filter(User.username == username).with_for_update().first()
    now = datetime.now(timezone.utc)

    if user is None or (user.locked_until and _utc(user.locked_until) > now):
        db.rollback()  # Let go of the row first, or the next try could block the whole server
        verify_password(password, _NOBODY)
        return None

    if user.locked_until:  # The lock has ended
        user.locked_until = None
        user.failed_login_attempts = 0

    try:
        correct = verify_password(password, user.hashed_password)
    except Exception:
        db.rollback()  # As above: never leave the row reserved
        raise
    if correct:
        user.failed_login_attempts = 0
    else:
        user.failed_login_attempts = (user.failed_login_attempts or 0) + 1
        if user.failed_login_attempts >= MAX_TRIES:
            user.locked_until = now + LOCK_FOR
    db.commit()
    return user if correct else None
