import json

import pytest

from tests.parity import RECORDING, all_operations, case_files, recorded_outcomes, run_case, write_case


@pytest.mark.parametrize("path", case_files(), ids=lambda path: path.stem)
def test_case_gives_the_recorded_answers(client, login, path):
    from app.main import app

    case = json.loads(path.read_text(encoding="utf-8"))
    run_case(client, login, app, case)
    if RECORDING:
        write_case(path, case)


def test_every_operation_has_a_success_and_a_refusal():
    from app.main import app

    outcomes = recorded_outcomes(app)
    missing = [
        f"{operation}: {kind}"
        for operation in sorted(all_operations(app))
        for kind in ("success", "refusal")
        if kind not in outcomes.get(operation, set())
    ]
    assert not missing
