"""Who may use what. Every staff area takes its rule from here.

Roles are listed one by one on purpose: a role added later (such as patient)
gets nothing until someone adds it.
"""
from fastapi import Depends, HTTPException, Request, status
from pydantic import BaseModel

from app.core.security import get_current_active_user
from app.models.user import User, UserRole

CARE = frozenset({UserRole.NURSE, UserRole.DOCTOR, UserRole.ADMIN})
ALL_STAFF = frozenset({
    UserRole.ADMIN, UserRole.DOCTOR, UserRole.NURSE,
    UserRole.ANALYST, UserRole.MANAGER, UserRole.VIEWER,
})
FINANCES = frozenset({UserRole.MANAGER, UserRole.ANALYST, UserRole.ADMIN})
RUNS_HOSPITAL = frozenset({UserRole.MANAGER, UserRole.ADMIN})
ADMIN_ONLY = frozenset({UserRole.ADMIN})


def _check(user: User, roles: frozenset[UserRole]) -> User:
    if user.role not in roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your role can't do this",
        )
    return user


def only(roles: frozenset[UserRole]):
    """A rule for one operation."""
    def rule(user: User = Depends(get_current_active_user)) -> User:
        return _check(user, roles)
    return rule


def area(read: frozenset[UserRole], change: frozenset[UserRole]):
    """A rule for a whole router, so a new operation in it starts closed."""
    def rule(request: Request, user: User = Depends(get_current_active_user)) -> User:
        return _check(user, read if request.method == "GET" else change)
    return rule


def hide(item: BaseModel, *fields: str) -> BaseModel:
    """A copy with these fields empty. The web app receives them as null."""
    return item.model_copy(update=dict.fromkeys(fields))
