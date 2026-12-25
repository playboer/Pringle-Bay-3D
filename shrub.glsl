// Shared by the colour and depth passes. Instance transforms anchor the roots.
#include <uv_vertex>
vec2 seed=instanceMatrix[3].xz;
float variant=fract(sin(dot(mod(seed,97.),vec2(12.7,38.1)))*135.47);
// Slender reed clumps use the grass sprays at full height.
float reed=step(length(instanceMatrix[0].xyz),.62*length(instanceMatrix[1].xyz))
  *step(129.,seed.x)*step(seed.x,1260.)*step(seed.y,-605.);
float species=(length(instanceMatrix[1].xyz)<.69 || reed>.5)?0.:1.+floor(variant*3.);
// Leave an inset on all sides so foliage from the next atlas row
// cannot show up above this crown when mipmapped or viewed edge-on.
vMapUv.x=(mix(.026,.974,vMapUv.x)+species)*.25;
vMapUv.y+=mix(.023,-.023,position.y)/3.;
