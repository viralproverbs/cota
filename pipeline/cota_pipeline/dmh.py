"""Gauge readings from the DMH, with the community mirror as fallback.

Primary   https://www.meteorologia.gov.py/nivel-rio/indexconvencional.php
          One HTML table per river (headings "RIO PARAGUAY", "RIO PARANA", ...). Each row: station name, date
          (dd-mm-yyyy, Asunción time), level ("7.70 m"), daily change ("20 cm", "-1 cm"), historic minimum and
          maximum ("9.01m --> 29-05-1983") and a link vermas_convencional.php?code=<id> to the station's history
          (two-column rows date / level, paged with ?page=N). Updated once a day in the morning; Brazilian
          stations lag a day.
Fallback  https://raw.githubusercontent.com/zezzi01/monitor-rio/main/public/data/history/<station>.json
          {"readings": [{"date": "2026-12-18", "level": 7.7}, ...]}, the same shape as supabase/seed/mirror_history/.

Station ids are the mirror's slugs (accents stripped, lower case, non-alphanumerics to "-"), which are also the
ids in pipeline/data/gauges.json. Output rows are `station, date, level, source` as readings.py expects.
"""
from __future__ import annotations

import argparse
import json
import logging
import os
import re
import time
import unicodedata
from pathlib import Path

import pandas as pd
import requests

log = logging.getLogger("cota.dmh")

DMH_URL = "https://www.meteorologia.gov.py/nivel-rio/indexconvencional.php"
DMH_HISTORY_URL = "https://www.meteorologia.gov.py/nivel-rio/vermas_convencional.php"
MIRROR_URL = "https://raw.githubusercontent.com/zezzi01/monitor-rio/main/public/data/history/{station}.json"
USER_AGENT = "Cota flood app (open data, github.com/viralproverbs/cota)"
TIMEOUT = 20
RETRIES = 2
MIN_INTERVAL = 1.0  # seconds between requests, politeness

_RIVER = {"RIO PARAGUAY": "Paraguay", "RIO PARANA": "Paraná", "RIO PILCOMAYO": "Pilcomayo", "RIO TEBICUARY": "Tebicuary", "RIO NEGRO": "Negro"}


def slug(name: str) -> str:
    """'Puerto Ladario - Brasil' -> 'puerto-ladario-brasil', as the mirror names its files."""
    s = unicodedata.normalize("NFD", name)
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn").lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


# ---------------------------------------------------------------- parsing (pure, tested on fixtures)
_TAG = re.compile(r"<[^>]*>")
_NUM = re.compile(r"[-+]?\d+(?:[.,]\d+)?")


def _clean(s: str) -> str:
    s = _TAG.sub(" ", s).replace("&nbsp;", " ").replace("&#160;", " ").replace("&amp;", "&").replace("&minus;", "-")
    return re.sub(r"\s+", " ", s).strip()


def _date_iso(s: str) -> str | None:
    m = re.search(r"(\d{2})[-/](\d{2})[-/](\d{4})", s)
    if not m:
        return None
    iso = f"{m.group(3)}-{m.group(2)}-{m.group(1)}"
    try:
        return str(pd.Timestamp(iso).date())
    except ValueError:
        return None


def _metres(s: str) -> float | None:
    """'7.70 m' -> 7.7; '770 cm' -> 7.7; '7,70' -> 7.7."""
    m = _NUM.search(s)
    if not m:
        return None
    v = float(m.group(0).replace(",", "."))
    if re.search(r"\bcm\b", s, re.I):
        v /= 100
    return v


def _extreme(s: str) -> tuple[float, str] | None:
    """'9.01m --> 29-05-1983' -> (9.01, '1983-05-29')."""
    d = _date_iso(s)
    m = re.match(r"\s*([-+]?\d+(?:[.,]\d+)?)\s*m\b", s, re.I)
    if d and m:
        return float(m.group(1).replace(",", ".")), d
    return None


def parse_index(html: str) -> list[dict]:
    """Every station row of the river-level page.

    Returns dicts: station, name, river, date, level, change_m, min_m, min_date, max_m, max_date, code.
    """
    heads = [(m.start(), _clean(m.group(1)).upper()) for m in re.finditer(r"<h[1-6]\b[^>]*>([\s\S]*?)</h[1-6]>", html, re.I)]
    rows = []
    for row in re.finditer(r"<tr\b[^>]*>([\s\S]*?)</tr>", html, re.I):
        cells = [_clean(c) for c in re.findall(r"<t[dh]\b[^>]*>([\s\S]*?)</t[dh]>", row.group(1), re.I)]
        if len(cells) < 4:
            continue
        date = _date_iso(cells[1])
        level = _metres(cells[2])
        if not date or not cells[0] or level is None:
            continue
        river_head = [t for p, t in heads if p < row.start() and t.startswith(("RIO ", "RÍO "))]
        river = _RIVER.get(river_head[-1], river_head[-1].split(" ", 1)[1].title()) if river_head else None
        change = _metres(cells[3]) if len(cells) > 3 else None
        mn = _extreme(cells[4]) if len(cells) > 4 else None
        mx = _extreme(cells[5]) if len(cells) > 5 else None
        code = re.search(r"code=(\d+)", row.group(1))
        rows.append(dict(station=slug(cells[0]), name=cells[0], river=river, date=date, level=level, change_m=change,
                         min_m=mn[0] if mn else None, min_date=mn[1] if mn else None,
                         max_m=mx[0] if mx else None, max_date=mx[1] if mx else None,
                         code=code.group(1) if code else None))
    if len(rows) < 20:
        raise ValueError(f"DMH page structure changed or incomplete: {len(rows)} station rows")
    if len({r["station"] for r in rows}) != len(rows):
        raise ValueError("DMH page lists a station twice")
    return rows


