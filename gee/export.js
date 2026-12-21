// Erode pilot: export dashboard data (Summer Mar-May, 1 km cells, 2000-2025)
// Run in the GEE Code Editor, then press RUN beside each task in the Tasks tab.

// Exports all Tamil Nadu corporations. Edit these two lists to run in batches.
var RUN_SEASONS = ['summer'];   // summer, annual, winter, sw_monsoon, ne_monsoon
var ONLY = [];                  // [] = every corporation, or e.g. ['Erode']
var FOLDER = 'tn_dashboard';
var SEASONS = {summer:[3,5], annual:[1,12], winter:[1,2], sw_monsoon:[6,9], ne_monsoon:[10,12]};
var M1, M2, aoi, grid;
var YEAR_MIN = 2000, YEAR_MAX = 2025, GLC_LAST_YEAR = 2022;
var KM = 926.6254331;

// ---------- Boundary ----------
var corps = ee.FeatureCollection('projects/ee-athithiyan/assets/Corporations');
var FIELD = 'Corporatio';
var names = corps.aggregate_array(FIELD).distinct().sort().getInfo()
  .filter(function(n) { return String(n).trim() !== ''; });
print('Corporations:', names);

// ---------- Datasets ----------
var TERRA = ee.ImageCollection('MODIS/061/MOD11A1');
var AQUA = ee.ImageCollection('MODIS/061/MYD11A1');
var MODIS_PROJ = ee.Image(AQUA.first()).select('LST_Day_1km').projection();
var UTM30 = ee.Projection('EPSG:32644').atScale(30);
var UTM10 = ee.Projection('EPSG:32644').atScale(10);

var glcNames = [];
for (var g = 2000; g <= GLC_LAST_YEAR; g++) { glcNames.push(String(g)); }
var GLC = ee.ImageCollection('projects/sat-io/open-datasets/GLC-FCS30D/annual').mosaic().rename(glcNames);
var GLC_FROM = [10,11,12,20,51,52,61,62,71,72,81,82,91,92,120,121,122,130,140,150,152,153,181,182,183,184,185,186,187,190,200,201,202,210,220];
var GLC_TO = [2,2,2,2,3,3,3,3,3,3,3,3,3,3,4,4,4,4,4,7,7,7,6,6,6,6,6,6,6,1,7,7,7,5,7];

// ---------- LST (same method as the GEE app) ----------
function inSeason(col, year) {
  return col.filterBounds(aoi)
    .filterDate(ee.Date.fromYMD(year, 1, 1), ee.Date.fromYMD(year + 1, 1, 1))
    .filter(ee.Filter.calendarRange(M1, M2, 'month'));
}
function lstCol(year, raw, qc) {
  function prep(img) {
    var dn = img.select(raw);
    var lst = dn.multiply(0.02).subtract(273.15).rename('LST');
    return lst.updateMask(img.select(qc).bitwiseAnd(3).lte(1))
      .updateMask(dn.gte(7500).and(dn.lt(65535)))
      .updateMask(lst.gt(-10).and(lst.lt(75)));
  }
  return inSeason(TERRA, year).map(prep).merge(inSeason(AQUA, year).map(prep));
}
function fillGaps(img) {
  var f1 = img.unmask(img.focalMedian({radius: 1500, units: 'meters'}));
  return f1.unmask(f1.focalMedian({radius: 3000, units: 'meters'}));
}
function lstStats(year, raw, qc, pre) {
  var R = ee.Reducer.mean().combine(ee.Reducer.median(), '', true).combine(ee.Reducer.max(), '', true);
  var img = lstCol(year, raw, qc).reduce(R)
    .rename([pre + '_mean', pre + '_median', pre + '_max']).reproject(MODIS_PROJ);
  return fillGaps(img);
}

