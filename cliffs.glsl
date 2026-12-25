uniform sampler2D cliffAlbedo;
uniform sampler2D cliffRelief;
varying float vMountain;
varying float vHorizon;
vec3 cliffSlope=vec3(0.);
float rockRoughness=.92, cliffWeight=0., cliffAO=1.;

// Accumulate gradients in the world axes of each projection. Remove the
// normal component only after the two frequency bands have been mixed.
struct Bed { vec4 tint; vec3 gradient; float rough; };
Bed formation(vec3 p,vec3 b){
  vec4 a=texture2D(cliffRelief,p.zy);
  vec4 c=texture2D(cliffRelief,p.xz);
  vec4 d=texture2D(cliffRelief,p.xy);
  vec3 slope=vec3(0.,a.g-.5,a.r-.5)*b.x+vec3(c.r-.5,0.,c.g-.5)*b.y+vec3(d.rg-.5,0.)*b.z;
  vec4 albedo=texture2D(cliffAlbedo,p.zy)*b.x+texture2D(cliffAlbedo,p.xz)*b.y+texture2D(cliffAlbedo,p.xy)*b.z;
  return Bed(albedo,slope,dot(b,vec3(a.b,c.b,d.b)));
}
vec3 highlands(vec3 w,vec3 n,vec3 scrubTone,vec3 talus){
  vec3 b=pow(abs(n),vec3(3.5));
  b/=dot(b,vec3(1.));
  vec3 drift=texture2D(weather,w.xz*.0018+w.y*.00086).rgb-.5;
  vec3 flakes=texture2D(weather,vec2(w.x*.011-w.z*.009,w.y*.021)).rgb-.5;
  float bed=w.y+.104*w.x-.075*w.z+drift.x*6.+flakes.y*.81;
  vec3 q=vec3(w.x,bed,w.z)+drift*8.+flakes*.86;
  Bed ledge=formation(q*vec3(.021,.041,.021),b);
  Bed grain=formation(w*.212+drift*.43,b);
  vec3 joints=texture2D(weather,vec2(w.x*.006+w.z*.012+w.y*.0015,bed*.003)+drift.xy*.047+flakes.xy*.019).rgb-.5;
  float band=bed*.84+2.3*sin(bed*.173)+2.4*flakes.x+3.*joints.y;
  float joint=1.-smoothstep(.018,.24+fwidth(band)*.48,abs(sin(band)));
  joint*=smoothstep(.065,.39,drift.y+flakes.x-joints.x)*(1.-smoothstep(.52,1.42,fwidth(band)));
  float rust=smoothstep(.07,.51,drift.y+.08*sin(.44*band)+flakes.y*.44);
  float outcrop=smoothstep(.046,.32,1.-n.y+drift.z*.33+flakes.z*.31+.158*smoothstep(135.,345.,w.y));
  #ifdef UPLAND_SLAB
    outcrop=1.;
  #endif
  float scree=smoothstep(.02,.21,1.-n.y+.26*flakes.x+.19*drift.x);
  float nearView=1.-smoothstep(60.,810.,length(w-cameraPosition));
  vec3 blocks=ledge.tint.rgb*(.26+3.75*grain.tint.rgb);
  blocks*=mix(vec3(.38,.56,.77),vec3(.9,.81,.71),rust);
  blocks*=max(.16,.92+drift.x*.88+flakes.x*.94+joints.r*.51+.052*cos(band));
  float fissure=(1.-smoothstep(.005,.059+fwidth(joints.z),abs(joints.z)))*smoothstep(-.14,.18,joints.y);
  float cavities=ledge.tint.a*grain.tint.a*(1.-.39*joint)*(1.-.39*fissure);
  float quartz=smoothstep(.59,.93,ledge.tint.a*.24+ledge.tint.b*1.6+flakes.g*.46+drift.r*.4);
  blocks+=vec3(.16,.17,.18)*quartz;
  vec3 g=ledge.gradient*2.12+grain.gradient*(.75+nearView*.91)+joints*.38;
  g+=vec3(.104,1.,-.075)*joint*.58*sin(2.*band);
  cliffWeight=vMountain*mix(scree*.48,1.,outcrop);
  cliffSlope=(g-n*dot(n,g))*cliffWeight;
  rockRoughness=clamp(mix(ledge.rough,grain.rough,.24+nearView*.47),.82,.95);
  cliffAO=mix(1.,cavities,cliffWeight);
  float debris=smoothstep(-.18,.31,flakes.x+drift.z+joints.g);
  vec3 brush=mix(scrubTone*vec3(.77,.72,.81),vec3(.073,.08,.052),.42);
  brush*=max(.34,1.+drift.x*.72+flakes.g*.73+joints.g*.44);
  vec3 apron=mix(brush,mix(talus*.74,blocks,.67),scree*(.43+debris*.56));
  return mix(apron,blocks*cavities,outcrop);
}
