var COLS = ['cell_id','thermal_class','score','suhi_n','suhi_d','d_mean','d_median','d_max','n_mean','n_median','n_max','df_mean','df_median','df_max','a_max','a_min','ndvi','ndbi','ndwi','built','built_chg','z'];
var NAMES={cell_id:'Cell',thermal_class:'Class',d_mean:'Day mean °C',d_median:'Day median °C',d_max:'Day max °C',n_mean:'Night mean °C',n_median:'Night median °C',n_max:'Night max °C',df_mean:'Day–night mean °C',df_median:'Day–night median °C',df_max:'Day–night max °C',a_max:'Air day high °C',a_min:'Air night low °C',ndvi:'NDVI',ndbi:'NDBI',ndwi:'NDWI',built:'Built-up %',built_chg:'Built-up change',score:'Heat score',suhi_n:'Night heat island °C',suhi_d:'Day heat island °C',z:'Night z-score'};
var DAY='#dc2626', NIGHT='#4f46e5', SNAP=[2000,2005,2010,2015,2020,2025];
// Heat score and z-score rank cells inside one corporation, so they are not offered for comparing corporations
var STATE_LAYERS=['d_mean','n_mean','a_max','a_min','suhi_d','suhi_n','built','built_chg','ndvi'];
var $ = function(id){return document.getElementById(id)};
var calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
var empty = {type:'FeatureCollection',features:[]}, corps = [], files = {}, summary = null;
var cells = [], boundary = null, edgeNow = null, sortKey = 'score', sortDir = -1;
var states = [], stateSort = 'd_mean', stateDir = -1;      // one entry per corporation in the overview
var selected = null, focusCell = false, mode = 'none', timer = null;

/* ---------- Map ---------- */
var esri='https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/';
var map = new maplibregl.Map({container:'map', center:[78.4,10.9], zoom:6, cooperativeGestures:true, style:{version:8,
  sources:{base:{type:'raster',tiles:[esri+'World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}'],tileSize:256,maxzoom:16,attribution:'Tiles © Esri'},
    labels:{type:'raster',tiles:[esri+'World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}'],tileSize:256,maxzoom:16}},
  layers:[{id:'base',type:'raster',source:'base'},{id:'labels',type:'raster',source:'labels'}]}});
var tip = new maplibregl.Popup({closeButton:false,closeOnClick:false,className:'tip',offset:12});
map.addControl(new maplibregl.NavigationControl({showCompass:false}));
new ResizeObserver(function(){map.resize()}).observe($('map'));
function hatch(){
  var c=document.createElement('canvas'), x=c.getContext('2d'); c.width=c.height=10; x.strokeStyle='#8e8e93'; x.lineWidth=2;
  x.fillStyle='#fff'; x.fillRect(0,0,10,10);
  [-10,0,10].forEach(function(d){x.beginPath(); x.moveTo(d-1,11); x.lineTo(d+11,-1); x.stroke()});
  return x.getImageData(0,0,10,10);
}
// 'style.load' comes before the background tiles, so a slow tile server does not hold back the data
var ready = new Promise(function(done){map.once('style.load',function(){
  map.addImage('hatch',hatch(),{pixelRatio:2});
  ['cells','edge','state','dots'].forEach(function(id){map.addSource(id,{type:'geojson',data:empty})});
  var isPoint=['==',['geometry-type'],'Point'], notPoint=['!=',['geometry-type'],'Point'];
  // Cells sit under the place names, so the names stay readable
  function under(l){map.addLayer(l,'labels')}
  under({id:'cellsFill',type:'fill',source:'cells',filter:['all',notPoint,['!=',['get','none'],true]],paint:{'fill-color':['get','fill'],'fill-opacity':0.85,'fill-outline-color':'#ffffff'}});
  under({id:'cellsNone',type:'fill',source:'cells',filter:['all',notPoint,['==',['get','none'],true]],paint:{'fill-pattern':'hatch','fill-opacity':0.8}});
  under({id:'stateFill',type:'fill',source:'state',paint:{'fill-color':['get','fill'],'fill-opacity':0.85}});
  under({id:'stateLine',type:'line',source:'state',paint:{'line-color':'#0f172a','line-width':1}});
  under({id:'edge',type:'line',source:'edge',paint:{'line-color':'#0f172a','line-width':1.5}});
  map.addLayer({id:'cellsRef',type:'line',source:'cells',filter:['==',['get','showRef'],true],paint:{'line-color':'#15803d','line-width':2,'line-dasharray':[2,1.5]}});
  map.addLayer({id:'cellsSel',type:'line',source:'cells',filter:['all',['==',['get','sel'],true],notPoint],paint:{'line-color':'#0f172a','line-width':3.5}});
  map.addLayer({id:'cells',type:'circle',source:'cells',filter:isPoint,paint:{'circle-color':['get','fill'],
    'circle-radius':['interpolate',['linear'],['zoom'],8,['case',['get','sel'],6,2],11,['case',['get','sel'],9,4.5],14,['case',['get','sel'],18,13]],
    'circle-stroke-color':['case',['get','sel'],'#0f172a','#ffffff'],'circle-stroke-width':['case',['get','sel'],2.5,1]}});
  // Corporations are tiny at state scale, so each also gets a dot until the map is zoomed in
  map.addLayer({id:'dots',type:'circle',source:'dots',maxzoom:8.5,paint:{'circle-color':['get','fill'],'circle-radius':['case',['get','on'],12,8],'circle-stroke-color':'#0f172a','circle-stroke-width':['case',['get','on'],3,1.2]}});
  function leave(){map.getCanvas().style.cursor=''; tip.remove()}
  ['cells','cellsFill','cellsNone'].forEach(function(layer){
    map.on('click',layer,function(e){openBoard(e.features[0].properties.cell_id)});
    map.on('mousemove',layer,function(e){map.getCanvas().style.cursor='pointer'; tip.setLngLat(e.lngLat).setHTML(cellTip(e.features[0].properties)).addTo(map)});
    map.on('mouseleave',layer,leave);
  });
  ['dots','stateFill'].forEach(function(layer){
    map.on('click',layer,function(e){openPlace(e.features[0].properties.slug)});
    map.on('mousemove',layer,function(e){var p=e.features[0].properties;
      map.getCanvas().style.cursor='pointer'; tip.setLngLat(e.lngLat).setHTML('<b>'+p.name+'</b><br>'+p.text+'<br>Click to open').addTo(map)});
    map.on('mouseleave',layer,leave);
  });
  done();
})});
function setData(id,data){ready.then(function(){map.getSource(id).setData(data)})}
function fit(features){ready.then(function(){
  var b=extent(features); map.resize();
  if(isFinite(b[0])) map.fitBounds([[b[0],b[1]],[b[2],b[3]]],{padding:24,duration:calm?0:600});
})}

