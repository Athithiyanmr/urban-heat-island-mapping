// Small geometry helpers, so the page needs no geometry library. Coordinates are [longitude, latitude].

// Collect polygon parts from any geometry type, including GeometryCollection
function polygons(g){
  if(!g) return [];
  if(g.type==='Polygon') return [g.coordinates];
  if(g.type==='MultiPolygon') return g.coordinates;
  return g.type==='GeometryCollection' ? [].concat.apply([],g.geometries.map(polygons)) : [];
}
// [west, south, east, north] of a list of features
function extent(features){
  var b=[Infinity,Infinity,-Infinity,-Infinity];
  features.forEach(function(f){polygons(f.geometry).forEach(function(p){p[0].forEach(function(c){
    if(c[0]<b[0]) b[0]=c[0]; if(c[1]<b[1]) b[1]=c[1]; if(c[0]>b[2]) b[2]=c[0]; if(c[1]>b[3]) b[3]=c[1];
  })})});
  return b;
}
// Twice the signed area and the first moments of a ring, measured from its first point to keep precision
function moments(ring){
  var o=ring[0], a=0, x=0, y=0;
  for(var i=0;i<ring.length-1;i++){
    var px=ring[i][0]-o[0], py=ring[i][1]-o[1], qx=ring[i+1][0]-o[0], qy=ring[i+1][1]-o[1], w=px*qy-qx*py;
    a+=w; x+=(px+qx)*w; y+=(py+qy)*w;
  }
  return {a:a,x:x,y:y,o:o};
}
// Centre of area of a feature (holes are taken out)
function centre(f){
  var A=0, X=0, Y=0;
  polygons(f.geometry).forEach(function(p){p.forEach(function(ring,i){
    var m=moments(ring), s=(i?-1:1)*(m.a<0?-1:1);
    A+=s*m.a; X+=s*(m.x/3+m.o[0]*m.a); Y+=s*(m.y/3+m.o[1]*m.a);
  })});
  return A ? [X/A,Y/A] : polygons(f.geometry)[0][0][0];
}
// Plain average of the outline points. It leans towards detailed stretches of the outline, so use centre() for
// anything new. drawEntropy keeps it so that its values stay close to those published before.
function pointMean(f){
  var n=0, x=0, y=0;
  polygons(f.geometry).forEach(function(p){p.forEach(function(ring){for(var i=0;i<ring.length-1;i++){x+=ring[i][0]; y+=ring[i][1]; n++}})});
  return [x/n,y/n];
}
// Area in km² on a sphere
function areaKm2(f){
  var R=6378.137, rad=Math.PI/180, sum=0;
  polygons(f.geometry).forEach(function(p){p.forEach(function(ring,i){
    var a=0;
    for(var j=0;j<ring.length-1;j++) a+=(ring[j+1][0]-ring[j][0])*rad*(2+Math.sin(ring[j][1]*rad)+Math.sin(ring[j+1][1]*rad));
    sum+=(i?-1:1)*Math.abs(a*R*R/2);
  })});
  return sum;
}
// The part of a ring inside a convex cell (Sutherland–Hodgman). Cell corners run counter-clockwise.
function clipRing(ring,cell){
  var pts=ring.slice(0,-1);
  for(var e=0;e<cell.length-1 && pts.length;e++){
    var a=cell[e], dx=cell[e+1][0]-a[0], dy=cell[e+1][1]-a[1], out=[], p=pts[pts.length-1], sp=dx*(p[1]-a[1])-dy*(p[0]-a[0]);
    for(var i=0;i<pts.length;i++){
      var q=pts[i], sq=dx*(q[1]-a[1])-dy*(q[0]-a[0]);
      if((sp>=0)!==(sq>=0)){var t=sp/(sp-sq); out.push([p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t])}
      if(sq>=0) out.push(q);
      p=q; sp=sq;
    }
    pts=out;
  }
  return pts.length>2 ? pts.concat([pts[0]]) : null;
}
// Trim square cells to a boundary, and drop those outside it. A cell comes once per year with the same outline,
// so each outline is worked out once. This is for display and area; values are for the whole 1 km cell.
function clipCells(features,edge){
  var parts=polygons(edge.geometry), done={};
  if(!parts.length) return features;
  function trim(g){
    var cell=g.coordinates[0], full=Math.abs(moments(cell).a), kept=[], area=0;
    parts.forEach(function(p){
      var outer=clipRing(p[0],cell); if(!outer) return;
      var holes=p.slice(1).map(function(h){return clipRing(h,cell)}).filter(Boolean);
      var a=Math.abs(moments(outer).a)-holes.reduce(function(s,h){return s+Math.abs(moments(h).a)},0);
      if(a>full*1e-9){kept.push([outer].concat(holes)); area+=a}
    });
    return !kept.length ? null : area>full*(1-1e-9) ? g : {type:'MultiPolygon',coordinates:kept};
  }
  var out=[];
  features.forEach(function(f){
    var id=f.properties.cell_id;
    if(!(id in done)) done[id]=trim(f.geometry);
    if(done[id]) out.push({type:'Feature',geometry:done[id],properties:f.properties});
  });
  return out.length ? out : features;
}
