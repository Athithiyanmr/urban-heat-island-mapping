# Urban Heat Island Mapping

A static site: index.html, css, js and data. Any static host can serve the folder.

## Data
| Files | Made by | Needed |
|---|---|---|
| data/corporations.geojson, data/districts.geojson | boundaries | yes |
| data/city/<corporation>_<season>.json | tools/build_summary.py, from data/cells | yes |
| data/cells/<corporation>_<season>.geojson | gee/export.js | only to build the files in data/city |
| data/rural/rural_<season>.csv: rural reference LST | gee/rural_reference.js | for SUHI against a true rural reference |
| data/air/air_<season>.csv: air temperature | gee/air_temp.js | only to add air temperature to data/city |
| data/summary.json, data/districts_light.json | tools/build_summary.py | no, but the state view is slower without them |

After adding or replacing cell, rural or air files, run `python3 tools/build_summary.py` (needs shapely 2).
Otherwise the atlas does not show the new data. tools/build_cells.py explains the format of data/city.

Keep the file names GEE gives them. Not exported yet: avadi_summer and dindigul_winter.
In gee/export.js set RUN_SEASONS and ONLY to make just those two.

Until the rural files exist, SUHI uses the low-built cells inside each corporation.
Once the CSV files are in data/rural/, the atlas uses them without any code change.

## Publishing
Upload index.html, css, js and data, but leave out data/air, data/cells (about 290 MB) and data/districts.geojson (9 MB).
The atlas does not load them. Keep them here, because the tools read them.

## Method settings
The reference rule, weights and limits are at the top of js/heat.js (HEAT).
The page explains the method under "Methods and sources".

## Page settings
Map layers, colours and their explanations are in js/config.js (LAYERS).
The address bar always holds the current view (place, season, year, layer), so any view can be linked to.

## Left out for now
Distance to water and major roads, the other two CEPT criteria. tools/build_context.py is an unfinished
start on downloading them from OpenStreetMap. The atlas does not use it.

## Run on this computer
    python3 -m http.server 8000
Open http://localhost:8000