/* ---------- Helpers ---------- */
// The chart library is large and only a corporation's page needs it, so it loads on its own.
// Until then drawChart does nothing, and cityCharts() draws everything once it is there.
var ECHARTS={src:'https://cdn.jsdelivr.net/npm/echarts@5.5.1/dist/echarts.min.js',integrity:'sha384-Mx5lkUEQPM1pOJCwFtUICyX45KNojXbkWdYhkKUKsbv391mavbfoAmONbzkgYPzR'};
var charts = {}, chartsJob = null;
function loadCharts(){
  if(!chartsJob) chartsJob=new Promise(function(done,fail){
    var s=document.createElement('script'); s.crossOrigin='anonymous'; s.integrity=ECHARTS.integrity; s.src=ECHARTS.src;
    s.onload=function(){startCharts(); done()}; s.onerror=function(){chartsJob=null; s.remove(); fail(new Error('charts'))};
    document.head.append(s);
  });
  return chartsJob;
}
function startCharts(){
  var axis={axisLabel:{color:'#64748b',fontSize:10},axisLine:{lineStyle:{color:'#cbd5e1'}},axisTick:{show:false},splitLine:{lineStyle:{color:'#e2e8f0',type:'dashed'}}};
  echarts.registerTheme('atlas',{textStyle:{fontFamily:getComputedStyle(document.body).fontFamily},
    categoryAxis:Object.assign({},axis,{splitLine:{show:false}}),valueAxis:Object.assign({},axis,{axisLine:{show:false}}),legend:{textStyle:{color:'#475569',fontSize:11}},
    tooltip:{backgroundColor:'#0f172a',borderWidth:0,textStyle:{color:'#fff',fontSize:11}}});
  ['trend','air','diff','suhi','builtT','veg','scatter','scatterN','bandsD','bandsN','cellTrend'].forEach(function(id){
    $(id).textContent=''; charts[id]=echarts.init($(id),'atlas');
    new ResizeObserver(function(){charts[id].resize()}).observe($(id));
  });
  ['scatter','scatterN'].forEach(function(id){charts[id].on('click',function(e){openBoard(e.value[2])})});
}
function drawChart(id,o){if(charts[id]) charts[id].setOption(Object.assign({animation:!calm,aria:{enabled:true}},o),true)}
function options(el, list){el.innerHTML = list.map(function(o){return '<option value="'+o[0]+'">'+o[1]+'</option>'}).join('')}
function fmt(v,d){return typeof v==='number' ? v.toFixed(d===undefined?2:d) : '–'}
function values(rows,k){return rows.map(function(r){return r[k]}).filter(function(v){return typeof v==='number'})}
function agg(a,how){
  if(!a.length) return null;
  if(how==='max') return Math.max.apply(null,a);
  if(how==='median'){var s=a.slice().sort(function(x,y){return x-y}), m=s.length>>1; return s.length%2?s[m]:(s[m-1]+s[m])/2}
  return a.reduce(function(x,y){return x+y},0)/a.length;
}
function colour(v,L){
  if(typeof v!=='number') return '#bbbbbb';
  var t=Math.max(0,Math.min(1,(v-L[1])/(L[2]-L[1])))*4, i=Math.min(3,Math.floor(t)), f=t-i;
  var a=parseInt(L[3][i].slice(1),16), b=parseInt(L[3][i+1].slice(1),16);
  return 'rgb('+[16,8,0].map(function(s){return Math.round(((a>>s)&255)*(1-f)+((b>>s)&255)*f)}).join(',')+')';
}
// Each temperature map is centred on its own average and stretched to its own spread for the loaded
// corporation and season (all years together), so night differences are not washed out by the wider
// daytime spread. The 98th percentile stops a few extreme cells stretching it.
function fitRange(){
  var rows=cells.map(function(f){return f.properties});
  ['d_mean','n_mean','a_max','a_min'].forEach(function(k){
    var a=values(rows,k), m=(RANGES[k][0]+RANGES[k][1])/2, half=(RANGES[k][1]-RANGES[k][0])/2;
    if(a.length){
      var mean=agg(a,'mean'), off=a.map(function(v){return Math.abs(v-mean)}).sort(function(x,y){return x-y});
      m=Math.round(mean*10)/10; half=Math.max(1,Math.ceil(off[Math.ceil(0.98*(off.length-1))]*2)/2);
    }
    LAYERS[k][1]=+(m-half).toFixed(1); LAYERS[k][2]=+(m+half).toFixed(1);
  });
  // SUHI scales stay centred on zero, the reference temperature
  ['suhi_n','suhi_d'].forEach(function(k){
    var a=values(rows,k).map(Math.abs).sort(function(x,y){return x-y});
    var half=a.length ? Math.max(1,Math.ceil(a[Math.ceil(0.98*(a.length-1))]*2)/2) : 3;
    LAYERS[k][1]=-half; LAYERS[k][2]=half;
  });
}
function rowsFor(year){return cells.map(function(f){return f.properties}).filter(function(p){return p.year===year})}
function yearList(){return Array.from(new Set(cells.map(function(f){return f.properties.year}))).sort()}
function nowYear(){return Number($('year').value)}
function isAir(key){return key==='a_max'||key==='a_min'}
function isTemp(key){return key==='d_mean'||key==='n_mean'||isAir(key)}
// Air temperature is optional: its layers and columns appear only where data/air/ had values
function hasAir(){return mode==='state' ? states.some(function(c){return Object.values(c.years).some(function(r){return typeof r.a_max==='number'})}) :
  cells.some(function(f){return typeof f.properties.a_max==='number'})}
// From 2021 the source leaves out more of the coast. Averages use only the cells with a value in every
// year it covers, or the change of cells would look like a change of temperature (same rule in tools/build_summary.py)
function steadyAir(rows){
  var years=new Set(), count={};
  rows.forEach(function(p){if(typeof p.a_max==='number'){years.add(p.year); count[p.cell_id]=(count[p.cell_id]||0)+1}});
  rows.forEach(function(p){p.steady=count[p.cell_id]===years.size});
}
function airValues(rows,k){return values(rows.filter(function(p){return p.steady}),k)}
function columns(){var air=hasAir(); return COLS.filter(function(c){return air||!isAir(c)})}
function offered(key){return (mode!=='state' || STATE_LAYERS.indexOf(key)>=0) && (!isAir(key) || hasAir())}
function airNote(key,rows){return isAir(key) && !values(rows,key).length ? ['There is no air temperature for '+nowYear()+'. The source covers 2003 to 2024. <button class="link" data-year="'+(nowYear()<2003?2003:2024)+'">Show '+(nowYear()<2003?2003:2024)+'</button>'] : []}
function span(){var y=mode==='state'?stateYears():yearList(); return y[0]+'–'+y[y.length-1]}
function go(el){el.scrollIntoView({behavior:calm?'auto':'smooth'})}
function cellButton(id){return '<button class="link" aria-label="Analyse cell '+id+'">'+id+'</button>'}
// A value with the unit of its layer
function unit(v,key){
  if(typeof v!=='number') return 'No data';
  if(key.indexOf('suhi')===0) return signed(v);
  if(isTemp(key)) return v.toFixed(1)+' °C';
  if(key==='built') return v.toFixed(0)+'%';
  if(key==='built_chg') return (v>0?'+':'')+v.toFixed(0)+' points';
  return v.toFixed(key==='score'?0:key==='z'?1:2);
}

/* ---------- Legend ---------- */
// info: {none, total} counts of missing values, {what} name of the mapped thing, {notes} extra sentences
function drawLegend(key,info){
  var L=LAYERS[key], digits=key==='ndvi'?1:key==='built'||key==='score'||key==='built_chg'?0:1, html='', banded=mode==='city' && BANDS[key] && $('scale').value==='bands';
  if(banded) html='<div class="steps">'+bandLabels(key).map(function(t,i){return '<span class="key"><i style="background:'+bandColour(i,key)+'"></i>'+t+' °C</span>'}).join('')+'</div>';
  else{
    var signs=key.indexOf('suhi')===0||key==='built_chg'||key==='z';
    html='<div class="ramp"><i style="background:linear-gradient(90deg,'+L[3].join(',')+') border-box"></i><div>'+[0,1,2,3,4].map(function(i){
      var v=L[1]+(L[2]-L[1])*i/4; return '<span>'+(signs&&v>0?'+':'')+v.toFixed(digits)+'</span>'}).join('')+'</div></div>';
  }
  if(info.none) html+='<span class="key"><i class="none"></i>No data ('+info.none+' of '+info.total+' '+info.what+')</span>';
  if(info.ref) html+='<span class="key"><i class="ref"></i>Reference cells</span>';
  var notes=(info.notes||[]).slice();
  if(isTemp(key) && !banded) notes.unshift(mode==='state' ? 'The scale is the same for every year, '+(isAir(key)?'2003–2024':span())+'.' : 'The middle colour is the average for '+info.place+' over '+(isAir(key)?'2003–2024':span())+' in this season, so a whole year can look warm or cool.');
  $('legend').innerHTML=html; $('mapNote').innerHTML=notes.join(' ');
}

