"""Cota pipeline.

Pure computation, no network except in `dmh` (readings) and `inputs` (rain, Paraná, El Niño).
Same inputs, same seed, same outputs: the regression test in tests/ asserts the 18 Dec 2026 run.
"""
from pathlib import Path

PKG_DIR = Path(__file__).resolve().parent
PIPELINE_DIR = PKG_DIR.parent
DATA_DIR = PIPELINE_DIR / "data"
INPUTS_DIR = PIPELINE_DIR / "inputs"
REPO_DIR = PIPELINE_DIR.parent
SEED_DIR = REPO_DIR / "cota-seed"

__version__ = "0.1.0"