def parse_history(html: str) -> list[tuple[str, float]]:
    """A station's vermas_convencional.php page: two-column rows date / level -> [(iso date, metres)]."""
    out = []
    for row in re.finditer(r"<tr\b[^>]*>([\s\S]*?)</tr>", html, re.I):
        cells = [_clean(c) for c in re.findall(r"<t[dh]\b[^>]*>([\s\S]*?)</t[dh]>", row.group(1), re.I)]
        if len(cells) != 2:
            continue
        d = _date_iso(cells[0])
        v = _metres(cells[1])
        if d and v is not None:
            out.append((d, v))
    return out


def parse_mirror(doc: dict, station: str) -> pd.DataFrame:
    rows = [(station, pd.Timestamp(r["date"]), float(r["level"]), "mirror") for r in doc.get("readings", []) if r.get("level") is not None]
    return pd.DataFrame(rows, columns=["station", "date", "level", "source"])


def to_long(rows: list[dict], source: str = "dmh") -> pd.DataFrame:
    return pd.DataFrame([(r["station"], pd.Timestamp(r["date"]), float(r["level"]), source) for r in rows],
                        columns=["station", "date", "level", "source"])


# ---------------------------------------------------------------- fetching (network)
class Client:
    """One polite HTTP client: User-Agent, timeout, retries with backoff, at most one request per second."""

    def __init__(self, session: requests.Session | None = None):
        self.session = session or requests.Session()
        self.session.headers.update({"User-Agent": USER_AGENT, "Accept-Language": "es-PY,es;q=0.9"})
        self._last = 0.0

    def get(self, url: str, **params) -> str:
        err: Exception | None = None
        for attempt in range(RETRIES + 1):
            wait = MIN_INTERVAL - (time.monotonic() - self._last)
            if wait > 0:
                time.sleep(wait)
            try:
                self._last = time.monotonic()
                r = self.session.get(url, params=params or None, timeout=TIMEOUT)
                r.raise_for_status()
                return r.text
            except requests.RequestException as e:  # pragma: no cover - timing dependent
                err = e
                if attempt < RETRIES:
                    time.sleep(1.5 * (attempt + 1))
        raise RuntimeError(f"fetch failed after {RETRIES + 1} attempts: {url}") from err


def fetch_dmh(session: requests.Session | None = None, history_pages: int = 0, stations: list[str] | None = None,
              client: Client | None = None) -> pd.DataFrame:
    """Today's table from the DMH page as long rows (source 'dmh').

    history_pages > 0 also pulls that many pages of each station's history page (about 15 readings per page) for
    the stations given (default: all on the page). Returns the table rows first; the index rows carry the extras
    (river, change, record) in the `.attrs["index"]` list for callers that want them.
    """
    c = client or Client(session)
    rows = parse_index(c.get(DMH_URL))
    long = to_long(rows)
    long.attrs["index"] = rows
    if history_pages:
        extra = []
        for r in rows:
            if stations and r["station"] not in stations or not r["code"]:
                continue
            for page in range(1, history_pages + 1):
                hist = parse_history(c.get(DMH_HISTORY_URL, code=r["code"], page=page))
                extra += [(r["station"], pd.Timestamp(d), v, "dmh") for d, v in hist]
                if len(hist) < 15:
                    break
        if extra:
            long = pd.concat([long, pd.DataFrame(extra, columns=long.columns)], ignore_index=True)
    return long.drop_duplicates(["station", "date"], keep="first")


def fetch_mirror(stations: list[str], session: requests.Session | None = None, client: Client | None = None) -> pd.DataFrame:
    """The mirror's per-station history JSON for the given stations (source 'mirror'). Missing stations are skipped."""
    c = client or Client(session)
    parts = []
    for st in stations:
        try:
            doc = json.loads(c.get(MIRROR_URL.format(station=st)))
        except (RuntimeError, ValueError) as e:
            log.warning("mirror: no history for %s (%s)", st, e)
            continue
        parts.append(parse_mirror(doc, st))
    if not parts:
        return pd.DataFrame(columns=["station", "date", "level", "source"])
    return pd.concat(parts, ignore_index=True)


