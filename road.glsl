uniform sampler2D gravel;
uniform sampler2D aggregate;
struct RoadSample {vec3 tint; vec2 slope; float ao; float rough; float alpha;};

// Road stencil read from the outbound lane, aligned to its chainage.
float exitMark(vec2 p) {
  vec2 q=vec2((2.73-p.x)/.6,(p.y-8.)/1.82);
  float glyph=floor(q.x);
  vec2 t=fract(q);
  float x=t.x,y=t.y;
  float cap=step(.86,y)+step(y,.14);
  float stem=step(x,.21), end=step(.62,x), mid=step(abs(y-.5),.068);
  float ink=glyph<1.?max(cap+mid,y<.5?stem:end):
            glyph<2.?max(step(y,.14),step(abs(x-.41),.108)):
            glyph<3.?max(cap,stem+end):
                     max(stem,mid+step(y,.14)+end*step(y,.5));
  return clamp(ink,0.,1.)*step(0.,glyph)*step(glyph,3.)*step(x,.83)*step(0.,q.y)*step(q.y,1.);
}
#ifdef TAR
vec2 seedAt(vec2 p){
  vec2 h=vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3)));
  return fract(sin(h)*43758.54);
}
// Broken Voronoi seams with two octaves of lateral displacement.
float fractures(vec2 p){
  vec2 q=p*vec2(.48,.27)+.14*(texture2D(weather,p*.056).rg-.5)
       +.04*(texture2D(weather,p*.19).gb-.5);
  vec2 cell=floor(q),f=fract(q);
  float d=8.,second=8.;
  for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
    vec2 o=vec2(float(i),float(j));
    vec2 v=o+.13+.74*seedAt(cell+o)-f;
    float r=dot(v,v);
    second=min(second,max(d,r));d=min(d,r);
  }
  float aa=max(.003,length(fwidth(q)));
  return (1.-smoothstep(.001,.005+aa,second-d))*(.005/(.005+aa))*smoothstep(.48,.66,cloud(p*.019));
}
#endif
RoadSample roadAt(vec2 p,vec2 lane){
  float station=-lane.y-1.;
  bool approach=lane.y<0.;
  #ifdef TAR
  if(approach)lane.y=3.26;
  #else
  // Residential asphalt sections encode chainage in the second UV.
  bool sideStreet=station>=3999.;
  int street=int(floor((station-4000.+.01)*.001));
  if(sideStreet)station-=4000.+1000.*float(street);
  bool anne=station>1999.;
  if(anne)station-=2000.;
  if(approach)lane.y=2.6;
  #endif
  mat2 turn=mat2(.8,.6,-.6,.8);
  float scale=lane.y>3.?1.12:.79;
  float weathering=cloud(p*.012);
  float patchiness=cloud(p*.084+weathering*.03);
  float breakup=cloud(p*.53);
  float blend=smoothstep(.26,.74,patchiness);
  vec2 u=p*scale;
  vec2 v=turn*p*scale*.71;
  vec4 a=texture2D(aggregate,u),b=texture2D(aggregate,v);
  vec2 slope=mix(a.rg-.502,transpose(turn)*(b.rg-.502),blend)*2.;
  vec2 orm=mix(a.ba,b.ba,blend);
  float grit=mix(texture2D(gravel,u*.38).r,texture2D(gravel,v*.46).r,blend);
  float fines=texture2D(gravel,turn*p*.097+patchiness*.022).r;
  float pebble=clamp((.9-orm.y)*1.5+.7*(orm.x-.86),-.32,.51);
  float coarse=texture2D(gravel,p*.58+vec2(weathering,patchiness)*.05).g;
  float wear=(.27+grit*2.12+fines*.9+pebble*1.48+coarse*.46)*(.52+.62*weathering+.36*breakup);
  float edge=abs(lane.x)/lane.y;
  float drift=(patchiness-.5)*.19+(breakup-.5)*.14;
  float shoulder=smoothstep(.69,1.,edge+drift);
  vec3 sand=vec3(.405,.355,.274)*wear;
  float track;
  vec3 base;
  float roughness=orm.y;
  #ifdef TAR
    track=1.-smoothstep(.075,.31,abs(abs(abs(lane.x)-1.72)-.79+drift*.48));
    float line=abs(abs(lane.x)-3.39);
    float paint=(1.-smoothstep(.038,.07+fwidth(lane.x),line))*smoothstep(.24,.65,patchiness+pebble);
    bool local=lane.y<3.6;
    if(local)paint=0.;
    base=(local?vec3(.121,.119,.114):vec3(.085,.089,.094))*wear*(1.-(local?.085:.28)*track);
    base=mix(base,vec3(.54,.47,.31)*wear,paint*.72);
    float crack=(local?.39:1.24)*fractures(p)*(1.-smoothstep(10.,47.,distance(worldP,cameraPosition)));
    base=mix(base*(1.-crack*.94),sand,(local?.067:.67)*shoulder*shoulder);
    if(approach){
      float u=abs(lane.x);
      float aa=clamp(.6*fwidth(lane.x),.004,.32);
      float paintLife=clamp(.87+.32*(breakup-.5)+.51*pebble,.31,.98);
      float center=(1.-smoothstep(.052-aa,.076+aa,u))*smoothstep(8.,12.,station);
      float gap=min(abs(station-134.),min(abs(station-423.),abs(station-658.)));
      float yellow=(1.-smoothstep(.05-aa,.073+aa,abs(u-2.79)))*smoothstep(14.,18.,station)
        *smoothstep(4.,6.,gap)*(1.-smoothstep(761.,767.,station));
      float ramp=abs(station-119.);
      float chevron=abs(fract((ramp+u*.84)*1.84)-.5);
      float bars=(1.-smoothstep(.21,.28,chevron))*(1.-smoothstep(1.85,1.92,ramp))*(1.-smoothstep(2.87,3.,u));
      center*=smoothstep(1.9,2.,ramp);
      float stop=(1.-smoothstep(.15,.19,abs(station-7.4)))*step(.02,lane.x)*step(u,2.94);
      if(station<10.)stop=max(stop,exitMark(vec2(lane.x,station)));
      base=base*1.42+vec3(.026,.03,.037);
      base=mix(base,vec3(.73,.46,.078)*wear,paintLife*yellow);
      base=mix(base,vec3(.81,.804,.76)*wear,paintLife*max(max(center,bars),stop));
    }
    roughness=local?.934:roughness-.065-.083*track;
    slope*=.57;
    orm.x*=1.-crack*.48;
  #else
    track=(1.-smoothstep(.05,.18,abs(edge-.38+drift*.42)))*smoothstep(1.,2.,lane.y);
    base=mix(vec3(.298,.292,.254)*wear,sand,shoulder);
    base*=1.-.22*track+.38*(patchiness-.5);
    base*=mix(1.,.73,smoothstep(180.,1300.,distance(worldP,cameraPosition)));
    slope*=.64-.35*track+.25*shoulder;
    roughness-=.07*track;
  #endif
  float cover=1.-smoothstep(lane.y>3.?.927:.70,1.,edge+drift*(lane.y>3.?.4:1.));
  #ifndef TAR
  if(approach){
    float tar=anne?1.:smoothstep(3.3,4.1,station);
    float x=lane.x+.032*(breakup-.5);
    float rut=1.-smoothstep(.09,.31,abs(abs(abs(x)-1.25)-.74));
    float repair=step(abs(station-251.),8.)*step(x,.1)+step(abs(station-778.),3.4)
        +step(abs(station-407.),1.1)*step(.58,x)+step(abs(station-49.),1.)*step(x,-.8);
    vec3 seal=vec3(.186,.186,.178)*wear*(1.-.115*rut-.32*repair);
    seal=mix(seal,sand,.49*smoothstep(.84,1.,edge+drift));
    float ramp=min(abs(station-415.),abs(station-594.));
    float bars=(1.-smoothstep(.09,.16,abs(fract((abs(x)+ramp)*1.43)-.5)))*step(ramp,1.58);
    float stop=step(abs(station-5.9),.17)*step(0.,x)+exitMark(vec2(x+.11,station+1.45));
    float center=step(abs(x),.05)*step(station,20.)*step(6.,station);
    if(anne){
      ramp=min(abs(station-143.),min(abs(station-187.),min(abs(station-472.),abs(station-881.))));
      bars=(1.-smoothstep(.13,.19,abs(fract((abs(x)+ramp)*1.28)-.5)))*step(ramp,1.66)*1.84;
      center=0.;
      float arrow=abs(station-336.);
      if(arrow<1.65)center=max(step(abs(x+.89),.105),step(abs(x+.89),.52-.49*abs(arrow-.32)));
      seal=vec3(.199,.201,.197)*wear*(1.-.058*rut-.12*smoothstep(.55,.88,breakup));
      seal=mix(seal,sand,smoothstep(.81,1.,edge+drift)*.64);
    }
    if(sideStreet){
      // Vivian, Susan, Jally and Sidney respectively. Jally loses its
      // seal immediately after the Sidney turn in the March 2024 frames.
      tar=street==2?1.-smoothstep(155.,159.,station+drift):1.;
      seal=vec3(.239,.236,.224)*wear*(.97-.09*rut+.12*(weathering-.5));
      seal=mix(seal,sand,smoothstep(.77,1.,edge+drift*.56)*.78);
      if(street==2)base=mix(base,vec3(.43,.316,.203)*wear,.74);
      float chevron=abs(station-265.);
      bars=street==0?(1.-smoothstep(.13,.21,abs(fract((abs(x)-chevron)*.95)-.5)))*step(chevron,2.)*1.88:0.;
      float end=street==3?76.225:502.336;
      float approachS=end-station;
      stop=(street==3 || street==0)?step(abs(approachS-5.8),.15)*step(x,0.)+exitMark(vec2(-x,approachS+.15)):0.;
      if(street==3)stop+=step(abs(station-5.8),.15)*step(0.,x)+exitMark(vec2(x,station+.15));
      center=street==3?step(abs(x),.043)*step(5.8,min(station,approachS))*step(min(station,approachS),19.):0.;
      float kerb=step(.881,edge)*step(edge,.98);
      if(street==0 && (station<190. || station>341.))seal=mix(seal,vec3(.51,.49,.43)*wear,kerb*.87);
    }
    seal=mix(seal,vec3(.81,.79,.70)*wear,clamp(.39*bars+.86*stop+.78*center,0.,1.));
    base=mix(base,seal,tar);
    cover=mix(cover,1.-smoothstep(.94,1.,edge+.27*drift),tar);
    roughness=mix(roughness,.89,tar);
    slope*=1.-.52*tar;
  }
  #endif
  return RoadSample(base,slope,orm.x,clamp(roughness,.55,.97),cover);
}
