uniform sampler2D skyMap;
uniform float skyWarmth;
uniform float duskFill;
uniform vec3 moonDir;
vec3 hash33(vec3 p){
  p=fract(p*vec3(.1031,.1030,.0973));
  p+=dot(p,p.yxz+33.33);
  return fract((p.xxy+p.yxx)*p.zyx);
}
vec3 starLayer(vec3 dir,float scale,float density,float radius,float twinkleAmt){
  vec3 p=dir*scale;
  vec3 cell=floor(p);
  vec3 rnd=hash33(cell);
  if(rnd.x>density)return vec3(0.);
  vec3 center=cell+.22+rnd*.56;
  float d=length(p-center);
  float core=exp(-(d*d)/(radius*radius));
  float twinkle=1.-twinkleAmt+twinkleAmt*sin(clockTime*(1.3+rnd.y*3.4)+rnd.z*62.83);
  vec3 tint=mix(vec3(.72,.86,1.),vec3(1.,.88,.72),rnd.z);
  return tint*core*twinkle*(.65+1.25*fract(rnd.y*17.3));
}
vec3 starryNight(vec3 dir,float showStars){
  float elev=max(0.,dir.y);
  // Deep Cape midnight sky fading gently into coastal horizon mist.
  vec3 zenith=vec3(.004,.009,.024);
  vec3 horizonMist=vec3(.02,.034,.058);
  vec3 base=mix(horizonMist,zenith,pow(elev,.48));
  float starFade=showStars*smoothstep(.02,.22,dir.y)*(1.-overcast*.88);
  if(starFade>.001){
    // Subtle tilted Southern Hemisphere Milky Way dust band.
    float galactic=exp(-pow(dot(dir,normalize(vec3(.42,.38,-.82)))*4.6,2.));
    float nebula=cloud(dir.xz*1.9/(elev+.35)+vec2(.17,.43));
    base+=vec3(.026,.035,.06)*galactic*(.45+.9*nebula)*starFade;
    // Multi-scale crisp stars (bright magnitude, medium field, fine dust).
    vec3 stars=starLayer(dir,62.,.14,.095,.22)*2.8;
    stars+=starLayer(dir,134.,.17,.105,.16)*1.55;
    stars+=starLayer(dir,240.,.19,.115,.1)*(.65+1.0*galactic);
    base+=stars*starFade;
  }
  // Soft silver-blue moonlight halo & lunar disc when moon is above horizon.
  float moonAlign=max(0.,dot(dir,moonDir));
  float moonVis=smoothstep(-.05,.12,moonDir.y)*(1.-overcast*.7);
  vec3 moonGlow=vec3(.48,.62,.88)*(pow(moonAlign,18.)*.16+pow(moonAlign,260.)*.55);
  vec3 moonDisc=vec3(.92,.95,1.)*1.9*smoothstep(.99982,.99993,moonAlign)*showStars;
  return base+(moonGlow+moonDisc)*moonVis;
}
vec3 heavensWithStars(vec3 dir,float showStars){
  float az=atan(dir.z,dir.x)-atan(sunDir.z,sunDir.x);
  az=mod(az+3.141593,6.283186)-3.141593;
  float alt=asin(clamp(dir.y,-1.,1.));
  float angle=asin(clamp(sunDir.y,-1.,1.));
  float v=max(.035,alt-(angle-.085)*exp(-abs(az)*1.8)*smoothstep(0.,max(.02,angle),alt));
  vec3 pic=texture2D(skyMap,vec2(fract(.613+az*.159155),.5+v*.31831)).rgb;
  // Fade residual ground silhouettes in the HDR panorama into coastal haze.
  vec3 horizon=mix(vec3(.72,.72,.84),vec3(1.68,1.27,.94),max(0.,cos(az)));
  horizon=mix(horizon,vec3(1.24,1.06,.86),skyWarmth*.48);
  horizon*=.85+.16*cloud(dir.xz*.47+dir.y*1.22)+.12*exp(-abs(alt)*32.);
  pic=mix(horizon,pic,smoothstep(.034,.084+skyWarmth*.09,v));
  float alignment=max(0.,dot(sunDir,dir));
  float sunset=(1.-smoothstep(.05,.67,sunDir.y));
  vec3 glow=mix(vec3(1.,.49,.15),vec3(1.,.64,.36),skyWarmth*.45);
  vec3 tint=mix(vec3(.68,.84,1.06),vec3(1.58,.75,.27),sunset*(.24+.76*alignment));
  // Twilight afterglow transitioning cleanly between sunset and starry night.
  vec3 twilight=mix(vec3(.09,.13,.24),vec3(.56,.31,.23),exp(-max(0.,alt)*7.)*(.32+.68*alignment));
  vec3 daySky=pic*tint*.68+glow*(pow(alignment,26.)*.68+pow(alignment,350.)*1.4)*(1.-overcast*.88);
  daySky=mix(daySky,max(daySky*.42,twilight),duskFill*.76);
  // Southeaster low coastal salt-haze horizon scattering.
  float lowBand=exp(-max(0.,alt)*9.5);
  daySky=mix(daySky,mix(fogTint,fogSunTint,.32+.45*alignment)*1.12,skyWarmth*lowBand*.42);
  // Overcast diffused cool cloud deck.
  float cloudTex=.84+.24*cloud(dir.xz*.55/(max(.12,dir.y+.24))+clockTime*vec2(.003,.001));
  vec3 deck=mix(vec3(.34,.39,.44),vec3(.56,.61,.66),smoothstep(-.05,.52,dir.y))*cloudTex*(1.-duskFill*.55);
  daySky=mix(daySky,deck,overcast*.84);
  float disk=(1.-overcast*.95)*(1.-duskFill*.75)*(1.-night);
  daySky+=glow*24.*disk*smoothstep(.999963,.999984,alignment);
  if(night>.001){
    vec3 nightSky=starryNight(dir,showStars);
    return mix(daySky,nightSky,night);
  }
  return daySky;
}
vec3 heavens(vec3 dir){
  return heavensWithStars(dir,1.);
}
