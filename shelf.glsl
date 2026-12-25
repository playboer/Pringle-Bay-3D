// One depth field for displacement and shading. The original DEM owns the
// coast up to the join. Outside it, sample the actual north/south apron rows.
uniform vec2 mapExtent;
uniform sampler2D shelf;
float oceanDepth(vec2 p, inout vec4 data){
  vec2 size=vec2(textureSize(shelf,0));
  float d=max(0.,abs(p.y)-mapExtent.y);
  float row=min(d/6.,50.)+log(1.+max(0.,d-300.)/200.)/.03;
  row=min(row,size.y*.5-1.)+step(0.,p.y)*size.y*.5;
  vec2 uv=vec2((.5+.5*p.x/mapExtent.x)*(size.x-1.)+.5,row+.5)/size;
  vec2 bed=textureLod(shelf,uv,0.).rg;
  data.rg=mix(data.rg,bed,smoothstep(0.,9.,d));
  data.ba*=1.-smoothstep(0.,45.,d);
  return 64.-dot(data.rg,vec2(652.8,2.55));
}
// Centreline and local normal of the mapped R44, evaluated in world metres.
// The whole feather lies under inland terrain, independent of the camera.
float coastalSide(vec2 p){
  vec2 size=vec2(textureSize(shelf,0));
  float u=clamp(.5+.5*p.y/mapExtent.y,0.,1.);
  vec2 uv=vec2(u*(size.x-1.)+.5,.5)/size;
  float road=dot(textureLod(shelf,uv,0.).ba,vec2(4080.,15.9375));
  float ny=textureLod(shelf,uv+vec2(0.,1./size.y),0.).b;
  float signedDistance=(road-p.x)*ny;
  return smoothstep(8.,95.,signedDistance);
}
