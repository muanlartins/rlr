// Exercise the shipped models through the same loader as useGLTF. No browser or texture decoding needed.
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { Box3, Group, MeshBasicMaterial, Vector3 } from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js"

import { mountWheels, turnWheels, wheelTravel } from "../src/scene/wheels.ts"
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
loader.register(() => ({ name: "skipImages", loadMaterial: async () => new MeshBasicMaterial() }))

for (const body of ["octane", "fennec"]) {
  const bytes = await readFile(new URL(`../public/models/${body}.glb`, import.meta.url))
  const { scene } = await loader.parseAsync(new Uint8Array(bytes).buffer, "")
  const model = new Group()
  model.scale.setScalar(1.18 / new Box3().setFromObject(scene).getSize(new Vector3()).x)
  model.add(scene)
  const bounds = new Box3().setFromObject(model, true)
  const wheels = mountWheels(model)
  assert.equal(wheels.length, 4)
  assert.equal(wheels.filter((wheel) => wheel.front).length, 2)
  model.updateMatrixWorld(true)
  const mounted = new Box3().setFromObject(model, true)
  assert.ok(mounted.min.distanceTo(bounds.min) < 1e-5 && mounted.max.distanceTo(bounds.max) < 1e-5)
  for (const wheel of wheels) {
    assert.ok(wheel.radius > 0.1 && wheel.radius < 0.13)
    const centre = wheel.spin.getWorldPosition(new Vector3())
    assert.equal(centre.x > 0, wheel.front)
    turnWheels(wheels, Math.PI * wheel.radius / 2, 1)
    model.updateMatrixWorld(true)
    assert.ok(Math.abs(wheel.spin.rotation.z + Math.PI / 2) < 1e-6)
    assert.equal(wheel.steer.rotation.y, wheel.front ? -0.45 : 0)
    const hub = new Box3().setFromObject(wheel.spin, true).getCenter(new Vector3())
    assert.ok(hub.distanceTo(centre) < 0.002)
  }
  console.log(body, "4 centred wheels, front steering, quarter turn OK")
}

const travel = wheelTravel({
  present: [1, 1, 1, 1, 1, 0, 1],
  quat: Array(7).fill([0, 0, 0, 1]).flat(),
  vel: [2, 2, -2, -2, 2, 0, 2].flatMap((v) => [v, 0, 0]),
}, [0, 0.125, 0.25, 0.375, 2, 2.125, 2.25])
assert.deepEqual([...travel], [0, 0.25, 0.25, 0, 0, 0, 0])
