import assert from 'node:assert/strict'

export async function verifyR44(page, dir) {
  const audit = await page.evaluate(async () => {
    const { bounds, height } = await import('/src/terrain/land.ts')
    const { segments, constrain, limit } = window.boundary
    const { position: p } = window.camera
    const coast = window.coast
    const check = () => {
      if (p.y > 500.00001 || (height(p.x, p.z) < 0.32 && coast.nearest(p).distance > 50.00001))
        throw Error('Outside vertical or offshore limits ' + p.toArray())
      if (
        !(
          p.x >= bounds.west + 2 &&
          p.x <= bounds.east - 2 &&
          p.z >= bounds.north + 2 &&
          p.z <= bounds.south - 2 &&
          p.x <= limit(p.z) + 1e-6
        )
      )
        throw Error('Crossed boundary ' + p.toArray())
    }
    const click = (i) => document.querySelectorAll('nav button')[i].click()
    for (let i = 0; i < 4; i++) {
      click(i)
      check()
    }
    const run = (key, n, dt) => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: key }))
      for (let k = 0; k < n; k++) {
        window.move(dt)
        check()
      }
      window.dispatchEvent(new KeyboardEvent('keyup', { code: key }))
    }
    const setup = (s, y, d = 3) => {
      click(y > 50 ? 0 : 2)
      const x = s.a.x + s.u * s.length * 0.5,
        z = s.a.z + s.v * s.length * 0.5
      p.set(x - d * s.v, y + height(x, z), z + d * s.u)
      window.angles.set(0, Math.atan2(-s.v, s.u), 0, 'YXZ')
      window.move(0)
    }
    const long = segments.find((s) => s.length > 180 && s.a.x > 1500)
    const results = []
    for (const y of [2, 414]) {
      setup(long, y)
      run('KeyW', 150, 1 / 60)
      const stop = p.clone()
      run('KeyW', 120, 1 / 60)
      const jitter = p.distanceTo(stop)
      if (jitter > 0.0001 || Math.abs(p.x - limit(p.z)) > 0.0001) throw Error('Unstable limit ' + jitter)
      run('KeyD', 42, 1 / 60)
      const slide = p.distanceTo(stop)
      if (slide < 3) throw Error('Stuck')
      run('KeyS', 20, 1 / 60)
      if (p.x > limit(p.z) - 1) throw Error('Could not reverse')
      results.push({ y, jitter, slide })
    }
    for (const s of segments) {
      setup(s, 400, 10)
      document.querySelector('canvas').dispatchEvent(new WheelEvent('wheel', { deltaY: -1400 }))
      run('KeyW', 5, 0.1)
      if (Math.abs(p.x - limit(p.z)) > 0.001) throw Error('Did not reach road')
      const t = { x: p.x + 225, z: p.z - 360 }
      constrain(t)
      if (t.x > limit(t.z) + 1e-6) throw Error('Target beyond R44')
    }
    for (const s of [segments[1], segments.at(-2)]) {
      setup(s, 100, 4)
      run(s === segments[1] ? 'KeyA' : 'KeyD', 100, 0.1)
    }
    click(0)
    run('KeyE', 250, 0.1)
    if (p.y !== 500) throw Error('Altitude cap failed')
    run('KeyQ', 1, 0.1)
    if (p.y >= 500) throw Error('Stuck at ceiling')
    const shores = []
    for (const [x, z] of [
      [-130, -650],
      [-830, -591],
      [-1360, -340],
      [-2400, 420],
      [-2100, -1900],
    ]) {
      click(0)
      p.set(x, 368, z)
      const from = coast.nearest(p)
      window.angles.set(0, Math.atan2(from.x - x, from.z - z), 0, 'YXZ')
      window.move(0)
      check()
      const start = p.clone()
      run('KeyW', 90, 1 / 60)
      if (start.distanceTo(p) > 0.001) throw Error('Drifting at shore ' + p.toArray())
      const q = coast.nearest(p)
      if (Math.abs(q.distance - 50) > 0.001) throw Error('Unexpected distance to shore ' + q.distance)
      run('KeyS', 10, 1 / 60)
      if (coast.nearest(p).distance > 49) throw Error('Stuck offshore')
      shores.push([q.rock ? 'reef' : 'shore', q.distance])
    }
    if (!shores.some((s) => s[0] === 'shore') || !shores.some((s) => s[0] === 'reef'))
      throw Error('Incomplete offshore coverage')
    console.log('Altitude 500, offshore tests ' + JSON.stringify(shores))
    window.prepareTouch = () => setup(long, 2, 0.8)
    window.prepareSea = () => {
      click(0)
      p.set(-130, 496, -650)
      window.angles.set(0.65, Math.PI / 2, 0, 'YXZ')
      window.move(0)
    }
    window.checkSea = () => {
      for (let k = 0; k < 80; k++) {
        window.move(1 / 30)
        check()
      }
      return [p.y, Math.round(coast.nearest(p).distance)]
    }
    window.touchTest = () => {
      for (let i = 0; i < 110; i++) {
        window.move(1 / 60)
        check()
      }
      if (Math.abs(p.x - limit(p.z)) > 0.001) throw Error('Tap failed to reach road')
      return document.querySelector('#gestures').classList.contains('flying')
    }
    return { segments: segments.length, north: segments[0].a, east: segments.at(-1).b, results }
  })
  console.log('R44', audit)
  for (const taps of [1, 2]) {
    await page.evaluate(() => window.prepareTouch())
    for (let i = 0; i < taps; i++) await page.touchscreen.tap(544, 395)
    assert.equal(await page.evaluate(() => window.touchTest()), taps === 2)
  }
  await page.evaluate(() => window.prepareSea())
  for (let i = 0; i < 2; i++) await page.touchscreen.tap(720, 425)
  assert.deepEqual(await page.evaluate(() => window.checkSea()), [500, 50])
  console.log('R44 single and double tap passed. Offshore mobile climb stopped at both limits.')
  await page.addStyleTag({ content: 'body > :not(canvas):not(#credit){visibility:hidden!important}' })
  for (const name of ['north', 'east', 'inland']) {
    const pose = await page.evaluate(async (name) => {
      const { height } = await import('/src/terrain/land.ts')
      const { segments, limit } = window.boundary
      const north = name === 'north',
        s = north ? segments[1] : segments.at(-1)
      const u = north ? -s.u : s.u,
        v = north ? -s.v : s.v
      const end = north ? segments[0].a : segments.at(-1).b
      const x = end.x - u * 106 - 1.35,
        z = end.z - v * 106 + 1
      window.pose =
        name === 'inland'
          ? [-1700, 499, -320, 1360, 151, -986]
          : [x, height(x, z) + 4.6, z, end.x, height(end.x, end.z) + 6, end.z]
      if (name === 'inland') {
        const p = { x: window.pose[0], z: window.pose[2] }
        window.coast.constrain(p)
        window.pose[0] = p.x
        window.pose[2] = p.z
      }
      if (window.pose[0] > limit(window.pose[2])) throw Error('Pose outside road')
      window.fov = name === 'inland' ? 48 : 45
      window.seaTime = 17.35
      window.draw()
      return window.pose
    }, name)
    await page.screenshot({ path: dir + '/' + name + '.jpg', quality: 97, timeout: 90000 })
    console.log(name, pose)
  }
}
