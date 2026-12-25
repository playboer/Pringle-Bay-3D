import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const files = readdirSync('dist/assets')
const getBuf = (ext) => readFileSync('dist/assets/' + files.find((f) => f.endsWith(ext)))

// Group compressible payloads first for optimal deflate dictionary reuse, then binary media.
const assetFiles = [
  'sky.hdr',
  'terrain/terrain_meta.json',
  'terrain/pringle_bay_osm.geojson',
  'audio/town_cafe.mp3',
  'wildlife/baboon.glb',
  'gravel.jpg',
  'sand.jpg',
  'scrub.jpg',
  'stone.jpg',
  'terrain/pringle_bay_heightmap.png',
]

// 85-char printable ASCII alphabet excluding HTML/script-unsafe chars (! " & ' - / < > \)
const ALPH = '#$%()*+,.:;=?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[]^_`abcdefghijklmnopqrstuvwxyz{|}~0123456789'
if (ALPH.length !== 85 || new Set(ALPH).size !== 85) {
  throw new Error('Invalid Base85 alphabet')
}

function encodeBase85(buf) {
  const full = Math.ceil(buf.length / 4)
  const out = new Array(full * 5)
  let o = 0
  for (let i = 0; i < buf.length; i += 4) {
    const b0 = buf[i]
    const b1 = i + 1 < buf.length ? buf[i + 1] : 0
    const b2 = i + 2 < buf.length ? buf[i + 2] : 0
    const b3 = i + 3 < buf.length ? buf[i + 3] : 0
    let v = (b0 * 16777216 + (b1 << 16) + (b2 << 8) + b3) >>> 0
    const d4 = v % 85; v = (v - d4) / 85
    const d3 = v % 85; v = (v - d3) / 85
    const d2 = v % 85; v = (v - d2) / 85
    const d1 = v % 85; v = (v - d1) / 85
    const d0 = v
    out[o++] = ALPH[d0]
    out[o++] = ALPH[d1]
    out[o++] = ALPH[d2]
    out[o++] = ALPH[d3]
    out[o++] = ALPH[d4]
  }
  return out.join('')
}

// Pure lossless gzip container: pack all assets + CSS + JS into one binary buffer,
// gzip at level 9, encode as safe ASCII Base85, and unpack client-side via DecompressionStream('gzip').
const manifest = []
const chunks = []

const cssBuf = getBuf('.css')
manifest.push(['__main__.css', 'text/css', cssBuf.length])
chunks.push(cssBuf)

const jsBuf = getBuf('.js')
manifest.push(['__main__.js', 'text/javascript', jsBuf.length])
chunks.push(jsBuf)

for (const file of assetFiles) {
  const type = file.endsWith('jpg')
    ? 'image/jpeg'
    : file.endsWith('png')
      ? 'image/png'
      : file.endsWith('mp3')
        ? 'audio/mpeg'
        : file.endsWith('glb')
          ? 'model/gltf-binary'
          : file.endsWith('json') || file.endsWith('geojson')
          ? 'application/json'
          : 'application/octet-stream'
  const buf = readFileSync('public/' + file)
  manifest.push([file, type, buf.length])
  chunks.push(buf)
}

const packed = Buffer.concat(chunks)
const gzipped = gzipSync(packed, { level: 9, memLevel: 9 })
const payload85 = encodeBase85(gzipped)

const bootstrap = `(async()=>{
const st=document.getElementById('load-status');
if(st)st.textContent='Unpacking coastal scene…';
const packEl=document.getElementById('pringle-pack');
const s=packEl.textContent.trim();
packEl.remove();
const A=${JSON.stringify(ALPH)};
const T=new Uint8Array(128);
for(let i=0;i<85;i++)T[A.charCodeAt(i)]=i;
const gzLen=${gzipped.length};
const gz=new Uint8Array(gzLen);
let o=0;
for(let i=0;i<s.length;i+=5){
const v=(((T[s.charCodeAt(i)]*85+T[s.charCodeAt(i+1)])*85+T[s.charCodeAt(i+2)])*85+T[s.charCodeAt(i+3)])*85+T[s.charCodeAt(i+4)];
if(o<gzLen)gz[o++]=(v>>>24)&255;
if(o<gzLen)gz[o++]=(v>>>16)&255;
if(o<gzLen)gz[o++]=(v>>>8)&255;
if(o<gzLen)gz[o++]=v&255;
}
const raw=new Uint8Array(await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
const manifest=${JSON.stringify(manifest)};
const assets={};
const mem=new Map();
let off=0,mainCss='',mainJs='';
const dec=new TextDecoder();
for(const [name,type,len] of manifest){
const slice=raw.subarray(off,off+len);
off+=len;
if(name==='__main__.css'){mainCss=dec.decode(slice);}
else if(name==='__main__.js'){mainJs=dec.decode(slice);}
else{const blob=new Blob([slice],{type});const url=URL.createObjectURL(blob);assets[name]=url;mem.set(url,blob);}
}
const rawFetch=window.fetch.bind(window);
window.fetch=(input,init)=>{
const key=typeof input==='string'?input:input instanceof Request?input.url:String(input);
const blob=mem.get(key);
if(blob)return Promise.resolve(new Response(blob,{status:200,headers:{'Content-Type':blob.type||'application/octet-stream'}}));
return rawFetch(input,init);
};
window.pringleAssets=assets;
const style=document.createElement('style');
style.textContent=mainCss;
document.head.appendChild(style);
const mod=document.createElement('script');
mod.type='module';
mod.textContent=mainJs;
document.body.appendChild(mod);
})().catch((err)=>{
const st=document.getElementById('load-status');
if(st)st.textContent='Load failed: '+(err&&err.message||err);
console.error(err);
});`

const license = readFileSync('node_modules/three/LICENSE', 'utf8')
const notice =
  '<!--\nElevation data from pringle_bay_dem.tif. Textures and sky from Poly Haven, CC0.\n' +
  license +
  '\n-->'

const html = readFileSync('dist/index.html', 'utf8')
  .replace('</head>', notice + '\n</head>')
  .replace(/<link rel="stylesheet"[^>]*>\s*/, '')
  .replace(/<script type="module"[^>]*><\/script>\s*/, '')
  .replace(
    '</body>',
    () =>
      '<script type="application/octet-stream" id="pringle-pack">' +
      payload85 +
      '</script>\n<script>' +
      bootstrap +
      '</script>\n</body>',
  )

writeFileSync('Pringle Bay.html', html)
writeFileSync('dist/THREE-LICENSE.txt', license)
const bytes = Buffer.byteLength(html)
const mb = (bytes / 1e6).toFixed(2)
const mib = (bytes / 1048576).toFixed(2)
console.log(`Built Pringle Bay.html (lossless gzip + Base85): ${bytes.toLocaleString()} bytes (${mb} MB / ${mib} MiB)`)
