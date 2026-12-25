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
