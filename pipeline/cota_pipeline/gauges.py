"""The gauges Cota models and maps: names, position, distance along the river, datum, record."""
from __future__ import annotations

import json

from . import DATA_DIR

with open(DATA_DIR / "gauges.json", encoding="utf-8") as f:
    _G = json.load(f)

OFFSET_DEM_MINUS_LOCAL: float = _G["offset_dem_minus_local"]
OFFSET_SOURCE: str = _G["offset_source"]
GAUGES: dict[str, dict] = _G["gauges"]  # id -> {name, lat, lon, chainage, zero, zero_source, record, record_date, record_since, short_record}


def name_of(g: str) -> str:
    return GAUGES[g]["name"]


def record_of(g: str) -> tuple[float, str]:
    return GAUGES[g]["record"], GAUGES[g]["record_date"]


def by_chainage(desc: bool = True) -> list[tuple[str, dict]]:
    return sorted(GAUGES.items(), key=lambda kv: (-1 if desc else 1) * kv[1]["chainage"])
