import time
from contextlib import contextmanager
from datetime import date, timedelta
from threading import Thread

import pytest
from sqlalchemy import event


def test_dashboard_occupancy_counts_occupied_beds(client, admin, post, ward):
    post("/api/resources/beds", {
        "bed_number": "C-002", "department_id": ward["department"], "status": "occupied",
    })

    dashboard = client.get("/api/analytics/dashboard", headers=admin).json()

    assert dashboard["current_occupancy_rate"] == 50.0


def test_beds_can_be_filtered_by_status(client, admin, post, ward):
    post("/api/resources/beds", {
        "bed_number": "C-002", "department_id": ward["department"], "status": "occupied",
    })

    beds = client.get("/api/resources/beds?status=occupied", headers=admin).json()

    assert [bed["bed_number"] for bed in beds] == ["C-002"]


def test_staff_can_be_filtered_by_role(client, admin, post, ward):
    for employee_id, role in (("E1", "nurse"), ("E2", "doctor")):
        post("/api/resources/staff", {
            "employee_id": employee_id, "first_name": "Sam", "last_name": "Lee",
            "email": f"{employee_id}@example.com", "role": role,
            "hire_date": "2020-01-01", "department_id": ward["department"],
        })

    staff = client.get("/api/resources/staff?role=nurse", headers=admin).json()

    assert [member["employee_id"] for member in staff] == ["E1"]


def test_outcome_report_counts_recoveries_and_deaths(client, admin, post, ward):
    for outcome_type in ("recovered", "recovered", "improved", "deceased"):
        post(f"/api/patients/{ward['patient']}/outcomes", {
            "patient_id": ward["patient"], "outcome_type": outcome_type,
            "outcome_date": "2026-01-09",
        })

    report = client.get("/api/analytics/patient-outcomes", headers=admin).json()

    assert report["recovery_rate"] == 50.0
    assert report["mortality_rate"] == 25.0


def test_equipment_in_use_and_out_of_order_are_reported(client, admin, post, ward):
    for number, status in enumerate(("in_use", "out_of_order", "available", "available")):
        post("/api/resources/equipment", {
            "equipment_id": f"EQ{number}", "name": "Ventilator", "equipment_type": "Ventilator",
            "status": status, "department_id": ward["department"],
        })

    report = client.get("/api/analytics/resource-utilization", headers=admin).json()

    assert report["equipment_utilization_rate"] == 25.0
    assert report["equipment_out_of_order_count"] == 1


def test_department_utilization_reports_bed_use(client, admin, post, ward):
    post("/api/resources/beds", {
        "bed_number": "C-002", "department_id": ward["department"], "status": "occupied",
    })

    response = client.get(
        f"/api/resources/departments/{ward['department']}/utilization", headers=admin
    )

    assert response.status_code == 200
    assert response.json()["bed_utilization"] == 50.0


@contextmanager
def counted_queries():
    from app.database import engine

    statements = []

    def record(conn, cursor, statement, parameters, context, executemany):
        statements.append(statement)

    event.listen(engine, "before_cursor_execute", record)
    try:
        yield statements
    finally:
        event.remove(engine, "before_cursor_execute", record)


@pytest.fixture
def busy_ward(client, admin, post, ward):
    day = lambda back: (date.today() - timedelta(days=back)).isoformat()
    second = post("/api/resources/beds", {"bed_number": "C-002", "department_id": ward["department"]})
    other_patient = post("/api/patients/", {
        "patient_id": "PAT000002", "first_name": "Brian", "last_name": "Otieno",
        "date_of_birth": "1985-06-01", "gender": "male",
    })["id"]
    admissions = []
    for number, patient, bed, back in (("A1", ward["patient"], ward["bed"], 6), ("A2", other_patient, second["id"], 3)):
        response = client.post(f"/api/patients/{patient}/admissions", json={
            "patient_id": patient, "department_id": ward["department"], "bed_id": bed,
            "admission_number": number, "admission_date": day(back),
            "admission_time": "10:30", "admission_type": "urgent",
        }, headers=admin)
        assert response.status_code == 201, response.text
        admissions.append(response.json()["id"])
    response = client.post(f"/api/patients/admissions/{admissions[0]}/discharge", json={
        "admission_id": admissions[0], "discharge_date": day(2),
        "discharge_time": "09:00", "discharge_status": "home",
    }, headers=admin)
    assert response.status_code == 201, response.text
    post("/api/resources/staff", {
        "employee_id": "E1", "first_name": "Sam", "last_name": "Lee",
        "email": "e1@example.com", "role": "nurse",
        "hire_date": "2020-01-01", "department_id": ward["department"],
    })
    return ward


def test_occupancy_trend_has_the_same_figures(client, admin, busy_ward):
    trend = client.get("/api/analytics/trends/occupancy?days=8", headers=admin).json()

    assert [point["value"] for point in trend] == [0.0, 0.0, 50.0, 50.0, 50.0, 100.0, 50.0, 50.0]
    assert trend[-1]["date"] == (date.today() - timedelta(days=1)).isoformat()


def test_occupancy_trend_uses_one_query(client, admin, busy_ward):
    with counted_queries() as statements:
        client.get("/api/analytics/trends/occupancy?days=30", headers=admin)

    reports = [s for s in statements if "FROM admissions" in s or "FROM discharges" in s or "FROM beds" in s]
    assert len(reports) == 1


def test_department_report_has_the_same_figures(client, admin, busy_ward):
    report = client.get("/api/analytics/departments/performance", headers=admin).json()

    assert len(report) == 1
    assert report[0]["occupancy_rate"] == 50.0
    assert report[0]["average_length_of_stay"] == 4.0
    assert report[0]["staff_utilization"] == 100.0
    assert report[0]["readmission_rate"] == 0.0


def test_department_report_uses_one_query(client, admin, post, busy_ward):
    for number in range(5):
        post("/api/resources/departments", {"name": f"Ward {number}", "department_type": "cardiology"})

    with counted_queries() as statements:
        report = client.get("/api/analytics/departments/performance", headers=admin).json()

    assert len([s for s in statements if "departments" in s]) == 1
    assert len([s for s in statements if "FROM users" not in s]) == 1
    empty = next(row for row in report if row["department_name"] == "Ward 0")
    assert {value for name, value in empty.items() if not name.startswith("department")} == {0}


def test_another_request_answers_while_a_report_runs(client, admin, busy_ward):
    from app.database import engine

    def slow(conn, cursor, statement, parameters, context, executemany):
        if "FROM admissions" in statement:
            time.sleep(1)

    event.listen(engine, "before_cursor_execute", slow)
    try:
        report = Thread(target=lambda: client.get("/api/analytics/trends/occupancy", headers=admin))
        report.start()
        time.sleep(0.2)
        started = time.perf_counter()
        response = client.get("/api/auth/me", headers=admin)
        elapsed = time.perf_counter() - started
        report.join()
    finally:
        event.remove(engine, "before_cursor_execute", slow)

    assert response.status_code == 200
    assert elapsed < 0.2


def test_sign_in_tries_sent_at_once_are_all_counted(client, login):
    from app.database import SessionLocal
    from app.models.user import User

    login("admin")
    sent = 4

    def wrong_try():
        client.post("/api/auth/login", data={"username": "admin-user", "password": "wrong"})

    tries = [Thread(target=wrong_try) for _ in range(sent)]
    for thread in tries:
        thread.start()
    for thread in tries:
        thread.join()

    with SessionLocal() as db:
        user = db.query(User).filter(User.username == "admin-user").one()
        assert user.failed_login_attempts == sent