/* ---------- Corporation view ---------- */
function cellTip(p){
  return '<b>'+p.thermal_class+', heat score '+fmt(p.score,0)+'</b><br>Day '+fmt(p.d_mean,1)+' °C · Night '+fmt(p.n_mean,1)+' °C'+
    (typeof p.suhi_n==='number'?'<br>Night heat island '+signed(p.suhi_n):'')+(typeof p.a_max==='number'?'<br>Air: day high '+fmt(p.a_max,1)+' °C, night low '+fmt(p.a_min,1)+' °C':'')+'<br>Built-up '+fmt(p.built,0)+'% · Cell '+p.cell_id+'<br>Click to analyse';
}
function matches(p){
  var c=$('cls').value;
  return (c==='All cells'||p.thermal_class===c) && String(p.cell_id).indexOf($('q').value.trim())!==-1;
}
function findCell(id){var year=nowYear(); return cells.find(function(c){return c.properties.year===year && String(c.properties.cell_id)===String(id)})}
function selectCell(id){
  selected=id===null?null:String(id);
  if(selected===null) focusCell=false;
  update(); drawCharts();
}
function openBoard(id){
  stop(); selectCell(id);
  if(!$('board').open) $('board').showModal();
  $('board').scrollTop=0;
}
function badge(c){return '<span class="badge '+String(c).toLowerCase().replace(' ','-')+'">'+c+'</span>'}
// A coloured figure card: tone, heading, value, small text
function tile(tone,name,value,note){return '<div class="tile '+tone+'"><h3>'+name+'</h3><b>'+value+'</b>'+(note?'<p title="'+note.replace(/<[^>]*>/g,'')+'">'+note+'</p>':'')+'</div>'}
// The analysis board of the selected cell
function drawCell(){
  var f=selected && findCell(selected), year=nowYear();
  $('open').disabled=!f; $('analyse').textContent=focusCell?'Use all cells in Trends':'Use this cell in Trends'; $('unfocus').hidden=!focusCell;
  if(!f){if($('board').open) $('board').close(); return}
  var p=f.properties, c=centre(f), rows=rowsFor(year);
  function avg(k){return agg(values(rows,k),'mean')}
  $('boardTitle').innerHTML='<span>'+p.cell_id+'</span>'+boundary.properties.name+', '+SEASONS[$('season').value].split(' (')[0]+' '+year;
  $('boardSub').innerHTML=c[1].toFixed(4)+'° N, '+c[0].toFixed(4)+'° E · <a target="_blank" rel="noopener" href="https://www.openstreetmap.org/?mlat='+c[1].toFixed(5)+'&mlon='+c[0].toFixed(5)+'#map=15/'+c[1].toFixed(5)+'/'+c[0].toFixed(5)+'">See the streets on OpenStreetMap</a>'+(p.ref?' · Reference cell for the heat island':'');
  $('boardClass').innerHTML=badge(p.thermal_class);
  $('boardCards').innerHTML=tile('rose','Day surface temperature',unit(p.d_mean,'d_mean'),'Heat island '+signed(p.suhi_d))+tile('indigo','Night surface temperature',unit(p.n_mean,'n_mean'),'Heat island '+signed(p.suhi_n))+
    tile('amber','Built-up land',unit(p.built,'built'),typeof p.built_chg==='number'?unit(p.built_chg,'built_chg')+' since '+yearList()[0]+(year>2022?', partly from a change of source':''):'')+tile('emerald','Green cover (NDVI)',unit(p.ndvi,'ndvi'),'Higher means more plants')+
    (typeof p.a_max==='number'?tile('sky','Air temperature',unit(p.a_max,'a_max'),'Day high. Night low '+unit(p.a_min,'a_min')):'');
  $('parts').innerHTML=[['Night heat','part_suhi','#dc2626'],['Built-up share','part_built','#d97706'],['Lack of green cover','part_green','#059669']].map(function(t){
    var v=p[t[1]], has=typeof v==='number'; return '<div class="part" style="--c:'+t[2]+';--w:'+(has?100*v:0)+'%"><div><span>'+t[0]+'</span><b>'+(has?fmt(100*v,0):'No data')+'</b></div><i></i></div>'}).join('')+
    '<p class="sub"><b>Heat score '+fmt(p.score,0)+' of 100.</b> It is the average of these bars. 0 is the low end and 100 the high end among the cells of this corporation this year.</p>';
  $('versus').innerHTML=[['Day surface','d_mean'],['Night surface','n_mean'],['Built-up land','built'],['Green cover','ndvi']].map(function(t){
    var a=avg(t[1]), v=p[t[1]], d=typeof v==='number' && a!==null ? v-a : null, digits=t[1]==='ndvi'?2:t[1]==='built'?0:1;
    return '<div><span>'+t[0]+'</span><b>'+(d===null?'–':(d>0?'+':'')+d.toFixed(digits)+(t[1]==='ndvi'?'':t[1]==='built'?' points':' °C'))+'</b></div>'}).join('');
  $('advice').innerHTML={Hotspot:'<b>A place to look at first</b>Consider shade, trees, cool roofs or water here. Visit the site before deciding, because one cell covers many streets.',
    'Heat sink':'<b>Worth protecting</b>This cell scores well below the average of the corporation. Check on site what keeps it cool.',Neutral:'<b>Near the average</b>This cell is neither a hotspot nor a heat sink this year.'}[p.thermal_class];
  $('boardFoot').textContent='1 km cell '+p.cell_id;
  var ys=yearList(), own={}; cells.forEach(function(x){if(String(x.properties.cell_id)===selected) own[x.properties.year]=x.properties});
  function series(name,k,col){return {name:name,type:'line',color:col,symbolSize:5,showSymbol:false,lineStyle:{width:2},data:ys.map(function(y){return own[y] && typeof own[y][k]==='number'?own[y][k]:null}),
    markLine:{silent:true,symbol:'none',label:{show:false},lineStyle:{color:'#94a3b8'},data:name==='Day'?[{xAxis:String(year)}]:[]}}}
  drawChart('cellTrend',{legend:{top:0,left:0},tooltip:{trigger:'axis',valueFormatter:function(v){return fmt(v,1)+' °C'}},grid:{left:28,right:10,top:30,bottom:22},xAxis:{type:'category',data:ys.map(String)},yAxis:{type:'value',scale:true},series:[series('Day','d_mean',DAY),series('Night','n_mean',NIGHT)]});
}
function drawMap(year,key){
  var L=LAYERS[key], all=cells.filter(function(f){return f.properties.year===year}), shown=all.filter(function(f){return matches(f.properties)});
  $('visible').textContent=shown.length+' / '+all.length+' cells visible'; $('count').textContent=all.length+' cells of 1 km';
  var banded=BANDS[key] && $('scale').value==='bands', points=$('shape').value==='points', isle=key.indexOf('suhi')===0;
  setData('cells',{type:'FeatureCollection',features:shown.map(function(f){
    var p=f.properties, v=p[key], has=typeof v==='number';
    return {type:'Feature',geometry:points?{type:'Point',coordinates:centre(f)}:f.geometry,properties:Object.assign({},p,
      {fill:banded && has ? bandColour(bandIndex(v,key),key) : colour(v,L),none:!has,sel:String(p.cell_id)===selected,showRef:!points && p.ref===true && isle})}})});
  var rows=all.map(function(f){return f.properties}), noGreen=rows.filter(function(r){return typeof r.ndvi!=='number'}).length;
  drawLegend(key,{none:rows.length-values(rows,key).length,total:rows.length,what:'cells',place:boundary.properties.name,
    ref:isle && !points && rows.some(function(r){return r.ref}),
    notes:isle&&reference.type==='none' ? [referenceText()] : key==='score'&&noGreen ? [noGreen+' of '+rows.length+' cells have no green cover value this year, so their score uses the other two criteria.'] : airNote(key,rows)});
}
function drawCharts(){
  if(mode!=='city') return;
  var how=$('stat').value, ys=yearList(), word={mean:'Mean',median:'Median',max:'Maximum'}[how], last=ys[ys.length-1];
  var who=focusCell?'Cell '+selected:word+' of all cells', whoMean=focusCell?'Cell '+selected:'Mean of all cells';
  $('trendTitle').textContent='Trends and distribution ('+ys[0]+'–'+last+')'+(focusCell?', cell '+selected:'');
  document.querySelectorAll('.chart').forEach(function(c){var id=c.querySelector('.plot').id;
    c.querySelector('[data-span]').textContent=id.indexOf('bands')===0 ? DECADES[0]+'–'+DECADES[DECADES.length-1] : id==='air' ? '2003–2024' : ys[0]+'–'+last});
  function pick(y){return rowsFor(y).filter(function(r){return !focusCell || String(r.cell_id)===selected})}
  function byYear(k,h){return ys.map(function(y){return agg(values(pick(y),k),h)})}
  var d=byYear('d_mean',how), n=byYear('n_mean',how);
  var early={silent:true,itemStyle:{color:'#94a3b826'},data:[[{xAxis:String(ys[0])},{xAxis:'2002'}]]};
  function base(legend){return {tooltip:{trigger:'axis',valueFormatter:function(v){return fmt(v,1)+' °C'}},legend:legend?{top:0,left:0}:undefined,grid:{left:32,right:10,top:legend?30:14,bottom:22},xAxis:{type:'category',data:ys.map(String)},yAxis:{type:'value',scale:true}}}
  function line(name,data,c,shade){return {name:name,type:'line',data:data,color:c,symbolSize:6,showSymbol:false,lineStyle:{width:2.5},markArea:shade?early:undefined}}
  $('trendSub').textContent=who+' (°C)';
  drawChart('trend',Object.assign(base(true),{series:[line('Day',d,DAY,true),line('Night',n,NIGHT)]}));
  var air=hasAir(); $('air').closest('.card').hidden=$('airText').hidden=!air;
  $('airSub').textContent=focusCell?who+' (°C)':word+' of cells with a value every year (°C)';
  drawChart('air',Object.assign(base(true),{series:[['Day high','a_max',DAY],['Night low','a_min',NIGHT]].map(function(t){
    return line(t[0],ys.map(function(y){return agg((focusCell?values:airValues)(pick(y),t[1]),how)}),t[2])})}));
  var o=base(); o.yAxis.scale=false; $('diffSub').textContent=who+', surface temperature (°C)';
  o.series=[{type:'bar',name:'Difference',color:'#f59e0b',barMaxWidth:18,itemStyle:{borderRadius:[3,3,0,0]},data:d.map(function(v,i){return v===null||n[i]===null?null:v-n[i]})}];
  drawChart('diff',o);
  var si=base(true); si.yAxis.scale=false; $('suhiSub').textContent=focusCell?who+' against the reference cells (°C)':'City cells against the reference cells (°C)';
  function island(k){return ys.map(function(y){return focusCell ? agg(values(pick(y),k),'mean') : intensity(rowsFor(y),k)})}
  var sd=island('suhi_d'), sn=island('suhi_n');
  if(sd.concat(sn).every(function(v){return v===null})) si.graphic={type:'text',left:'center',top:'middle',style:{text:'No reference cells here yet',fill:'#56657b',fontSize:13}};
  si.series=[line('Day',sd,DAY,true),line('Night',sn,NIGHT)];
  drawChart('suhi',si);
  var g=byYear('ndvi','mean'), b=byYear('built','mean'), v=base(), u=base();
  v.tooltip.valueFormatter=function(x){return fmt(x,2)}; v.series=[line('NDVI',g,'#15803d')]; $('vegSub').textContent=whoMean+', vegetation index (NDVI)';
  drawChart('veg',v);
  u.tooltip.valueFormatter=function(x){return fmt(x,0)+'%'}; u.yAxis={type:'value',max:100,axisLabel:{formatter:'{value}%'}}; u.grid.left=38;
  u.series=[{type:'bar',name:'Built-up',barMaxWidth:14,itemStyle:{borderRadius:[2,2,0,0]},data:b.map(function(x,i){return {value:x,itemStyle:{color:ys[i]>2022?'#fda4af':'#dc2626'}}})}];
  $('builtTSub').textContent=whoMean+'. Paler bars: other data source after 2022.';
  drawChart('builtT',u);
  // The change in built-up land is given to 2022 only, the last year of the first source
  var i22=ys.indexOf(2022), e=i22<0?ys.length-1:i22;
  function change(a,to,digits,suffix){return a[0]===null||a[to]===null ? '–' : (a[to]>a[0]?'+':'')+(a[to]-a[0]).toFixed(digits)+suffix}
  bullets('mBuilt',[[unit(b[0],'built'),'built-up in '+ys[0]],[unit(b[e],'built'),'built-up in '+ys[e]],[change(b,e,0,' points'),'from '+ys[0]+' to '+ys[e]]]);
  var end=ys.length-1;
  bullets('mVeg',[[fmt(g[0]),'mean NDVI in '+ys[0]],[fmt(g[end]),'mean NDVI in '+last],[change(g,end,2,''),'from '+ys[0]+' to '+last]]);
}
function bullets(id,list){$(id).innerHTML=list.map(function(t){return '<li><b>'+t[0]+'</b> '+t[1]+'</li>'}).join('')}
function drawMatrix(){
  var b=extent(cells), x0=b[0], y0=b[1], x1=b[2], y1=b[3];
  // Narrow longitude to match latitude, then centre the shape in a sharp (2x) canvas
  var SIZE=260, PAD=14, sx=Math.cos((y0+y1)/2*Math.PI/180);
  var k=(SIZE-2*PAD)/Math.max((x1-x0)*sx, y1-y0), dx=(SIZE-(x1-x0)*sx*k)/2, dy=(SIZE-(y1-y0)*k)/2;
  function path(ctx,ring){ctx.beginPath(); ring.forEach(function(q,i){ctx[i?'lineTo':'moveTo'](dx+(q[0]-x0)*sx*k, dy+(y1-q[1])*k)})}
  var box=$('matrix'); box.innerHTML='<div class="years-row"><span>Map layer</span>'+SNAP.map(function(y){return '<span data-y="'+y+'">'+y+'</span>'}).join('')+'</div>';
  [['d_mean','sun','amber'],['n_mean','moon','indigo'],['built','building','rose'],['built_chg','layers','rose'],['ndvi','trees','emerald']].forEach(function(t){
    var key=t[0], L=LAYERS[key], name=document.createElement('span'); name.className='row';
    name.innerHTML='<svg class="i '+t[2]+'" aria-hidden="true"><use href="#i-'+t[1]+'"/></svg> '+L[0]+'<small>'+L[1]+' to '+L[2]+'</small>'; box.append(name);
    SNAP.forEach(function(year){
      var b=document.createElement('button'), c=document.createElement('canvas'), ctx=c.getContext('2d'); c.width=c.height=SIZE;
      b.dataset.y=year; b.dataset.k=key; b.setAttribute('aria-label','Open '+L[0]+', '+year+', on the main map'); b.disabled=!rowsFor(year).length;
      b.onclick=function(){setLayer(key); setYear(year); go($('featured'))};
      cells.forEach(function(f){
        if(f.properties.year!==year) return;
        ctx.fillStyle=ctx.strokeStyle=typeof f.properties[key]==='number'?colour(f.properties[key],L):'#d8d8dc'; ctx.lineWidth=1;
        polygons(f.geometry).forEach(function(p){path(ctx,p[0]); ctx.fill(); ctx.stroke()});
      });
      ctx.strokeStyle='#0f172a'; ctx.lineWidth=1.5; polygons(boundary.geometry).forEach(function(p){path(ctx,p[0]); ctx.stroke()});
      var mark=document.createElement('span'); mark.textContent=unit(agg(values(rowsFor(year),key),'mean'),key).replace('No data','–');
      b.append(c,mark); box.append(b);
    });
  });
}
function markMatrix(){
  $('matrix').querySelectorAll('[data-y]:not(button)').forEach(function(e){e.classList.toggle('on',e.dataset.y===$('year').value)});
  Array.from($('matrix').querySelectorAll('button')).forEach(function(b){
    var on=b.dataset.y===$('year').value && b.dataset.k===$('layer').value; b.classList.toggle('on',on); b.setAttribute('aria-pressed',on);
  });
}
function drawScatter(year){
  $('scatterTitle').textContent='Built-up land and heat, '+year;
  var rows=rowsFor(year).filter(function(r){return typeof r.built==='number'}); $('points').textContent=rows.length+' cells';
  [['scatter','d_mean'],['scatterN','n_mean']].forEach(function(t){
    var L=LAYERS[t[1]];
    drawChart(t[0],{tooltip:{formatter:function(p){return '<b>Cell '+p.value[2]+'</b><br>Built-up '+fmt(p.value[0],0)+'%, '+fmt(p.value[1],1)+' °C<br>NDVI '+fmt(p.value[3])+'<br>Click to analyse'}},
      grid:{left:36,right:15,top:14,bottom:40},xAxis:{type:'value',max:100,name:'Built-up share (%)',nameLocation:'middle',nameGap:24,splitLine:{show:true}},yAxis:{type:'value',scale:true},
      series:[false,true].map(function(on){return {type:'scatter',z:on?3:2,color:'#0284c7',symbolSize:function(v){return on?16:typeof v[3]==='number'?5+Math.max(0,Math.min(0.7,v[3]))*22:6},     // the selected cell is drawn last, on top
        data:rows.filter(function(r){return typeof r[t[1]]==='number' && (String(r.cell_id)===selected)===on}).map(function(r){
          return {value:[r.built,r[t[1]],r.cell_id,r.ndvi],itemStyle:on?{borderColor:'#0f172a',borderWidth:2.5}:{color:colour(r[t[1]],L),opacity:0.8,borderColor:'#94a3b8',borderWidth:0.6}}})}})});
  });
}
function showCell(id){
  var f=findCell(id); if(!f) return;
  go($('featured')); map.flyTo({center:centre(f),zoom:12.2,duration:calm?0:1200});
}
// Header cells with sort buttons; keys without a name are skipped
var ARROW='<svg class="i" aria-hidden="true"><use href="#i-arrow-up-right"/></svg>';
function sortHead(keys,names,active,dir,last){
  return '<thead><tr>'+keys.map(function(k){return '<th scope="col"'+(k===active?' aria-sort="'+(dir>0?'ascending':'descending')+'"':'')+'><button data-k="'+k+'">'+names[k]+(k===active?(dir>0?' ↑':' ↓'):'')+'</button></th>'}).join('')+(last?'<th scope="col">'+last+'</th>':'')+'</tr></thead>';
}
// Missing values always go last
function sorter(k,dir){return function(a,b){
  var x=a[k], y=b[k], nx=x===null||x===undefined, ny=y===null||y===undefined;
  return nx||ny ? nx-ny : (x>y?1:x<y?-1:0)*dir;
}}
function tableRows(){return rowsFor(nowYear()).filter(matches).sort(sorter(sortKey,sortDir))}
// Only the first rows are drawn until the reader asks for all: Chennai has 582, redrawn for every year
var ROWS=50, allRows=false;
function drawTable(){
  function digits(c){return c==='score'||c==='built'||c==='built_chg'?0:/^nd/.test(c)?2:1}
  var rows=tableRows(), COLS=columns(), total=rows.length;
  if(!allRows) rows=rows.slice(0,ROWS);
  $('more').hidden=total<=ROWS; $('more').textContent=allRows?'Show the first '+ROWS+' only':'Show all '+total+' cells';
  $('tableTitle').textContent='All 1 km cells, '+nowYear();
  $('table').innerHTML=sortHead(COLS,NAMES,sortKey,sortDir,'Action')+'<tbody>'+
    rows.map(function(r){return '<tr data-id="'+r.cell_id+'"'+(String(r.cell_id)===selected?' class="on"':'')+'><th scope="row">'+cellButton(r.cell_id)+'</th>'+COLS.slice(1).map(function(c){return '<td'+(c==='d_mean'?' class="hot"':c==='ndvi'?' class="green"':'')+'>'+(c==='thermal_class'?badge(r[c]):typeof r[c]==='number'?fmt(r[c],digits(c)):r[c]||'–')+'</td>'}).join('')+'<td><button class="go" tabindex="-1">Analyse '+ARROW+'</button></td></tr>'}).join('')+
    (rows.length?'':'<tr><td colspan="'+(COLS.length+1)+'">No cells match the map options.</td></tr>')+'</tbody>';
}
function updateCity(year,key){
  var rows=rowsFor(year), shown=rows.filter(matches), pickd=selected && findCell(selected);
  function count(c){return shown.filter(function(r){return r.thermal_class===c}).length}
  function part(n){return shown.length?fmt(100*n/shown.length,0)+'% of the cells shown':''}
  function avg(k){return agg(values(rows,k),'mean')}
  var hot=count('Hotspot'), sink=count('Heat sink');
  $('tiles').innerHTML=tile('rose','Mapped cells',shown.length+' <small>/ '+rows.length+'</small>','1 km each')+tile('red','Hotspots',hot,part(hot))+tile('sky','Heat sinks',sink,part(sink))+
    (pickd?tile('slate','Selected cell',selected+' · '+unit(pickd.properties.d_mean,'d_mean'),pickd.properties.thermal_class+', heat score '+fmt(pickd.properties.score,0)):tile('slate','Selected cell','None','Select a cell on the map'));
  $('figTitle').textContent='Key figures, '+boundary.properties.name+' '+year;
  var air=agg(airValues(rows,'a_max'),'mean');
  $('cards').innerHTML=tile('rose','Day surface temperature',unit(avg('d_mean'),'d_mean'),'Heat island '+signed(intensity(rows,'suhi_d')))+tile('indigo','Night surface temperature',unit(avg('n_mean'),'n_mean'),'Heat island '+signed(intensity(rows,'suhi_n')))+
    tile('amber','Built-up land',unit(avg('built'),'built'),'Share of the average cell')+tile('emerald','Green cover (NDVI)',unit(avg('ndvi'),'ndvi'),'Higher means more plants')+
    (hasAir()?tile('sky','Air temperature',unit(air,'a_max'),air===null?'The source covers 2003 to 2024':'Day high. Night low '+unit(agg(airValues(rows,'a_min'),'mean'),'a_min')):'');
  var h=entropyOf(year);
  $('nowBuilt').textContent=year+' built-up: '+unit(avg('built'),'built'); $('nowEntropy').textContent=h==='–'?'':'Entropy: '+h;
  drawMap(year,key); drawCell(); drawTable(); drawScatter(year); drawRanking(year); markMatrix();
}

