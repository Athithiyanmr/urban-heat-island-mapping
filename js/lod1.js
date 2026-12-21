// LOD 1 assessment: 1 km surface temperature, built-up cover and decadal change.
// Uses the globals from app.js (cells, rowsFor, values, agg, fmt).
var DECADES = [2005, 2015, 2025];

// Fixed 2 °C bands, the same for every corporation, season and year
var BANDS = {d_mean:[32,34,36,38,40,42], n_mean:[20,22,24,26,28]};
var BAND_COLOURS = ['#313695','#4575b4','#abd9e9','#ffffbf','#fdae61','#f46d43','#a50026'];
function bandIndex(v,key){return BANDS[key].filter(function(e){return v>=e}).length}
function bandLabels(key){
  var e=BANDS[key];
  return ['<'+e[0]].concat(e.slice(1).map(function(x,i){return e[i]+'–'+x}),['≥'+e[e.length-1]]);
}
// Night bands are fewer, so take colours from the middle of the list
function bandColour(i,key){return BAND_COLOURS[i+(BAND_COLOURS.length-BANDS[key].length-1)]}

// Stores each cell's area inside the boundary (km²), then the reference, score and class (heat.js)
function prepareCells(features,slug){
  var area={}, rows=features.map(function(f){return f.properties});
  features.forEach(function(f){
    var p=f.properties, id=p.cell_id;
    if(!(id in area)) area[id]=turf.area(f)/1e6;
    p.area=area[id];
  });
  reference=setReference(rows,slug);
  classify(rows);
}

// Percentage of the corporation's area in each temperature band, as stacked bars and as a table
function drawBands(){
  var html='';
  [['d_mean','Day','bandsD'],['n_mean','Night','bandsN']].forEach(function(t){
    var key=t[0], labels=bandLabels(key);
    var cols=DECADES.map(function(y){
      var sum=labels.map(function(){return 0}), total=0;
      rowsFor(y).forEach(function(r){if(typeof r[key]==='number'){sum[bandIndex(r[key],key)]+=r.area; total+=r.area}});
      return sum.map(function(a){return total?100*a/total:null});
    });
    html+='<thead><tr><th scope="col">'+t[1]+' °C</th>'+DECADES.map(function(y){return '<th scope="col">'+y+' (% of area)</th>'}).join('')+'</tr></thead><tbody>'+
      labels.map(function(l,i){return '<tr><th scope="row">'+l+'</th>'+cols.map(function(c){return '<td>'+fmt(c[i],1)+'</td>'}).join('')+'</tr>'}).join('')+'</tbody>';
    charts[t[2]].setOption({title:title(t[1]+' surface temperature (°C), % of area'),legend:{top:24,left:0,itemWidth:12,itemHeight:12,itemGap:10},
      tooltip:{trigger:'axis',axisPointer:{type:'shadow'},valueFormatter:function(v){return fmt(v,1)+'%'}},
      grid:{left:45,right:20,top:75,bottom:25},xAxis:{type:'value',max:100,axisLabel:{formatter:'{value}%'},splitLine:{show:false}},
      yAxis:{type:'category',inverse:true,data:DECADES.map(String),axisTick:{show:false},axisLine:{show:false}},
      series:labels.map(function(l,i){return {name:l,type:'bar',stack:'a',barWidth:24,color:bandColour(i,key),
        itemStyle:{borderColor:'#fff',borderWidth:1},data:cols.map(function(c){return c[i]})}})},true);
  });
  document.getElementById('bands').innerHTML=html;
}

