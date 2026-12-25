import * as T from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js'

export function pipeline(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.PerspectiveCamera) {
  const fx = new EffectComposer(renderer)
  fx.addPass(new RenderPass(scene, camera))
  fx.addPass(new UnrealBloomPass(new T.Vector2(512, 256), 0.155, 0.42, 1.18))
  fx.addPass(new OutputPass())
  fx.addPass(new SMAAPass())
  function resize() {
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
    renderer.setSize(innerWidth, innerHeight, false)
    fx.setSize(innerWidth, innerHeight)
  }
  window.addEventListener('resize', resize)
  resize()
  // Adjust only the internal buffers. Keep the DOM and final canvas at display resolution.
  const maxRatio = renderer.getPixelRatio()
  let ratio = maxRatio,
    count = 0,
    cost = 0
  return (dt: number) => {
    fx.render(dt)
    cost += dt
    if (++count < 72) return
    const mean = cost / count
    const next =
      mean > 0.021 ? Math.max(0.7, ratio * 0.85) : mean < 0.0173 ? Math.min(maxRatio, ratio * 1.075) : ratio
    if (next !== ratio) {
      fx.setPixelRatio(next)
      ratio = next
    }
    count = 0
    cost = 0
  }
}
