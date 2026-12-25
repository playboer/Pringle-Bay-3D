import { verifyHorizon } from './test-horizon.mjs'
import {verifyR44} from './test-r44.mjs'
import { testTouch } from './touch.mjs'
import { chromium } from 'playwright-core'
import { StaticDrawUsage } from 'three'
import { createServer } from 'vite'
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const dir = process.argv[2] || 'captures'
fs.mkdirSync(dir, { recursive: true })
const shore = process.argv[3] === 'shore'
const housing = process.argv[3] === 'housing'
const zandra = process.argv[3] === 'zandra'
const hangklip = process.argv[3] === 'hangklip'
const anne = process.argv[3] === 'anne'
const buffels = process.argv[3] === 'buffels'
const village = process.argv[3] === 'village'
const mountains = process.argv[3] === 'mountains'
const markers = process.argv[3] === 'markers'
const setbacks = process.argv[3] === 'setbacks'
const valley = process.argv[3] === 'valley'
const headland = process.argv[3] === 'headland'
const r44 = process.argv[3] === 'r44'
const sides=process.argv[3]==='sides'
const horizon = process.argv[3] === 'horizon'
const surfaces = horizon || sides || r44 || headland || valley || anne || buffels || hangklip || zandra || housing || setbacks || markers || mountains || village || shore || process.argv[3] === 'surfaces'
const width = Number(process.env.WIDTH || 1440)
const server = await createServer({ server: { port: 5188, hmr: false } })
await server.listen()
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ||
    fs
      .globSync(
        process.env.HOME +
          '/.cache/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell',
      )
      .at(-1),
  args: [
    '--no-sandbox',
    '--enable-webgl',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
  ],
})
try {
  if (!surfaces) await testTouch(browser, server.resolvedUrls.local[0], dir)
  const page = await browser.newPage({ hasTouch:r44||horizon, viewport: { width, height: Math.round(width * 0.59) } })
  const errors = []
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 1600))
    console.log(m.text().slice(0, 1800))
  })
  page.on('pageerror', (e) => {
    console.log(e.message)
    errors.push(e.message)
  })
  // Single-step the animation loop during captures so no extra frames queue on SwiftShader.
  await page.addInitScript(() => {
    const original = window.requestAnimationFrame
    window.requestAnimationFrame = (fn) => {
      if (fn.name === 'frame') {
        window.draw = fn
        return 1
      }
      return original(fn)
    }
  })
  if(r44)await page.route('**/src/controls/flight.ts*',async route=>{
    const response=await route.fetch()
    await route.fulfill({response,body:(await response.text()).replace('const touch =','window.angles=angles; const touch =')})
  })
  await page.route('**/src/main.ts*', async (route) => {
    const response = await route.fetch()
    const body = (await response.text())
      .replace('const move =', 'window.scene=scene;const move =')
      .replace(
        'move(dt)',
        (r44||horizon?'Object.assign(window,{camera,move,boundary,coast});':'')+'move(dt);if(window.fov){camera.fov=window.fov;camera.updateProjectionMatrix()}if(window.pose){camera.position.set(...window.pose.slice(0,3));camera.lookAt(...window.pose.slice(3))}if(window.topDown){camera.position.set(0,4800,0);camera.lookAt(0,0,-.1)}',
      )
    await route.fulfill({
      response,
      body: body.replace(
        'air.tick(camera.position, timer.elapsedTime)',
        'air.tick(camera.position, window.seaTime ?? timer.elapsedTime)',
      ),
    })
  })
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForSelector('#load', { state: 'detached', timeout: 90000 })
  const summit = await page.evaluate(async (staticUsage) => {
    const { height, getTerrainHeightAt, bounds } = await import('/src/terrain/land.ts')
    const meta = await (await fetch('/terrain/terrain_meta.json')).json()
    const { latLonToWorld } = await import('/src/terrain/geoProjection.ts')
    const nw = latLonToWorld(meta.maxLat, meta.minLon),
      se = latLonToWorld(meta.minLat, meta.maxLon)
    if (nw.x !== bounds.west || nw.z !== bounds.north || se.x !== bounds.east || se.z !== bounds.south)
      throw Error('Projection mismatch')
    for (const kind of ['asphalt', 'gravel', 'concrete']) {
      const geometry = window.scene.getObjectByName('OSM ' + kind).geometry
      const pos = geometry.attributes.position
      let min = Infinity,
        max = -Infinity
      function measure(x, y, z) {
        const gap = y - height(x, z)
        min = Math.min(min, gap)
        max = Math.max(max, gap)
      }
      if (kind === 'concrete') {
        for (let i = 0; i < pos.count; i += 6) {
          const x = pos.getX(i),
            z = pos.getZ(i),
            y = pos.getY(i)
          const dx = pos.getX(i + 1) - x,
            dz = pos.getZ(i + 1) - z
          for (let j = 0; j <= 10; j++) measure(x + (dx * j) / 10, y, z + (dz * j) / 10)
        }
        if (!(max < 0)) throw Error('Exposed skirt base')
      } else {
        const ids = geometry.index.array
        for (let i = 0; i < ids.length; i += 3) {
          const a = ids[i],
            b = ids[i + 1],
            c = ids[i + 2]
          measure(
            (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3,
            (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3,
            (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3,
          )
        }
        if (!(min > 0.08 && max < 0.15)) throw Error('Road clearance ' + min + ' / ' + max)
      }
      console.log(kind, 'clearance metres', min.toFixed(3), max.toFixed(3))
    }
    // Check every instance against the rendered plane, independently of placement helpers.
    const ground = window.scene.children.find(
      (m) => m.geometry?.parameters?.widthSegments === meta.columns - 1,
    )
    const positions = ground.geometry.attributes.position
    const sea = window.scene.getObjectByName('Atlantic swells').material.uniforms
    const heightmap = sea.dem.value.image
    const range = sea.elevationMeters.value
    const originalDEM = (k) => range.x + heightmap.data[k] * (range.y - range.x)
    window.verifyPlants = () => {
      let checked = 0,
        shallow = Infinity
      for (const m of window.scene.children.filter((m) => m.name === 'Fynbos')) {
        const transforms = m.instanceMatrix.array
        for (let i = 0; i < m.count; i++) {
          const k = i * 16
          const u = ((transforms[k + 12] - bounds.west) * (meta.columns - 1)) / meta.widthMeters
          const v = ((transforms[k + 14] - bounds.north) * (meta.rows - 1)) / meta.depthMeters
          const t = Math.floor(v) * meta.columns + Math.floor(u)
          const a = u % 1,
            b = v % 1
          const h00 = originalDEM(t),
            h10 = originalDEM(t + 1),
            h01 = originalDEM(t + meta.columns),
            h11 = originalDEM(t + meta.columns + 1)
          const original =
            a + b <= 1
              ? h00 * (1 - a - b) + a * h10 + b * h01
              : h11 * (a + b - 1) + (1 - b) * h10 + (1 - a) * h01
          const y = height(transforms[k + 12], transforms[k + 14])
          if (m.instanceMatrix.usage === staticUsage && Math.abs(original - y) > 0.001)
            throw Error('Plant on altered triangle')
          shallow = Math.min(shallow, y - transforms[k + 13])
          checked++
        }
      }
      console.log(checked, 'ground plants, minimum root depth', shallow.toFixed(4))
      if (!checked || !(shallow >= 0.12)) throw Error('Floating plant')
    }
    window.verifyPlants()
    if (
      heightmap.width !== meta.columns ||
      heightmap.height !== meta.rows ||
      range.x !== meta.minElevationMeters ||
      range.y !== meta.maxElevationMeters
    )
      throw Error('Ocean DEM metadata mismatch')
    let fixed = 0
    for (let i = 0; i < heightmap.data.length; i++) {
      const reconstructed = range.x + heightmap.data[i] * (range.y - range.x)
      if (Math.abs(reconstructed - positions.getY(i)) < 0.0001) fixed++
      else if (reconstructed <= 65 || positions.getY(i) <= 15) throw Error('Water/terrain height mismatch')
    }
    console.log(fixed, 'unmodified DEM nodes including all coastal samples')
    const indices = ground.geometry.index.array
    let worst = 0
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i],
        b = indices[i + 1],
        c = indices[i + 2]
      const x = (positions.getX(a) + positions.getX(b) + positions.getX(c)) / 3
      const z = (positions.getZ(a) + positions.getZ(b) + positions.getZ(c)) / 3
      const y = (positions.getY(a) + positions.getY(b) + positions.getY(c)) / 3
      worst = Math.max(worst, Math.abs(height(x, z) - y))
    }
    if (!(worst < 0.002) || ground.material.flatShading) throw Error('Terrain collision mismatch ' + worst)
    console.log(
      positions.count,
      'terrain vertices;',
      indices.length / 3,
      'triangles. Maximum collision residual',
      worst,
    )
    window.verifyRocks = () => {
      let count = 0
      for (const mesh of window.scene.children.filter((m) => m.name === 'Cape sandstone')) {
        const a = mesh.instanceMatrix.array
        for (let i = 0; i < mesh.count; i++) {
          const k = i * 16
          const buried = height(a[k + 12], a[k + 14]) - a[k + 13]
          if (!(buried > 0)) throw Error('Exposed rock origin')
          count++
        }
      }
      if (!count) throw Error('No coastal rocks registered')
      console.log(count, 'embedded coastal rock origins')
    }
    let supports = 0,
      minDepth = Infinity,
      panes = 0
    for (const m of window.scene.children) {
      if (m.material?.isMeshPhysicalMaterial) {
        if (m.material.ior !== 1.5 || m.material.roughness !== 0.04)
          throw Error('Unexpected window properties')
        panes += m.count
      }
      if (m.geometry?.name !== 'Plot support') continue
      const a = m.instanceMatrix.array
      for (let i = 0; i < m.count; i++) {
        const k = i * 16
        const buried = height(a[k + 12], a[k + 14]) - a[k + 13] + 0.5 * a[k + 5]
        minDepth = Math.min(minDepth, buried)
        supports++
      }
    }
    if (!panes || !supports || !(minDepth > 0.2))
      throw Error('Check glazing or posts ' + panes + ' / ' + supports + ' / ' + minDepth)
    console.log(
      panes,
      'physical windows and',
      supports,
      'embedded street and boundary supports. Minimum burial',
      minDepth.toFixed(3),
    )
    let peak = 0
    const dx = meta.widthMeters / (meta.columns - 1),
      dz = meta.depthMeters / (meta.rows - 1)
    for (let i = 0; i < meta.columns; i++)
      for (let j = 0; j < meta.rows; j++) {
        const x = bounds.west + i * dx,
          z = bounds.north + j * dz
        const h = height(x, z)
        if (!Number.isFinite(h) || h < -0.001 || Math.abs(h - getTerrainHeightAt(x, z)) > 0.001)
          throw Error('DEM sample mismatch')
        if (x > -960 && x < 310 && z > 1180) peak = Math.max(peak, h)
      }
    if (Math.abs(peak - meta.maxElevationMeters) > 0.001) throw Error('DEM peak mismatch')
    return peak
  }, StaticDrawUsage)
  console.log('Hangklip relief', summit.toFixed(1), 'm')
  if (horizon) {
    await verifyHorizon(page)
    await page.addStyleTag({ content: 'body > :not(canvas):not(#credit){visibility:hidden!important}' })
    const resize = async (width, height) => {
      await page.setViewportSize({ width, height })
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
      )
    }
    await resize(780, 1000)
    const shot = async (name, pose, fov = 55) => {
      const eye = await page.evaluate(
        async ({ pose, fov }) => {
          const { height } = await import('/src/terrain/land.ts')
          window.seaTime = 17
          window.fov = fov
          window.pose = pose
          window.draw()
          const { x, y, z } = window.camera.position
          const p = { x, z }
          window.boundary.constrain(p)
          window.coast.constrain(p)
          if (y > 500 || y < height(x, z) + 1 || Math.hypot(x - p.x, z - p.z) > 0.1)
            throw Error('Illegal camera ' + pose)
          return [x, y, z, height(x, z)]
        },
        { pose, fov },
      )
      await page.screenshot({ path: dir + '/' + name + '.jpg', quality: 97, timeout: 90000 })
      console.log(name, eye)
    }
    await shot('village', [1025, 500, -1225, -410, -98, 960])
    await shot('headland', [-328, 425, 1895, -1028, 85, 2263])
    await shot('ridge', [310, 416, -1715, -735, 166, -1960])
    await resize(1440, 820)
    for (const [name, deg] of [
      ['inland', 59],
      ['south', 149],
      ['west', 239],
      ['north', 329],
    ]) {
      const a = (deg * Math.PI) / 180
      await shot(name, [65, 485, -630, 65 + 1500 * Math.sin(a), 150, -630 - 1500 * Math.cos(a)], 68)
    }
    assert.deepEqual(errors, [])
  } else if(sides){
    await page.setViewportSize({width:800,height:800})
    await page.addStyleTag({content:'body > :not(canvas):not(#credit){visibility:hidden!important}'})
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
    const views={
      vivian:[[3,'left'],[11,'forward'],[17,'left']],
      susan:[[2,'left'],[4,'forward'],[7,'right']],
      jally:[[2,'forward'],[3,'right'],[7,'forward']],
      sidney:[[1,'right'],[3,'forward']]
    }
    const manifest=[]
    for(const [street,pairs] of Object.entries(views)){
      const refs=JSON.parse(fs.readFileSync('.cache/streetview_'+street+'/manifest.json','utf8'))
      for(const [i,view] of pairs){
        const {camera,frames}=refs[i]
        const {heading,file}=frames.find(f=>f.view===view)
        const pose=await page.evaluate(async ({x,z,distance,heading})=>{
          const {height}=await import('/src/terrain/land.ts')
          const eye=height(x,z)+1.7+(distance<2.58?.09:0),r=heading*Math.PI/180
          window.pose=[x,eye,z,x+30*Math.sin(r),eye+30*Math.tan(2*Math.PI/180),z-30*Math.cos(r)]
          window.seaTime=17
          window.fov=90
          window.draw()
          return window.pose
        },{...camera,heading})
        await page.screenshot({path:dir+'/'+street+'-'+file,quality:96,timeout:90000})
        manifest.push({street,file,heading,pose})
        console.log(street,file,heading)
      }
    }
    fs.writeFileSync(dir+'/views.json',JSON.stringify(manifest,null,2))
    assert.deepEqual(errors,[])
  } else if (r44) {
    await verifyR44(page,dir)
    assert.deepEqual(errors,[])
  } else if (headland) {
    await page.addStyleTag({content:'body > :not(canvas):not(#credit){visibility:hidden!important}'})
    for(const aerial of [true,false]){
      await page.setViewportSize(aerial?{width:1152,height:1210}:{width:1440,height:850})
      const pose=await page.evaluate(async aerial=>{
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
        const {height}=await import('/src/terrain/land.ts')
        const x=-417.8,z=-175.5
        window.pose=aerial?[-358,704,-168,-358,0,-207]:[x,height(x,z)+1.49,z,-440,1.27,-189]
        window.fov=aerial?51:61
        window.seaTime=17.35
        window.draw()
        window.verifyRocks()
        const {headland}=window.scene.userData
        if(!headland.wakes || headland.stray)throw Error('Check reef coverage '+JSON.stringify(headland))
        console.log(JSON.stringify(headland))
        window.verifyPlants()
        return window.pose
      },aerial)
      const file=aerial?'beach-road':'reef-edge'
      await page.screenshot({path:dir+'/'+file+'.jpg',quality:97,timeout:90000})
      console.log(file,pose)
    }
    assert.deepEqual(errors,[])
  } else if (valley) {
    const audit = await page.evaluate(async () => {
      const { landField, bounds, field } = await import('/src/terrain/land.ts')
      const { default: route } = await import('/src/village/buffels-trace.json')
      const { width, height, data } = landField.image
      let inland = 0, leaks = 0, coast = 0, planted = 0, roadGap = Infinity
      // Check a full texel margin around the requested area. Bilinear
      // filtering cannot sample nonzero beach weights inside this box.
      for(let i=0;i<width*height;i++){
        const x=bounds.west+(i%width)*2*bounds.east/(width-1)
        const z=bounds.north+Math.floor(i/width)*2*bounds.south/(height-1)
        if(x>=430 && x<=1300 && z<=-545){
          inland++
          if(data[4*i])leaks++
        }
        if(x<0 && x>-320 && z<-250 && z>-960 && field.image.data[4*i+2]>150 && data[4*i]===255)coast++
      }
      for(const mesh of window.scene.children.filter(m=>m.userData.valley)){
        const a=mesh.instanceMatrix.array
        for(let k=0;k<mesh.count*16;k+=16){
          planted++
          for(let j=1;j<route.nodes.length;j++){
            const [x,z]=route.nodes[j-1],[u,v]=route.nodes[j]
            const dx=u-x,dz=v-z,ex=a[k+12]-x,ez=a[k+14]-z
            const t=Math.min(1,Math.max(0,(ex*dx+ez*dz)/(dx*dx+dz*dz)))
            roadGap=Math.min(roadGap,Math.hypot(ex-t*dx,ez-t*dz)-2.6)
          }
        }
      }
      return {inland,leaks,coast,planted,roadGap}
    })
    console.log('Buffels ground check',audit)
    assert(audit.inland>10000 && audit.leaks===0 && audit.coast>0)
    assert(audit.planted>1000 && audit.roadGap>0)
    await page.addStyleTag({content:'body > :not(canvas):not(#credit){visibility:hidden!important}'})
    for (const aerial of [false,true]) {
      const camera = await page.evaluate(async (aerial) => {
        const { height } = await import('/src/terrain/land.ts')
        const { onBuffels } = await import('/src/village/BuffelsCorridor.ts')
        const {x,y:z}=onBuffels(152,.45)
        const eye=height(x,z)+.09+1.7
        window.seaTime=17
        window.fov=aerial?52:59
        window.pose=aerial?[827,587,-620,815,6,-872]:[x,eye,z,x-78,eye-15,z-149]
        window.draw()
        return window.pose
      },aerial)
      const file=aerial?'buffels-valley':'community-hall'
      await page.screenshot({path:dir+'/'+file+'.jpg',quality:97,timeout:90000})
      console.log(file,camera)
    }
    assert.deepEqual(errors,[])
  } else if(hangklip || buffels || anne){
    const survey = anne ? 'anne' : buffels ? 'buffels' : 'hangklip'
    const refs=JSON.parse(fs.readFileSync('.cache/streetview_'+survey+'/manifest.json','utf8'))
    await page.setViewportSize({width:800,height:800})
    await page.addStyleTag({content:'body > :not(canvas):not(#credit){visibility:hidden!important}'})
    const pairs=anne ? [[3,"forward"],[7,"right"],[10,"left"],[15,"right"],[18,"forward"],[25,"left"],[31,"right"],[35,"left"],[38,"forward"],[42,"right"],[44,"forward"]] : buffels ? [[0,'forward'],[4,'left'],[11,'forward'],[13,'left'],[18,'right'],[22,'left'],[25,'forward'],[29,'left'],[31,'left'],[37,'forward']] :
     [[0,'forward'],[5,'forward'],[13,'right'],[22,'left'],[33,'left'],[8,'forward'],[28,'forward'],[0,'right'],[5,'right'],[15,'left']]
    for(const [index,view] of pairs){
      const ref=refs.find(p=>p.i===index)
      const frame=ref.frames.find(f=>f.view===view)
      await page.evaluate(async ({x,z,heading,clearance})=>{
        const {height}=await import('/src/terrain/land.ts')
        const eye=height(x,z)+1.7+clearance, r=heading*Math.PI/180
        window.pose=[x,eye,z,x+30*Math.sin(r),eye+30*Math.tan(2*Math.PI/180),z-30*Math.cos(r)]
        window.seaTime=17
        window.fov=90
        window.draw()
      },{...ref.camera,heading:frame.heading,clearance:hangklip ? .12 : ref.camera.distance<2.6 ? .09 : 0})
      await page.screenshot({path:dir+'/'+frame.file,quality:96,timeout:90000})
      console.log(frame.file,'bearing',frame.heading)
    }
    console.log(await page.evaluate(name=>window.scene.userData[name],survey))
    if(buffels){
      const labels=await page.evaluate(()=>window.scene.getObjectByName('Street name stones').userData.stones
        .filter(s=>s.junction.includes('Buffels')).map(s=>s.street))
      console.log('Buffels junction stones',labels)
      for(const street of ['Buffels Road','Anne Road','Hangklip Road'])assert(labels.includes(street))
    }
    assert.deepEqual(errors,[])
  }else if (setbacks) {
    await page.addStyleTag({ content: 'body > :not(canvas):not(#credit){visibility:hidden!important}' })
    for (const [name, ...pose] of [
      ['albatross', -1250, 241, -1237, 258],
      ['penguin', -1460, 195, -1444, 197],
      ['diagonal', 94, 257, 106, 274],
    ]) {
      await page.evaluate(async ([x,z,tx,tz]) => {
        const { height } = await import('/src/terrain/land.ts')
        window.fov=53
        window.pose=[x,height(x,z)+37,z,tx,height(tx,tz),tz]
        window.draw()
      },pose)
      await page.screenshot({path:dir+'/'+name+'.jpg',quality:96,timeout:90000})
    }
    assert.deepEqual(errors, [])
  } else if (markers) {
    await page.addStyleTag({ content: 'body > :not(canvas):not(#credit){visibility:hidden!important}' })
    const stones = await page.evaluate(async () => {
      const { height } = await import('/src/terrain/land.ts')
      const mesh = scene.getObjectByName('Street name stones')
      let depth = Infinity
      const m = mesh.instanceMatrix.array
      const stones = mesh.userData.stones
      if (!stones.length || stones.length !== mesh.count) throw Error('Missing stones')
      for (let i = 0; i < mesh.count; i++) {
        const k = i * 16
        for (const x of [-0.7, 0, 0.7])
          for (const z of [-0.11, 0.11]) {
            const value = (a, y) => m[k + 12 + a] + x * m[k + a] + y * m[k + 4 + a] + z * m[k + 8 + a]
            const h = height(value(0, -0.32), value(2, -0.32))
            depth = Math.min(depth, h - value(1, -0.32))
            if (value(1, 0.105) - h < 0.075) throw Error('Buried paint ' + stones[i].street)
          }
      }
      if (!(depth > 0.035)) throw Error('Floating marker ' + depth)
      console.log('Minimum street stone embedment', depth.toFixed(3))
      return stones
    })
    fs.writeFileSync(dir + '/junctions.json', JSON.stringify(stones, null, 2))
    const nodes = new Set(stones.map((s) => s.cx + ',' + s.cz))
    const names = new Set(stones.map((s) => s.street))
    // Regression totals for the supplied terrain/pringle_bay_osm.geojson.
    assert.deepEqual([stones.length, nodes.size, names.size], [293, 148, 81])
    for (const s of stones) {
      const at = stones.filter((o) => o.cx === s.cx && o.cz === s.cz)
      assert.deepEqual(
        at.map((o) => o.street),
        s.junction.split(' / '),
      )
      assert(stones.every((o) => o === s || Math.hypot(o.x - s.x, o.z - s.z) > 2.29))
      assert(Math.hypot(s.x - s.cx, s.z - s.cz) < 11)
    }
    for (const [label, cross, distance, fov] of [
      ['WILLIAM', 'Buffels', 3.6, 32],
      ['CRESCENT', 'Central', 6, 41],
      ['PAUL', 'Hilton', 5, 36],
      ['THREES', 'Peak', 7, 40],
      ['CENTRAL', 'Peak', 10, 47],
    ]) {
      const s = stones.find((s) => s.label === label && s.junction.includes(cross))
      assert(s, label + ' / ' + cross)
      await page.evaluate(
        async ([s, d, fov]) => {
          const { height } = await import('/src/terrain/land.ts')
          const { x, z, axis } = s
          const lateral = axis.x * (s.cz - z) - axis.y * (s.cx - x)
          const side = Math.sign(lateral)
          const px = x - axis.y * d * side - axis.x * d * 0.35,
            pz = z + axis.x * d * side - axis.y * d * 0.35
          window.fov = fov
          window.pose = [px, height(px, pz) + 1.66, pz, x, height(x, z) + 0.32, z]
          if (d >= 8) window.pose = [s.cx, height(s.cx, s.cz) + 1.78, s.cz, x, height(x, z) + 0.85, z]
          window.draw()
        },
        [s, distance, fov],
      )
      await page.screenshot({ path: dir + '/' + label.toLowerCase() + '.jpg', quality: 97, timeout: 90000 })
      console.log('captured', label)
    }
    const avenue = stones.find((s) => s.label === 'WILLIAM' && s.junction.includes('Buffels'))
    await page.evaluate(async ({ cx, cz }) => {
      const { height } = await import('/src/terrain/land.ts')
      window.pose = [cx + 2, height(cx + 2, cz) + 1.8, cz, cx - 4.5, height(cx - 4.5, cz) + 0.8, cz]
      window.fov = 55
      window.draw()
    }, avenue)
    await page.screenshot({ path: dir + '/junction.jpg', quality: 97, timeout: 90000 })
    assert.deepEqual(errors, [])
  } else if (mountains) {
    await page.addStyleTag({ content: 'body > :not(canvas):not(#credit){visibility:hidden!important}' })
    for (const [name, ...view] of [
      ['bay', 24, 13, -1570, 164, -920, -110, 190, 1680],
      ['cliff', 13, 16, -1000, 332, 1400, -220, 350, 1865],
      ['ridge', 33, 9, -390, 398, 1220, -130, 322, 1920],
      ['detail', 42, 14, -362, 323, 1831, -288, 320, 1840],
    ]) {
      await page.evaluate(([fov, angle, ...pose]) => {
        const input = document.querySelector('input')
        input.value = String(angle)
        input.dispatchEvent(new Event('input'))
        window.fov = fov
        window.pose = pose
        window.seaTime = 17
        window.draw()
        window.verifyPlants()
      }, view)
      await page.screenshot({ path: dir + '/' + name + '.jpg', quality: 98, timeout: 90000 })
      console.log('captured', name)
    }
    assert.deepEqual(errors, [])
  } else if (village) {
    await page.addStyleTag({ content: 'body > :not(canvas):not(#credit){visibility:hidden!important}' })
    await page.evaluate(() => {
      const input = document.querySelector('input')
      input.value = '16'
      input.dispatchEvent(new Event('input'))
    })
    const views = await page.evaluate(async () => {
      const { villageViews, streetView } = await import('/src/controls/villageViews.ts')
      return villageViews.map(([name], k) => [name, ...streetView(k)])
    })
    for (const [name, ...pose] of views) {
      await page.evaluate(async ([x, z, y, tx, tz, dy]) => {
        const { height } = await import('/src/terrain/land.ts')
        const eye = height(x, z) + y
        window.fov = 65
        window.pose = [x, eye, z, tx, eye + dy, tz]
        window.draw()
      }, pose)
      await page.screenshot({ path: dir + '/' + name + '.jpg', quality: 96, timeout: 90000 })
      console.log('captured', name)
    }
    const comparison = await browser.newPage()
    await comparison.goto(pathToFileURL('Village comparison.html').href)
    await comparison.evaluate(async () => {
      for (const img of document.images) {
        img.loading = 'eager'
        await img.decode()
      }
      if (document.images.length !== 14 || document.querySelectorAll('div a').length !== 7)
        throw Error('Missing comparison images')
    })
    await comparison.close()
    console.log('Seven Street View pairings loaded')
    assert.deepEqual(errors, [])
  } else if (surfaces) {
    await page.addStyleTag({ content: 'body > :not(canvas):not(#credit){visibility:hidden!important}' })
    if (shore) await page.evaluate(async () => {
      const { height } = await import('/src/terrain/land.ts')
      const pebbles = window.scene.getObjectByName('High-tide pebbles')
      const kelp = window.scene.getObjectByName('Stranded kelp').geometry.attributes.position
      if (!pebbles.count || !kelp.count) throw Error('Empty strandline')
      const m = pebbles.instanceMatrix.array
      for (let k = 12; k < m.length; k += 16) {
        const burial = height(m[k], m[k + 2]) - m[k + 1]
        if (!(burial > 0 && burial < .01)) throw Error('Ungrounded pebble')
      }
      for (let i = 0; i < kelp.count; i++) {
        const lift = kelp.getY(i) - height(kelp.getX(i), kelp.getZ(i))
        if (!(lift > 0 && lift < (i % 18 < 2 ? .003 : .025))) throw Error('Ungrounded kelp')
      }
      console.log(pebbles.count, 'embedded pebbles and', kelp.count / 18, 'stranded kelp blades')
    })
    if (housing) {
      const { built, open, total, added } = await page.evaluate(() => window.scene.userData.housing)
      assert.equal(built + open, total)
      assert.equal(built, Math.round(.6 * total))
      assert(added > 0)
    }
    if (zandra) {
      assert.deepEqual(await page.evaluate(() => window.scene.userData.housing.zandra), { homes: 8, structures: 10 })
    }
    for (const [name, ...pose] of zandra
      ? [
          ['plan', 940, 116, -126, 939.9895, -116, -126.1],
          ['overhead', 853, 63, -57, 936, -65, -119],
          ['junction', 864, 1.75, -119.2, 916, -.4, -114],
          ['turning', 926, 1.75, -122, 971, -.65, -145],
        ]
      : housing
      ? [
          ['village', 1410, 494, 395, 244, -550, -270],
          ['hilton', 740, 123, -34, 459, -121, -127],
          ['william', 556, 1.8, -243, 514, -.4, -224],
          ['carla', 1484, 1.8, -55, 1529, .1, -59],
        ]
      : shore
      ? [
          ['waterline', -133, 1.38, -397, -119, -6.9, -436],
          ['bay', 120, 270, -670, -980, -420, -850],
          ['tideline', -298, 1.12, -249, -305, -3.8, -257],
          ['wrack', -124.43, .65, -400, -130, -1.49, -401.7],
          ['rocks', -306.69, 1.24, -259.36, -302.66, -0.31, -254.57, 18.25],
          ['sand', -285, 1.18, -246, -310, -9, -280],
          ['swell', -56, 1.03, -481, -105, -5.8, -526],
          ['recede', -133, 1.38, -397, -119, -6.9, -436, 20.9],
          ['ledge', -297.36, 1.14, -253.22, -304.4, -0.73, -255.91, 21.68],
          ['strand', -293, 1.23, -253, -340, -7.4, -251, 19.21],
        ]
      : [
          ['slope', -794, 1.18, 499, -811, -2.8, 495],
          ['scrub', -732, 1.07, 535, -749, -3.6, 541],
          ['gravel', -1104, 1.05, 120, -1084, -4.6, 136],
          ['asphalt', 1349.6, 1.15, -782.5, 1310, -12, -825],
          ['surf', -45, 1.42, -469, -121, -7, -531],
          ['breakers', -82, 1.52, -502, -174, -5, -550],
          ['coast', 422, 205, -1025, -618, -216, -10],
        ]) {
      if (shore && process.argv[4] && name !== process.argv[4]) continue
      await page.evaluate(async ([x, y, z, tx, ty, tz, time]) => {
        const { height } = await import('/src/terrain/land.ts')
        const eye = height(x, z) + y
        window.pose = [x, eye, z, tx, eye + ty, tz]
        window.seaTime = time ?? 17.35
        window.draw()
        window.verifyRocks()
        window.verifyPlants()
      }, pose)
      await page.screenshot({ path: dir + '/' + name + '.jpg', quality: 96, timeout: 90000 })
      console.log('captured', name)
    }
    if (zandra) {
      await page.evaluate(() => { window.pose = null; location.hash = 'zandra' })
      await page.waitForFunction(() => document.querySelector('nav [aria-current=true] kbd')?.textContent === '3')
      await page.evaluate(() => window.draw())
      await page.screenshot({path:dir+'/arrival.jpg',quality:95,timeout:90000})
    }
    assert.deepEqual(errors, [])
  } else {
    assert.deepEqual(await page.locator('nav kbd').allTextContents(), ['1', '2', '3', '4'])
    for (const i of process.argv[3] || '1234') {
      await page.evaluate((i) => document.querySelectorAll('nav button')[+i - 1].click(), i)
      await page.evaluate(() => window.draw())
      await page.screenshot({ path: dir + '/' + i + '.jpg', quality: 94, timeout: 90000 })
      console.log('captured', i)
    }
    await page.evaluate(() => {
      document.querySelector('#hud').style.visibility = 'hidden'
      window.topDown = true
      window.draw()
      window.topDown = false
    })
    await page.screenshot({ path: dir + '/map.jpg', quality: 95, timeout: 90000 })
    await page.evaluate(() => (document.querySelector('#hud').style.visibility = ''))
    await page.click('#toggle')
    assert.equal(await page.isHidden('#tray'), true)
    await page.click('#toggle')
    for (const digit of '1234') {
      await page.keyboard.press('Digit' + digit)
      assert.equal(await page.locator('nav [aria-current=true] kbd').textContent(), digit)
    }
    for (const digit of '5678') {
      await page.keyboard.press('Digit' + digit)
      assert.equal(await page.locator('nav [aria-current=true] kbd').textContent(), '4')
    }
    await page.keyboard.press('Digit2')
    assert.equal(await page.locator('nav [aria-current=true] kbd').textContent(), '2')
    await page.locator('input').fill('22')
    assert.equal(await page.locator('output').textContent(), '22°')
    await page.mouse.move(640, 340)
    await page.mouse.down()
    const before = await page.locator('#compass').getAttribute('style')
    await page.mouse.move(719, 370)
    await page.mouse.up()
    await page.keyboard.down('w')
    await page.mouse.wheel(0, -200)
    await page.evaluate(() => window.draw())
    await page.keyboard.up('w')
    assert.notEqual(await page.locator('#compass').getAttribute('style'), before)
    assert.match(await page.locator('#speed').textContent(), /m\/s/)
    console.log('HUD, flight inputs and sun control exercised')
    // Test the packaged application without the frame override or network access.
    await page.close()
    const offline = await browser.newPage({ viewport: { width: 800, height: 530 } })
    offline.on('pageerror', (e) => errors.push(e.message))
    offline.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 1000))
    })
    await offline.context().setOffline(true)
    await offline.goto(pathToFileURL('Pringle Bay.html').href+'#hangklip')
    await offline.waitForSelector('#load', { state: 'detached', timeout: 65000 })
    assert.equal(await offline.evaluate(() => !!document.querySelector('canvas').getContext('webgl2')), true)
    console.log('Offline page loaded with WebGL2')
    assert.equal(await offline.locator('nav [aria-current=true] kbd').textContent(),'3')
    assert.equal(await offline.isHidden('#tray'),true)
    console.log('Offline Hangklip approach loaded')
    await offline.click('#toggle')
    assert.equal(await offline.isHidden('#tray'),false)
    await offline.evaluate(()=>{location.hash='buffels'})
    await offline.waitForFunction(()=>location.hash==='#buffels' && document.querySelector('#tray').hidden)
    assert.equal(await offline.locator('nav [aria-current=true] kbd').textContent(),'3')
    console.log('Offline Buffels approach loaded')
    await offline.click('#toggle')
    await offline.evaluate(()=>{location.hash='anne'})
    await offline.waitForFunction(()=>location.hash==='#anne' && document.querySelector('#tray').hidden)
    assert.equal(await offline.locator('nav [aria-current=true] kbd').textContent(),'3')
    console.log('Offline Anne approach loaded')
    await offline.evaluate(() => {
      location.hash = 'pass-shops'
    })
    await offline.waitForFunction(() => document.querySelector('output').textContent === '16°')
    console.log('Offline direct street links work')
    for (const slug of ['vivian', 'susan', 'jally', 'sidney']) {
      await offline.click('#toggle')
      await offline.evaluate(slug => { location.hash = slug }, slug)
      await offline.waitForFunction(slug => location.hash === '#' + slug && document.querySelector('#tray').hidden,slug)
      assert.equal(await offline.locator('nav [aria-current=true] kbd').textContent(),'3')
    }
    console.log('All four offline side-street entry points loaded')
    await offline.close()
    if(fs.existsSync('.cache/streetview_sidney/manifest.json')){
    const comparison=await browser.newPage()
    await comparison.context().setOffline(true)
    await comparison.goto(pathToFileURL('Side Streets.html').href)
    const images=await comparison.evaluate(async()=>{
      const frames=[...document.images]
      await Promise.all(frames.map(frame=>{ frame.loading='eager'; return frame.decode() }))
      return frames.length
    })
    assert.equal(images,22)
    console.log('All 11 local comparison pairs decoded')
    }
    assert.deepEqual(errors, [])
  }
} finally {
  await browser.close()
  await server.close()
}