/* ---------- Overview of all corporations ---------- */
function stateYears(){
  var s=new Set(); states.forEach(function(c){Object.keys(c.years).forEach(function(y){s.add(Number(y))})});
  return Array.from(s).sort();
}
function sameSettings(){
  var s=summary && summary.settings;
  return s && s.refYear===HEAT.refYear && s.refBuilt===HEAT.refBuilt && s.refMin===HEAT.refMin;
}
// Yearly averages of one corporation: from data/summary.json if it is there and still valid, else from the city file
function stateEntry(c,season){
  var s=c.properties.slug, ready=sameSettings() && summary.seasons[season] && summary.seasons[season][s];
  function entry(ref,years){return {slug:s,name:c.properties.name,feature:c,ref:ref,years:years}}
  if(ready && !(rural[s] && ready.ref!=='ring')){
    var years={};
    Object.keys(ready.years).forEach(function(y){var r=years[y]={}; summary.keys.forEach(function(k,i){r[k]=ready.years[y][i]})});
    return Promise.resolve(entry(ready.ref,years));
  }
  // The summary covers every file there is, so a corporation it leaves out has no data this season
  if(!ready && sameSettings() && summary.seasons[season]) return Promise.resolve(null);
  return cityFile(s,season).then(function(d){
    if(!d || !d.features.length) return null;
    var kept=clipCells(d.features,c); addBuiltChange(kept);
    var rows=kept.map(function(f){return f.properties}), ref=setReference(rows,s), by={}, years={}; steadyAir(rows);
    rows.forEach(function(p){(by[p.year]=by[p.year]||[]).push(p)});
    Object.keys(by).forEach(function(y){
      years[y]={suhi_d:intensity(by[y],'suhi_d'),suhi_n:intensity(by[y],'suhi_n'),cells:by[y].length};
      ['d_mean','n_mean','ndvi','built','built_chg'].forEach(function(k){years[y][k]=agg(values(by[y],k),'mean')});
      ['a_max','a_min'].forEach(function(k){years[y][k]=agg(airValues(by[y],k),'mean')});
    });
    return entry(ref.type,years);
  });
}
// The same colour scale for every year, from all corporations on screen in this season
function fitState(){
  var rows=[]; states.forEach(function(c){rows=rows.concat(Object.values(c.years))});
  ['d_mean','n_mean','a_max','a_min','suhi_d','suhi_n'].forEach(function(k){
    var a=values(rows,k).sort(function(x,y){return x-y}), L=LAYERS[k]; if(!a.length) return;
    var lo=a[Math.floor(0.02*(a.length-1))], hi=a[Math.ceil(0.98*(a.length-1))];
    if(isTemp(k)){L[1]=Math.floor(lo); L[2]=Math.max(L[1]+2,Math.ceil(hi)); L[3]=STATE_RAMP}   // low to high, with no "average" midpoint
    else{L[2]=Math.max(1,Math.ceil(Math.max(Math.abs(lo),Math.abs(hi))*2)/2); L[1]=-L[2]}
  });
}
// Pointing at a corporation in the ranking marks it on the map
var pointed=null, drawPlaces=function(){};
function point(s){if(s!==pointed && mode==='state'){pointed=s; drawPlaces()}}
function updateState(year,key){
  var L=LAYERS[key];
  var rows=states.map(function(c){return Object.assign({slug:c.slug,name:c.name,ref:c.ref,feature:c.feature},c.years[year])});
  var missing=corps.filter(function(c){return !states.some(function(s){return s.slug===c.properties.slug})})
    .map(function(c){return {slug:c.properties.slug,name:c.properties.name,feature:c}});
  var all=rows.concat(missing);
  function props(r){return {slug:r.slug,name:r.name,on:r.slug===pointed,fill:typeof r[key]==='number'?colour(r[key],L):'#ffffff',text:unit(r[key],key)+(typeof r[key]==='number'?', '+year:' for this season')}}
  drawPlaces=function(){
    setData('state',{type:'FeatureCollection',features:all.map(function(r){return {type:'Feature',geometry:r.feature.geometry,properties:props(r)}})});
    // The dot under the pointer goes last, so it is on top
    setData('dots',{type:'FeatureCollection',features:all.slice().sort(function(a,b){return (a.slug===pointed)-(b.slug===pointed)})
      .map(function(r){return {type:'Feature',geometry:{type:'Point',coordinates:centre(r.feature)},properties:props(r)}})});
  };
  drawPlaces();
  function top(k){return rows.filter(function(r){return typeof r[k]==='number'}).sort(sorter(k,-1))[0]}
  function best(tone,name,k){var t=top(k); return tile(tone,name,t?unit(t[k],k):'–',t?t.name:'No data')}
  $('tiles').innerHTML=tile('rose','Corporations',rows.length+' <small>/ '+corps.length+'</small>','with data this season')+best('red','Hottest by day','d_mean')+best('indigo','Strongest night heat island','suhi_n')+best('amber','Most built-up','built');
  $('count').textContent=corps.length+' '+LEVEL.many; $('visible').textContent=rows.length+' / '+corps.length+' '+LEVEL.many;
  var noRef=rows.filter(function(r){return r.ref==='none'}).map(function(r){return r.name});
  drawLegend(key,{none:0,notes:all.length>values(all,key).length?['White dots have no value here'+(key.indexOf('suhi')===0&&noRef.length?' because the corporation has too little low-built land to compare with':'')+'.'].concat(airNote(key,rows)):[]});
  $('rankTitle').textContent=L[0]+', '+year;
  $('rank').innerHTML=all.sort(sorter(key,-1)).map(function(r,i){
    var v=r[key], has=typeof v==='number', at=has?Math.max(0,Math.min(100,100*(v-L[1])/(L[2]-L[1]))):0;
    return '<li><button data-s="'+r.slug+'"><span>'+(has?i+1:'')+'</span><span>'+r.name+'</span><span class="track">'+(has?'<i style="left:'+at+'%;background:'+colour(v,L)+'"></i>':'')+'</span><b>'+unit(v,key)+'</b></button></li>'}).join('');
  var keys=['name'].concat(STATE_LAYERS.filter(offered),['cells']), names={name:'Corporation',cells:'Cells',d_mean:'Day surface',n_mean:'Night surface',a_max:'Air, day high',a_min:'Air, night low',suhi_d:'Day heat island',suhi_n:'Night heat island',built:'Built-up',built_chg:'Built-up change',ndvi:'NDVI'};
  $('compareTitle').textContent='Compare corporations, '+year;
  $('compareTable').innerHTML=sortHead(keys,names,stateSort,stateDir,'Action')+'<tbody>'+all.sort(sorter(stateSort,stateDir)).map(function(r){
    return '<tr data-s="'+r.slug+'"><th scope="row"><button class="link">'+r.name+'</button></th>'+keys.slice(1).map(function(k){return '<td'+(k==='d_mean'?' class="hot"':k==='ndvi'?' class="green"':'')+'>'+(k==='cells'?fmt(r.cells,0):typeof r[k]==='number'?unit(r[k],k):'–')+'</td>'}).join('')+'<td><button class="go" tabindex="-1">Open '+ARROW+'</button></td></tr>'}).join('')+'</tbody>';
  $('rankNote').textContent='Heat island intensity is the average of each corporation’s cells minus its reference cells.'+(noRef.length?' There is no reference yet for '+noRef.join(', ')+'.':'');
}

