# Urban Heat Island Mapping

A static site: index.html, css, js and data. Any static host can serve the folder.

## Data
| Files | Made by | Needed |
|---|---|---|
| data/corporations.geojson | corporation boundaries | as the source, and if the light file is missing |
| data/corporations_light.json | tools/build_summary.py, rounded to 1 m | yes |
| data/city/<corporation>_<season>.json | tools/build_summary.py, from data/cells | yes |
| data/cells/<corporation>_<season>.geojson | gee/export.js | only to build the files in data/city |
| data/rural/rural_<season>.csv: rural reference LST | gee/rural_reference.js | for SUHI against a true rural reference |
| data/air/air_<season>.csv: air temperature | gee/air_temp.js | only to add air temperature to data/city |
| data/summary.json | tools/build_summary.py | no, but the overview is slower without it |
| data/districts.geojson, data/districts_light.json | district boundaries | not now, kept for a district level |

After adding or replacing cell, rural or air files, run `python3 tools/build_summary.py` (needs shapely 2).
Otherwise the atlas does not show the new data. tools/build_cells.py explains the format of data/city.

Keep the file names GEE gives them, and put them in data/cells, not data/city.
All 21 corporations have all five seasons. dindigul_winter starts in 2001, because the export has no winter 2000.

Until the rural files exist, SUHI uses the low-built cells inside each corporation.
Once the CSV files are in data/rural/, run tools/build_summary.py. The atlas then uses them without any code change.

## Publishing
Upload index.html, css, js and data, but leave out data/air, data/cells (about 290 MB) and data/districts.geojson (9 MB).
The atlas does not load them. Keep them here, because the tools read them.

## Method settings
The reference rule, weights and limits are at the top of js/heat.js (HEAT).
The page explains the method under "Methods and sources".

## Page settings
When a css or js file changes, raise its ?v= number in index.html, so that browsers do not keep the old one.
Map layers, colours and their explanations are in js/config.js (LAYERS).
Page colours are at the top of css/style.css. The icons are at the top of index.html (from Lucide).
The Inter font comes from Google Fonts. Without it the page uses the system font.
The address bar always holds the current view (place, season, year, layer), so any view can be linked to.

## Adding districts later
The atlas covers the 21 city corporations only. js/config.js lists the areas in LEVELS, with their boundaries,
data folder, summary and names. A district level needs:
1. Earth Engine exports for each district, in the same format as the corporation files.
2. Its own boundary, cell and summary files from tools/build_summary.py.
3. A `district` entry in LEVELS, and a control on the page that picks the level.

Do not use the District field in data/corporations.geojson for this. Some values are wrong, for example
Erode is listed under Namakkal and Trichy under Pudukkottai.

## Left out for now
Distance to water and major roads, two more possible criteria for the score. tools/build_context.py is an unfinished
start on downloading them from OpenStreetMap. The atlas does not use it.

## Run on this computer
    python3 -m http.server 8000
Open http://localhost:8000
