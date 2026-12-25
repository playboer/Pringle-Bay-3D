uniform sampler2D finishColor;
uniform sampler2D finishDetail;
varying vec3 finishP;
varying vec3 finishN;
struct Finish {vec2 uv;vec2 slope;vec3 paint;float rough;float metal;float ao;};
vec3 relief(vec3 n,vec3 p,vec2 st,vec2 slope){
 vec3 a=dFdx(p),b=dFdy(p);
 vec2 s=dFdx(st),t=dFdy(st);
 vec3 A=cross(b,n),B=cross(n,a);
 vec3 U=A*s.x+B*t.x,V=A*s.y+B*t.y;
 float inv=inversesqrt(max(1.e-20,max(dot(U,U),dot(V,V))));
 return normalize(n+(U*slope.x+V*slope.y)*inv);
}
Finish coat(vec3 p){
 vec3 n=abs(finishN);
 vec2 st=n.y>.65?finishP.xz:(n.x>n.z?finishP.zy:finishP.xy);
 #ifdef SURFACE_roof
   if(n.y>.65)st=st.yx;
 #endif
 #ifdef SURFACE_timber
   if(n.y<.5 && abs(st.x)<.13) st=st.yx;
 #endif
 vec2 uv=st*.5;
 vec4 field=texture2D(finishDetail,uv);
 vec3 paint=texture2D(finishColor,uv).rgb;
 float macro=texture2D(weather,p.xz*.018+p.y*.011).g;
 float patina=texture2D(weather,p.xz*.17+p.y*.051).b;
 float metal=0.;
 float ao=field.b;
 vec2 slope=field.rg-.502;
 #ifdef SURFACE_plaster
   slope*=1.13;
   float rain=texture2D(weather,vec2((p.x+p.z)*.27,p.y*.019)).r;
   float splash=1.-smoothstep(-.1,.63,finishP.y+.28*(patina-.5));
   paint*=mix(vec3(1.),vec3(.67,.6,.51),splash*.69);
   paint*=1.015+.081*macro+.123*(rain-.5)+.094*(patina-.5);
   ao*=1.-.25*splash;
 #elif defined(SURFACE_roof)
   metal=clamp(.63+.18*(patina-.5),.5,.75);
   paint=mix(paint,vec3(1.08),smoothstep(.52,.87,macro+.26*(patina-.5))*.47);
   slope*=1.34;
 #else
   paint*=.72+.32*macro+.24*patina;
 #endif
 return Finish(uv,slope,paint,field.a,metal,ao);
}