def fetch_all(stations: list[str] | None = None, mirror_fallback: bool = True, history_pages: int = 0,
              session: requests.Session | None = None, client: Client | None = None) -> pd.DataFrame:
    """DMH first; the mirror for the stations the DMH did not serve (or for all of them if the DMH failed).

    Logs which source served which station. The result is long rows ready for readings.best_per_day.
    """
    c = client or Client(session)
    wanted = list(stations) if stations else None
    served: dict[str, str] = {}
    parts = []
    try:
        d = fetch_dmh(history_pages=history_pages, stations=wanted, client=c)
        if wanted:
            d = d[d.station.isin(wanted)]
        parts.append(d)
        served.update({s: "dmh" for s in d.station.unique()})
    except Exception as e:  # noqa: BLE001 - any failure of the primary source falls through to the mirror
        log.error("DMH fetch failed: %s", e)
    if mirror_fallback:
        missing = [s for s in (wanted or _KNOWN_STATIONS) if s not in served]
        if missing:
            m = fetch_mirror(missing, client=c)
            if not m.empty:
                parts.append(m)
                served.update({s: "mirror" for s in m.station.unique()})
    for st, src in sorted(served.items()):
        log.info("%-26s %s", st, src)
    still = [s for s in (wanted or []) if s not in served]
    if still:
        log.warning("no source served: %s", ", ".join(still))
    if not parts:
        raise RuntimeError("no readings from the DMH nor the mirror")
    out = pd.concat(parts, ignore_index=True)
    out.attrs["served"] = served
    return out


# the stations the pipeline uses (gauges.json plus the upstream and Paraná stations shown on the River screen)
_KNOWN_STATIONS = ["bahia-negra", "fuerte-olimpo", "isla-margarita", "vallemi", "concepcion", "rosario", "asuncion",
                   "ita-enramada", "villeta", "alberdi", "pilar", "humaita", "puerto-ladario-brasil", "puerto-murtinho-brasil",
                   "paso-de-patria", "puerto-antequera"]


# ---------------------------------------------------------------- history directory (monitor-rio layout)
def append_history_dir(long: pd.DataFrame, hist_dir: str | Path, names: dict[str, str] | None = None) -> int:
    """Merge long rows into <dir>/<station>.json files ({"station", "name", "readings": [...]}), one per station,
    deduplicated by date (new values win). Returns the number of readings added or changed."""
    hist_dir = Path(hist_dir)
    hist_dir.mkdir(parents=True, exist_ok=True)
    changed = 0
    for st, grp in long.groupby("station"):
        f = hist_dir / f"{st}.json"
        doc = json.load(open(f, encoding="utf-8")) if f.exists() else {"station": st, "name": (names or {}).get(st, st), "readings": []}
        by = {r["date"]: r for r in doc["readings"]}
        for _, r in grp.iterrows():
            d = str(pd.Timestamp(r["date"]).date())
            v = round(float(r["level"]), 2)
            if by.get(d, {}).get("level") != v:
                by[d] = {"date": d, "level": v}
                changed += 1
        doc["readings"] = [by[k] for k in sorted(by)]
        doc["fetched_at"] = pd.Timestamp.utcnow().isoformat(timespec="minutes")
        tmp = f.with_suffix(".json.tmp")
        json.dump(doc, open(tmp, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        os.replace(tmp, f)
    return changed


def main(argv=None):
    ap = argparse.ArgumentParser(description="Fetch today's gauge readings from the DMH, falling back to the monitor-rio mirror.")
    ap.add_argument("--out", required=True, help="write long rows [{station,date,level,source}] as JSON here")
    ap.add_argument("--history-dir", help="also merge into a monitor-rio style folder of <station>.json files")
    ap.add_argument("--history-pages", type=int, default=0, help="pages of each station's DMH history to pull (0 = today only)")
    ap.add_argument("--stations", help="comma-separated station ids (default: the pipeline's stations)")
    ap.add_argument("--no-mirror", action="store_true")
    a = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    stations = a.stations.split(",") if a.stations else None
    long = fetch_all(stations, mirror_fallback=not a.no_mirror, history_pages=a.history_pages)
    rows = [dict(station=r.station, date=str(pd.Timestamp(r.date).date()), level=round(float(r.level), 2), source=r.source)
            for r in long.itertuples()]
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    json.dump(dict(fetched_at=pd.Timestamp.utcnow().isoformat(timespec="minutes"), served=long.attrs.get("served", {}), readings=rows),
              open(a.out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    if a.history_dir:
        names = {r["station"]: r["name"] for r in getattr(long, "attrs", {}).get("index", [])}
        print("history rows added/changed:", append_history_dir(long, a.history_dir, names))
    print(f"{len(rows)} readings, {long.station.nunique()} stations ->", a.out)


if __name__ == "__main__":
    main()
