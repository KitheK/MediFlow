import json
import os
import re
from pathlib import Path

CASES = Path(__file__).resolve().parents[3] / "tests" / "parity" / "cases"
UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
MOMENT = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}")
RECORDING = os.environ.get("PARITY_RECORD") == "1"
MASKED_FIELDS = {"access_token": "<token>", "last_login": "<day>", "date": "<day>"}


def case_files():
    return sorted(CASES.glob("*.json"))


def fill(value, saved):
    if isinstance(value, str):
        for name, found in saved.items():
            value = value.replace("{" + name + "}", found)
        return value
    if isinstance(value, list):
        return [fill(item, saved) for item in value]
    if isinstance(value, dict):
        return {key: fill(item, saved) for key, item in value.items()}
    return value


def mask(value):
    if isinstance(value, str):
        if UUID.match(value):
            return "<id>"
        if MOMENT.match(value):
            return "<time>"
        return value
    if isinstance(value, list):
        return [mask(item) for item in value]
    if isinstance(value, dict):
        return {
            key: MASKED_FIELDS[key] if key in MASKED_FIELDS and item is not None else mask(item)
            for key, item in value.items()
        }
    return value


def operations(app):
    return [
        (method.upper(), template)
        for template, methods in app.openapi()["paths"].items()
        for method in methods
    ]


def operation_of(app, method, path):
    path = path.split("?")[0]
    for found_method, template in operations(app):
        pattern = re.sub(r"\{[^/]+\}", "[^/]+", template)
        if found_method == method and re.fullmatch(pattern, path):
            return f"{method} {template}"
    return None


def all_operations(app):
    return {f"{method} {template}" for method, template in operations(app)}


def recorded_outcomes(app):
    outcomes = {}
    for path in case_files():
        for step in json.loads(path.read_text(encoding="utf-8"))["steps"]:
            kind = "success" if step["status"] < 400 else "refusal"
            method = "GET" if step["status"] == 405 else step["method"]
            outcomes.setdefault(operation_of(app, method, step["path"]), set()).add(kind)
    return outcomes


def run_case(client, login, app, case):
    saved = {}
    tokens = {role: login(role) for role in case.get("roles", [])}
    for step in case["steps"]:
        path = fill(step["path"], saved)
        headers = tokens[step["as"]] if "as" in step else {}
        arguments = {"headers": headers}
        if "json" in step:
            arguments["json"] = fill(step["json"], saved)
        if "form" in step:
            arguments["data"] = step["form"]
        response = client.request(step["method"], path, **arguments)
        body = mask(response.json()) if response.content else None
        if step.get("unordered"):
            body = sorted(body, key=lambda item: json.dumps(item, sort_keys=True))
        if RECORDING:
            step["status"] = response.status_code
            step["body"] = body
        else:
            assert response.status_code == step["status"], (step, response.text)
            assert body == step["body"], step
        for name, field in step.get("save", {}).items():
            saved[name] = response.json()[field]
        assert operation_of(app, step["method"], path) or not path.startswith("/api"), step


def write_case(path, case):
    steps = ",\n".join("    " + json.dumps(step) for step in case["steps"])
    path.write_text(
        '{\n  "roles": ' + json.dumps(case["roles"]) + ',\n  "steps": [\n' + steps + "\n  ]\n}\n",
        encoding="utf-8",
    )
