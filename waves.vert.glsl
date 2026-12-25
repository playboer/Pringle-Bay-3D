
uniform sampler2D surface;
uniform vec4 surfaceUV;
varying vec3 seaPos;
varying vec3 waveN;
varying float compression;
varying float swellHeight;
attribute vec2 spacing;
vec2 gridStep;
void wave(inout vec3 p,inout vec2 slope,vec2 origin,vec2 direction,float wavelength,float amplitude,float phaseOffset,float strength,float dist){
  vec2 dir=normalize(direction);
  float k=6.283185/wavelength;
  float phase=k*dot(origin,dir)-sqrt(9.81*k)*clockTime+phaseOffset;
  float a=amplitude*strength*(1.-smoothstep(wavelength*10.,wavelength*25.,dist));
  a*=1.-smoothstep(.14,.42,length(dir*gridStep)/wavelength);
  float s=sin(phase),c=cos(phase);
  p.xz+=dir*a*c;
  p.y+=a*s;
  compression+=k*a*s;
  slope+=dir*k*a*c;
}
void main(){
  float zoom=1.+min(cameraPosition.y*.007,9.);
  gridStep=spacing*zoom;
  vec2 origin=cameraPosition.xz+position.xz*zoom;
  vec2 swell=origin+26.*(textureLod(weather,origin*.00063,4.).gb-.5);
  vec2 uv=origin*surfaceUV.xy+surfaceUV.zw;
  vec4 d=texture2D(surface,uv);
  float depth=oceanDepth(origin,d);
  float dist=length(vec3(origin.x-cameraPosition.x,cameraPosition.y,origin.y-cameraPosition.z));
  float strength=(1.-exp(-.47*max(0.,depth)))*(1.-.975*d.a);
  vec3 p=vec3(origin.x,0.,origin.y);
  vec2 slope=vec2(0.);
  compression=0.;
  wave(p,slope,swell,vec2(.95,.31),76.,1.18,.4,strength,dist);
  wave(p,slope,mix(swell,origin,1.65),vec2(.97,.08),48.,.93,1.8,strength,dist);
  wave(p,slope,mix(swell,origin,.55),vec2(.82,.56),30.,.61,3.3,strength,dist);
  wave(p,slope,origin,vec2(.93,-.38),18.,.386,2.7,strength,dist);
  wave(p,slope,origin,vec2(.69,.74),12.,.224,.2,strength,dist);
  wave(p,slope,origin,vec2(.98,.18),8.,.147,5.9,strength,dist);
  wave(p,slope,origin,vec2(.37,-.93),5.1,.074,4.7,strength,dist);
  wave(p,slope,origin,vec2(.76,.65),3.3,.04,1.1,strength,dist);
  // Shallow bores spread over the zero contour even as the offshore swell shoals.
  float runup=swashAt(origin,clockTime)*(1.-smoothstep(1350.,3800.,dist));
  p.y+=runup*(1.-smoothstep(.32,1.85,depth))*(1.-d.a);
  // Dissipate the trough where the estimated seabed joins the zero contour.
  // The mesh must stay above the last exposed DEM triangle at low water.
  p.y=mix(max(p.y,runup*.78*(1.-d.a)),p.y,smoothstep(1.18,2.75,depth));
  waveN=normalize(vec3(-slope.x,1.-compression*.97,-slope.y));
  swellHeight=p.y;
  seaPos=p;
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}
