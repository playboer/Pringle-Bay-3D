
uniform sampler2D surface;
uniform vec2 beachEnd;
uniform vec4 reefUV;
uniform sampler2D reefMap;
uniform highp sampler2D dem;
uniform vec2 elevationMeters;
uniform sampler2D surfMap;
uniform sampler2D windField;
uniform vec4 surfaceUV;
varying vec3 seaPos;
varying vec3 waveN;
varying float compression;
varying float swellHeight;
// Follow the same NW/SW/NE diagonal and open-water index mask as land.ts.
float bedHeight(vec2 uv,float optical,out bool onTerrain){
  onTerrain=false;
  vec2 size=vec2(textureSize(dem,0)),grid=uv*size-.5;
  if(any(lessThan(grid,vec2(0.)))||any(greaterThanEqual(grid,size-1.)))return -optical;
  ivec2 i=ivec2(floor(grid));
  vec2 f=fract(grid);
  vec3 samples=vec3(texelFetch(dem,i+ivec2(1,0),0).r,texelFetch(dem,i+ivec2(0,1),0).r,0.);
  vec3 weights=vec3(f,1.-f.x-f.y);
  if(weights.z>=0.)samples.z=texelFetch(dem,i,0).r;
  else {
    samples.z=texelFetch(dem,i+ivec2(1),0).r;
    weights=vec3(1.-f.yx,-weights.z);
  }
  vec3 heights=mix(vec3(elevationMeters.x),vec3(elevationMeters.y),samples);
  // All-zero triangles are culled in ground(). Only there use estimated bathymetry.
  onTerrain=any(greaterThan(heights,vec3(0.)));
  return onTerrain?dot(weights,heights):-optical;
}
void main(){
  vec2 p=seaPos.xz;
  vec2 uv=p*surfaceUV.xy+surfaceUV.zw;
  vec4 data=texture2D(surface,uv);
  float bedDepth=oceanDepth(p,data);

  bool onTerrain;
  float terrainY=bedHeight(uv,bedDepth,onTerrain);
  float waterDepth=seaPos.y-terrainY;
  // Taper optical depth at the edge of the estimated seabed. Open-water
  // triangles have no opaque surface behind them, even at wave troughs.
  float depth=max(0.,seaPos.y+(onTerrain?-terrainY:0.)+bedDepth*smoothstep(.18,1.8,bedDepth));
  float alpha=onTerrain?smoothstep(0.,.12,waterDepth):1.;
  float estuary=data.a;
  vec3 V=normalize(cameraPosition-seaPos);
  float dist=length(cameraPosition-seaPos);
  float t=clockTime;
  vec2 motion=vec2(.086,.031)*t;
  // Warp two independent wind fields on kilometre scales. Even when only
  // the coarsest mip survives, the texture axes no longer line up across the bay.
  vec2 fetch=texture2D(weather,p*.000317-motion*.008,2.).gb-.5;
  vec2 sea=p+63.*fetch;
  vec2 gust=texture2D(weather,mat2(.0061,.0027,-.0027,.0061)*sea-motion*.1).gb-.5;
  vec2 windUV=p+19.*fetch.yx;
  vec2 chop=texture2D(weather,windUV*vec2(.057,.032)-motion*.58+.043*gust).rg-.5;
  vec2 ripple=texture2D(surfMap,windUV*.058-motion*.193+.018*gust).gb-.5;
  vec2 capillary=texture2D(surfMap,windUV.yx*.154+motion.yx*.463+.01*chop).bg-.5;
  float farSea=smoothstep(92.,620.,dist);
  vec2 windP=sea-vec2(1.92,.3)*t;
  vec2 facets=texture2D(windField,windP*vec2(.00051,.00032)).rg-.5;
  facets+=.81*(texture2D(windField,mat2(.00016,.000062,-.000048,.000086)*windP).gr-.5);
  facets+=.57*(texture2D(windField,windP.yx*vec2(.000037,.000059)).rg-.5);
  vec2 slope=(mix(.21*gust,.226*facets,farSea)+.27*chop+.28*ripple+.17*capillary)*(1.-.85*estuary);
  slope*=1.-smoothstep(3300.,11200.,dist);
  vec3 N=normalize(mix(waveN,vec3(0.,1.,0.),farSea*.32)+vec3(slope.x,0.,slope.y)*(.47+.53*smoothstep(0.,1.8,depth)));
  float facing=clamp(dot(N,V),0.,1.);
  float fresnel=.02+.98*pow(1.-facing,5.);
  vec3 R=reflect(-V,N);
  R.y=abs(R.y);
  float obstacle=depth<2.4?rockReflection(seaPos,R):0.;
  vec3 sky=mix(heavensWithStars(R,0.),vec3(.061,.071,.076),obstacle);
  vec3 reflected=sky/(1.+sky*.25)*vec3(.62,.78,.92);
  float patchiness=cloud(sea*.006+gust*.025);
  vec3 bottom=mix(vec3(.108,.114,.098),vec3(.33,.26,.16),data.b)*(.52+patchiness*.62);
  vec3 deep=vec3(.012,.047,.086);
  vec3 water=mix(vec3(.021,.154,.142),deep,smoothstep(.2,18.,depth+patchiness*4.));
  water=mix(water,vec3(.025,.089,.076),estuary);
  vec3 transmittance=exp(-vec3(.68,.34,.26)*depth/max(.61,facing));
  vec3 body=mix(water,bottom,transmittance);
  vec2 headland=p-beachEnd;
  float reefSide=(1.-smoothstep(-28.,90.,headland.x+gust.x*45.+headland.y*.27))
     *smoothstep(-455.,-175.,headland.y)*(1.-smoothstep(337.,535.,headland.y));
  float kelp=smoothstep(.34,.65,.54*cloud(p*.007+gust*.047)+.29*cloud(p*.029)+.17*cloud(p*.14));
  vec3 pool=mix(vec3(.015,.044,.052),vec3(.006,.017,.019),kelp);
  pool=mix(pool,vec3(.004,.014,.028),smoothstep(4.,17.,depth));
  body=mix(body,pool,reefSide*.98);
  float weeds=reefSide*smoothstep(.16,1.86,depth)*smoothstep(.45,.78,kelp+.31*gust.x);
  body=mix(body,vec3(.004,.012,.008),weeds*.84);
  float backLight=pow(max(0.,dot(-V,sunDir)),3.);
  float ridge=smoothstep(.08,.48,compression)*smoothstep(-.4,1.2,swellHeight);
  body+=vec3(.023,.142,.124)*ridge*(.34+backLight);
  body*=mix(.82+.31*patchiness+.26*dot(N,sunDir), .09+.08*patchiness+.12*max(0.,dot(N,moonDir)), night);
  vec3 col=mix(body,reflected,fresnel);
  float shine=max(0.,dot(R,sunDir));
  float glitter=(1.-overcast*.86)*(1.-duskFill*.55)*(1.-night);
  col+=(1.-obstacle)*glitter*vec3(1.,.72,.38)*(.19*pow(shine,103.)+(.42+fresnel)*12.*pow(shine,2350.));
  float moonShine=max(0.,dot(R,moonDir));
  col+=(1.-obstacle)*night*(1.-overcast*.75)*vec3(.52,.66,.92)*(.14*pow(moonShine,64.)+(.32+fresnel)*2.6*pow(moonShine,620.));
  // Foam flows landward with each bore. Gusts and counter-rotating eddies
  // pull the cells into tendrils in the thinning backwash.
  vec2 drift=p-vec2(.59,.21)*t;
  vec2 twist=texture2D(weather,drift*.043+.07*fetch,1.6).gb-.5;
  float spray=cloud(drift*.051+gust*.15+fetch*.66);
  float wind=cloud(windUV*.018-motion*.08);
  vec2 roam=texture2D(weather,drift*.186-motion*.13,1.).gb-.5;
  vec2 q=drift+twist*.78+roam*.145;
  // Threshold F2-F1 independently at each scale. Use undistorted footprint
  // gradients so eddy shear doesn't wash narrow cell walls out of the mip chain.
  vec2 dx=dFdx(p),dy=dFdy(p);
  vec2 scale=vec2(.114,.178);
  mat2 fine=mat2(.32,-.19,.19,.32);
  vec4 cells=textureGrad(surfMap,q*scale,dx*scale,dy*scale);
  vec4 threads=textureGrad(surfMap,fine*(q+.084*roam)+motion*.26,fine*dx,fine*dy);
  vec4 micro=textureGrad(surfMap,q*.92-motion,dx*.92,dy*.92);
  float fleck=cloud(drift*.41+twist*.14);
  float pixel=max(length(dx),length(dy));
  float resolved=1.-smoothstep(.025,.15,pixel);
  float width=.101+.16*(fleck-.5)+.11*roam.x;
  float web=1.-smoothstep(width-.037,width+.037,cells.r);
  float filaments=1.-smoothstep(.065,.159,threads.r+.15*(micro.r-.36));
  // The narrowest strands disappear first. Keep torn edges of larger
  // foam patches visible at middle distance, then converge to mean coverage.
  vec2 veilUV=(q+.41*twist+.15*roam)*vec2(.043,.066);
  float veil=textureGrad(surfMap,veilUV,dx*.048,dy*.048).r;
  float torn=1.-smoothstep(.085,.2,veil+.29*(fleck-.5)+.18*roam.y);
  float islands=mix(.16,.73*torn,1.-smoothstep(.08,.36,pixel));
  float lace=mix(islands,max(web,filaments*smoothstep(.21,.66,fleck+.12*twist.x)),resolved);
  float bubbles=(1.-smoothstep(.137,.285,micro.a))*resolved;
  float froth=.34*spray+.27*wind+.26*fleck+.13*(1.-threads.r);
  float breaking=smoothstep(.15,.44,depth)*(1.-smoothstep(.85,1.4,depth));
  float pitching=smoothstep(-.051,.225,compression+.23*(spray-.5)+.065*swellHeight);
  float pulse=.5+.5*sin(bedDepth*3.6+t*1.31+gust.x*4.9+2.8*spray+4.*twist.x);
  float caps=smoothstep(.18,.41,compression+.23*(spray-.5)+.12*(wind-.5)+.21*farSea*facets.x);
  float shore=1.-smoothstep(.7,5.,depth);
  float foamHead=breaking*(.12+.47*pitching+.36*pulse);
  float trailing=1.-smoothstep(.05,.51,depth);
  float fingers=smoothstep(.32,.67,froth+.06*pulse);
  float runup=trailing*(.2+.8*fingers);
  vec2 wake=(p-wakeUV.xy)*wakeUV.z+.5;
  float rock=texture2D(rockWake,wake+.22*twist*wakeUV.z).r;
  rock*=1.-smoothstep(.42,.5,max(abs(wake.x-.5),abs(wake.y-.5)));
  float ring=smoothstep(.1,.94,rock+.23*(spray-.5)+.09*sin(16.*rock+t*2.2));
  vec2 reefCoord=(p+twist*2.65+gust*1.32)*reefUV.xy+reefUV.zw;
  float reef=texture2D(reefMap,reefCoord).r;
  float bore=.5+.5*sin(t*1.48+dot(p,vec2(.14,.09))+spray*5.);
  float wash=smoothstep(.31,.82,reef+.62*(froth-.5)+.26*(bore-.5));
  float foamBreak=smoothstep(.35,.63,.37*spray+.33*wind+.30*fleck+twist.x*.44);
  float impact=max(wash*(.15+.27*pitching+.39*bore)*foamBreak,ring);
  float turbulent=max(foamHead*(1.-reefSide*.72),max(ring*.63,caps))+.26*shore*pitching;
  float density=smoothstep(.51,.84,froth+.4*turbulent);
  float foam=clamp(density*min(1.,turbulent*1.65)+runup*.38,0.,1.);
  vec3 foamDay=mix(vec3(.28,.35,.45),vec3(1.48,1.29,1.1),clamp(.53+dot(N,sunDir)*.77,0.,1.));
  vec3 foamNight=vec3(.20,.27,.38)*(.72+.38*max(0.,dot(N,moonDir)));
  vec3 foamColor=mix(foamDay,foamNight,night);
  // Open gaps between individual rafts of bubbles, especially in rock wakes.
  float gaps=smoothstep(.22,.79,threads.r+.51*(spray-.5)+.37*(micro.r-.5)+.58*twist.x);
  float raft=smoothstep(.34,.69,.33*wind+.37*spray+.3*fleck+.51*twist.g+.22*roam.g);
  foam*=.23+.72*raft;
  foam*=1.-.32*smoothstep(.38,.75,veil+.29*twist.x)*shore;
  foam*=1.-(.36+.24*ring)*gaps;
  float network=clamp(runup+.68*turbulent+.52*ring+.22*shore*fingers,0.,1.);
  foam=mix(foam,1.,lace*network*.94)*(1.-.58*bubbles)*(1.-estuary);
  foam*=mix(1.,.44+.56*data.b,farSea*shore);
  foam*=1.-.81*reefSide;
  foam*=1.-.56*reefSide*farSea*(1.-foamBreak);
  foam=max(foam,impact*(.26+.66*raft+.25*lace)*(.96-.42*gaps));
  col=mix(col,vec3(.028,.069,.079),.6*ring);
  col*=.96+.11*fleck;
  col=mix(col,foamColor*(.43+.85*fleck+.26*threads.a+.21*lace+.28*roam.x)*(1.-.49*rock),foam);
  col*=1.-.34*obstacle-.12*ring;
  col=mix(atmosphere(col,seaPos),col,.48);
  col=mix(col,heavens(-V),smoothstep(7600.,13900.,dist));
  gl_FragColor=vec4(col,alpha*coastalSide(p));
}
