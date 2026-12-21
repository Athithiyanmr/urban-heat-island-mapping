// Surface heat island intensity (SUHI) and the three-criteria hotspot score.
// Criteria follow the CEPT/UNEP Chennai study (Deliverable 4, section 2.2.1.1b): SUHI intensity, urban
// density and green cover. The study also lists distance from water and from major roads, which are
// left out for now. The report gives no rural reference, weights or cut-offs, so the numbers in HEAT are this atlas's own choices. Change them here.
var HEAT = {
  refYear: 2022,      // last GLC-FCS30D year; one fixed set of reference cells keeps years comparable
  refBuilt: 10,       // a reference cell has less than this built-up share (%)
  refMin: 5,          // fewer reference cells than this is too few to trust
  weights: {suhi:1, built:1, green:1}
};
var METHOD_NAMES = {cept:'Three criteria (CEPT)', night:'Night LST only'};
var rural = {}, reference = {type:'none', count:0};

// Low-built, non-water cells inside the corporation, as a set of cell ids
function referenceIds(rows){
  return new Set(rows.filter(function(p){
    return p.year===HEAT.refYear && typeof p.built==='number' && p.built<HEAT.refBuilt && !(p.ndwi>0);
  }).map(function(p){return p.cell_id}));
}
// Reference day and night LST for each year: the rural ring if it was exported, else low-built cells
function setReference(rows,slug){
  var ring=rural[slug], ids=referenceIds(rows), years={};
  rows.forEach(function(p){(years[p.year]=years[p.year]||[]).push(p)});
  var useRing=ring && Object.keys(years).some(function(y){return ring[y]});
  var ok=useRing || ids.size>=HEAT.refMin, base={};
  Object.keys(years).forEach(function(y){
    var low=years[y].filter(function(p){return ids.has(p.cell_id)});
    base[y]=useRing ? ring[y] : ok ? {d:agg(values(low,'d_mean'),'mean'), n:agg(values(low,'n_mean'),'mean')} : null;
    years[y].forEach(function(p){
      var b=base[y];
      p.ref=!useRing && ok && ids.has(p.cell_id);
      p.suhi_d=b && typeof b.d==='number' && typeof p.d_mean==='number' ? p.d_mean-b.d : null;
      p.suhi_n=b && typeof b.n==='number' && typeof p.n_mean==='number' ? p.n_mean-b.n : null;
    });
  });
  return {type:useRing?'ring':ok?'inside':'none', count:ids.size};
}
// Corporation-wide intensity: average of the cells that are not themselves the reference
function intensity(rows,key){return agg(values(rows.filter(function(p){return !p.ref}),key),'mean')}

// 0 to 1 between the 5th and 95th percentile of the corporation's cells that year
function scaler(rows,get){
  var a=rows.map(get).filter(function(v){return typeof v==='number'}).sort(function(x,y){return x-y});
  if(!a.length) return function(){return null};
  var lo=a[Math.floor(0.05*(a.length-1))], hi=a[Math.ceil(0.95*(a.length-1))];
  return function(p){var v=get(p); return typeof v!=='number'||hi<=lo ? null : Math.max(0,Math.min(1,(v-lo)/(hi-lo)))};
}
function zScores(rows,key){
  var v=values(rows,key), m=agg(v,'mean'), sd=v.length ? Math.sqrt(agg(v.map(function(x){return (x-m)*(x-m)}),'mean')) : 0;
  return function(p){return sd && typeof p[key]==='number' ? (p[key]-m)/sd : 0};
}
// Score and class of every cell, year by year
function classify(rows){
  var byYear={}; rows.forEach(function(p){(byYear[p.year]=byYear[p.year]||[]).push(p)});
  Object.values(byYear).forEach(function(list){
    // Night LST ranks cells exactly as night SUHI does, because one reference value is subtracted from all
    var parts=[['suhi',scaler(list,function(p){return p.n_mean})],
      ['built',scaler(list,function(p){return p.built})],
      ['green',scaler(list,function(p){return typeof p.ndvi==='number'?-p.ndvi:null})]];
    list.forEach(function(p){
      var sum=0, w=0;
      parts.forEach(function(c){var v=c[1](p); if(v!==null){sum+=v*HEAT.weights[c[0]]; w+=HEAT.weights[c[0]]}});
      p.score=w ? 100*sum/w : null;
    });
    var zn=zScores(list,'n_mean'), zs=zScores(list,'score'), cept=$('method').value==='cept';
    list.forEach(function(p){
      p.z=zn(p);
      var s=cept ? zs(p) : p.z;
      var cool=cept && typeof p.suhi_n==='number' && p.suhi_n<=0;   // not warmer than the reference
      p.thermal_class=s>=1 && !cool ? 'Hotspot' : s<=-1 ? 'Heat sink' : 'Neutral';
    });
  });
}
function signed(v){return typeof v==='number' ? (v>0?'+':'')+v.toFixed(1)+' °C' : '–'}
function referenceText(){
  if(reference.type==='ring') return 'Compared with the rural ring around the corporation (Earth Engine export).';
  if(reference.type==='inside') return 'Compared with the '+reference.count+' cells inside the boundary that were under '+HEAT.refBuilt+'% built-up in '+HEAT.refYear+
    ' (dashed outline on the heat island maps). This is a stand-in until a rural ring outside the city is added, and it can understate the heat island.';
  return 'Heat island intensity is not available here yet. Only '+reference.count+' cells inside the boundary are under '+HEAT.refBuilt+'% built-up, so a rural reference from outside the corporation is needed.';
}

// data/rural/rural_<season>.csv from gee/rural_reference.js, read into rural[slug][year].
// data/summary.json lists the seasons that have this file, so the page does not ask for missing ones.
function loadRural(season){
  if(summary && summary.rural && summary.rural.indexOf(season)<0) return Promise.resolve({});
  return fetch(LEVEL.rural+'rural_'+season+'.csv').then(function(r){return r.ok?r.text():''}).catch(function(){return ''}).then(function(t){
    var lines=t.trim().split(/\r?\n/), head=lines[0].split(','), out={};
    if(head.indexOf('slug')<0) return out;      // missing file, or a host's "not found" page
    lines.slice(1).forEach(function(l){
      var v=l.split(','), r={}; head.forEach(function(h,i){r[h]=v[i]});
      if(r.day===''||r.night===''||!(Number(r.cells)>=HEAT.refMin)) return;
      (out[r.slug]=out[r.slug]||{})[r.year]={d:Number(r.day),n:Number(r.night)};
    });
    return out;
  });
}
