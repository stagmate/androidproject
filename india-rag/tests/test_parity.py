"""The agent must report exactly what the dashboards show: compare against the dashboards' JavaScript."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

from indiarag.analytics import gap_closed

pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")


@pytest.fixture(scope="module")
def js(cfg):
    out = subprocess.run(["node", str(Path(__file__).with_name("js_reference.mjs")), cfg["paths"]["data_dir"]],
                         capture_output=True, text=True, check=True).stdout
    return json.loads(out)


def test_sdg_scores_match_dashboard(js, an):
    py = an.sdg_all()["states"]
    assert set(py) == set(js["sdg"])
    for s, v in js["sdg"].items():
        assert py[s]["composite"] == pytest.approx(v["composite"], abs=1e-9), s
        for g, gv in v["goals"].items():
            assert py[s]["goals"][int(g)]["s5"] == pytest.approx(gv["s5"], abs=1e-9) if gv["s5"] is not None else py[s]["goals"][int(g)]["s5"] is None
            if gv["s4"] is None:
                assert py[s]["goals"][int(g)]["s4"] is None, (s, g)
            else:
                assert py[s]["goals"][int(g)]["s4"] == pytest.approx(gv["s4"], abs=1e-9)


def test_scheme_gap_closed_matches_dashboard(js, data):
    for s in data.config["schemes"]:
        for state, v in data.states.items():
            vals = v.get(s["ind"])
            py = gap_closed(vals[1], vals[0], s) if vals else None
            ref = js["schemes"][s["id"]][state]
            assert (py is None and ref is None) or py == pytest.approx(ref, rel=1e-12), (s["id"], state)
