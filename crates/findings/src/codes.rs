pub const SYSTEM: &str = "mediflow-sample";

const CONDITIONS: [&str; 4] = [
    "CON-ASTHMA",
    "CON-DIABETES2",
    "CON-HYPERTENSION",
    "CON-ANEMIA",
];
const PROCEDURES: [&str; 3] = ["PRO-APPENDECTOMY", "PRO-CHEST-XRAY", "PRO-SUTURING"];
const VACCINES: [&str; 4] = ["VAC-MMR", "VAC-TETANUS", "VAC-INFLUENZA", "VAC-COVID19"];
const TESTS: [&str; 4] = ["TST-CBC", "TST-GLUCOSE", "TST-CREATININE", "TST-CRP"];

pub fn known(kind: &str, system: &str, value: &str) -> bool {
    let list: &[&str] = match kind {
        "condition" => &CONDITIONS,
        "procedure" => &PROCEDURES,
        "vaccination" => &VACCINES,
        _ => &TESTS,
    };
    system == SYSTEM && list.contains(&value)
}
