uniform sampler2D rockWake;
uniform vec3 wakeUV;
// Approximate local occlusion of the reflected sky in the shallow film.
// G contains the rock envelope in metres scaled by 52/255.
float rockReflection(vec3 p,vec3 ray){
  vec2 q=(p.xz-wakeUV.xy)*wakeUV.z;
  float fade=1.-smoothstep(.28,.45,max(abs(q.x),abs(q.y)));
  if(fade==0.||p.y>2.)return 0.;
  float hit=0.;
  float d=.083;
  for(int j=0;j<10;j++){
    vec2 uv=q+.5+ray.xz*d*wakeUV.z;
    float rockY=textureLod(rockWake,uv,clamp(d*.28,0.,1.7)).g*4.904;
    hit=max(hit,smoothstep(-.014,.16+d*.095,rockY-p.y-d*abs(ray.y))*smoothstep(.02,.22,rockY));
    d=d*1.51+.055;
  }
  return hit*fade;
}