/* ---------- Loading and switching views ---------- */
function slug(n){return String(n).toLowerCase().replace(/[^a-z0-9]+/g,'_')}
function json(url){if(!files[url]) files[url]=fetch(url).then(function(r){return r.ok?r.json():null})
  .catch(function(e){console.warn('Could not load '+url,e); delete files[url]; return null}); return files[url]}
// One corporation and season, from data/city/ (made by tools/build_cells.py, which explains the format)
function cityFile(s,season){return json(LEVEL.cells+s+'_'+season+'.json').then(function(d){return d&&unpack(d)})}
// The outline of a 1 km cell follows from its id: column and row of the MODIS sinusoidal grid, 120 cells per degree
function cellShape(id){
  var c=id.split(',').map(Number);
  function corner(x,y){var lat=90-y/120; return [(x/120-180)/Math.cos(lat*Math.PI/180),lat]}
  return {type:'Polygon',coordinates:[[corner(c[0],c[1]),corner(c[0],c[1]+1),corner(c[0]+1,c[1]+1),corner(c[0]+1,c[1]),corner(c[0],c[1])]]};
}
function unpack(d){
  var shapes=d.cells.map(cellShape), keys=Object.keys(d.values), out=[];
  var last={}; keys.forEach(function(k){last[k]=d.cells.map(function(){return 0})});
  d.years.forEach(function(year,y){d.cells.forEach(function(id,c){
    var p={cell_id:id,year:year}, i=y*d.cells.length+c;
    keys.forEach(function(k){var v=d.values[k][i]; if(v!==null) p[k]=(last[k][c]+=v)/d.scale[k]});
    if(p.d_mean===undefined) return;      // the cell has no data this year
    ['mean','median','max'].forEach(function(k){p['df_'+k]=p['d_'+k]-p['n_'+k]});
    out.push({type:'Feature',geometry:shapes[c],properties:p});
  })});
  return {type:'FeatureCollection',features:out};
}
function view(m){
  mode=m;
  document.querySelectorAll('.city').forEach(function(e){e.hidden=m!=='city'});
  document.querySelectorAll('.state').forEach(function(e){e.hidden=m!=='state'});
  $('tiles').hidden=$('visible').hidden=$('mapNote').hidden=$('legend').hidden=$('pills').hidden=document.querySelector('.layerpick').hidden=$('layerName').parentElement.hidden=m==='none';
  $('year').disabled=$('play').disabled=m==='none'; if(m==='none') $('count').textContent='';
  if(m==='none') stop();
  if(m!=='city') setData('cells',empty);
  if(m!=='state'){setData('state',empty); setData('dots',empty)}
  if(m!=='none' && !offered($('layer').value)) $('layer').value='d_mean';
  Array.from($('layer').options).forEach(function(o){o.hidden=o.disabled=!offered(o.value)});
  Array.from($('pills').children).forEach(function(g){g.hidden=!Array.from(g.querySelectorAll('[data-k]')).some(function(b){return offered(b.dataset.k)})});
}
function setYears(ys){
  var r=$('year'), old=wantYear||Number(r.value); wantYear=null;
  r.min=ys[0]; r.max=ys[ys.length-1]; r.value=old;
}
function busy(on,text){$('loading').hidden=!on; $('featured').setAttribute('aria-busy',on); if(text!==undefined) $('status').textContent=text}
// No file for this season: name the seasons that do have data
function noData(name,s){
  cells=[]; view('none');
  var have=summary?Object.keys(SEASONS).filter(function(k){return (summary.seasons[k]||{})[s]}):[];
  $('status').innerHTML='There is no '+SEASONS[$('season').value]+' data for '+name+' yet.'+(have.length?' Open another season:<br>'+have.map(function(k){return '<button data-season="'+k+'">'+SEASONS[k]+'</button>'}).join(''):' Please pick another season.');
}
var request=0, wantYear=null;
function load(){
  var s=$('place').value, mine=++request, season=$('season').value;
  busy(true,'Loading…'); stop(); tip.remove();
  if($('board').open) $('board').close();
  selected=null; focusCell=false; allRows=false; $('q').value=''; $('cls').value='All cells';
  // The rural reference is optional: without it the atlas uses low-built cells inside the boundary
  var inputs=loadRural(season).then(function(r){if(mine===request) rural=r});
  var job=inputs.then(function(){if(mine===request) return s==='all' ? openState(season,mine) : openCity(s,season,mine)});
  return job.then(function(){if(mine===request){busy(false); update()}},function(e){
    if(mine===request){view('none'); busy(false,'This view could not be loaded. Please reload the page.')} console.error(e)});
}
function openCity(s,season,mine){
  var edge=corps.find(function(c){return c.properties.slug===s});
  $('mapTitle').textContent=edge.properties.name; setData('edge',edge); fit([edge]);
  return cityFile(s,season).then(function(data){
    if(mine!==request) return;
    if(!data || !data.features.length) return noData(edge.properties.name,s);
    $('status').textContent='';
    boundary=edge; cells=clipCells(data.features,edge);
    view('city');
    addBuiltChange(cells); prepareCells(cells,s); steadyAir(cells.map(function(f){return f.properties})); ['d_mean','n_mean','a_max','a_min'].forEach(function(k){LAYERS[k][3]=HEAT_RAMP}); fitRange();
    setYears(yearList());
    // Start with the cell that has the highest heat score, so there is always one to analyse
    var first=rowsFor(nowYear()).filter(function(p){return typeof p.score==='number'}).sort(sorter('score',-1))[0]; selected=first?String(first.cell_id):null;
    drawMatrix(); drawDecades(); drawEntropy(cells,edge); cityCharts();
    loadCharts().then(function(){if(mine===request && mode==='city') cityCharts()},function(){
      if(mine===request) $('status').textContent='The charts could not be loaded. The map and tables still work. Reload the page to try again.'});
    $('refNote').textContent=referenceText();
  });
}
function cityCharts(){
  Object.values(charts).forEach(function(c){c.resize()});
  drawCharts(); drawBands(); drawScatter(nowYear()); drawCell();
}
function openState(season,mine){
  var list=corps; pointed=null;
  $('mapTitle').textContent=allName(); setData('edge',empty); fit(corps);
  return Promise.all(list.map(function(c){return stateEntry(c,season)})).then(function(got){
    if(mine!==request) return;
    states=got.filter(Boolean); cells=[];
    var out=list.filter(function(c,i){return !got[i]}).map(function(c){return c.properties.name});
    $('status').textContent=out.length?'No '+SEASONS[season]+' data yet for '+out.join(', ')+'.':'';
    if(!states.length){view('none'); return}
    view('state'); fitState(); setYears(stateYears());
  });
}
function update(){
  var year=nowYear(), key=$('layer').value;
  $('yearNow').textContent=year; $('year').setAttribute('aria-valuetext',year);
  markPill(); writeUrl();
  $('snap').querySelectorAll('button').forEach(function(b){var on=Number(b.dataset.y)===year; b.classList.toggle('on',on); b.setAttribute('aria-pressed',on)});
  $('layerName').textContent=LAYERS[key][0]+', '+SEASONS[$('season').value]+', '+year+'.'; $('layerText').textContent=LAYERS[key][4];
  document.title=(mode==='city'?boundary.properties.name+', ':'')+SEASONS[$('season').value].split(' (')[0]+' '+year+' · Urban Heat Island Mapping';
  if(mode==='city') updateCity(year,key); else if(mode==='state') updateState(year,key);
}

