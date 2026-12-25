uniform sampler2D stone;
uniform sampler2D stoneNormals;
struct StoneSample{vec3 tint;vec3 slope;float rough;float cavity;};
StoneSample strataAt(vec3 w,vec3 n){
  vec3 b=pow(abs(n),vec3(4.));
  b/=max(1e-5,dot(b,vec3(1.)));
  float blotch=cloud(w.xz*.084+w.y*.068);
  vec3 p=w*vec3(.32,.37,.32)+.076*blotch;
  vec3 base=texture2D(stone,p.yz).rgb*b.x+texture2D(stone,p.xz).rgb*b.y+texture2D(stone,p.xy).rgb*b.z;
  vec4 a=texture2D(stoneNormals,p.yz*1.13),c=texture2D(stoneNormals,p.xz*1.13),d=texture2D(stoneNormals,p.xy*1.13);
  vec3 slope=vec3(0.,a.rg-.5)*b.x+vec3(c.r-.5,0.,c.g-.5)*b.y+vec3(d.rg-.5,0.)*b.z;
  vec4 detail=a*b.x+c*b.y+d*b.z;
  float chip=cloud(p.xz*.92+p.y*.76);
  vec3 flake=texture2D(weather,p.xz*1.37-p.y*1.31).rgb-.5;
  slope+=flake*.46;
  float groove=cloud(vec2(w.x*.264+w.z*.213,w.y*1.41+.28*w.x))+flake.x*.35;
  float bed=(w.y+.27*w.x-.156*w.z+.29*blotch+.114*chip+groove*.14)*3.82;
  bed+=.21*sin(2.8*bed+chip)+.089*flake.y;
  float fracture=1.-smoothstep(.006,.043+fwidth(bed),abs(fract(bed)-.5));
  fracture*=smoothstep(.33,.72,groove)*(1.-smoothstep(.29,.84,fwidth(bed)));
  float fleck=detail.a+.49*(chip-.5)+.38*flake.b;
  float wet=1.-smoothstep(1.18,1.92,w.y+.48*(blotch-.5)+.38*(fleck-.5));
  float rust=smoothstep(.34,.78,blotch+.16*sin(bed*1.6)+.3*(chip-.5));
  float lichen=smoothstep(.54,.76,fleck*.55+blotch*.45+.32*chip)*smoothstep(.24,.8,n.y);
  // Sun-bleached pale ochre-cream & golden-buff Cape Table Mountain Sandstone
  vec3 dry=mix(vec3(1.12,1.04,.89),vec3(1.36,1.02,.68),rust);
  dry=mix(dry,vec3(1.52,1.46,1.26),lichen*.72);
  float algae=smoothstep(.43,.73,blotch+.43*(chip-.5))*smoothstep(.29,.9,w.y);
  vec3 intertidal=mix(vec3(.13,.15,.17),vec3(.24,.28,.19),algae);
  vec3 tone=mix(dry,intertidal,wet);
  float cavity=detail.b*(1.-.68*fracture)*(.58+.74*fleck);
  vec3 tint=(base+.055)*tone*(.42+1.38*detail.a)*cavity*(.54+1.18*chip);
  tint*=.62+.58*smoothstep(.16,.62,groove+.26*flake.g);
  tint+=vec3(.11,.102,.088)*smoothstep(.61,.88,fleck)*(.4+groove)*(1.-wet*.7);
  float barnacles=smoothstep(.68,.81,fleck)*smoothstep(.37,.62,chip);
  tint+=vec3(.42,.39,.31)*barnacles*wet;
  float rough=mix(.86+.12*chip,.14+.12*chip,wet);
  return StoneSample(tint,slope*1.95+vec3(.18,-.36,.12)*fracture,rough,cavity);
}
