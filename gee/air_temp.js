// Air temperature on the same 1 km cells as export.js: season mean of the daily highest and lowest values.
// Run in the GEE Code Editor, read the Console, then press RUN beside each task in the Tasks tab.
// Put the CSV files in data/air/ and run: python3 tools/build_summary.py
//
// Source: Zhang et al. 2022, doi 10.5194/essd-14-5637-2022, extended to 2024 in the GEE community catalog.
// One CSV per season with every corporation and year.

var RUN_SEASONS = ['summer', 'annual', 'winter', 'sw_monsoon', 'ne_monsoon'];
var FOLDER = 'tn_dashboard';
var YEAR_MIN = 2003, YEAR_MAX = 2024;
var MIN_SHARE = 0.9;        // skip a season with fewer than 90% of its days

var SEASONS = {summer:[3,5], annual:[1,12], winter:[1,2], sw_monsoon:[6,9], ne_monsoon:[10,12]};   // as in export.js
var corps = ee.FeatureCollection('projects/ee-athithiyan/assets/Corporations');
var FIELD = 'Corporatio';
var names = corps.aggregate_array(FIELD).distinct().sort().getInfo()
  .filter(function(n) { return String(n).trim() !== ''; });
var AIR = ee.ImageCollection('projects/sat-io/open-datasets/global-daily-air-temp/europe_asia');
var MODIS_PROJ = ee.Image(ee.ImageCollection('MODIS/061/MYD11A1').first()).select('LST_Day_1km').projection();

// The catalog does not say whether the values are in 0.1 deg C or deg C, so look at one summer day in Chennai
var raw = AIR.filterDate('2020-05-01', '2020-05-04').filter(ee.Filter.eq('prop_type', 'tmax')).first();
var test = ee.Number(ee.Image(raw).reduceRegion({reducer: ee.Reducer.median(),
  geometry: corps.filter(ee.Filter.eq(FIELD, 'Chennai')).geometry(), scale: 1000, maxPixels: 1e9}).values().get(0)).getInfo();
var SCALE = test > 100 ? 0.1 : 1;
print('Highest air temperature in Chennai, 1 May 2020 (should be about 30 to 42 deg C):', test * SCALE);
if (test * SCALE < 25 || test * SCALE > 48) throw new Error('This value is not believable. Do not run the tasks.');

function days(type, year, m) {
  var from = ee.Date.fromYMD(year, m[0], 1);
  return AIR.filterDate(from, ee.Date.fromYMD(year, m[1], 1).advance(1, 'month')).filter(ee.Filter.eq('prop_type', type));
}
function seasonMean(type, year, m, name) {
  return days(type, year, m).map(function(img) {
    var t = ee.Image(img).select(0).multiply(SCALE).rename(name);
    return t.updateMask(t.gt(5).and(t.lt(60)));      // drops no-data codes
  }).mean().rename(name);
}

// The same cells and cell ids as export.js
var grid = ee.FeatureCollection(names.map(function(n) {
  var slug = String(n).toLowerCase().replace(/[^a-z0-9]+/g, '_');
  return corps.filter(ee.Filter.eq(FIELD, n)).geometry().coveringGrid(MODIS_PROJ)
    .map(function(f) { return f.set({slug: slug, cell_id: f.get('system:index')}); });
})).flatten();

RUN_SEASONS.forEach(function(season) {
  var m = SEASONS[season], years = [];
  for (var y = YEAR_MIN; y <= YEAR_MAX; y++) years.push(y);
  var found = ee.List(years.map(function(y) {
    return ee.List([days('tmax', y, m).size(), days('tmin', y, m).size()]);
  })).getInfo();
  var good = years.filter(function(y, i) {
    var want = (Date.UTC(y, m[1], 1) - Date.UTC(y, m[0] - 1, 1)) / 86400000;
    return Math.min(found[i][0], found[i][1]) >= MIN_SHARE * want;
  });
  var left = years.filter(function(y) { return good.indexOf(y) < 0; });
  print(season + ': ' + good.length + ' years to export' + (left.length ? '. Too few days, left out: ' + left.join(', ') : ''));
  if (!good.length) return;
  var rows = ee.FeatureCollection(good.map(function(y) {
    return seasonMean('tmax', y, m, 'a_max').addBands(seasonMean('tmin', y, m, 'a_min'))
      .reduceRegions({collection: grid, reducer: ee.Reducer.mean(), crs: MODIS_PROJ, tileScale: 4})
      .filter(ee.Filter.notNull(['a_max', 'a_min']))
      .map(function(f) { return f.set('year', y); });
  })).flatten();
  Export.table.toDrive({collection: rows, description: 'air_' + season, folder: FOLDER, fileFormat: 'CSV',
    selectors: ['slug', 'cell_id', 'year', 'a_max', 'a_min']});
});