/* ---------- Places ---------- */
// Use whichever field holds the name; a feature with none is listed as Unnamed so it can be found and fixed
function corpName(p,i){
  var keys=['name','Name','NAME'].concat(Object.keys(p).filter(function(k){return /name|corp|ulb|city|town/i.test(k)}));
  for(var j=0;j<keys.length;j++){var v=p[keys[j]]; if(typeof v==='string' && v.trim()) return v.trim()}
  console.warn('Corporation without a name, feature '+(i+1),p);
  return 'Unnamed '+(i+1);
}
function allName(){return 'All '+corps.length+' '+LEVEL.many}
function openPlace(s){
  $('place').value=s; load();
  $('mapTitle').focus({preventScroll:true});      // the control that was used may be gone in the new view
  if($('featured').getBoundingClientRect().top<0) go($('featured'));
}

/* ---------- Link to the current view ---------- */
var lastUrl=null;
function writeUrl(){
  var q=new URLSearchParams();
  ['place','season','year','layer'].forEach(function(k){q.set(k,$(k).value)});
  var now='?'+q, place=[$('place').value,$('season').value].join();
  if(now===location.search){lastUrl=place; return}
  // A new place or season is a step for the Back button; a new year or layer is not
  history[lastUrl!==null && lastUrl!==place?'pushState':'replaceState'](null,'',now); lastUrl=place;
}
function readUrl(){
  var q=new URLSearchParams(location.search);
  var known=corps.some(function(c){return c.properties.slug===q.get('place')});
  $('place').value=known?q.get('place'):'all';
  if(SEASONS[q.get('season')]) $('season').value=q.get('season');
  if(LAYERS[q.get('layer')]) $('layer').value=q.get('layer');
  wantYear=/^\d{4}$/.test(q.get('year')||'')?Number(q.get('year')):null;
  lastUrl=null;
}
window.onpopstate=function(){   // also fires for section links, which leave the search part alone
  var q=new URLSearchParams(location.search);
  if(q.get('place')!==$('place').value || q.get('season')!==$('season').value){readUrl(); load()}
};

