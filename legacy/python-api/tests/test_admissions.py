import asyncio
from datetime import date, timedelta
from threading import Event, Thread
from uuid import UUID, uuid4

import pytest

TODAY = date.today()
YESTERDAY = TODAY - timedelta(days=1)


@pytest.fixture
def add_patient(post):
    def _add_patient(number):
        return post("/api/patients/", {
            "patient_id": number, "first_name": "Brian", "last_name": "Otieno",
            "date_of_birth": "1985-06-01", "gender": "male",
            "confirm_duplicate": True,
        })["id"]

    return _add_patient


@pytest.fixture
def add_bed(post, ward):
    def _add_bed(number, **details):
        return post("/api/resources/beds", {
            "bed_number": number, "department_id": ward["department"], **details,
        })["id"]

    return _add_bed


@pytest.fixture
def bed_status(client, admin):
    def _bed_status(bed):
        return client.get(f"/api/resources/beds/{bed}", headers=admin).json()["status"]

    return _bed_status


def admission_form(ward, number, patient, bed, **details):
    return {
        "patient_id": patient, "department_id": ward["department"], "bed_id": bed,
        "admission_number": number, "admission_date": "2026-01-05",
        "admission_time": "10:30", "admission_type": "urgent", **details,
    }


def discharge_form(admission, **details):
    return {
        "admission_id": admission, "discharge_date": "2026-01-09",
        "discharge_time": "09:00", "discharge_status": "home", **details,
    }


@pytest.fixture
def admit(client, admin, ward):
    def _admit(number, patient=ward["patient"], bed=ward["bed"], **details):
        return client.post(
            f"/api/patients/{patient}/admissions",
            json=admission_form(ward, number, patient, bed, **details),
            headers=admin,
        )

    return _admit


@pytest.fixture
def discharge(client, admin):
    def _discharge(admission, **details):
        return client.post(
            f"/api/patients/admissions/{admission}/discharge",
            json=discharge_form(admission, **details),
            headers=admin,
        )

    return _discharge


@pytest.fixture
def stays(client, admin):
    def _stays(patient):
        return client.get(f"/api/patients/{patient}/admissions", headers=admin).json()

    return _stays


def test_admitting_takes_the_bed(admit, ward, bed_status):
    assert admit("ADM1").status_code == 201

    assert bed_status(ward["bed"]) == "occupied"


def test_a_taken_bed_is_refused(admit, add_patient, stays):
    admit("ADM1")
    second = add_patient("PAT2")

    response = admit("ADM2", patient=second)

    assert response.status_code == 409
    assert response.json()["detail"] == "This bed is not available"
    assert stays(second) == []


@pytest.mark.parametrize("status", ["occupied", "maintenance", "out_of_order"])
def test_a_bed_that_is_not_available_is_refused(admit, add_bed, bed_status, status):
    bed = add_bed("C-002", status=status)

    assert admit("ADM1", bed=bed).status_code == 409
    assert bed_status(bed) == status


def test_a_bed_marked_available_by_hand_is_refused_while_someone_is_in_it(
    client, admin, admit, add_patient, ward
):
    admit("ADM1")
    client.put(
        f"/api/resources/beds/{ward['bed']}", json={"status": "available"}, headers=admin
    )

    assert admit("ADM2", patient=add_patient("PAT2")).status_code == 409


def test_an_unknown_bed_is_refused(admit, ward, stays):
    response = admit("ADM1", bed=str(uuid4()))

    assert response.status_code == 404
    assert response.json()["detail"] == "Bed not found"
    assert stays(ward["patient"]) == []


def test_an_admitted_patient_cannot_be_admitted_again(admit, add_bed, bed_status):
    other_bed = add_bed("C-002")
    admit("ADM1")

    response = admit("ADM2", bed=other_bed)

    assert response.status_code == 409
    assert response.json()["detail"] == "This patient is already admitted"
    assert bed_status(other_bed) == "available"


def test_a_patient_admitted_without_a_bed_cannot_be_admitted_again(admit):
    assert admit("ADM1", bed=None).status_code == 201

    assert admit("ADM2").status_code == 409


def test_a_used_admission_number_leaves_the_bed_free(
    admit, add_patient, add_bed, bed_status
):
    other_bed = add_bed("C-002")
    admit("ADM1")

    assert admit("ADM1", patient=add_patient("PAT2"), bed=other_bed).status_code == 400
    assert bed_status(other_bed) == "available"


