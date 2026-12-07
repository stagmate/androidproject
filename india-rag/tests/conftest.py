import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT.parent))

from indiarag.analytics import Analytics  # noqa: E402
from indiarag.config import load_config  # noqa: E402
from indiarag.data import Data  # noqa: E402


@pytest.fixture(scope="session")
def cfg():
    return load_config()


@pytest.fixture(scope="session")
def data(cfg):
    return Data(cfg["paths"]["data_dir"])


@pytest.fixture(scope="session")
def an(data):
    return Analytics(data)