// ---------- Landsat indices and land cover ----------
function landsatIdx(year) {
  function get(id, gr, rd, nr, sw) {
    return inSeason(ee.ImageCollection(id), year).map(function(img) {
      var qa = img.select('QA_PIXEL');
      var clear = qa.bitwiseAnd(2).eq(0).and(qa.bitwiseAnd(8).eq(0)).and(qa.bitwiseAnd(16).eq(0));
      var s = img.select([gr, rd, nr, sw]).multiply(0.0000275).add(-0.2);
      var green = s.select(0), red = s.select(1), nir = s.select(2), swir = s.select(3);
      return ee.Image.cat([
        nir.subtract(red).divide(nir.add(red)).rename('ndvi'),
        swir.subtract(nir).divide(swir.add(nir)).rename('ndbi'),
        green.subtract(nir).divide(green.add(nir)).rename('ndwi')
      ]).updateMask(clear);
    });
  }
  var col = get('LANDSAT/LT05/C02/T1_L2', 'SR_B2', 'SR_B3', 'SR_B4', 'SR_B5')
    .merge(get('LANDSAT/LE07/C02/T1_L2', 'SR_B2', 'SR_B3', 'SR_B4', 'SR_B5'))
    .merge(get('LANDSAT/LC08/C02/T1_L2', 'SR_B3', 'SR_B4', 'SR_B5', 'SR_B6'))
    .merge(get('LANDSAT/LC09/C02/T1_L2', 'SR_B3', 'SR_B4', 'SR_B5', 'SR_B6'));
  var empty = ee.Image.constant([0, 0, 0]).rename(['ndvi', 'ndbi', 'ndwi']).selfMask();
  return ee.Image(ee.Algorithms.If(col.size().gt(0), col.median(), empty)).setDefaultProjection(UTM30);
}
function landCover(year) {
  if (year <= GLC_LAST_YEAR) {
    var lc = GLC.select([String(year)]).remap(GLC_FROM, GLC_TO, 0).rename('lc');
    return lc.updateMask(lc.gt(0)).setDefaultProjection(UTM30);
  }
  return ee.ImageCollection('GOOGLE/DYNAMICWORLD/V1').filterBounds(aoi)
    .filterDate(ee.Date.fromYMD(year, 1, 1), ee.Date.fromYMD(year + 1, 1, 1))
    .select('label').mode()
    .remap([0,1,2,3,4,5,6,7,8], [5,3,4,6,2,4,1,7,7]).rename('lc').setDefaultProjection(UTM10);
}
function toCells(img) {
  return img.reduceResolution({reducer: ee.Reducer.mean(), maxPixels: 16384}).reproject(MODIS_PROJ);
}

// ---------- One row per cell per year ----------
function cellsForYear(year) {
  var day = lstStats(year, 'LST_Day_1km', 'QC_Day', 'd');
  var night = lstStats(year, 'LST_Night_1km', 'QC_Night', 'n');
  var dtr = day.select('d_mean').subtract(night.select('n_mean')).rename('dtr').clip(aoi);
  var st = dtr.reduceRegion({
    reducer: ee.Reducer.mean().combine(ee.Reducer.stdDev(), '', true),
    geometry: aoi, scale: KM, maxPixels: 1e9, tileScale: 4
  });
  var z = dtr.subtract(ee.Number(st.get('dtr_mean'))).divide(ee.Number(st.get('dtr_stdDev'))).rename('z');
  var stack = ee.Image.cat([
    day, night,
    day.select('d_mean').subtract(night.select('n_mean')).rename('df_mean'),
    day.select('d_median').subtract(night.select('n_median')).rename('df_median'),
    day.select('d_max').subtract(night.select('n_max')).rename('df_max'),
    z,
    toCells(landsatIdx(year)),
    toCells(landCover(year).eq(1).setDefaultProjection(year <= GLC_LAST_YEAR ? UTM30 : UTM10))
      .multiply(100).rename('built')
  ]).clip(aoi);

  return stack.reduceRegions({collection: grid, reducer: ee.Reducer.mean(), crs: MODIS_PROJ, tileScale: 4})
    .filter(ee.Filter.notNull(['d_mean', 'n_mean', 'z']))
    .map(function(f) {
      var v = ee.Number(f.get('z'));
      var cls = ee.Algorithms.If(v.gte(1), 'Hotspot', ee.Algorithms.If(v.lte(-1), 'Heat sink', 'Neutral'));
      return f.set({year: year, thermal_class: cls})
        .setGeometry(f.geometry().transform('EPSG:4326', 1));
    });
}

// ---------- Exports ----------
var years = [];
for (var y = YEAR_MIN; y <= YEAR_MAX; y++) { years.push(y); }

var all = ee.FeatureCollection(names.map(function(n) {
  return ee.Feature(corps.filter(ee.Filter.eq(FIELD, n)).geometry(), {name: n});
}));
Export.table.toDrive({collection: all, description: 'corporations', folder: FOLDER, fileFormat: 'GeoJSON'});

names.filter(function(n) { return !ONLY.length || ONLY.indexOf(n) !== -1; }).forEach(function(n) {
  var slug = String(n).toLowerCase().replace(/[^a-z0-9]+/g, '_');
  RUN_SEASONS.forEach(function(season) {
    M1 = SEASONS[season][0]; M2 = SEASONS[season][1];
    aoi = corps.filter(ee.Filter.eq(FIELD, n)).geometry();
    grid = aoi.coveringGrid(MODIS_PROJ).map(function(f) { return f.set('cell_id', f.get('system:index')); });
    Export.table.toDrive({
      collection: ee.FeatureCollection(years.map(cellsForYear)).flatten(),
      description: slug + '_' + season, folder: FOLDER, fileFormat: 'GeoJSON'
    });
  });
});
