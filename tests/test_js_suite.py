import shutil, subprocess
from pathlib import Path
import pytest

@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_javascript_unit_tests_pass():
    root = Path(__file__).resolve().parent.parent
    r = subprocess.run(["node", "--test", *map(str, sorted((root / "tests" / "js").glob("*.test.js")))], capture_output=True, text=True)
    assert r.returncode == 0, r.stdout[-3000:] + r.stderr[-1000:]
