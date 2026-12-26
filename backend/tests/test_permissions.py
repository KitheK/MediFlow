import re
from uuid import uuid4

import pytest

ROLES = ("admin", "doctor", "nurse", "analyst", "manager", "viewer")
PUBLIC = {("get", "/"), ("get", "/health"), ("post", "/api/auth/login")}
ANYONE_SIGNED_IN = {("get", "/api/auth/me"), ("put", "/api/auth/change-password")}


# Reads open to all staff, one by one: a new one fails the test until someone decides.
READ_BY_ALL_STAFF = {
    "/api/analytics/dashboard",
    "/api/analytics/trends/occupancy",
    "/api/analytics/trends/readmissions",
    "/api/analytics/departments/performance",
    "/api/analytics/patient-outcomes",
    "/api/analytics/resource-utilization",
    "/api/resources/departments",
    "/api/resources/departments/{department_id}",
    "/api/resources/departments/{department_id}/utilization",
    "/api/resources/beds",
    "/api/resources/beds/{bed_id}",
    "/api/resources/staff",
    "/api/resources/staff/{staff_id}",
    "/api/resources/equipment",
    "/api/resources/equipment/{equipment_id}",
}


def who_may(method, path):
    if (method, path) == ("delete", "/api/patients/{patient_id}"):
        return {"admin"}
    if path.startswith("/api/patients"):
        return {"nurse", "doctor", "admin"}
    if path == "/api/analytics/cost-analysis":
        return {"manager", "analyst", "admin"}
    if method == "get" and path in READ_BY_ALL_STAFF:
        return set(ROLES)
    if method != "get" and path.startswith("/api/resources"):
        return {"manager", "admin"}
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


@pytest.fixture
def money(client, admin, post, ward):
    """Records that carry a salary, a cost per day, a maintenance cost and a department cost."""
    from datetime import date
    from uuid import UUID

    from app.database import SessionLocal
    from app.models import CostAnalysis

    department = post("/api/resources/departments", {
        "name": "Surgery", "department_type": "surgery", "cost_per_day": 900,
    })["id"]
    staff = post("/api/resources/staff", {
        "employee_id": "E1", "first_name": "Sam", "last_name": "Lee", "email": "sam@example.com",
        "role": "nurse", "hire_date": "2020-01-01", "department_id": department, "salary": 52000,
    })["id"]
    equipment = post("/api/resources/equipment", {
        "equipment_id": "EQ1", "name": "Ventilator", "equipment_type": "Ventilator",
        "department_id": department, "maintenance_cost": 120,
    })["id"]
    with SessionLocal() as db:
        db.add(CostAnalysis(
            analysis_date=date(2026, 1, 31), department_id=UUID(department), total_cost=300,
            period_start=date(2026, 1, 1), period_end=date(2026, 1, 31),
        ))
        db.commit()
    return {"department": department, "staff": staff, "equipment": equipment}


@pytest.fixture
def pages(client, login, admin):
    """Read several addresses as one role."""
    def _pages(role, *paths):
        headers = admin if role == "admin" else login(role)
        replies = [client.get(path, headers=headers) for path in paths]
        assert [reply.status_code for reply in replies] == [200] * len(paths)
        return [reply.json() for reply in replies]
    return _pages


@pytest.mark.parametrize("role", ROLES)
def test_salaries_are_for_managers_and_admins(pages, money, role):
    [member], same = pages(role, "/api/resources/staff", f"/api/resources/staff/{money['staff']}")

    expected = 52000 if role in ("manager", "admin") else None
    for record in (member, same):
        assert record["employee_id"] == "E1"
        assert (record["salary"] and float(record["salary"])) == expected


@pytest.mark.parametrize("role", ROLES)
def test_money_figures_are_for_finance_roles(pages, money, role):
    dashboard, performance, departments, department, [equipment], same_equipment = pages(
        role,
        "/api/analytics/dashboard",
        "/api/analytics/departments/performance",
        "/api/resources/departments",
        f"/api/resources/departments/{money['department']}",
        "/api/resources/equipment",
        f"/api/resources/equipment/{money['equipment']}",
    )
    [surgery] = [d for d in departments if d["name"] == "Surgery"]
    [surgery_performance] = [d for d in performance if d["department_name"] == "Surgery"]
    sees = role in ("manager", "analyst", "admin")

    def check(value, amount):
        assert (float(value) == amount) if sees else (value is None)

    check(dashboard["total_revenue"], 0)
    check(dashboard["total_costs"], 300)
    check(dashboard["profit_margin"], 0)
    check(surgery_performance["cost_efficiency"], 300)
    check(surgery["cost_per_day"], 900)
    check(department["cost_per_day"], 900)
    check(equipment["maintenance_cost"], 120)
    check(same_equipment["maintenance_cost"], 120)
    assert dashboard["total_admissions"] == 0
    assert equipment["name"] == same_equipment["name"] == "Ventilator"
