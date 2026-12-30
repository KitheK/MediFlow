use chrono::{NaiveDate, TimeZone, Utc};
use patients::today_furthest_ahead;

fn day(y: i32, m: u32, d: u32) -> NaiveDate {
    NaiveDate::from_ymd_opt(y, m, d).unwrap()
}

#[test]
fn a_birth_date_uses_today_in_utc_plus_14() {
    let late = Utc.with_ymd_and_hms(2026, 1, 1, 11, 0, 0).unwrap();
    assert_eq!(today_furthest_ahead(late), day(2026, 1, 2));
    let early = Utc.with_ymd_and_hms(2026, 1, 1, 9, 0, 0).unwrap();
    assert_eq!(today_furthest_ahead(early), day(2026, 1, 1));
}
