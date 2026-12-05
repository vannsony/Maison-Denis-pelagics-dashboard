#!/usr/bin/env python3
"""Write site/data/manifest.json from the files in site/data.

Run after replacing any CSV/JSON in site/data (the daily Claude review does this before committing).
The manifest lists every dataset the page loads, its file, row count and the update time.
"""
import csv, datetime, json, pathlib

data = pathlib.Path(__file__).resolve().parents[1] / "site" / "data"
# dataset id -> file name (ids are the names the page code uses)
FILES = {
    "quotas": "quotas.csv", "landings": "landings.csv", "prices": "prices.csv", "fishmeal": "fishmeal_monthly.csv",
    "events": "events.csv", "opportunities": "opportunities.csv", "places": "places.csv", "fx_rates": "fx_rates.csv",
    "logistics": "logistics.csv", "logistics_nodes": "logistics_nodes.csv", "destinations": "destinations.csv", "lanes": "lanes.csv",
    "fleet": "fleet.csv", "fleet_positions": "fleet_positions.csv", "demand": "demand.csv",
    "sustainability": "sustainability.csv", "management": "management.csv", "price_obs": "price_obs.csv",
    "fao": "fao_pelagics.json", "world": "world.json",
}
now = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
out = {"updated": now, "datasets": []}
for ds, fn in FILES.items():
    p = data / fn
    if not p.exists():
        print("missing", fn); continue
    entry = {"id": ds, "file": fn, "format": "csv" if fn.endswith(".csv") else "json", "bytes": p.stat().st_size}
    if fn.endswith(".csv"):
        with p.open(encoding="utf-8", newline="") as f:
            entry["rows"] = max(0, sum(1 for _ in csv.reader(f)) - 1)
    out["datasets"].append(entry)
(data / "manifest.json").write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
print("manifest:", len(out["datasets"]), "datasets, updated", now)
