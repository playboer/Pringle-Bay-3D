// Both sand and water use this same advected wave packet (metres).
float swashAt(vec2 p,float t){
  vec2 warp=textureLod(weather,p*.011-vec2(.012,.004)*t,0.).rg-.5;
  float bore=dot(p,vec2(.218,.097))-.91*t+warp.x*1.29+.31*sin(p.y*.38-t*.53);
  float set=.5+.5*cos(dot(p,vec2(.071,-.025))-.364*t);
  float surge=.5+.5*sin(bore);
  return .147+(.29+.18*set)*surge*surge+.104*warp.y+.035*sin(2.47*bore+p.x*.54);
}
