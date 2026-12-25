import re
from uuid import uuid4

import pytest

ROLES = ("admin", "doctor", "nurse", "analyst", "manager", "viewer")
PUBLIC = {("get", "/"), ("get", "/health"), ("post", "/api/auth/login")}
ANYONE_SIGNED_IN = {("get", "/api/auth/me"), ("put", "/api/auth/change-password")}


def who_may(method, path):
    if (method, path) == ("delete", "/api/patients/{patient_id}"):
        return {"admin"}
    if path.startswith("/api/patients"):
        return {"nurse", "doctor", "admin"}
    if path == "/api/analytics/cost-analysis":
        return {"manager", "analyst", "admin"}
    if path.startswith("/api/analytics"):
        return set(ROLES)
    if path.startswith("/api/resources"):
        return set(ROLES) if method == "get" else {"manager", "admin"}
    if path in ("/api/auth/register", "/api/auth/users"):
        return {"admin"}
    raise AssertionError(f"Decide who may use {method} {path}, then add it here")


def operations():
    # Not app.routes: that leaves out operations that come from routers.
    from app.main import app
    found = [(m, p) for p, item in app.openapi()["paths"].items() for m in item]
    assert len(found) >= 43
    return [o for o in found if o not in PUBLIC | ANYONE_SIGNED_IN]


def address(path):
    return re.sub(r"{\w+}", str(uuid4()), path)


@pytest.mark.parametrize("role", ROLES)
def test_each_role_can_use_only_its_own_areas(client, login, role):
    headers = login(role)
    wrong = []
    for method, path in operations():
        refused = client.request(method, address(path), headers=headers).status_code == 403
        if refused == (role in who_may(method, path)):
            wrong.append((method, path))
    assert wrong == []


def test_nothing_is_open_without_signing_in(client):
    for method, path in operations():
        assert client.request(method, address(path)).status_code == 401, (method, path)


def test_a_nurse_can_register_a_patient(client, login):
    response = client.post("/api/patients/", headers=login("nurse"), json={
        "patient_id": "PAT000009", "first_name": "Ben", "last_name": "Carter",
        "date_of_birth": "1985-05-05", "gender": "male",
    })
    assert response.status_code == 201


@pytest.mark.parametrize("area", ["patients", "resources", "analytics"])
def test_a_new_operation_starts_closed(client, login, area):
    """A route added without any rule of its own still gets its area's rule."""
    from importlib import import_module

    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    router = import_module(f"app.api.{area}").router
    routes_before = list(router.routes)
    router.add_api_route("/brand/new/operation", lambda: "secret", methods=["DELETE"])
    try:
        app = FastAPI()
        app.include_router(router)
        with TestClient(app) as new_client:
            assert new_client.delete("/brand/new/operation").status_code == 401
            assert new_client.delete("/brand/new/operation", headers=login("viewer")).status_code == 403
    finally:
        router.routes[:] = routes_before
