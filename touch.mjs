import assert from 'node:assert/strict'

export async function testTouch(browser, url, dir) {
  const page = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 1200))
  })
  // Only the test page exposes the motion step. This keeps timings independent of GPU speed.
  await page.route('**/src/main.ts*', async (route) => {
    const response = await route.fetch()
    const body = (await response.text()).replace(
      'requestAnimationFrame(frame)',
      `
      window.renderTestFrame=frame
      window.moveFrames=(frames)=>{
        for(let i=0;i<frames;i++) move(1/60)
        return {pos:camera.position.toArray(),yaw:camera.rotation.y}
      }
    `,
    )
    await route.fulfill({ response, body })
  })
  await page.goto(url)
  await page.waitForSelector('#load', { state: 'detached', timeout: 90000 })
  const advance = (frames) => page.evaluate((n) => window.moveFrames(n), frames)
  const tap = (x, y) => page.touchscreen.tap(x, y)
  const shot = async (name) => {
    await page.evaluate(() => window.renderTestFrame())
    await page.screenshot({ path: dir + '/' + name + '.jpg', quality: 92 })
  }
  const distance = (a, b) => Math.hypot(...a.pos.map((x, i) => x - b.pos[i]))
  const initial = await advance(1)
  assert.ok(await page.isVisible('#gestures'))
  assert.ok(await page.isHidden('#tray'))
  await shot('mobile')
  await page.tap('#toggle')
  assert.ok(await page.isVisible('#tray'))
  assert.equal(distance(initial, await advance(30)), 0)
  await page.locator('nav button').nth(1).tap()
  assert.ok(await page.isHidden('#tray'))
  const beach = await advance(1)
  assert.equal(distance(beach, await advance(60)), 0)
  const cdp = await page.context().newCDPSession(page)
  const swipe = async () => {
    for (const [type, x, y] of [
      ['touchStart', 135, 400],
      ['touchMove', 205, 410],
      ['touchMove', 245, 416],
      ['touchEnd', 0, 0],
    ]) {
      await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
    }
  }
  await swipe()
  const turned = await advance(60)
  assert.notEqual(turned.yaw, beach.yaw)
  assert.equal(distance(turned, beach), 0)
  await tap(150, 430)
  const step = await advance(180)
  assert.ok(distance(step, turned) > 3 && distance(step, turned) < 12)
  assert.ok(distance(step, await advance(60)) < 0.001)
  await tap(195, 128)
  await tap(196, 129)
  assert.ok(await page.isVisible('#gestures.flying'))
  const climbing = await advance(180)
  assert.ok(climbing.pos[1] > step.pos[1] + 4)
  await swipe()
  const steering = await advance(60)
  assert.notEqual(steering.yaw, climbing.yaw)
  assert.ok(distance(steering, climbing) > 5)
  await page.setViewportSize({ width: 844, height: 390 })
  // Wait until the renderer has reallocated the canvas for the new orientation.
  await page.waitForFunction(
    () => document.querySelector('#view').width > document.querySelector('#view').height,
  )
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)))
  await shot('mobile-flight')
  await tap(410, 172)
  const stopped = await advance(1)
  assert.ok(await page.isHidden('#gestures.flying'))
  assert.equal(distance(stopped, await advance(120)), 0)
  await tap(410, 172)
  await tap(410, 172)
  assert.ok(await page.isVisible('#gestures.flying'))
  await page.tap('#toggle')
  await page.locator('nav button').nth(3).tap()
  assert.ok(await page.isHidden('#gestures.flying'))
  const ridge = await advance(1)
  assert.equal(distance(ridge, await advance(120)), 0)
  assert.deepEqual(errors, [])
  console.log('Mobile tap, glide, climb, steer, stop and preset checks passed')
  await page.close()
}