def test_discharging_frees_the_bed_for_the_next_patient(
    admit, discharge, add_patient, ward, bed_status
):
    stay = admit("ADM1").json()["id"]

    assert discharge(stay).status_code == 201

    assert bed_status(ward["bed"]) == "available"
    assert admit("ADM2", patient=add_patient("PAT2")).status_code == 201


def test_a_discharged_patient_can_be_admitted_again(admit, discharge):
    discharge(admit("ADM1").json()["id"])

    assert admit("ADM2", admission_date="2026-02-01").status_code == 201


def test_a_second_discharge_does_not_free_the_next_patients_bed(
    admit, discharge, add_patient, ward, bed_status
):
    first = admit("ADM1").json()["id"]
    discharge(first)
    admit("ADM2", patient=add_patient("PAT2"))

    assert discharge(first).status_code == 400
    assert bed_status(ward["bed"]) == "occupied"


def test_discharging_keeps_a_bed_under_maintenance(
    client, admin, admit, discharge, ward, bed_status
):
    stay = admit("ADM1").json()["id"]
    client.put(
        f"/api/resources/beds/{ward['bed']}", json={"status": "maintenance"}, headers=admin
    )

    assert discharge(stay).status_code == 201
    assert bed_status(ward["bed"]) == "maintenance"


def test_a_bed_shared_in_old_records_is_freed_by_the_last_discharge(
    admit, discharge, add_patient, ward, bed_status
):
    first = admit("ADM1").json()["id"]
    second = admit("ADM2", patient=add_patient("PAT2"), bed=None).json()["id"]
    change_old_record(second, bed_id=UUID(ward["bed"]))

    discharge(first)
    assert bed_status(ward["bed"]) == "occupied"

    discharge(second)
    assert bed_status(ward["bed"]) == "available"


@pytest.mark.parametrize("when", [
    {"discharge_date": "2026-01-04"},
    {"discharge_date": "2026-01-05", "discharge_time": "9:45"},
])
def test_a_discharge_before_the_admission_is_refused(
    admit, discharge, ward, bed_status, when
):
    stay = admit("ADM1").json()["id"]

    response = discharge(stay, **when)

    assert response.status_code == 400
    assert response.json()["detail"] == "The discharge is before the admission"
    assert bed_status(ward["bed"]) == "occupied"


def test_a_discharge_later_the_same_day_lasts_no_nights(admit, discharge):
    stay = admit("ADM1", admission_time="9:30").json()["id"]

    response = discharge(stay, discharge_date="2026-01-05", discharge_time="10:00")

    assert response.status_code == 201
    assert response.json()["length_of_stay"] == 0


def test_an_admission_in_the_future_is_refused(admit, ward, bed_status):
    response = admit("ADM1", admission_date=str(TODAY + timedelta(days=3)))

    assert response.status_code == 422
    assert bed_status(ward["bed"]) == "available"


def test_a_discharge_in_the_future_is_refused(admit, discharge, ward, bed_status):
    stay = admit("ADM1").json()["id"]

    assert discharge(stay, discharge_date=str(TODAY + timedelta(days=3))).status_code == 422
    assert bed_status(ward["bed"]) == "occupied"


def change_old_record(stay, **details):
    from app.database import SessionLocal
    from app.models.patient import Admission

    with SessionLocal() as db:
        for field, value in details.items():
            setattr(db.get(Admission, UUID(stay)), field, value)
        db.commit()


def test_an_old_stay_dated_in_the_future_can_be_discharged_on_that_date(
    admit, discharge, ward, bed_status
):
    stay = admit("ADM1").json()["id"]
    starts = TODAY + timedelta(days=4)
    change_old_record(stay, admission_date=starts)

    assert discharge(stay, discharge_date=str(TODAY)).status_code == 400
    assert discharge(stay, discharge_date=str(starts + timedelta(days=1))).status_code == 422

    response = discharge(stay, discharge_date=str(starts), discharge_time="11:00")

    assert response.status_code == 201
    assert response.json()["length_of_stay"] == 0
    assert bed_status(ward["bed"]) == "available"


def test_an_old_stay_in_a_bed_that_does_not_exist_can_be_discharged(admit, discharge):
    stay = admit("ADM1", bed=None).json()["id"]
    change_old_record(stay, bed_id=uuid4())

    assert discharge(stay).status_code == 201
    assert admit("ADM2").status_code == 201


def test_an_admitted_patient_cannot_be_deleted(client, admin, admit, discharge, ward):
    stay = admit("ADM1").json()["id"]
    path = f"/api/patients/{ward['patient']}"

    assert client.delete(path, headers=admin).status_code == 409

    discharge(stay)
    assert client.delete(path, headers=admin).status_code == 204


