// The areas the atlas covers. The rest of the code asks LEVEL for file places and names, so a district level
// can be added here later (see README, Adding districts later).
var LEVELS = {
  corporation:{one:'corporation', many:'corporations',
    boundaries:['data/corporations_light.json','data/corporations.geojson'],   // the second is used if the first is missing
    summary:'data/summary.json', cells:'data/city/', rural:'data/rural/',
    names:{tanjavur:'Thanjavur'}}      // spellings to show instead of those in the boundary file, by file name
};
var LEVEL = LEVELS.corporation;

// Season keys must match the GEE export script
var SEASONS = {summer:'Summer (Mar–May)', annual:'Annual (Jan–Dec)', winter:'Winter (Jan–Feb)',
  sw_monsoon:'SW monsoon (Jun–Sep)', ne_monsoon:'NE monsoon (Oct–Dec)'};
// Fixed colour ranges, so all corporations and years compare fairly
var RANGES = {d_mean:[30,46], n_mean:[18,28], a_max:[28,40], a_min:[18,28]};

// Map layers: name, lowest and highest value, five colours, plain explanation, short name, group.
// Temperature and heat island ranges are refitted to the place on screen.
var HEAT_RAMP = ['#4575b4','#91bfdb','#ffffbf','#fc8d59','#d73027'], STATE_RAMP = ['#ffffcc','#fed976','#fd8d3c','#e31a1c','#800026'], DIFF_RAMP = ['#2166ac','#92c5de','#f7f7f7','#f4a582','#b2182b'];
var LAYERS = {
  d_mean:['Day surface temperature (°C)',30,46,HEAT_RAMP,'Average daytime temperature of roofs, roads, soil and plants, seen from satellite. It is not air temperature.','Day','Surface temperature'],
  n_mean:['Night surface temperature (°C)',18,28,HEAT_RAMP,'Average night-time temperature of roofs, roads, soil and plants, seen from satellite. It is not air temperature.','Night','Surface temperature'],
  a_max:['Highest air temperature of the day (°C)',28,40,HEAT_RAMP,'Season average of each day’s highest air temperature. It is estimated from weather stations and satellite data, not measured in each cell.','Day high','Air temperature'],
  a_min:['Lowest air temperature of the night (°C)',18,28,HEAT_RAMP,'Season average of each day’s lowest air temperature, usually reached before sunrise. It is estimated from weather stations and satellite data, not measured in each cell.','Night low','Air temperature'],
  suhi_d:['Day heat island (°C)',-3,3,DIFF_RAMP,'How much warmer (red) or cooler (blue) the surface is by day than low-built reference land.','Day','Heat island'],
  suhi_n:['Night heat island (°C)',-3,3,DIFF_RAMP,'How much warmer (red) or cooler (blue) the surface is at night than low-built reference land.','Night','Heat island'],
  score:['Heat score (0–100)',0,100,['#ffffcc','#fed976','#fd8d3c','#e31a1c','#800026'],'Combines the night heat island, built-up share and lack of green cover. It ranks cells within this corporation only.','Heat score','Hotspots'],
  z:['Night temperature z-score',-3,3,DIFF_RAMP,'How far each cell’s night temperature is from the corporation’s average that year, in standard deviations.','Night z-score','Hotspots'],
  built:['Built-up share (%)',0,100,['#efedf5','#cbc9e2','#9e9ac8','#6a51a3','#3f007d'],'Share of each cell covered by buildings and paving. The data source changes after 2022.','Built-up','Land cover'],
  built_chg:['Built-up change since 2000 (% points)',-40,40,['#1b7837','#a6dba0','#f7f7f7','#c2a5cf','#762a83'],'Change in built-up share since 2000. The data source changes after 2022, so part of later change is not real.','Built-up change','Land cover'],
  ndvi:['Green cover (NDVI)',0,0.6,['#ffffe5','#d9f0a3','#78c679','#238443','#004529'],'Vegetation index from Landsat. Higher means more and denser plants.','Green cover','Land cover']
};
