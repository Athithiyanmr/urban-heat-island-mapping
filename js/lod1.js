// LOD 1 assessment: 1 km surface temperature, built-up cover and decadal change.
// Uses the globals from app.js (cells, rowsFor, values, agg, fmt, drawChart) and geo.js.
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
    if(!(id in area)) area[id]=areaKm2(f);
    p.area=area[id];
  });
  reference=setReference(rows,slug);
  classify(rows);
}

// Percentage of the corporation's area in each temperature band, as area charts and as a table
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
    var tones=key==='d_mean'?['#94a3b8','#f59e0b','#dc2626']:['#94a3b8','#818cf8','#4338ca'];
    drawChart(t[2],{legend:{top:0,left:0,itemWidth:14},tooltip:{trigger:'axis',valueFormatter:function(v){return fmt(v,1)+'%'}},
      grid:{left:36,right:14,top:30,bottom:22},xAxis:{type:'category',boundaryGap:false,data:labels},yAxis:{type:'value',axisLabel:{formatter:'{value}%'}},
      series:DECADES.map(function(y,i){return {name:String(y),type:'line',smooth:true,smoothMonotone:'x',symbolSize:5,color:tones[i],lineStyle:{width:1.5+i*0.5},areaStyle:{opacity:0.1+i*0.07},data:cols[i]}})});
    var end=DECADES.length-1, means=[0,end].map(function(i){return agg(values(rowsFor(DECADES[i]),key),'mean')});
    function widest(i){var m=Math.max.apply(null,cols[i]); return m ? [fmt(m,0)+'% of area','at '+labels[cols[i].indexOf(m)]+' °C in '+DECADES[i]+', the largest share'] : ['–','no data in '+DECADES[i]]}
    bullets(key==='d_mean'?'mDay':'mNight',[widest(end),widest(0),[means[0]===null||means[1]===null?'–':signed(means[1]-means[0]),'change in the mean, '+DECADES[0]+' to '+DECADES[end]]]);
  });
  document.getElementById('bands').innerHTML=html;
}

// Shannon's relative entropy of built-up density across 8 directions from the boundary centre
var entropyOf=function(){return '–'};
function drawEntropy(features,edge){
  var mid=pointMean(edge), shrink=Math.cos(mid[1]*Math.PI/180), sector={};
  features.forEach(function(f){
    var id=f.properties.cell_id; if(id in sector) return;
    var c=pointMean(f);
    var angle=Math.atan2((c[0]-mid[0])*shrink, c[1]-mid[1]);
    sector[id]=Math.floor((angle+2*Math.PI)%(2*Math.PI)/(Math.PI/4));
  });
  var years=yearList().filter(function(y){return y%5===0});
  entropyOf=function(y){
    var built=[0,0,0,0,0,0,0,0], land=[0,0,0,0,0,0,0,0];
    rowsFor(y).forEach(function(r){
      if(typeof r.built!=='number') return;
      built[sector[r.cell_id]]+=r.built/100*r.area; land[sector[r.cell_id]]+=r.area;
    });
    var density=built.map(function(b,i){return land[i]?b/land[i]:null}).filter(function(d){return d!==null});
    var total=density.reduce(function(a,b){return a+b},0);
    if(density.length<2 || !total) return '–';
    return (density.reduce(function(h,d){var p=d/total; return p?h-p*Math.log(p):h},0)/Math.log(density.length)).toFixed(3);
  };
  var result=years.map(entropyOf);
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
  document.getElementById('priority').innerHTML='<thead><tr>'+['Cell','Rank','Heat score','Night heat island','Day °C','Night °C','Built-up %','Built-up change','NDVI','Action']
    .map(function(h){return '<th scope="col">'+h+'</th>'}).join('')+'</tr></thead><tbody>'+
    top.map(function(r,i){return '<tr data-id="'+r.cell_id+'"><th scope="row">'+cellButton(r.cell_id)+'</th><td>'+(i+1)+'</td><td>'+fmt(r.score,0)+'</td><td>'+signed(r.suhi_n)+'</td><td class="hot">'+fmt(r.d_mean,1)+'</td><td>'+fmt(r.n_mean,1)+
      '</td><td>'+fmt(r.built,0)+'</td><td>'+fmt(r.built_chg,0)+'</td><td>'+fmt(r.ndvi)+'</td><td><button class="go" tabindex="-1">Analyse '+ARROW+'</button></td></tr>'}).join('')+'</tbody>';
}