def test_the_bed_figures_and_the_occupancy_trend_agree(
    client, admin, admit, discharge, add_patient, add_bed, ward
):
    beds = [ward["bed"], add_bed("C-002"), add_bed("C-003"), add_bed("C-004")]

    def report(path):
        response = client.get(path, headers=admin)
        assert response.status_code == 200
        return response.json()

    def occupancy():
        department = ward["department"]
        trend = report("/api/analytics/trends/occupancy?days=7")[-1]
        assert trend["date"] == str(YESTERDAY)
        return {
            "trend": trend["value"],
            "dashboard": report("/api/analytics/dashboard")["current_occupancy_rate"],
            "resources": report("/api/analytics/resource-utilization")["bed_occupancy_rate"],
            "departments": report("/api/analytics/departments/performance")[0]["occupancy_rate"],
            "department": report(
                f"/api/resources/departments/{department}/utilization"
            )["bed_utilization"],
        }

    started = str(YESTERDAY - timedelta(days=2))
    admitted = [
        admit(f"ADM{number}", patient=add_patient(f"PAT{number}"), bed=bed,
              admission_date=started)
        for number, bed in enumerate(beds[:3], start=2)
    ]
    assert [response.status_code for response in admitted] == [201, 201, 201]
    assert admit("ADM5", bed=beds[0], admission_date=started).status_code == 409
    assert set(occupancy().values()) == {75.0}

    left = discharge(admitted[0].json()["id"], discharge_date=str(YESTERDAY))
    assert left.status_code == 201
    assert set(occupancy().values()) == {50.0}


def at_the_same_moment(first, second):
    from fastapi import HTTPException
    from sqlalchemy import event

    from app.database import SessionLocal

    results = {}

    def run(name, operation, db):
        try:
            asyncio.run(operation(db))
            results[name] = 201
        except HTTPException as refused:
            results[name] = refused.status_code
        finally:
            db.close()

    db, other_db = SessionLocal(), SessionLocal()
    waiting = Thread(target=run, args=("second", second, other_db))
    second_has_asked = Event()

    @event.listens_for(other_db, "do_orm_execute")
    def note_the_question(_):
        second_has_asked.set()

    @event.listens_for(db, "before_commit", once=True)
    def let_the_second_one_catch_up(_):
        waiting.start()
        assert second_has_asked.wait(timeout=30)
        waiting.join(timeout=0.5)

    run("first", first, db)
    waiting.join(timeout=30)
    return results


def admission_operation(ward, number, patient, bed):
    from app.api.patients import create_admission
    from app.schemas.patient import AdmissionCreate

    form = AdmissionCreate(**admission_form(ward, number, patient, bed))
    return lambda db: create_admission(UUID(patient), form, db, None)


def test_one_bed_asked_for_twice_at_once_goes_to_one_patient(ward, add_patient, stays):
    second = add_patient("PAT2")

    results = at_the_same_moment(
        admission_operation(ward, "ADM1", ward["patient"], ward["bed"]),
        admission_operation(ward, "ADM2", second, ward["bed"]),
    )

    assert results == {"first": 201, "second": 409}
    assert len(stays(ward["patient"])) == 1
    assert stays(second) == []


def test_one_patient_admitted_twice_at_once_gets_one_bed(ward, add_bed, stays, bed_status):
    other_bed = add_bed("C-002")

    results = at_the_same_moment(
        admission_operation(ward, "ADM1", ward["patient"], ward["bed"]),
        admission_operation(ward, "ADM2", ward["patient"], other_bed),
    )

    assert results == {"first": 201, "second": 409}
    assert len(stays(ward["patient"])) == 1
    assert bed_status(other_bed) == "available"


def test_one_stay_discharged_twice_at_once_ends_once(admit):
    from app.api.patients import create_discharge
    from app.schemas.patient import DischargeCreate

    stay = admit("ADM1").json()["id"]
    form = DischargeCreate(**discharge_form(stay))

    def leave(db):
        return create_discharge(UUID(stay), form, db, None)

    assert at_the_same_moment(leave, leave) == {"first": 201, "second": 400}


def test_a_refusal_lets_go_of_the_bed_before_it_answers(admit, add_patient, add_bed, ward):
    from fastapi import HTTPException

    from app.database import SessionLocal

    admit("ADM1")
    ask_again = admission_operation(ward, "ADM2", add_patient("PAT2"), ward["bed"])

    with SessionLocal() as db:
        with pytest.raises(HTTPException):
            asyncio.run(ask_again(db))

        assert admit("ADM3", patient=add_patient("PAT3"), bed=add_bed("C-002")).status_code == 201
