// Air temperature check: run this once before any export. It exports nothing.
// Paste into the GEE Code Editor, press Run, then copy the Console text back to Claude.
//
// 1 km data: daily highest and lowest air temperature, Zhang et al. 2022 (doi 10.5194/essd-14-5637-2022),
// extended to 2024 in the GEE community catalog. The catalog page does not give band names, the values of
// prop_type or the scale, so the first lines below print them.
// Comparison: ERA5-Land, about 11 km.

var CITY = 'Chennai', YEAR = 2020;      // summer (Mar-May) of this year
var corps = ee.FeatureCollection('projects/ee-athithiyan/assets/Corporations');
var city = corps.filter(ee.Filter.eq('Corporatio', CITY)).geometry();
var from = ee.Date.fromYMD(YEAR, 3, 1), to = ee.Date.fromYMD(YEAR, 6, 1);

var air = ee.ImageCollection('projects/sat-io/open-datasets/global-daily-air-temp/europe_asia');
var first = ee.Image(air.first());
print('1. City found (area, km2):', city.area(100).divide(1e6));
print('2. One image, with its properties:', first);
print('3. Band names:', first.bandNames());
print('4. Pixel size (m):', first.projection().nominalScale());
print('5. prop_type values:', air.aggregate_histogram('prop_type'));

// If this prints 0, the images carry no standard date and item 2 shows which property to use instead
var season = air.filterDate(from, to);
print('6. Images in the season, by type:', season.aggregate_histogram('prop_type'));

function stats(img, scale) {
  return img.reduceRegion({
    reducer: ee.Reducer.minMax().combine(ee.Reducer.mean(), '', true).combine(ee.Reducer.count(), '', true),
    geometry: city, scale: scale, maxPixels: 1e9});
}
season.aggregate_array('prop_type').distinct().evaluate(function(types) {
  (types || []).forEach(function(t) {
    var img = season.filter(ee.Filter.eq('prop_type', t)).mean();
    print('7. Raw season mean over the city, ' + t + ' (1 km):', stats(img, 1000));
    Map.addLayer(img.clip(city), {}, '1 km, ' + t + ' (press Stretch in the layer settings)');
  });
});

var era = ee.ImageCollection('ECMWF/ERA5_LAND/DAILY_AGGR').filterDate(from, to)
  .select(['temperature_2m_max', 'temperature_2m_min']).mean().subtract(273.15);
print('8. ERA5-Land season mean over the city (deg C):', stats(era, 11132));
Map.centerObject(city, 11);
Map.addLayer(era.select('temperature_2m_max').clip(city), {min: 30, max: 38, palette: ['4575b4', 'ffffbf', 'd73027']}, 'ERA5-Land highest', false);
