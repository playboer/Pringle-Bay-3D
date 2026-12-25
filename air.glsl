uniform vec3 sunDir;
uniform float clockTime;
uniform sampler2D weather;
uniform float fogDensity;
uniform float hazeBoost;
uniform vec3 fogTint;
uniform vec3 fogSunTint;
uniform float overcast;
uniform float night;
float cloud(vec2 uv){return texture2D(weather,uv).r;}
vec3 atmosphere(vec3 c,vec3 w){
  vec3 ray=w-cameraPosition;
  float d=length(ray);
  float forwardLobe=pow(max(0.,dot(ray/max(1.,d),sunDir)),5.)*(1.-overcast*.82)*(1.-night*.78);
  // Optical depth of an exponential density profile integrated along the sight line.
  float top=max(0.,cameraPosition.y),bottom=max(0.,w.y);
  float dy=bottom-top;
  float layer=abs(dy)<.1?exp(-top*.011): (exp(-top*.011)-exp(-bottom*.011))/(.011*dy);
  float spray=cloud(w.xz*.00078+clockTime*vec2(-.0008,.00013));
  float band=exp(-bottom*.034)*smoothstep(200.,2100.,d);
  float fog=1.-exp(-d*fogDensity*(.000034+layer*(.000037+.00015*spray*spray)));
  vec3 haze=mix(fogTint,fogSunTint,forwardLobe);
  float saltBand=band*(spray*spray*.23+hazeBoost*(.14+.22*spray))*(1.-night*.55);
  return mix(c,haze,min(.96,fog+saltBand));
}
