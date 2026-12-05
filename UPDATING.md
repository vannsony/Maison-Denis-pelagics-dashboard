# Daily data update (for the Claude scheduled task)

The standalone app reads only the files in `site/data/`. The daily review updates them like this:

1. Clone the repository (`gh repo clone <owner>/<repo>`), work on `main`.
2. Read `site/data/settings.json`: `species_interest` (id → label, keywords regex, interest 1–10) and
   `active_zones` (origin key → `{active, label}`). These are the business settings the admin keeps in the app;
   use them exactly like `data/team/species_interest` and `data/team/active_zones` of the claude.ai dashboard.
3. Replace the CSVs you changed, keeping each file's columns exactly (same layouts as the claude.ai dashboard datasets):

   | dataset | file |
   |---|---|
   | quotas | quotas.csv |
   | landings | landings.csv |
   | prices | prices.csv |
   | fishmeal | fishmeal_monthly.csv |
   | events | events.csv |
   | opportunities | opportunities.csv |
   | places | places.csv |
   | fx_rates | fx_rates.csv |
   | logistics | logistics.csv |
   | logistics_nodes | logistics_nodes.csv |
   | destinations | destinations.csv |
   | lanes | lanes.csv |
   | fleet | fleet.csv |
   | fleet_positions | fleet_positions.csv |
   | demand | demand.csv |
   | sustainability | sustainability.csv |
   | management | management.csv |
   | price_obs | price_obs.csv (append every new 2026+ price level with its context) |
   | fao | fao_pelagics.json (only after a new FAO release) |

4. Run `python3 scripts/update_manifest.py` (refreshes `manifest.json`: update time and row counts).
5. Commit with a message like `Daily review 2026-12-06: +4 events, +2 prices, quotas Q143-Q145` and push to `main`.
   Never edit `settings.json` (admin-owned), `site/app/`, `site/assets/` or `netlify/` during the daily run.
