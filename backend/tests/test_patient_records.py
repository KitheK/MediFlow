def test_admission_keeps_its_type_and_time(client, admin, post, ward):
    patient = ward["patient"]

    post(f"/api/patients/{patient}/admissions", {
        "patient_id": patient, "department_id": ward["department"], "bed_id": ward["bed"],
        "admission_number": "ADM000001", "admission_date": "2026-01-05",
        "admission_time": "10:30", "admission_type": "urgent",
    })

    [admission] = client.get(f"/api/patients/{patient}/admissions", headers=admin).json()
    assert admission["admission_type"] == "urgent"
    assert admission["admission_time"] == "10:30"


def test_discharge_works_out_length_of_stay(post, ward):
    patient = ward["patient"]
    admission = post(f"/api/patients/{patient}/admissions", {
        "patient_id": patient, "department_id": ward["department"],
        "admission_number": "ADM000001", "admission_date": "2026-01-05",
        "admission_time": "10:30", "admission_type": "elective",
    })

    discharge = post(f"/api/patients/admissions/{admission['id']}/discharge", {
        "admission_id": admission["id"], "discharge_date": "2026-01-09",
        "discharge_time": "09:00", "discharge_status": "home",
    })

    assert discharge["length_of_stay"] == 4


def test_outcome_is_saved_with_its_details(client, admin, post, ward):
    patient = ward["patient"]

    post(f"/api/patients/{patient}/outcomes", {
        "patient_id": patient, "outcome_type": "improved", "outcome_date": "2026-01-09",
        "recovery_time_days": 12, "treatment_success": True, "complications": "Mild fever",
        "follow_up_required": True, "follow_up_date": "2026-02-01", "notes": "Review meds",
    })

    [outcome] = client.get(f"/api/patients/{patient}/outcomes", headers=admin).json()
    assert outcome["outcome_type"] == "improved"
    assert outcome["recovery_time_days"] == 12
    assert outcome["treatment_success"] is True
    assert outcome["complications"] == "Mild fever"
    assert outcome["follow_up_date"] == "2026-02-01"
    assert outcome["notes"] == "Review meds"


def test_readmission_is_saved_against_the_original_stay(post, ward):
    patient = ward["patient"]
    admission = post(f"/api/patients/{patient}/admissions", {
        "patient_id": patient, "department_id": ward["department"],
        "admission_number": "ADM000001", "admission_date": "2026-01-05",
        "admission_time": "10:30", "admission_type": "urgent",
    })

    readmission = post(f"/api/patients/{patient}/readmissions", {
        "patient_id": patient, "original_admission_id": admission["id"],
        "readmission_date": "2026-01-20", "days_since_discharge": 11,
        "readmission_reason": "infection", "readmission_department_id": ward["department"],
        "severity_score": 4, "preventable": True,
    })

    assert readmission["original_admission_id"] == admission["id"]
    assert readmission["readmission_reason"] == "infection"
    assert readmission["days_since_discharge"] == 11
    assert readmission["preventable"] is True


def test_satisfaction_survey_is_saved_with_its_scores(post, ward):
    patient = ward["patient"]

    survey = post(f"/api/patients/{patient}/satisfaction", {
        "patient_id": patient, "survey_date": "2026-01-10", "overall_satisfaction": 4,
        "care_quality": 5, "communication": 3, "would_recommend": True,
        "comments": "Kind staff",
    })

    assert survey["overall_satisfaction"] == 4
    assert survey["care_quality"] == 5
    assert survey["communication"] == 3
    assert survey["would_recommend"] is True
    assert survey["comments"] == "Kind staff"
