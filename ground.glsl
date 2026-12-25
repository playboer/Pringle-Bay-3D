uniform sampler2D stone;
uniform sampler2D gravel;
uniform sampler2D sand;
uniform vec2 beachEnd;
float wetShelf=0.;
#ifdef DISTANT_HEADLAND
uniform vec4 northPass;
uniform vec4 eastPass;
#endif
uniform sampler2D scrub;
uniform sampler2D streets;
uniform sampler2D surface;
uniform sampler2D riverMap;
uniform vec4 riverUV;
float channel=0.;
uniform vec4 surfaceUV;
uniform vec3 coastalBeach;
uniform vec3 coastalWetSand;
uniform vec3 coastalFynbos;
uniform vec3 coastalRock;
uniform vec3 coastalRoad;
uniform sampler2D surfMap;
float beachWeight=0.,film=0.,sandRough=.94,quartz=0.;
vec3 sandSlope=vec3(0.);
vec3 beachAt(vec3 w,vec3 n){
  vec2 p=w.xz;
  float patches=cloud(p*.019);
  float grit=cloud(p*.57);
  float front=swashAt(p,clockTime);
  float last=max(swashAt(p,clockTime-1.12)-.03,swashAt(p,clockTime-2.45)-.094);
  float wetLine=max(max(front,last),swashAt(p,clockTime-3.66)-.15)+.19+.092*(grit-.5)+.16*(patches-.5);
  film=1.-smoothstep(wetLine-.035,wetLine+.115,w.y);
  float damp=1.-smoothstep(.78,1.67,w.y+.27*(patches-.5));
  sandRough=mix(mix(.924,.63,damp),.086+.054*grit,film);
  vec3 blend=pow(abs(n),vec3(3.));
  blend/=max(.00001,dot(blend,vec3(1.)));
  vec2 bend=texture2D(weather,p*.083,2.).gb-.5;
  vec3 q=w*.53+patches*.07+vec3(bend.x,0.,bend.y)*.18;
  float dust=texture2D(sand,q.xz).g*blend.y+texture2D(sand,q.yz).g*blend.x+texture2D(sand,q.xy).g*blend.z;
  vec2 uv=mat2(.76,-.65,.65,.76)*p+vec2(bend.y,-bend.x)*.087;
  float grain=texture2D(sand,uv*1.23+grit*.018,-.45).r;
  float fines=texture2D(sand,uv*.187).g;
  float wind=cloud(p*.058);
  // Two wind directions and ripple spacings (~6–9 cm). Filter at grazing angles.
  vec2 phase=vec2(uv.x*76.,dot(uv,vec2(92.,22.)))+bend*7.3+2.*sin(uv.y*vec2(4.,6.)+wind*4.);
  vec2 ridges=sin(phase)*(1.-smoothstep(vec2(.64),vec2(2.9),fwidth(phase)));
  float ripples=mix(ridges.x,ridges.y,smoothstep(.28,.72,wind))*smoothstep(.21,.62,patches+.32*bend.y);
  vec4 micro=texture2D(surfMap,p*1.49+bend*.42);
  vec3 crystal=texture2D(gravel,p*.82+bend*.23).rgb;
  vec2 grains=(micro.gb-.5)*.35+(grit-.5)*.15+(crystal.rg-.21)*.23;
  sandSlope=vec3(grains.x,0.,grains.y)*(1.-.92*film)+vec3(.049,0.,-.042)*ripples*(1.-damp);
  quartz=smoothstep(.88,.98,micro.g)*smoothstep(.67,.91,micro.b)*(1.-film);
  float speckle=texture2D(surfMap,uv*.47+patches*.06+bend*.29).a;
  float shell=smoothstep(.65,.86,crystal.r+.36*(speckle-.5));
  float albedo=.223+shell*.39+.139*speckle+.62*dust+.57*grain+.46*fines+.32*(grit-.5)+.12*(patches-.5)+.63*crystal.r;
  vec3 cream=vec3(.646,.632,.557)*albedo*(.89+.19*wind+.035*ripples);
  return cream*mix(mix(1.,.61,damp),.32,film);
}
vec3 cliffMap(vec3 p,vec3 n){
  vec3 b=pow(abs(n),vec3(4.));
  b/=max(.0001,dot(b,vec3(1.)));
  return texture2D(stone,p.yz).rgb*b.x+texture2D(stone,p.xz).rgb*b.y+texture2D(stone,p.xy).rgb*b.z;
}
vec3 cover(vec3 w, vec3 n){
  vec2 uv=w.xz*surfaceUV.xy+surfaceUV.zw;
  vec4 data=texture2D(surface,uv);
  vec3 plan=texture2D(streets,(w.xz*surfaceUV.xy)/(1.-1./vec2(textureSize(surface,0)))+.5).rgb;
  #ifdef DISTANT_HEADLAND
    // Only continue local masks for the first few metres. Clamping these
    // across the apron would drag roads and wetland colours to the horizon.
    float beyond=max(abs(w.z)-abs(northPass.y),w.x-eastPass.x);
    plan*=1.-smoothstep(0.,9.,beyond);
    data.r=mix(data.r,1.,smoothstep(0.,64.,beyond));
    data.ba*=1.-smoothstep(0.,18.,beyond);
  #endif
  float micro=cloud(w.xz*.037), thicket=cloud(w.xz*.0051);
  float macro=cloud(w.xz*.0013);
  float grain=cloud(w.xz*.36);
  vec3 detail=texture2D(sand,w.xz*.18).rgb;
  vec3 strata=cliffMap(w*vec3(.029,.057,.029)+thicket*.08,n)*(.58+micro);
  vec3 chips=cliffMap(w*.251,n);
  strata*=vec3(.96,1.,1.08)*(.52+chips*3.3);
  float fleck=(micro-.5)*.63+(thicket-.5)*.44+(grain-.5)*.38;
  vec3 shrub=texture2D(scrub,w.xz*.019+vec2(macro,micro)*.12).rgb;
  float bush=shrub.r*2.7+fleck+.6*(macro-.5);
  vec3 leaf=mix(coastalFynbos*.34,coastalFynbos*1.18,clamp(bush,0.,1.));
  float dryPatch=smoothstep(.38,.76,cloud(w.xz*.0038)*.68+cloud(w.xz*.012)*.32);
  leaf=mix(leaf,leaf*vec3(1.05,.76,.57),dryPatch*.58);
  leaf*=.17+shrub.g*1.5+grain*.5+cloud(w.xz*.062)*.6;
  leaf*=mix(vec3(1.),texture2D(scrub,w.xz*.18).rgb*4.6+.25,1.-smoothstep(7.,58.,length(w-cameraPosition)));
  // Close ground cover breaks up the bare spaces between individual shrubs.
  vec3 grit=texture2D(gravel,w.xz*.74).rgb;
  vec3 lowScrub=texture2D(scrub,w.xz*.36+vec2(thicket,micro)*.15).rgb;
  float nearGround=1.-smoothstep(18.,113.,length(w-cameraPosition));
  float dry=smoothstep(.36,.77,micro*.52+grain*.31+thicket*.17);
  leaf=mix(leaf,leaf*(.25+3.7*lowScrub+.84*grit)+grit*vec3(.28,.22,.16)*dry,nearGround*.85);
  float crag=smoothstep(.17,.48,1.-n.y+fleck*.83+.14*smoothstep(65.,260.,w.y));
  vec3 ground=mix(leaf,strata*coastalRock*1.7,crag);
  // Cross-bedded grit on the slopes between fynbos clumps.
  vec3 groundDetail=cliffMap(w*.69+micro*.04,n);
  float broken=smoothstep(.03,.36,1.-n.y+fleck*.34)*nearGround;
  ground=mix(ground,ground*(.24+grit*1.2+groundDetail*2.5)+grit*vec3(.21,.2,.186),broken*.86);
  vec3 litter=texture2D(scrub,w.xz*.93+grain*.05).rgb;
  vec3 scree=(.052+grit*.4+litter*.22)*vec3(.85,.82,.77)*(.36+grain*1.25);
  ground=mix(ground,scree,broken*(.47+.29*micro));
  #ifdef MOUNTAIN_TERRAIN
    if(vMountain>0.) ground=mix(ground,highlands(w,n,leaf,scree),vMountain);
  #endif
  float tide=smoothstep(.25,1.45,w.y+fleck*.34);
  float beach=smoothstep(.15,.86,data.b+.54*data.a+fleck*.72);
  float merge=smoothstep(2.2,6.8,w.y+fleck*6.+(1.-beach)*1.5);
  // Use a continuous world coordinate here: a filtered raster alone
  // would leak cream and the specular wet film across the last texel.
  vec2 local=w.xz-beachEnd;
  float south=smoothstep(-520.,-310.,local.y);
  // Natural organic meandering sand-to-rock transition (~38 m feathered zone, zero ruler cutoff)
  float rim=max(0.,local.y-9.)*.33+max(0.,1.15-w.y)*1.6;
  float sandDrift=(micro-.5)*26.+(thicket-.5)*18.+(grain-.5)*7.;
  float across=smoothstep(-22.,16.,local.x-rim+sandDrift);
  float permitted=mix(1.,across,south);
  float crescent=south*across*(1.-smoothstep(45.,82.,local.y));
  beach=mix(beach,1.,crescent);
  merge=mix(merge,smoothstep(3.92,5.45,w.y+fleck*2.16),crescent);
  float duneEdge=local.y+.48*max(0.,local.x-15.)+fleck*25.;
  float upper=smoothstep(34.,58.,duneEdge)*(1.-smoothstep(166.,263.,local.x))*south;
  merge=max(merge,upper);
  // R is the independently generated open-coast mask. Both the dune
  // albedo and the reflective swash must vanish outside that strip.
  beachWeight=permitted*data.r*beach*(1.-merge)*(1.-smoothstep(.01,.31,max(plan.r,plan.g)));
  vec3 dune=detail*coastalBeach*2.25*(.74+micro*.45+grain*.13);
  vec3 intertidal=mix(strata*coastalWetSand*1.72,dune,beach)*mix(.55,1.,tide);
  ground=mix(intertidal,ground,mix(1.,merge,permitted*data.r));
  float rockFade=1.-smoothstep(-28.,10.,local.x-rim+sandDrift*.88);
  float shelf=south*rockFade*data.r*(1.-smoothstep(5.8,9.8,w.y));
  // Also extend weathered sandstone bedrock tint to northern rocky coast (well north of sandy bay beach)
  float northRocky=(1.-smoothstep(-1280.,-1210.,w.z))*data.r*(1.-smoothstep(5.4,9.2,w.y));
  float rockyShore=max(shelf,northRocky)*(1.-beachWeight);
  float slick=1.-smoothstep(.85,1.85,w.y+fleck*1.25);
  wetShelf=rockyShore*slick;
  // Craggy weathered sandstone bedrock crevices (never smooth beige sand), transitioning cleanly into coastal fynbos turf
  vec3 dryBedrock=(.075+strata*.64)*(.55+chips*2.25)*mix(vec3(.78,.72,.61),vec3(.88,.74,.56),smoothstep(.38,.78,micro+.25*grain));
  vec3 wetBedrock=(.036+strata*.44)*(.52+chips*2.15)*vec3(.16,.17,.19);
  vec3 bedrock=mix(dryBedrock,wetBedrock,slick);
  vec3 olive=leaf*vec3(.56,.71,.55);
  ground=mix(ground,olive,upper*across*data.r);
  ground=mix(ground,mix(bedrock,olive,smoothstep(2.15,4.9,w.y+fleck*2.8)),rockyShore);
  if(beachWeight>.0)ground=mix(ground,beachAt(w,n),beachWeight);
  vec4 valley=texture2D(riverMap,w.xz*riverUV.xy+riverUV.zw);
  #ifdef DISTANT_HEADLAND
    valley.b*=1.-smoothstep(0.,19.,beyond);
  #endif
  float delta=valley.r*63.75-valley.g*15.9375;
  float bank=delta+(micro-.5)*2.03+(grain-.5)*.87;
  float edge=clamp(.55*fwidth(delta),.21,1.45);
  float inland=valley.b*(1.-smoothstep(.1,.94,plan.r));
  channel=(1.-smoothstep(-edge,edge,bank))*inland;
  if(inland>0.){
    float peat=1.-smoothstep(.25,6.4,bank+fleck*3.);
    float margin=1.-smoothstep(.8,14.+16.*thicket,bank+fleck*35.);
    float mosaic=cloud(w.xz*.009+micro*.041)*.63+.37*micro;
    vec3 veld=mix(vec3(.051,.111,.046),vec3(.107,.096,.074),smoothstep(.41,.67,mosaic));
    veld*=max(.36,.53+shrub.g*1.36+fleck+.37*grain);
    veld=mix(veld,veld*(.42+lowScrub*3.4+grit*.85),nearGround);
    vec3 thicketColour=vec3(.026,.095,.043)*(.61+shrub.r*2.51+grain*.52);
    vec3 wet=mix(thicketColour,vec3(.042,.042,.025)*(.93+grain),peat);
    float seams=cloud(mat2(.007,.002,-.011,.017)*w.xz+micro*.021);
    float outcrop=smoothstep(.425,.66,seams*.67+mosaic*.33+fleck*.53);
    float bands=cloud(mat2(.004,.0008,-.001,.003)*w.xz+seams*.053);
    outcrop*=.24+.76*smoothstep(.38,.61,bands);
    float ledge=dot(strata,vec3(.28,.51,.21));
    vec3 stoneFace=vec3(.60,.74,.75)*(.044+ledge)*(.71+micro*.53);
    vec3 ridge=mix(veld*vec3(.88,.82,1.),stoneFace,outcrop);
    vec3 floorColour=mix(veld,ridge,valley.a*(1.-smoothstep(18.,45.,w.y))); 
    floorColour=mix(floorColour,ground,smoothstep(26.,59.,w.y));
    floorColour=mix(floorColour,wet,margin);
    ground=mix(ground,floorColour,inland);
  }
  float road=smoothstep(.2,.72,plan.r+fleck*.52+grain*.12);
  vec3 stones=texture2D(gravel,w.xz*.31).rgb;
  vec3 gravel=stones*vec3(1.15,1.38,1.57)*(.57+.88*grain);
  ground=mix(ground,gravel,road*(.54+.38*grain));
  ground=mix(ground,detail*vec3(.22,.25,.3),plan.g);
  // Continue the dappled ground shade where the northern scrub batches
  // end. Break up both planting limits before the join, in world metres.
  float shelter=(1.-smoothstep(-1980.,-1740.,w.z))*smoothstep(-3270.,-2360.,w.z)
    *smoothstep(3.,11.,w.y)*(1.-smoothstep(97.,174.,w.y))*(1.-plan.r);
  float clumps=cloud(w.xz*.083+vec2(macro,thicket)*.13);
  float mottling=smoothstep(.54,.81,clumps*.78+micro*.22);
  float scattered=smoothstep(.53,.78,grain*.84+.16*thicket);
  float shade=shelter*(.39*mottling+.34*scattered)*(.45+thicket);
  ground*=1.-max(shade,plan.b*.82*(1.-.61*shelter));
  float groundNoise=mix(.76+.59*cloud(w.xz*.045+macro*.12),1.,beachWeight);
  #ifdef MOUNTAIN_TERRAIN
    groundNoise=mix(groundNoise,1.,vMountain);
  #endif
  ground*=groundNoise;
  #ifdef DISTANT_HEADLAND
    {
    // Continue the visual trace of the pass without adding navigable road.
    vec4 pass=w.z<northPass.y?northPass:eastPass;
    vec2 q=w.xz-pass.xy;
    float along=dot(q,pass.zw);
    float across=abs(dot(q,vec2(pass.w,-pass.z))+.00028*along*along);
    float fade=smoothstep(-.1,.1,along)*(1.-smoothstep(210.,740.,along));
    float aa=clamp(fwidth(across),.16,2.);
    float asphalt=1.-smoothstep(3.73-aa,3.92+aa,across);
    float line=1.-smoothstep(.04,.075+aa,abs(across-3.39));
    vec3 tar=vec3(.085,.089,.094)*(.64+.87*grain)+vec3(.39,.26,.09)*line*.1/aa;
    ground=mix(ground,gravel,fade*(1.-smoothstep(3.9,5.85,across)));
    ground=mix(ground,tar,asphalt*fade);
    }
  #endif
  return ground;
}
