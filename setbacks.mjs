// Export plan geometry directly from the production generators without WebGL.
import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
import * as T from 'three'
const result = await build({
  stdin:{contents:`export {buildField} from './src/terrain/land'
    export {osmRoads} from './src/village/OsmRoads'
    export {osmBuildings} from './src/village/OsmBuildings'
    export {centrePoint} from './src/terrain/centre'`,resolveDir:process.cwd()},
  bundle:true,write:false,platform:'node',format:'esm',
  plugins:[{name:'audit',setup(b){
    if(process.argv.includes('--mapped')) b.onLoad({filter:/residential\.json$/},()=>({
      contents:'{"homes":[],"mappedHomes":0,"openPlots":0}',loader:'json'
    }))
    if(process.argv.includes('--source')) b.onLoad({filter:/setbacks\.ts$/},()=>({contents:'export const setbacks={}',loader:'ts'}))
    b.onLoad({filter:/SideStreetsCorridor\.ts$/},({path})=>({
      loader:'ts',contents:readFileSync(path,'utf8')
        .replace(/for\s*\(const \[id,\s*h\] of Object.entries\(sideHomes\)\)\s*\{/,'$& globalThis.detail(id);')
        .replace('// Public verge','globalThis.detail(null); // Public verge')
    }))
    b.onLoad({filter:/AnneCorridor\.ts$/},({path})=>({
      loader:'ts',contents:readFileSync(path,'utf8')
        .replace(/for\s*\(const \[id,\s*h\] of Object.entries\(anne\)\)\s*\{/,'$& globalThis.detail(id);')
        .replace('// Public verge','globalThis.detail(null); // Public verge')
    }))
    b.onLoad({filter:/BuffelsCorridor\.ts$/},({path})=>({
      loader:'ts',contents:readFileSync(path,'utf8')
        .replace(/for\s*\(const \[id,\s*h\] of Object.entries\(buffels\)\)\s*\{/,'$& globalThis.detail(id);')
        .replace('// Traffic calming','globalThis.detail(null); // Traffic calming')
    }))
    b.onLoad({filter:/HangklipCorridor\.ts$/},({path})=>({
      loader:'ts',contents:readFileSync(path,'utf8')
        .replace(/const \{\s*local,\s*yaw,\s*w,\s*depth,\s*has,\s*levels\s*\}\s*=\s*h/,'globalThis.detail(id); $&')
        .replace('function makeBoard(', 'globalThis.detail(null); function makeBoard(')
    }))
    b.onLoad({filter:/Osm(Roads|Buildings)\.ts$/},({path})=>({
      loader:'ts',contents:readFileSync(path,'utf8')
        .replace('const p = along(s).addScaledVector(normal, out)','const p = along(s).addScaledVector(normal, out); globalThis.part(p.x,p.y,w,d,yaw)')
        .replace('for (let k = 0; k < steps; k++) {','globalThis.road([edge(0,-1),edge(0,1),edge(1,1),edge(1,-1)],t); for (let k = 0; k < steps; k++) {')
        .replace('const front = shop','globalThis.startHouse(id,!!shop); const front = shop')
        .replace('ring.forEach((a, i) => {','if(ring===outer){ globalThis.outline(outer);globalThis.outline(eaves) } ring.forEach((a, i) => {')
    }))
  }}]
})
globalThis.window={}
globalThis.fetch=async file=>new Response(readFileSync('public/'+file))
const api=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'))
await api.buildField()
const scene=new T.Scene(), standard=()=>new T.MeshStandardMaterial()
const ctx=new Proxy({},{get:()=>()=>{}})
const {features}=JSON.parse(readFileSync('public/terrain/pringle_bay_osm.geojson'))
const roads=[],houses=[]
globalThis.road=(ring,t)=>roads.push([ring.map(p=>[p.x,p.z]), t.name||t.highway])
globalThis.startHouse=(id,shop)=>houses.push({id,shop,parts:[]})
globalThis.outline=ring=>houses.at(-1).parts.push(ring.map(p=>[p.x,p.y]))
let owner
globalThis.detail=id=>{ owner=id && houses.find(h=>h.id===id) }
globalThis.part=(x,z,w,d,yaw)=>{
  if(!owner && d<.32 && w<2.3)return
  const c=Math.cos(yaw),s=Math.sin(yaw)
  ;(owner || houses.at(-1)).parts.push([[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>[x+(a*w*c+b*d*s)/2,z+(b*d*c-a*w*s)/2]))
}
console.info=()=>{}
const {shoulders}=api.osmRoads(scene,standard,features,ctx)
api.osmBuildings(scene,standard,features,ctx,(_g,_mat,_color,x,y,z,w,h,d,yaw,roll=0)=>{
  if(owner)globalThis.part(x,z,Math.abs(w*Math.cos(roll))+Math.abs(h*Math.sin(roll)),d,yaw)
},shoulders)
const origin=api.centrePoint(0,0)
const study=scene.userData.hangklip
if(study && houses.find(h=>h.id==='hangklip/17').parts.length<30)throw Error('Missing balcony and boundary geometry')
if(study) for(const id of study.removed)houses.splice(houses.findIndex(h=>h.id===id),1)
const buffels=scene.userData.buffels
if(buffels){
  if(houses.find(h=>h.id==='buffels/01').parts.length<60)throw Error('Missing fire station shutters')
  for(const id of buffels.removed){
    const index=houses.findIndex(h=>h.id===id)
    if(index===-1)throw Error('Missing placeholder '+id)
    houses.splice(index,1)
  }
}
const anne=scene.userData.anne
if(anne && (houses.filter(h=>h.id.startsWith('anne/')).length!==50 || houses.find(h=>h.id==='anne/14').parts.length<95)) throw Error('Anne frontage audit incomplete')
if(anne)for(const id of anne.removed){
  const index=houses.findIndex(h=>h.id===id)
  if(index<0)throw Error('Missing Anne property '+id)
  houses.splice(index,1)
}
const sides=scene.userData.sideStreets
if(sides) for(const id of sides.removed){
  const k=houses.findIndex(h=>h.id===id)
  if(k<0)throw Error('Missing shared plot '+id)
  houses.splice(k,1)
}
const extra = (scene.userData.housing?.added ?? 0) + (scene.userData.housing?.zandra.structures ?? 0)+[study,buffels,anne,sides].reduce((n,s)=>n+(s?s.structures-s.removed.length:0),0)
if(houses.length!==435+extra || roads.length!==2861 || houses.some(h=>h.parts.length<2))
  throw Error('Check audit against current road and building generators')
console.log(JSON.stringify({houses,roads,origin}))
