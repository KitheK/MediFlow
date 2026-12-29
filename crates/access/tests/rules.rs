use access::{Actor, Role, Service, allow, allow_service};
use uuid::Uuid;

fn staff(role: Role, hospital: Uuid) -> Actor {
    Actor {
        person: Uuid::now_v7(),
        role,
        hospital: Some(hospital),
        emergency_reason: None,
    }
}

#[test]
fn a_listed_role_is_allowed_and_another_is_not() {
    let here = Uuid::now_v7();
    assert!(allow(&staff(Role::Nurse, here), "get_patient", Some(here)).is_ok());
    assert!(allow(&staff(Role::Viewer, here), "archive_patient", Some(here)).is_err());
}

#[test]
fn a_nurse_cannot_open_a_record_at_another_hospital() {
    let nurse = staff(Role::Nurse, Uuid::now_v7());
    assert!(allow(&nurse, "get_patient", Some(Uuid::now_v7())).is_err());
}

#[test]
fn a_nurse_with_no_hospital_cannot_open_a_hospital_record() {
    let mut nurse = staff(Role::Nurse, Uuid::now_v7());
    nurse.hospital = None;
    assert!(allow(&nurse, "get_patient", Some(Uuid::now_v7())).is_err());
}

#[test]
fn emergency_access_needs_a_reason() {
    for reason in ["", "   "] {
        let here = Uuid::now_v7();
        let mut doctor = staff(Role::Doctor, here);
        assert!(allow(&doctor, "get_patient", Some(here)).is_ok());
        doctor.emergency_reason = Some(reason.into());
        assert!(allow(&doctor, "get_patient", Some(here)).is_err());
    }
}

#[test]
fn a_reason_alone_opens_nothing_until_use_can_be_recorded() {
    for role in [
        Role::Doctor,
        Role::Nurse,
        Role::Manager,
        Role::Analyst,
        Role::Viewer,
    ] {
        let mut actor = staff(role, Uuid::now_v7());
        actor.emergency_reason = Some("collapsed on arrival".into());
        for operation in [
            "get_patient",
            "change_patient",
            "archive_patient",
            "list_people",
        ] {
            assert!(allow(&actor, operation, Some(Uuid::now_v7())).is_err());
        }
    }
}

#[test]
fn admin_and_own_hospital_still_work() {
    let here = Uuid::now_v7();
    assert!(
        allow(
            &staff(Role::Admin, here),
            "get_patient",
            Some(Uuid::now_v7())
        )
        .is_ok()
    );
    assert!(allow(&staff(Role::Manager, here), "list_people", Some(here)).is_ok());
}

#[test]
fn emergency_access_does_not_widen_the_role() {
    let mut viewer = staff(Role::Viewer, Uuid::now_v7());
    viewer.emergency_reason = Some("collapsed on arrival".into());
    assert!(allow(&viewer, "archive_patient", None).is_err());
}

#[test]
fn an_operation_with_no_rule_is_refused_for_everyone() {
    let admin = staff(Role::Admin, Uuid::now_v7());
    assert!(allow(&admin, "not_an_operation", None).is_err());
    let service = Service {
        name: "core".into(),
    };
    assert!(allow_service(&service, "not_an_operation").is_err());
}

#[test]
fn an_internal_operation_accepts_only_the_named_service() {
    let named = Service {
        name: "worker".into(),
    };
    let other = Service {
        name: "pass".into(),
    };
    assert!(allow_service(&named, "receive_event").is_ok());
    assert!(allow_service(&other, "receive_event").is_err());
    let nurse = staff(Role::Nurse, Uuid::now_v7());
    assert!(allow(&nurse, "receive_event", None).is_err());
}

#[test]
fn a_service_cannot_use_a_person_operation() {
    let service = Service {
        name: "worker".into(),
    };
    assert!(allow_service(&service, "get_patient").is_err());
}
