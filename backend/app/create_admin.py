"""Create an admin account: python -m app.create_admin

Only an admin can register other users, so a new database needs this once.
"""
import getpass

from pydantic import ValidationError
from sqlalchemy import or_

from app.core.security import get_password_hash
from app.database import SessionLocal, engine
from app.models import User, UserRole
from app.schemas.user import UserCreate
from app.upgrade_database import upgrade_database


def main():
    username = input("Username: ")
    email = input("Email: ")
    first_name = input("First name: ")
    last_name = input("Last name: ")
    password = getpass.getpass("Password (at least 8 characters): ")
    if getpass.getpass("Repeat password: ") != password:
        raise SystemExit("The passwords don't match. Nothing was created.")

    try:
        details = UserCreate(
            username=username, email=email, first_name=first_name,
            last_name=last_name, password=password, role=UserRole.ADMIN,
        )
    except ValidationError as error:
        problems = "\n".join(f"  {e['loc'][0]}: {e['msg']}" for e in error.errors())
        raise SystemExit(f"Nothing was created. Please fix:\n{problems}")

    upgrade_database(engine)
    with SessionLocal() as db:
        taken = or_(User.username == details.username, User.email == details.email)
        if db.query(User).filter(taken).first():
            raise SystemExit("That username or email already exists. Nothing was created.")
        fields = details.model_dump(exclude={"password"})
        db.add(User(**fields, hashed_password=get_password_hash(details.password)))
        db.commit()
    print(f"Admin '{details.username}' created. You can now sign in.")


if __name__ == "__main__":
    main()
