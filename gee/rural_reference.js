// Rural reference temperature for the surface heat island (SUHI) layers.
// Run in the GEE Code Editor, then press RUN beside each task. Put the CSV files in data/rural/.
// One small CSV per season: every corporation and year, mean day and night LST of the rural ring.

var RUN_SEASONS = ['summer', 'annual', 'winter', 'sw_monsoon', 'ne_monsoon'];
var FOLDER = 'tn_dashboard';
var INNER_KM = 5, OUTER_KM = 20;   // ring around the corporation boundary
var MAX_BUILT = 0.10;              // rural pixels: under 10% built-up
var MAX_WATER = 0.10;              // and under 10% water
var MAX_ELEV_DIFF = 50;            // and within 50 m of the corporation's median elevation
var REF_YEAR = 2022;               // land cover year; fixed, so the same pixels are used every year

var SEASONS = {summer:[3,5], annual:[1,12], winter:[1,2], sw_monsoon:[6,9], ne_monsoon:[10,12]};
var YEAR_MIN = 2000, YEAR_MAX = 2025;

var corps = ee.FeatureCollection('projects/ee-athithiyan/assets/Corporations');
var FIELD = 'Corporatio';
var names = corps.aggregate_array(FIELD).distinct().sort().getInfo()
  .filter(function(n) { return String(n).trim() !== ''; });

// ---------- LST: same method as export.js ----------
var TERRA = ee.ImageCollection('MODIS/061/MOD11A1');
var AQUA = ee.ImageCollection('MODIS/061/MYD11A1');
var MODIS_PROJ = ee.Image(AQUA.first()).select('LST_Day_1km').projection();
function seasonMean(region, year, months, raw, qc, name) {
  function pick(col) {
    return col.filterBounds(region)
      .filterDate(ee.Date.fromYMD(year, 1, 1), ee.Date.fromYMD(year + 1, 1, 1))
      .filter(ee.Filter.calendarRange(months[0], months[1], 'month'))
      .map(function(img) {
        var dn = img.select(raw);
        var lst = dn.multiply(0.02).subtract(273.15).rename(name);
        return lst.updateMask(img.select(qc).bitwiseAnd(3).lte(1))
          .updateMask(dn.gte(7500).and(dn.lt(65535)))
          .updateMask(lst.gt(-10).and(lst.lt(75)));
      });
  }
  return pick(TERRA).merge(pick(AQUA)).mean().rename(name).reproject(MODIS_PROJ);
}

// ---------- Rural pixels ----------
var bands = [];
for (var b = 2000; b <= 2022; b++) { bands.push(String(b)); }
var lc = ee.ImageCollection('projects/sat-io/open-datasets/GLC-FCS30D/annual').mosaic().rename(bands)
  .select(String(REF_YEAR)).setDefaultProjection(ee.Projection('EPSG:32644').atScale(30));
function share(mask) {
  return mask.unmask(0).reduceResolution({reducer: ee.Reducer.mean(), maxPixels: 16384}).reproject(MODIS_PROJ);
}
var lowBuilt = share(lc.eq(190)).lt(MAX_BUILT);
var dry = share(lc.eq(210)).lt(MAX_WATER);
var elevation = ee.Image('USGS/SRTMGL1_003').select('elevation');
var elevKm = elevation.reduceResolution({reducer: ee.Reducer.mean(), maxPixels: 16384}).reproject(MODIS_PROJ);
var allCities = corps.geometry().buffer(INNER_KM * 1000, 100);

function ringFor(name) {
  var city = corps.filter(ee.Filter.eq(FIELD, name)).geometry();
  var ring = city.buffer(OUTER_KM * 1000, 100).difference(allCities, 100);
  var median = ee.Number(elevation.reduceRegion({
    reducer: ee.Reducer.median(), geometry: city, scale: 90, maxPixels: 1e9}).get('elevation'));
  return {ring: ring, mask: lowBuilt.and(dry).and(elevKm.subtract(median).abs().lte(MAX_ELEV_DIFF))};
}

// Check the rural pixels of one corporation on the map before running the tasks
var test = ringFor(names[0]);
Map.centerObject(test.ring, 9);
Map.addLayer(test.mask.selfMask().clip(test.ring), {palette: ['#1a9850']}, 'Rural pixels, ' + names[0]);

// ---------- Exports ----------
RUN_SEASONS.forEach(function(season) {
  var rows = [];
  names.forEach(function(name) {
    var r = ringFor(name), slug = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '_');
    for (var year = YEAR_MIN; year <= YEAR_MAX; year++) {
      var img = seasonMean(r.ring, year, SEASONS[season], 'LST_Day_1km', 'QC_Day', 'day')
        .addBands(seasonMean(r.ring, year, SEASONS[season], 'LST_Night_1km', 'QC_Night', 'night'))
        .updateMask(r.mask);
      var s = img.reduceRegion({
        reducer: ee.Reducer.mean().combine(ee.Reducer.count(), '', true),
        geometry: r.ring, crs: MODIS_PROJ, maxPixels: 1e9, tileScale: 4});
      rows.push(ee.Feature(null, {slug: slug, year: year,
        day: s.get('day_mean'), night: s.get('night_mean'), cells: s.get('night_count')}));
    }
  });
  Export.table.toDrive({collection: ee.FeatureCollection(rows), description: 'rural_' + season,
    folder: FOLDER, fileFormat: 'CSV', selectors: ['slug', 'year', 'day', 'night', 'cells']});
});
