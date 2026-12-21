var COLS = ['cell_id','thermal_class','score','suhi_n','suhi_d','d_mean','d_median','d_max','n_mean','n_median','n_max','df_mean','df_median','df_max','a_max','a_min','ndvi','ndbi','ndwi','built','built_chg','z'];
var NAMES={cell_id:'Cell',thermal_class:'Class',d_mean:'Day mean °C',d_median:'Day median °C',d_max:'Day max °C',n_mean:'Night mean °C',n_median:'Night median °C',n_max:'Night max °C',df_mean:'Day–night mean °C',df_median:'Day–night median °C',df_max:'Day–night max °C',a_max:'Air day high °C',a_min:'Air night low °C',ndvi:'NDVI',ndbi:'NDBI',ndwi:'NDWI',built:'Built-up %',built_chg:'Built-up change',score:'Heat score',suhi_n:'Night heat island °C',suhi_d:'Day heat island °C',z:'Night z-score'};
var DAY='#d73027', NIGHT='#4575b4', YEAR_COLOURS=['#a08fd0','#7a5bb5','#3b1f73'], SNAP=[2000,2005,2010,2015,2020,2025];
// Heat score and z-score rank cells inside one corporation, so they are not offered for comparing corporations
var STATE_LAYERS=['d_mean','n_mean','a_max','a_min','suhi_d','suhi_n','built','built_chg','ndvi'];
var $ = function(id){return document.getElementById(id)};
var calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
var empty = {type:'FeatureCollection',features:[]}, corps = [], files = {}, summary = null;
var cells = [], boundary = null, edgeNow = null, sortKey = 'score', sortDir = -1;
var states = [], stateSort = 'd_mean', stateDir = -1;      // one entry per corporation in the state or district view
var districts = [], district = null, selected = null, focusCell = false, mode = 'none', timer = null;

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
var ready = new Promise(function(done){map.on('load',function(){
  map.addImage('hatch',hatch(),{pixelRatio:2});
  ['districts','cells','edge','district','state','dots'].forEach(function(id){map.addSource(id,{type:'geojson',data:empty})});
  var isPoint=['==',['geometry-type'],'Point'], notPoint=['!=',['geometry-type'],'Point'];
  // Cells sit under the place names, so the names stay readable
  function under(l){map.addLayer(l,'labels')}
  under({id:'districts',type:'line',source:'districts',paint:{'line-color':'#8e8e93','line-width':0.7}});
  under({id:'cellsFill',type:'fill',source:'cells',filter:['all',notPoint,['!=',['get','none'],true]],paint:{'fill-color':['get','fill'],'fill-opacity':0.85,'fill-outline-color':'#ffffff'}});
  under({id:'cellsNone',type:'fill',source:'cells',filter:['all',notPoint,['==',['get','none'],true]],paint:{'fill-pattern':'hatch','fill-opacity':0.8}});
  under({id:'stateFill',type:'fill',source:'state',paint:{'fill-color':['get','fill'],'fill-opacity':0.85}});
  under({id:'stateLine',type:'line',source:'state',paint:{'line-color':'#1d1d1f','line-width':1}});
  under({id:'edge',type:'line',source:'edge',paint:{'line-color':'#1d1d1f','line-width':1.5}});
  map.addLayer({id:'cellsRef',type:'line',source:'cells',filter:['==',['get','showRef'],true],paint:{'line-color':'#15803d','line-width':2,'line-dasharray':[2,1.5]}});
  map.addLayer({id:'cellsSel',type:'line',source:'cells',filter:['all',['==',['get','sel'],true],notPoint],paint:{'line-color':'#0f172a','line-width':3.5}});
  map.addLayer({id:'cells',type:'circle',source:'cells',filter:isPoint,paint:{'circle-color':['get','fill'],
    'circle-radius':['interpolate',['linear'],['zoom'],8,['case',['get','sel'],6,2],11,['case',['get','sel'],9,4.5],14,['case',['get','sel'],18,13]],
    'circle-stroke-color':['case',['get','sel'],'#0f172a','#ffffff'],'circle-stroke-width':['case',['get','sel'],2.5,1]}});
  map.addLayer({id:'district',type:'line',source:'district',paint:{'line-color':'#1d1d1f','line-width':2}});
  // Corporations are tiny at state scale, so each also gets a dot until the map is zoomed in
  map.addLayer({id:'dots',type:'circle',source:'dots',maxzoom:8.5,paint:{'circle-color':['get','fill'],'circle-radius':8,'circle-stroke-color':'#1d1d1f','circle-stroke-width':1.2}});
  function leave(){map.getCanvas().style.cursor=''; tip.remove()}
  ['cells','cellsFill','cellsNone'].forEach(function(layer){
    map.on('click',layer,function(e){selectCell(e.features[0].properties.cell_id)});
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
function fit(feature){ready.then(function(){
  var b=turf.bbox(feature); map.resize();
  if(isFinite(b[0])) map.fitBounds([[b[0],b[1]],[b[2],b[3]]],{padding:24,duration:calm?0:600});
})}

/* ---------- Helpers ---------- */
echarts.registerTheme('atlas',{textStyle:{fontFamily:'-apple-system, BlinkMacSystemFont, Inter, system-ui, sans-serif'},title:{textStyle:{fontSize:14,fontWeight:600,color:'#1d1d1f'}},
  categoryAxis:{axisLabel:{color:'#63636a'},axisLine:{lineStyle:{color:'#c7c7cc'}},axisTick:{show:false},splitLine:{show:false}},valueAxis:{axisLabel:{color:'#63636a'},axisLine:{show:false},splitLine:{lineStyle:{color:'#ececf0'}}}});
var charts = {}; ['trend','air','diff','suhi','distD','distN','veg','scatter','scatterN','bandsD','bandsN'].forEach(function(id){
  var c=charts[id]=echarts.init($(id),'atlas'), draw=c.setOption.bind(c);
  c.setOption=function(o,fresh){draw(Object.assign({animation:!calm,aria:{enabled:true}},o),fresh)};
  new ResizeObserver(function(){c.resize()}).observe($(id));
});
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
function airNote(key,rows){return isAir(key) && !values(rows,key).length ? ['There is no air temperature for this year. The source covers 2003 to 2024.'] : []}
function span(){var y=mode==='state'?stateYears():yearList(); return y[0]+'–'+y[y.length-1]}
function go(el){el.scrollIntoView({behavior:calm?'auto':'smooth'})}
function cellButton(id){return '<button class="link" aria-label="Show cell '+id+' on the map">'+id+'</button>'}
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
  $('legend').innerHTML=html+(notes.length?'<p>'+notes.join(' ')+'</p>':'');
}

/* ---------- Corporation view ---------- */
function versusAvg(v,key){
  if(typeof v!=='number') return '';
  var d=v-(LAYERS[key][1]+LAYERS[key][2])/2;
  return Math.abs(d)<0.05 ? 'same as the '+span()+' average' : Math.abs(d).toFixed(1)+' °C '+(d>0?'above':'below')+' the '+span()+' average';
}
function cellTip(p){
  return '<b>'+p.thermal_class+', heat score '+fmt(p.score,0)+'</b><br>Day '+fmt(p.d_mean,1)+' °C · Night '+fmt(p.n_mean,1)+' °C'+
    (typeof p.suhi_n==='number'?'<br>Night heat island '+signed(p.suhi_n):'')+(typeof p.a_max==='number'?'<br>Air: day high '+fmt(p.a_max,1)+' °C, night low '+fmt(p.a_min,1)+' °C':'')+'<br>Built-up '+fmt(p.built,0)+'% · Cell '+p.cell_id;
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
function drawCell(){
  var f=selected && findCell(selected);
  $('analyse').hidden=!f; $('clear').hidden=!selected; $('analyse').textContent=focusCell?'Show all cells in trends':'Show its trend';
  if(!f){$('info').innerHTML='<p>'+(selected?'Cell '+selected+' has no values in '+nowYear()+'.':'Select a cell on the map or in a table to see its values.')+'</p>'; return}
  var p=f.properties, c=turf.centroid(f).geometry.coordinates;
  function row(n,v,s){return '<div><dt>'+n+'</dt><dd>'+v+(s?'<small>'+s+'</small>':'')+'</dd></div>'}
  $('info').innerHTML='<dl>'+row('Cell',p.cell_id,'<a target="_blank" rel="noopener" href="https://www.openstreetmap.org/?mlat='+c[1].toFixed(5)+'&mlon='+c[0].toFixed(5)+'#map=15/'+c[1].toFixed(5)+'/'+c[0].toFixed(5)+'">See the streets on OpenStreetMap</a>')+
    row('Class',p.thermal_class,(p.ref?'Reference cell, ':'')+'heat score '+fmt(p.score,0)+(typeof p.ndvi!=='number'&&typeof p.score==='number'?', without green cover':''))+
    row('Day surface temperature',unit(p.d_mean,'d_mean'),versusAvg(p.d_mean,'d_mean'))+row('Night surface temperature',unit(p.n_mean,'n_mean'),versusAvg(p.n_mean,'n_mean'))+
    (typeof p.a_max==='number'?row('Air temperature','Day high '+unit(p.a_max,'a_max')+', night low '+unit(p.a_min,'a_min')):'')+
    row('Heat island','Day '+signed(p.suhi_d)+', night '+signed(p.suhi_n))+row('Built-up land',unit(p.built,'built'))+row('Green cover (NDVI)',unit(p.ndvi,'ndvi'))+'</dl>';
}
function drawMap(year,key){
  var L=LAYERS[key], all=cells.filter(function(f){return f.properties.year===year}), shown=all.filter(function(f){return matches(f.properties)});
  $('visible').textContent=shown.length===all.length ? '' : '('+shown.length+' of '+all.length+' cells shown)';
  var banded=BANDS[key] && $('scale').value==='bands', points=$('shape').value==='points', isle=key.indexOf('suhi')===0;
  setData('cells',{type:'FeatureCollection',features:shown.map(function(f){
    var p=f.properties, v=p[key], has=typeof v==='number';
    return {type:'Feature',geometry:points?turf.centroid(f).geometry:f.geometry,properties:Object.assign({},p,
      {fill:banded && has ? bandColour(bandIndex(v,key),key) : colour(v,L),none:!has,sel:String(p.cell_id)===selected,showRef:!points && p.ref===true && isle})}})});
  var rows=all.map(function(f){return f.properties}), noGreen=rows.filter(function(r){return typeof r.ndvi!=='number'}).length;
  drawLegend(key,{none:rows.length-values(rows,key).length,total:rows.length,what:'cells',place:boundary.properties.name,
    ref:isle && !points && rows.some(function(r){return r.ref}),
    notes:isle&&reference.type==='none' ? [referenceText()] : key==='score'&&noGreen ? [noGreen+' of '+rows.length+' cells have no green cover value this year, so their score uses the other two criteria.'] : airNote(key,rows)});
}
function drawCharts(){
  var how=$('stat').value, ys=yearList(), word={mean:'mean',median:'median',max:'maximum'}[how];
  $('trendTitle').textContent='Trends since '+ys[0]+(focusCell?', cell '+selected:'');
  function pick(y){return rowsFor(y).filter(function(r){return !focusCell || String(r.cell_id)===selected})}
  var d=ys.map(function(y){return agg(values(pick(y),'d_mean'),how)}), n=ys.map(function(y){return agg(values(pick(y),'n_mean'),how)});
  var early={silent:true,itemStyle:{color:'#8e8e9326'},data:[[{xAxis:'2000'},{xAxis:'2002'}]]};
  function base(t){return {title:title(t),tooltip:{trigger:'axis',valueFormatter:function(v){return fmt(v,1)+' °C'}},grid:{left:40,right:12,top:60,bottom:25},xAxis:{type:'category',data:ys.map(String)},yAxis:{type:'value',scale:true}}}
  function line(name,data,c,shade){return {name:name,type:'line',data:data,color:c,symbolSize:6,showSymbol:false,lineStyle:{width:2},markArea:shade?early:undefined}}
  charts.trend.setOption(Object.assign(base(focusCell?'Surface temperature (°C)':'Surface temperature, '+word+' of all cells (°C)'),{legend:{top:24,left:0},series:[line('Day',d,DAY,true),line('Night',n,NIGHT)]}),true);
  $('airBox').hidden=!hasAir();
  charts.air.setOption(Object.assign(base(focusCell?'Air temperature (°C)':'Air temperature, '+word+' of cells with a value every year (°C)'),{legend:{top:24,left:0},series:[['Day high','a_max',DAY],['Night low','a_min',NIGHT]].map(function(t){
    return line(t[0],ys.map(function(y){return agg((focusCell?values:airValues)(pick(y),t[1]),how)}),t[2])})}),true);
  var o=base('Day minus night surface temperature (°C)'); o.yAxis.scale=false;
  o.series=[{type:'bar',color:'#8e8e93',barMaxWidth:18,itemStyle:{borderRadius:[3,3,0,0]},data:d.map(function(v,i){return v===null||n[i]===null?null:v-n[i]})}];
  charts.diff.setOption(o,true);
  var si=base(focusCell?'Heat island intensity (°C)':'Heat island intensity, mean of city cells (°C)'); si.legend={top:24,left:0}; si.yAxis.scale=false;
  function island(k){return ys.map(function(y){return focusCell ? agg(values(pick(y),k),'mean') : intensity(rowsFor(y),k)})}
  var sd=island('suhi_d'), sn=island('suhi_n');
  if(sd.concat(sn).every(function(v){return v===null})) si.graphic={type:'text',left:'center',top:'middle',style:{text:'No reference cells here yet',fill:'#63636a',fontSize:14}};
  si.series=[line('Day',sd,DAY,true),line('Night',sn,NIGHT)];
  charts.suhi.setOption(si,true);
  var v=base(focusCell?'Green cover (NDVI)':'Green cover, mean NDVI of all cells'); v.tooltip.valueFormatter=function(x){return fmt(x,2)};
  v.series=[line('NDVI',ys.map(function(y){return agg(values(pick(y),'ndvi'),'mean')}),'#238443')];
  charts.veg.setOption(v,true);
}
function drawMatrix(){
  // Find the extent with a loop: passing very many points to Math.min/max overflows the call stack
  var x0=Infinity, x1=-Infinity, y0=Infinity, y1=-Infinity;
  cells.forEach(function(f){polygons(f.geometry).forEach(function(p){p[0].forEach(function(c){
    if(c[0]<x0) x0=c[0]; if(c[0]>x1) x1=c[0]; if(c[1]<y0) y0=c[1]; if(c[1]>y1) y1=c[1];
  })})});
  // Narrow longitude to match latitude, then centre the shape in a sharp (2x) canvas
  var SIZE=260, PAD=14, sx=Math.cos((y0+y1)/2*Math.PI/180);
  var k=(SIZE-2*PAD)/Math.max((x1-x0)*sx, y1-y0), dx=(SIZE-(x1-x0)*sx*k)/2, dy=(SIZE-(y1-y0)*k)/2;
  function path(ctx,ring){ctx.beginPath(); ring.forEach(function(q,i){ctx[i?'lineTo':'moveTo'](dx+(q[0]-x0)*sx*k, dy+(y1-q[1])*k)})}
  var box=$('matrix'); box.innerHTML='<span></span>'+SNAP.map(function(y){return '<span>'+y+'</span>'}).join('');
  ['d_mean','n_mean','built','ndvi'].forEach(function(key){
    var L=LAYERS[key], name=document.createElement('span'); name.className='row'; name.innerHTML='<b>'+L[0]+'</b>'+L[1]+' to '+L[2]; box.append(name);
    SNAP.forEach(function(year){
      var b=document.createElement('button'), c=document.createElement('canvas'), ctx=c.getContext('2d'); c.width=c.height=SIZE;
      b.dataset.y=year; b.dataset.k=key; b.setAttribute('aria-label','Open '+L[0]+', '+year+', on the main map'); b.disabled=!rowsFor(year).length;
      b.onclick=function(){setLayer(key); setYear(year); go($('featured'))};
      cells.forEach(function(f){
        if(f.properties.year!==year) return;
        ctx.fillStyle=ctx.strokeStyle=typeof f.properties[key]==='number'?colour(f.properties[key],L):'#d8d8dc'; ctx.lineWidth=1;
        polygons(f.geometry).forEach(function(p){path(ctx,p[0]); ctx.fill(); ctx.stroke()});
      });
      ctx.strokeStyle='#1d1d1f'; ctx.lineWidth=1.5; polygons(boundary.geometry).forEach(function(p){path(ctx,p[0]); ctx.stroke()});
      b.append(c); box.append(b);
    });
  });
}
function markMatrix(){
  Array.from($('matrix').querySelectorAll('button')).forEach(function(b){
    var on=b.dataset.y===$('year').value && b.dataset.k===$('layer').value; b.classList.toggle('on',on); b.setAttribute('aria-pressed',on);
  });
}
function title(t){return {text:t,left:0,top:0}}
function drawDist(id,key,name,edges){
  var labels=['<'+edges[0]].concat(edges.slice(1).map(function(e,i){return edges[i]+'–'+e}),['≥'+edges[edges.length-1]]);
  charts[id].setOption({title:title(name+' temperature (°C), % of cells'),legend:{top:24,left:0},tooltip:{trigger:'axis',axisPointer:{type:'shadow'},valueFormatter:function(v){return fmt(v,1)+'%'}},grid:{left:40,right:12,top:60,bottom:25},
    xAxis:{type:'category',data:labels},yAxis:{type:'value',axisLabel:{formatter:'{value}%'}},color:YEAR_COLOURS,
    series:DECADES.map(function(y){
      var v=values(rowsFor(y),key), n=labels.map(function(){return 0});
      v.forEach(function(x){n[edges.filter(function(e){return x>=e}).length]++});
      return {name:String(y),type:'bar',barMaxWidth:20,barGap:'10%',itemStyle:{borderRadius:[3,3,0,0]},data:n.map(function(c){return v.length?+(100*c/v.length).toFixed(1):null})};
    })},true);
}
function drawExtras(){
  // Five class edges around the city's own average, so the bins suit each place and season
  function edges(k,step){var m=Math.round(agg(values(cells.map(function(f){return f.properties}),k),'mean')); return [-2,-1,0,1,2].map(function(i){return m+i*step})}
  drawDist('distD','d_mean','Day',edges('d_mean',2));
  drawDist('distN','n_mean','Night',edges('n_mean',1));
}
function drawScatter(year){
  [['scatter','d_mean','Day',DAY],['scatterN','n_mean','Night',NIGHT]].forEach(function(t){
    charts[t[0]].setOption({title:title('Built-up share and '+t[2].toLowerCase()+' temperature, '+year),tooltip:{formatter:function(p){return 'Cell '+p.value[2]+'<br>Built-up '+fmt(p.value[0],0)+'%, '+fmt(p.value[1],1)+' °C'}},
      grid:{left:40,right:15,top:45,bottom:40},xAxis:{type:'value',max:100,name:'Built-up share (%)',nameLocation:'middle',nameGap:26},yAxis:{type:'value',scale:true,name:'°C'},
      series:[{type:'scatter',symbolSize:8,color:t[3],itemStyle:{opacity:0.6},data:rowsFor(year).filter(function(r){return typeof r.built==='number'&&typeof r[t[1]]==='number'}).map(function(r){return [r.built,r[t[1]],r.cell_id]})}]},true);
  });
}
function showCell(id){
  var f=findCell(id); if(!f) return;
  selectCell(id); go($('featured'));
  map.flyTo({center:turf.centroid(f).geometry.coordinates,zoom:12.2,duration:calm?0:1200});
}
// Header cells with sort buttons; keys without a name are skipped
function sortHead(keys,names,active,dir){
  return '<thead><tr>'+keys.map(function(k){return '<th scope="col"'+(k===active?' aria-sort="'+(dir>0?'ascending':'descending')+'"':'')+'><button data-k="'+k+'">'+names[k]+(k===active?(dir>0?' ↑':' ↓'):'')+'</button></th>'}).join('')+'</tr></thead>';
}
// Missing values always go last
function sorter(k,dir){return function(a,b){
  var x=a[k], y=b[k], nx=x===null||x===undefined, ny=y===null||y===undefined;
  return nx||ny ? nx-ny : (x>y?1:x<y?-1:0)*dir;
}}
function tableRows(){return rowsFor(nowYear()).filter(matches).sort(sorter(sortKey,sortDir))}
function drawTable(){
  function digits(c){return c==='score'||c==='built'||c==='built_chg'?0:/^nd/.test(c)?2:1}
  var rows=tableRows(), COLS=columns();
  $('tableTitle').textContent='All 1 km cells, '+nowYear();
  $('table').innerHTML=sortHead(COLS,NAMES,sortKey,sortDir)+'<tbody>'+
    rows.map(function(r){return '<tr data-id="'+r.cell_id+'"'+(String(r.cell_id)===selected?' class="on"':'')+'><th scope="row">'+cellButton(r.cell_id)+'</th>'+COLS.slice(1).map(function(c){return '<td>'+(typeof r[c]==='number'?fmt(r[c],digits(c)):r[c]||'–')+'</td>'}).join('')+'</tr>'}).join('')+
    (rows.length?'':'<tr><td colspan="'+COLS.length+'">No cells match the map options.</td></tr>')+'</tbody>';
}
function updateCity(year,key){
  var rows=rowsFor(year);
  function share(c){return rows.length?fmt(100*rows.filter(function(r){return r.thermal_class===c}).length/rows.length,0)+'% of '+rows.length:'–'}
  function avg(k){return unit(agg(values(rows,k),'mean'),k)}
  $('figTitle').textContent='Key figures, '+year;
  $('kDay').textContent=avg('d_mean'); $('kNight').textContent=avg('n_mean'); $('kBuilt').textContent=avg('built'); $('kNdvi').textContent=avg('ndvi');
  $('airRow').hidden=!hasAir(); $('kAirD').textContent=unit(agg(airValues(rows,'a_max'),'mean'),'a_max'); $('kAirN').textContent=unit(agg(airValues(rows,'a_min'),'mean'),'a_min');
  $('kSuhiD').textContent=signed(intensity(rows,'suhi_d')); $('kSuhiN').textContent=signed(intensity(rows,'suhi_n'));
  $('kHot').textContent=share('Hotspot'); $('kSink').textContent=share('Heat sink');
  drawMap(year,key); drawCell(); drawTable(); drawScatter(year); drawRanking(year); markMatrix();
}

/* ---------- State and district view ---------- */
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
  return cityFile(s,season).then(function(d){
    if(!d || !d.features.length) return null;
    var kept=clip(d.features,c); addBuiltChange(kept);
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
function updateState(year,key){
  var L=LAYERS[key], place=district?district.label+' district':'the corporations';
  var rows=states.map(function(c){return Object.assign({slug:c.slug,name:c.name,ref:c.ref,feature:c.feature},c.years[year])});
  var missing=inDistrict().filter(function(c){return !states.some(function(s){return s.slug===c.properties.slug})})
    .map(function(c){return {slug:c.properties.slug,name:c.properties.name,feature:c}});
  var all=rows.concat(missing);
  function props(r){return {slug:r.slug,name:r.name,fill:typeof r[key]==='number'?colour(r[key],L):'#ffffff',text:unit(r[key],key)+(typeof r[key]==='number'?', '+year:' for this season')}}
  setData('state',{type:'FeatureCollection',features:all.map(function(r){return {type:'Feature',geometry:r.feature.geometry,properties:props(r)}})});
  setData('dots',{type:'FeatureCollection',features:all.map(function(r){return {type:'Feature',geometry:turf.centroid(r.feature).geometry,properties:props(r)}})});
  var noRef=rows.filter(function(r){return r.ref==='none'}).map(function(r){return r.name});
  drawLegend(key,{none:0,place:place,notes:all.length>values(all,key).length?['White dots have no value here'+(key.indexOf('suhi')===0&&noRef.length?' because the corporation has too little low-built land to compare with':'')+'.'].concat(airNote(key,rows)):[]});
  $('rankTitle').textContent=L[0]+', '+year;
  $('rank').innerHTML=all.sort(sorter(key,-1)).map(function(r,i){
    var v=r[key], has=typeof v==='number', at=has?Math.max(0,Math.min(100,100*(v-L[1])/(L[2]-L[1]))):0;
    return '<li><button data-s="'+r.slug+'"><span>'+(has?i+1:'')+'</span><span>'+r.name+'</span><span class="track">'+(has?'<i style="left:'+at+'%;background:'+colour(v,L)+'"></i>':'')+'</span><b>'+unit(v,key)+'</b></button></li>'}).join('');
  var keys=['name'].concat(STATE_LAYERS.filter(offered),['cells']), names={name:'Corporation',cells:'Cells',d_mean:'Day surface',n_mean:'Night surface',a_max:'Air, day high',a_min:'Air, night low',suhi_d:'Day heat island',suhi_n:'Night heat island',built:'Built-up',built_chg:'Built-up change',ndvi:'NDVI'};
  $('compareTitle').textContent='Compare corporations, '+year;
  $('compareTable').innerHTML=sortHead(keys,names,stateSort,stateDir)+'<tbody>'+all.sort(sorter(stateSort,stateDir)).map(function(r){
    return '<tr data-s="'+r.slug+'"><th scope="row"><button class="link">'+r.name+'</button></th>'+keys.slice(1).map(function(k){return '<td>'+(k==='cells'?fmt(r.cells,0):typeof r[k]==='number'?unit(r[k],k):'–')+'</td>'}).join('')+'</tr>'}).join('')+'</tbody>';
  $('rankNote').textContent='Heat island intensity is the average of each corporation’s cells minus its reference cells.'+(noRef.length?' There is no reference yet for '+noRef.join(', ')+'.':'');
}

/* ---------- Loading and switching views ---------- */
function slug(n){return String(n).toLowerCase().replace(/[^a-z0-9]+/g,'_')}
function json(url){if(!files[url]) files[url]=fetch(url).then(function(r){return r.ok?r.json():null})
  .catch(function(e){console.warn('Could not load '+url,e); delete files[url]; return null}); return files[url]}
// One corporation and season, from data/city/ (made by tools/build_cells.py, which explains the format)
function cityFile(s,season){return json('data/city/'+s+'_'+season+'.json').then(function(d){return d&&unpack(d)})}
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
// Trim each square to the corporation boundary (display only; values are for the whole 1 km pixel)
// Collect polygon parts from any geometry type, including GeometryCollection
function polygons(g){
  if(!g) return [];
  if(g.type==='Polygon') return [g.coordinates];
  if(g.type==='MultiPolygon') return g.coordinates;
  return g.type==='GeometryCollection' ? [].concat.apply([],g.geometries.map(polygons)) : [];
}
function clip(features,edge){
  var parts=polygons(edge.geometry), done={};
  if(!parts.length) return features;
  try{
    var area=turf.multiPolygon(parts);
    var out=features.map(function(f){
      var id=f.properties.cell_id;
      if(!(id in done)) done[id]=turf.intersect(turf.feature(f.geometry),area);
      return done[id] && {type:'Feature',geometry:done[id].geometry,properties:f.properties};
    }).filter(Boolean);
    return out.length ? out : features;
  }catch(e){console.warn('Boundary trimming skipped:',e); return features}
}
function view(m){
  mode=m;
  document.querySelectorAll('.city').forEach(function(e){e.hidden=m!=='city'});
  document.querySelectorAll('.state').forEach(function(e){e.hidden=m!=='state'});
  document.querySelector('aside').hidden=m==='none'; $('legend').hidden=$('pills').hidden=document.querySelector('.layerpick').hidden=$('layerName').parentElement.hidden=m==='none';
  $('year').disabled=$('play').disabled=m==='none';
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
  selected=null; focusCell=false; $('q').value=''; $('cls').value='All cells';
  setData('district',district?district.feature:empty);
  // The rural reference is optional: without it the atlas uses low-built cells inside the boundary
  var inputs=loadRural(season).then(function(r){if(mine===request) rural=r});
  var job=inputs.then(function(){if(mine===request) return s==='all' ? openState(season,mine) : openCity(s,season,mine)});
  return job.then(function(){if(mine===request){busy(false); update()}},function(e){
    if(mine===request){view('none'); busy(false,'This view could not be loaded. Please reload the page.')} console.error(e)});
}
function openCity(s,season,mine){
  var edge=corps.find(function(c){return c.properties.slug===s});
  $('mapTitle').textContent=edge.properties.name; setData('edge',edge); fit(edge);
  return cityFile(s,season).then(function(data){
    if(mine!==request) return;
    if(!data || !data.features.length) return noData(edge.properties.name,s);
    $('status').textContent='';
    boundary=edge; cells=clip(data.features,edge);
    view('city');
    addBuiltChange(cells); prepareCells(cells,s); steadyAir(cells.map(function(f){return f.properties})); ['d_mean','n_mean','a_max','a_min'].forEach(function(k){LAYERS[k][3]=HEAT_RAMP}); fitRange();
    setYears(yearList());
    Object.values(charts).forEach(function(c){c.resize()});
    drawCharts(); drawExtras(); drawMatrix(); drawDecades(); drawBands(); drawEntropy(cells,edge);
    $('refNote').textContent=referenceText();
  });
}
function openState(season,mine){
  var list=inDistrict();
  $('mapTitle').textContent=district?district.label+' district':'Tamil Nadu'; setData('edge',empty);
  fit(district?district.feature:districts.length?{type:'FeatureCollection',features:districts.map(function(d){return d.feature})}:{type:'FeatureCollection',features:corps});
  if(!list.length){cells=[]; view('none'); $('status').textContent='No city corporation lies in '+district.label+' district. Please pick another district.'; return}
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
  $('layerName').textContent=LAYERS[key][0]+', '+SEASONS[$('season').value]+', '+year+'.'; $('layerText').textContent=LAYERS[key][4];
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
function inDistrict(){
  if(!district) return corps;
  return corps.filter(function(c){return turf.booleanPointInPolygon(turf.centroid(c),district.feature)});
}
function fillPlaces(){
  var list=inDistrict();
  options($('place'),[['all',district?'All in district':'All Tamil Nadu']].concat(list.map(function(c){return [c.properties.slug,c.properties.name]})));
  if(district && list.length===1) $('place').value=list[0].properties.slug;
}
function openPlace(s){$('place').value=s; load(); if($('featured').getBoundingClientRect().top<0) go($('featured'))}
// Find the property that holds the district name, whatever the source file calls it
function nameKey(features){
  var p=features[0].properties, keys=Object.keys(p).filter(function(k){return typeof p[k]==='string'});
  function unique(k){return new Set(features.map(function(f){return f.properties[k]})).size}
  var named=keys.filter(function(k){return /dist/i.test(k)});
  if(!named.length) named=keys.filter(function(k){return /name/i.test(k)});
  return (named.length?named:keys).sort(function(a,b){return unique(b)-unique(a)})[0];
}

/* ---------- Link to the current view ---------- */
var lastUrl=null;
function writeUrl(){
  var q=new URLSearchParams();
  if(district) q.set('district',district.label);
  ['place','season','year','layer'].forEach(function(k){q.set(k,$(k).value)});
  var now='?'+q, place=[$('place').value,$('season').value,district&&district.label].join();
  if(now===location.search){lastUrl=place; return}
  // A new place or season is a step for the Back button; a new year or layer is not
  history[lastUrl!==null && lastUrl!==place?'pushState':'replaceState'](null,'',now); lastUrl=place;
}
function readUrl(){
  var q=new URLSearchParams(location.search);
  district=districts.find(function(d){return d.label===q.get('district')})||null;
  $('district').value=district?districts.indexOf(district):'';
  fillPlaces();
  if(q.get('place')==='all' || corps.some(function(c){return c.properties.slug===q.get('place')})){
    $('place').value=q.get('place'); if(!$('place').value){district=null; $('district').value=''; fillPlaces(); $('place').value=q.get('place')}
  }
  if(SEASONS[q.get('season')]) $('season').value=q.get('season');
  if(LAYERS[q.get('layer')]) $('layer').value=q.get('layer');
  wantYear=/^\d{4}$/.test(q.get('year')||'')?Number(q.get('year')):null;
  lastUrl=null;
}
window.onpopstate=function(){   // also fires for section links, which leave the search part alone
  var place=$('place').value, q=new URLSearchParams(location.search);
  if(q.get('place')!==place || q.get('season')!==$('season').value || (q.get('district')||'')!==(district?district.label:'')){readUrl(); load()}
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
function stop(){if(timer){clearInterval(timer); timer=null; $('play').firstChild.textContent='▶'; $('play').setAttribute('aria-label','Play through the years')}}
if(window.lucide) lucide.createIcons();
$('pills').onclick=function(e){var k=e.target.dataset.k; if(k){setLayer(k); update()}};
$('place').onchange=$('season').onchange=load;
$('district').onchange=function(){district=this.value===''?null:districts[Number(this.value)]; fillPlaces(); load()};
$('year').oninput=function(){stop(); update()};
['layer','scale','shape','cls'].forEach(function(id){$(id).onchange=update}); $('q').oninput=update;
$('method').onchange=function(){classify(cells.map(function(f){return f.properties})); drawDecades(); update()};
$('stat').onchange=drawCharts;
$('rankBy').onchange=function(){drawRanking(nowYear())};
$('analyse').onclick=function(){focusCell=!focusCell; drawCell(); drawCharts(); if(focusCell) go($('trends'))};
$('clear').onclick=function(){selectCell(null)};
$('play').onclick=function(){
  if(timer) return stop();
  this.firstChild.textContent='❚❚'; this.setAttribute('aria-label','Pause');
  timer=setInterval(function(){var r=$('year'); setYear(r.value===r.max?r.min:Number(r.value)+1)},1000);
};
$('status').onclick=function(e){var k=e.target.dataset.season; if(k){$('season').value=k; load()}};
$('rank').onclick=function(e){var b=e.target.closest('button'); if(b) openPlace(b.dataset.s)};
function tableClick(id,attr,open,sort){$(id).onclick=function(e){
  var h=e.target.closest('thead button'); if(h) return sort && sort(h.dataset.k);
  var tr=e.target.closest('tr['+attr+']'); if(tr) open(tr.getAttribute(attr));
}}
function refocus(id,k){var b=$(id).querySelector('thead button[data-k="'+k+'"]'); if(b) b.focus()}
tableClick('priority','data-id',showCell);
tableClick('table','data-id',showCell,function(k){sortDir=k===sortKey?-sortDir:-1; sortKey=k; drawTable(); refocus('table',k)});
tableClick('compareTable','data-s',openPlace,function(k){stateDir=k===stateSort?-stateDir:k==='name'?1:-1; stateSort=k; updateState(nowYear(),$('layer').value); refocus('compareTable',k)});
$('csv').onclick=function(){
  var COLS=columns(), text=[COLS.join(',')].concat(tableRows().map(function(r){return COLS.map(function(c){return '"'+(r[c]===undefined||r[c]===null?'':r[c])+'"'}).join(',')})).join('\n');
  var a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([text],{type:'text/csv'}));
  a.download=$('place').value+'_'+$('season').value+'_'+$('year').value+'.csv'; a.click();
};
$('share').onclick=function(){
  var b=this, link=location.href.split('#')[0];
  function say(t){b.textContent=t; setTimeout(function(){b.textContent='Copy link to this view'},2000)}
  if(navigator.clipboard) navigator.clipboard.writeText(link).then(function(){say('Link copied')},function(){prompt('Copy this link',link)}); else prompt('Copy this link',link);
};
document.querySelector('#jump a[href="#methods"]').addEventListener('click',function(){document.querySelector('#methods details').open=true});
// The section links sit just under the header, whose height changes as its controls wrap
new ResizeObserver(function(){
  var h=document.querySelector('header'), fixed=getComputedStyle(h).position==='sticky';
  document.documentElement.style.setProperty('--head',(fixed?h.offsetHeight:0)+'px');
}).observe(document.querySelector('header'));
// Mark the section being read
var seen=new IntersectionObserver(function(list){list.forEach(function(e){
  if(!e.isIntersecting) return;
  document.querySelectorAll('#jump a').forEach(function(a){
    var on=a.hash==='#'+e.target.id; a.classList.toggle('on',on);
    if(on) a.setAttribute('aria-current','true'); else a.removeAttribute('aria-current');
  });
})},{rootMargin:'-30% 0px -65% 0px'});
document.querySelectorAll('#jump a').forEach(function(a){seen.observe($(a.hash.slice(1)))});

/* ---------- Start ---------- */
busy(true); view('none');
Promise.all([json('data/corporations.geojson'),json('data/summary.json'),
  json('data/districts_light.json').then(function(d){return d||json('data/districts.geojson')})]).then(function(got){
  var d=got[0]; summary=got[1];
  if(!d){busy(false,'The atlas data could not be loaded. Please reload the page.'); return}
  corps=d.features.filter(function(c){return c.geometry});
  corps.forEach(function(c,i){c.properties=c.properties||{}; c.properties.name=corpName(c.properties,i); c.properties.slug=slug(c.properties.name)});
  corps.sort(function(a,b){return a.properties.name.localeCompare(b.properties.name)});
  if(got[2] && got[2].features.length){
    var key=nameKey(got[2].features);
    districts=got[2].features.filter(function(f){return f.geometry && f.properties[key]})
      .map(function(f){return {label:String(f.properties[key]),feature:f}})
      .sort(function(a,b){return a.label.localeCompare(b.label)});
    options($('district'),[['','All districts']].concat(districts.map(function(x,i){return [i,x.label]})));
    setData('districts',got[2]);
  }
  readUrl(); load();
});
