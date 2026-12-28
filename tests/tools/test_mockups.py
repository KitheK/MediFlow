import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
FOLDER = ROOT / "docs/design/mockups"
PAGES = ["care-decision", "first-sign-in", "icons-and-colours", "patient-home", "patient-record",
         "staff-dashboard"]


@pytest.mark.parametrize("name", PAGES)
def test_a_mockup_opens_alone_and_calls_nothing_outside(name):
    page = (FOLDER / f"{name}.html").read_text(encoding="utf-8")
    assert not re.search(r"<script|https?://|\{\{|<(x-dc|helmet|sc-)|onclick=", page, re.I)
    for link in re.findall(r'(?:href|src)="([^"#]+)"', page):
        assert (FOLDER / link).is_file(), link


def test_every_mockup_is_listed():
    listed = (FOLDER / "README.md").read_text(encoding="utf-8")
    assert sorted(p.stem for p in FOLDER.glob("*.html")) == PAGES
    assert all(f"]({name}.html)" in listed for name in PAGES)


@pytest.mark.parametrize("lane", ["staff-web", "patient-web", "mobile"])
def test_the_lanes_that_build_pages_are_told_to_follow_them(lane):
    assert "docs/design/mockups/README.md" in (ROOT / f"lanes/{lane}/AGENTS.md").read_text(encoding="utf-8")
