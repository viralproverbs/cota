import pytest

from cota_pipeline import SEED_DIR
from cota_pipeline.readings import load_wide_csv, long_from_wide
from cota_pipeline.run_all import run


@pytest.fixture(scope="session")
def seed_run(tmp_path_factory):
    out = tmp_path_factory.mktemp("run")
    long = long_from_wide(load_wide_csv(SEED_DIR / "data" / "gauges" / "stations_daily.csv"), "dmh")
    summ = run(long, str(out), inputs_dir=SEED_DIR / "pipeline")
    return out, summ


