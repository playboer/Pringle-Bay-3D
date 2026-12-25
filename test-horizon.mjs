// Validate the actual buffers used by WebGL, including split cliff cells.
export async function verifyHorizon(page) {
  const audit = await page.evaluate(async () => {
    const { bounds, dem } = await import('/src/terrain/land.ts')
    const { scene, camera, boundary } = window
    const sea = scene.children.filter((m) => m.name === 'Atlantic swells')
    if (sea.length !== 1 || Array.isArray(sea[0].material)) throw Error('Expected one Atlantic surface')
    if (sea[0].geometry.attributes.position.getX(0) > -camera.far) throw Error('Short ocean')
    const apron = scene.getObjectByName('Kogelberg scenery').geometry
    const terrain = scene.children.find(
      (m) => m.geometry?.parameters?.widthSegments === dem.image.width - 1,
    ).geometry
    const east = Math.fround(bounds.east),
      south = Math.fround(bounds.south)
    function edge(geometry) {
      const { position: p, normal: n, mountain, horizon } = geometry.attributes
      const points = new Map()
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i),
          z = p.getZ(i)
        if (x !== east && Math.abs(z) !== south) continue
        if (n.getY(i) > 0)
          points.set([x, z].join(), [
            p.getY(i),
            n.getX(i),
            n.getY(i),
            n.getZ(i),
            mountain.getX(i),
            horizon.getX(i),
          ])
      }
      return points
    }
    const rim = edge(apron),
      original = edge(terrain)
    if (original.size < 1000) throw Error('No exposed perimeter')
    for (const [point, values] of original) {
      const pair = rim.get(point)
      if (!pair || pair.some((v, i) => v !== values[i])) throw Error('Mismatched join ' + point)
    }
    const { position: p } = apron.attributes
    let north = 0,
      southDepth = 0
    for (const index of apron.index.array) {
      const x = p.getX(index),
        y = p.getY(index),
        z = p.getZ(index)
      if (!Number.isFinite(x + y + z)) throw Error('Non-finite terrain')
      if (x > east && Math.abs(z) < south && y < 1) throw Error('Inland water')
      if (z < 0) north = Math.min(north, y)
      else southDepth = Math.min(southDepth, y)
    }
    if (Math.max(north, southDepth) > -6) throw Error('Missing underwater slopes')
    const { width, data } = sea[0].material.uniforms.shelf.value.image
    for (let i = 0; i < width; i++) {
      const z = bounds.north + ((bounds.south - bounds.north) * i) / (width - 1)
      const x = (256 * data[4 * i + 2] + data[4 * i + 3]) / 16
      if (Math.abs(x - boundary.limit(z)) > 0.032) throw Error('R44 mask mismatch')
    }
    return { matchedVertices: original.size, roadSamples: width, triangles: apron.index.count / 3 }
  })
  console.log('Horizon checks', audit)
}
