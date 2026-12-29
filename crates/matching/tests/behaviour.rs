use chrono::NaiveDate;
use matching::{Prepared, Record, Verdict, score};
use uuid::Uuid;

fn person(given: &str, family: &str, birth: (i32, u32, u32), address: &str) -> Prepared {
    Prepared::new(&Record {
        id: Uuid::now_v7(),
        given_name: given.into(),
        family_name: family.into(),
        birth_date: NaiveDate::from_ymd_opt(birth.0, birth.1, birth.2).unwrap(),
        address: address.into(),
    })
}

fn verdict(a: &Prepared, b: &Prepared) -> Verdict {
    score(a, b).verdict
}

#[test]
fn the_same_record_matches() {
    let a = person("Maria", "Novak", (1980, 5, 17), "4 Mill Street, Aldwick");
    assert_eq!(verdict(&a, &a), Verdict::Match);
}

#[test]
fn case_accents_and_spacing_do_not_matter() {
    let a = person("Maria", "Novák", (1980, 5, 17), "4 Mill Street, Aldwick");
    let b = person(
        " MARIA ",
        "novak",
        (1980, 5, 17),
        "4  mill street,   aldwick",
    );
    assert_eq!(verdict(&a, &b), Verdict::Match);
}

#[test]
fn a_move_does_not_stop_a_match() {
    let a = person("Maria", "Novak", (1980, 5, 17), "4 Mill Street, Aldwick");
    let b = person("Maria", "Novak", (1980, 5, 17), "90 Lake Street, Carrow");
    assert_eq!(verdict(&a, &b), Verdict::Match);
}

#[test]
fn swapped_names_match() {
    let a = person("Maria", "Novak", (1980, 5, 17), "4 Mill Street, Aldwick");
    let b = person("Novak", "Maria", (1980, 5, 17), "4 Mill Street, Aldwick");
    assert_eq!(verdict(&a, &b), Verdict::Match);
}

#[test]
fn a_swapped_day_and_month_still_matches() {
    let a = person("Maria", "Novak", (1980, 5, 7), "4 Mill Street, Aldwick");
    let b = person("Maria", "Novak", (1980, 7, 5), "4 Mill Street, Aldwick");
    assert_eq!(verdict(&a, &b), Verdict::Match);
}

#[test]
fn a_birth_date_off_by_one_field_goes_to_a_person() {
    let a = person("Maria", "Novak", (1980, 5, 17), "4 Mill Street, Aldwick");
    let b = person("Maria", "Novak", (1980, 5, 18), "4 Mill Street, Aldwick");
    assert_eq!(verdict(&a, &b), Verdict::Unsure);
}

#[test]
fn a_father_and_son_with_one_name_never_match() {
    let a = person("Karl", "Weber", (1950, 3, 2), "7 Park Street, Hartley");
    let b = person("Karl", "Weber", (1978, 3, 2), "7 Park Street, Hartley");
    assert_eq!(verdict(&a, &b), Verdict::NoMatch);
}

#[test]
fn different_birth_dates_never_match() {
    let a = person("Maria", "Novak", (1980, 5, 17), "4 Mill Street, Aldwick");
    let b = person("Maria", "Novak", (1981, 6, 18), "4 Mill Street, Aldwick");
    assert_eq!(verdict(&a, &b), Verdict::NoMatch);
}

#[test]
fn siblings_with_different_given_names_never_match() {
    let a = person("Maria", "Novak", (2010, 5, 17), "4 Mill Street, Aldwick");
    let b = person("Jonas", "Novak", (2010, 5, 17), "4 Mill Street, Aldwick");
    assert_ne!(verdict(&a, &b), Verdict::Match);
}

#[test]
fn empty_addresses_do_not_panic_or_match_each_other_alone() {
    let a = person("Maria", "Novak", (1980, 5, 17), "");
    let b = person("Jonas", "Weber", (1980, 5, 17), "");
    assert_eq!(verdict(&a, &b), Verdict::NoMatch);
}

#[test]
fn the_order_of_the_two_records_does_not_matter() {
    let a = person("Maria", "Novak", (1980, 5, 17), "4 Mill Street, Aldwick");
    let b = person("Marie", "Novack", (1980, 5, 17), "9 Lake Street, Carrow");
    assert_eq!(score(&a, &b), score(&b, &a));
}

#[test]
fn possible_twins_always_go_to_a_person() {
    for (one, other) in [
        ("Maria", "Marta"),
        ("Marc", "Marco"),
        ("Christian", "Christina"),
        ("Twin A", "Twin B"),
        ("Maria", "Jonas"),
    ] {
        let a = person(one, "Novak", (2010, 5, 17), "4 Mill Street, Aldwick");
        let b = person(other, "Novak", (2010, 5, 17), "4 Mill Street, Aldwick");
        assert_eq!(verdict(&a, &b), Verdict::Unsure, "{one} and {other}");
    }
}

#[test]
fn twins_who_moved_apart_are_not_joined() {
    let a = person("Maria", "Novak", (1980, 5, 17), "4 Mill Street, Aldwick");
    let b = person("Marta", "Novak", (1980, 5, 17), "90 Lake Street, Carrow");
    assert_eq!(verdict(&a, &b), Verdict::Unsure);
}

#[test]
fn possible_twins_without_an_address_go_to_a_person() {
    let a = person("Aisha", "Novak", (2010, 5, 17), "");
    let b = person("Cyrus", "Novak", (2010, 5, 17), "");
    assert_eq!(verdict(&a, &b), Verdict::Unsure);
}

#[test]
fn swapped_names_join_only_when_both_are_exact_in_either_order() {
    let a = person("Maria", "Novak", (1980, 5, 17), "4 Mill Street, Aldwick");
    for (given, family) in [("Novak", "Marta"), ("Novka", "Maria")] {
        let b = person(given, family, (1980, 5, 17), "4 Mill Street, Aldwick");
        assert_eq!(verdict(&a, &b), Verdict::Unsure, "{given} {family}");
        assert_eq!(score(&a, &b), score(&b, &a), "{given} {family}");
    }
}

#[test]
fn two_unnamed_newborns_go_to_a_person() {
    let a = person("", "Novak", (2026, 12, 1), "4 Mill Street, Aldwick");
    let b = person("", "Novak", (2026, 12, 1), "4 Mill Street, Aldwick");
    assert_eq!(verdict(&a, &b), Verdict::Unsure);
}

#[test]
fn a_typing_mistake_in_the_family_name_still_matches() {
    let a = person("Maria", "Novak", (1980, 5, 17), "4 Mill Street, Aldwick");
    let b = person("Maria", "Novka", (1980, 5, 17), "4 Mill Street, Aldwick");
    assert_eq!(verdict(&a, &b), Verdict::Match);
}
