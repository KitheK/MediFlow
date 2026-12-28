from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from app.core.security import get_password_hash, verify_password
from app.models.user import User

MAX_TRIES = 5
LOCK_FOR = timedelta(minutes=15)

REFUSED = (
    "Incorrect username or password. "
    f"After {MAX_TRIES} wrong tries, an account is locked for {LOCK_FOR.seconds // 60} minutes."
)

_NOBODY = get_password_hash("nobody has this password")


def _utc(moment: datetime) -> datetime:
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def check_sign_in(db: Session, username: str, password: str) -> User | None:
    user = db.query(User).filter(User.username == username).with_for_update().first()
    now = datetime.now(timezone.utc)

    if user is None or (user.locked_until and _utc(user.locked_until) > now):
        db.rollback()
        verify_password(password, _NOBODY)
        return None

    if user.locked_until:
        user.locked_until = None
        user.failed_login_attempts = 0

    try:
        correct = verify_password(password, user.hashed_password)
    except Exception:
        db.rollback()
        raise
    if correct:
        user.failed_login_attempts = 0
    else:
        user.failed_login_attempts = (user.failed_login_attempts or 0) + 1
        if user.failed_login_attempts >= MAX_TRIES:
            user.locked_until = now + LOCK_FOR
    db.commit()
    return user if correct else None