// Shannon's relative entropy of built-up density across 8 directions from the boundary centre
function drawEntropy(features,edge){
  var centre=turf.centroid(edge).geometry.coordinates, shrink=Math.cos(centre[1]*Math.PI/180), sector={};
  features.forEach(function(f){
    var id=f.properties.cell_id; if(id in sector) return;
    var c=turf.centroid(f).geometry.coordinates;
    var angle=Math.atan2((c[0]-centre[0])*shrink, c[1]-centre[1]);
    sector[id]=Math.floor((angle+2*Math.PI)%(2*Math.PI)/(Math.PI/4));
  });
  var years=yearList().filter(function(y){return y%5===0});
  var result=years.map(function(y){
    var built=[0,0,0,0,0,0,0,0], land=[0,0,0,0,0,0,0,0];
    rowsFor(y).forEach(function(r){
      if(typeof r.built!=='number') return;
      built[sector[r.cell_id]]+=r.built/100*r.area; land[sector[r.cell_id]]+=r.area;
    });
    var density=built.map(function(b,i){return land[i]?b/land[i]:null}).filter(function(d){return d!==null});
    var total=density.reduce(function(a,b){return a+b},0);
    if(density.length<2 || !total) return '–';
    return (density.reduce(function(h,d){var p=d/total; return p?h-p*Math.log(p):h},0)/Math.log(density.length)).toFixed(3);
  });
  document.getElementById('entropy').innerHTML='<thead><tr><th scope="col">Year</th>'+years.map(function(y){return '<th scope="col">'+y+'</th>'}).join('')+'</tr></thead>'+
    '<tbody><tr><th scope="row">Relative entropy (0 to 1)</th>'+result.map(function(v){return '<td>'+v+'</td>'}).join('')+'</tr></tbody>';
}

// Built-up change of every cell since the first exported year, in percentage points
function addBuiltChange(features){
  var first={};
  features.slice().sort(function(a,b){return a.properties.year-b.properties.year}).forEach(function(f){
    var p=f.properties;
    if(typeof p.built!=='number') return;
    if(!(p.cell_id in first)) first[p.cell_id]=p.built;
    p.built_chg=p.built-first[p.cell_id];
  });
}

function drawDecades(){
  var rows=DECADES.map(rowsFor);
  function mean(k,d){return rows.map(function(r){return fmt(agg(values(r,k),'mean'),d)})}
  function share(cls){return rows.map(function(r){
    return r.length ? fmt(100*r.filter(function(x){return x.thermal_class===cls}).length/r.length,1) : '–'})}
  var lines=[['Day surface temperature (°C)',mean('d_mean',1)],['Night surface temperature (°C)',mean('n_mean',1)],
    ['Day heat island',rows.map(function(r){return signed(intensity(r,'suhi_d'))})],['Night heat island',rows.map(function(r){return signed(intensity(r,'suhi_n'))})],
    ['Built-up cover (%)',mean('built',1)],['Green cover (NDVI)',mean('ndvi',2)],
    ['Hotspot cells (%)',share('Hotspot')],['Heat-sink cells (%)',share('Heat sink')]];
  document.getElementById('decades').innerHTML='<thead><tr><th scope="col">Indicator</th>'+DECADES.map(function(y){return '<th scope="col">'+y+'</th>'}).join('')+'</tr></thead><tbody>'+
    lines.map(function(l){return '<tr><th scope="row">'+l[0]+'</th>'+l[1].map(function(v){return '<td>'+v+'</td>'}).join('')+'</tr>'}).join('')+'</tbody>';
}

// Top ten cells for the selected year, by heat score, night or day surface temperature
function drawRanking(year){
  var key=document.getElementById('rankBy').value;
  var top=rowsFor(year).filter(function(r){return typeof r[key]==='number'})
    .sort(function(a,b){return b[key]-a[key]}).slice(0,10);
  document.getElementById('priorityTitle').textContent='Ten priority cells, '+year;
  document.getElementById('priority').innerHTML='<thead><tr>'+['Cell','Rank','Heat score','Night heat island','Day °C','Night °C','Built-up %','Built-up change','NDVI']
    .map(function(h){return '<th scope="col">'+h+'</th>'}).join('')+'</tr></thead><tbody>'+
    top.map(function(r,i){return '<tr data-id="'+r.cell_id+'"><th scope="row">'+cellButton(r.cell_id)+'</th><td>'+(i+1)+'</td><td>'+fmt(r.score,0)+'</td><td>'+signed(r.suhi_n)+'</td><td>'+fmt(r.d_mean,1)+'</td><td>'+fmt(r.n_mean,1)+
      '</td><td>'+fmt(r.built,0)+'</td><td>'+fmt(r.built_chg,0)+'</td><td>'+fmt(r.ndvi)+'</td></tr>'}).join('')+'</tbody>';
}
