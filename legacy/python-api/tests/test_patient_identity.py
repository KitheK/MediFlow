import logging
from datetime import date, timedelta

PERSON = {
    "patient_id": "PAT100", "first_name": "Zola", "last_name": "Mwangi",
    "date_of_birth": "1980-02-03", "gender": "female",
}


def register(client, admin, **details):
    return client.post("/api/patients/", json={**PERSON, **details}, headers=admin)


def test_same_name_and_birth_date_asks_for_confirmation(client, admin):
    assert register(client, admin).status_code == 201
    asked = register(client, admin, patient_id="PAT101")
    assert asked.status_code == 409
    assert "Zola" not in asked.text and "Mwangi" not in asked.text
    confirmed = register(client, admin, patient_id="PAT101", confirm_duplicate=True)
    assert confirmed.status_code == 201


def test_name_match_ignores_case_and_spaces(client, admin):
    register(client, admin)
    asked = register(client, admin, patient_id="PAT101", first_name=" ZOLA ", last_name="mwangi")
    assert asked.status_code == 409


def test_other_birth_date_is_not_a_duplicate(client, admin):
    register(client, admin)
    assert register(client, admin, patient_id="PAT101", date_of_birth="1981-02-03").status_code == 201


def test_deleted_patient_is_not_a_duplicate(client, admin):
    first = register(client, admin).json()
    assert client.delete(f"/api/patients/{first['id']}", headers=admin).status_code == 204
    assert register(client, admin, patient_id="PAT101").status_code == 201


def test_birth_date_in_the_future_is_refused(client, admin):
    tomorrow = (date.today() + timedelta(days=2)).isoformat()
    assert register(client, admin, date_of_birth=tomorrow).status_code == 422
    assert register(client, admin, date_of_birth=date.today().isoformat()).status_code == 201


def test_outdated_save_returns_409_and_changes_nothing(client, admin):
    patient = register(client, admin).json()
    assert patient["version"] == 1
    path = f"/api/patients/{patient['id']}"
    saved = client.put(path, json={"version": 1, "phone": "111"}, headers=admin)
    assert saved.status_code == 200
    assert saved.json()["version"] == 2
    stale = client.put(path, json={"version": 1, "phone": "222"}, headers=admin)
    assert stale.status_code == 409
    current = client.get(path, headers=admin).json()
    assert current["phone"] == "111"
    assert current["version"] == 2


def test_save_without_a_version_is_refused(client, admin):
    patient = register(client, admin).json()
    refused = client.put(f"/api/patients/{patient['id']}", json={"phone": "1"}, headers=admin)
    assert refused.status_code == 422


def test_search_by_name_in_the_body(client, admin):
    register(client, admin)
    register(client, admin, patient_id="PAT101", first_name="Other", last_name="Person")
    found = client.post("/api/patients/search", json={"name": "mwang"}, headers=admin)
    assert found.status_code == 200
    assert [p["patient_id"] for p in found.json()] == ["PAT100"]


def test_search_leaves_no_name_in_the_log(client, admin, caplog):
    register(client, admin)
    with caplog.at_level(logging.DEBUG):
        client.post("/api/patients/search", json={"name": "Mwangi"}, headers=admin)
    assert "Mwangi" not in caplog.text


def test_name_in_the_address_is_refused(client, admin):
    register(client, admin)
    refused = client.get("/api/patients/?search=Nobody", headers=admin)
    assert refused.status_code == 400


def test_search_of_only_spaces_is_refused(client, admin):
    register(client, admin)
    refused = client.post("/api/patients/search", json={"name": "   "}, headers=admin)
    assert refused.status_code == 422