/* ---------- Controls ---------- */
options($('method'),Object.keys(METHOD_NAMES).map(function(k){return [k,METHOD_NAMES[k]]}));
options($('season'),Object.keys(SEASONS).map(function(k){return [k,SEASONS[k]]}));
var GROUPS=[]; Object.keys(LAYERS).forEach(function(k){var g=LAYERS[k][6]; if(GROUPS.indexOf(g)<0) GROUPS.push(g)});
function inGroup(g){return Object.keys(LAYERS).filter(function(k){return LAYERS[k][6]===g})}
$('layer').innerHTML=GROUPS.map(function(g){return '<optgroup label="'+g+'">'+inGroup(g).map(function(k){return '<option value="'+k+'">'+LAYERS[k][0]+'</option>'}).join('')+'</optgroup>'}).join('');
$('pills').innerHTML=GROUPS.map(function(g){return '<div role="group" aria-label="'+g+'">'+g+'<span>'+inGroup(g).map(function(k){return '<button data-k="'+k+'">'+LAYERS[k][5]+'</button>'}).join('')+'</span></div>'}).join('');
function markPill(){$('pills').querySelectorAll('button').forEach(function(b){var on=b.dataset.k===$('layer').value; b.classList.toggle('on',on); b.setAttribute('aria-pressed',on)})}
function setLayer(k){$('layer').value=k}
function setYear(y){$('year').value=y; update()}
function playing(on){$('play').querySelector('use').setAttribute('href',on?'#i-pause':'#i-play'); $('play').querySelector('b').textContent=on?'Pause':'Play'; $('play').setAttribute('aria-label',on?'Pause':'Play through the years')}
function stop(){if(timer){clearInterval(timer); timer=null; playing(false)}}
$('pills').onclick=function(e){var k=e.target.dataset.k; if(k){setLayer(k); update()}};
$('place').onchange=$('season').onchange=load;
$('year').oninput=function(){stop(); update()};
['layer','scale','shape','cls'].forEach(function(id){$(id).onchange=update}); $('q').oninput=update;
$('method').onchange=function(){classify(cells.map(function(f){return f.properties})); drawDecades(); update()};
$('stat').onchange=drawCharts;
$('rankBy').onchange=function(){drawRanking(nowYear())};
$('open').onclick=function(){if(selected) openBoard(selected)};
$('close').onclick=$('close2').onclick=function(){$('board').close()};
$('board').onclick=function(e){if(e.target===this) this.close()};      // a click on the dimmed page around it
$('locate').onclick=function(){$('board').close(); showCell(selected)};
$('analyse').onclick=function(){focusCell=!focusCell; $('board').close(); drawCell(); drawCharts(); go($('trends'))};
$('unfocus').onclick=function(){focusCell=false; drawCell(); drawCharts()};
$('snap').innerHTML=SNAP.map(function(y){return '<button type="button" data-y="'+y+'">'+y+'</button>'}).join('');
$('snap').onclick=function(e){var y=e.target.dataset.y; if(y && mode!=='none'){stop(); setYear(y)}};
// One pointer position shown on every small map
$('matrix').onmousemove=function(e){
  var b=e.target.closest('button'); this.classList.toggle('aim',!!b); if(!b) return;
  var q=b.getBoundingClientRect(); this.style.setProperty('--x',100*(e.clientX-q.left)/q.width+'%'); this.style.setProperty('--y',100*(e.clientY-q.top)/q.height+'%');
};
$('matrix').onmouseleave=function(){this.classList.remove('aim')};
$('play').onclick=function(){
  if(timer) return stop();
  playing(true);
  timer=setInterval(function(){var r=$('year'); setYear(r.value===r.max?r.min:Number(r.value)+1)},1000);
};
$('mapNote').onclick=function(e){if(e.target.dataset.year){stop(); setYear(e.target.dataset.year)}};
$('status').onclick=function(e){var k=e.target.dataset.season; if(k){$('season').value=k; load()}};
$('back').onclick=function(){openPlace('all')};
function pointAt(e){var b=e.target.closest('button'); if(b) point(b.dataset.s)}
$('rank').onmouseover=pointAt; $('rank').addEventListener('focusin',pointAt); $('rank').onmouseleave=function(){point(null)};
$('rank').addEventListener('focusout',function(){point(null)});
$('rank').onclick=function(e){var b=e.target.closest('button'); if(b) openPlace(b.dataset.s)};
function tableClick(id,attr,open,sort){$(id).onclick=function(e){
  var h=e.target.closest('thead button'); if(h) return sort && sort(h.dataset.k);
  var tr=e.target.closest('tr['+attr+']'); if(tr) open(tr.getAttribute(attr));
}}
function refocus(id,k){var b=$(id).querySelector('thead button[data-k="'+k+'"]'); if(b) b.focus()}
tableClick('priority','data-id',openBoard);
tableClick('table','data-id',openBoard,function(k){sortDir=k===sortKey?-sortDir:-1; sortKey=k; drawTable(); refocus('table',k)});
tableClick('compareTable','data-s',openPlace,function(k){stateDir=k===stateSort?-stateDir:k==='name'?1:-1; stateSort=k; updateState(nowYear(),$('layer').value); refocus('compareTable',k)});
$('more').onclick=function(){allRows=!allRows; drawTable(); if(!allRows) go($('cellSec'))};
$('csv').onclick=function(){
  var COLS=columns(), text=[COLS.join(',')].concat(tableRows().map(function(r){return COLS.map(function(c){return '"'+(r[c]===undefined||r[c]===null?'':r[c])+'"'}).join(',')})).join('\n');
  var a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([text],{type:'text/csv'}));
  a.download=$('place').value+'_'+$('season').value+'_'+$('year').value+'.csv'; a.click();
};
$('share').onclick=function(){
  var b=this, link=location.href.split('#')[0];
  var text=b.querySelector('span');
  function say(t){text.textContent=t; setTimeout(function(){text.textContent='Copy link to this view'},2000)}
  if(navigator.clipboard) navigator.clipboard.writeText(link).then(function(){say('Link copied')},function(){prompt('Copy this link',link)}); else prompt('Copy this link',link);
};
document.querySelector('#jump a[href="#methods"]').addEventListener('click',function(){document.querySelector('#methods details').open=true});
// The section links sit just under the header, whose height changes as its controls wrap
new ResizeObserver(function(){
  var h=document.querySelector('header'), fixed=getComputedStyle(h).position==='sticky';
  document.documentElement.style.setProperty('--head',(fixed?h.offsetHeight:0)+'px');
}).observe(document.querySelector('header'));
/* ---------- Start ---------- */
busy(true); view('none');
function firstOf(urls){return urls.reduce(function(job,url){return job.then(function(d){return d||json(url)})},Promise.resolve(null))}
Promise.all([firstOf(LEVEL.boundaries),json(LEVEL.summary)]).then(function(got){
  var d=got[0]; summary=got[1];
  if(!d){busy(false,'The atlas data could not be loaded. Please reload the page.'); return}
  corps=d.features.filter(function(c){return c.geometry});
  corps.forEach(function(c,i){
    var n=corpName(c.properties||{},i), s=slug(n);
    c.properties={slug:s,name:LEVEL.names[s]||n};
  });
  corps.sort(function(a,b){return a.properties.name.localeCompare(b.properties.name)});
  options($('place'),[['all',allName()]].concat(corps.map(function(c){return [c.properties.slug,c.properties.name]})));
  readUrl();
  // On the overview, fetch the chart library once the page is quiet, so opening a corporation is quick
  load().then(function(){if(mode==='state') (window.requestIdleCallback||setTimeout)(function(){loadCharts().catch(function(){})})});
});
