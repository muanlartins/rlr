// node_modules/.bin/jiti tools/check-camera.ts
import assert from "node:assert/strict"
import { PerspectiveCamera, Quaternion, Vector3 } from "three"
import { Chase } from "../src/scene/follow"

for (const motion of ["game", "director"] as const) {
  const camera = new PerspectiveCamera(68, 16 / 9, 0.1, 2000)
  const settings = { distance: 270, height: 100, swivel: 4.7, stiffness: 0.35, angle: -3, fov: 100 }
  const chase = new Chase()
  const car = new Vector3(0, 0.17, 0)
  const rotation = new Quaternion()
  const ball = new Vector3()
  function place(time: number, seek = 0) {
    chase.place(camera, car, rotation, ball, { ballCam: true, time, seek }, settings, motion, 1 / 60)
    const screen = car.clone().project(camera)
    assert.ok(Math.abs(screen.x) < 1e-5 && Math.abs(screen.y) < 0.8 && screen.z < 1)
    assert.ok(camera.position.y >= 0.2999)
  }
  for (let i = 0; i < 240; i++) {
    car.z = i * 23 / 60 - 46
    ball.set(i < 60 ? 8 : i === 60 ? 0 : -8, i === 60 ? 17 : 0.91, car.z)
    place(i / 60)
    if (i === 60) assert.ok(camera.position.x < -2)
  }
  assert.ok(camera.position.x > 2)
  const paused = camera.position.clone()
  place(239 / 60)
  assert.ok(camera.position.equals(paused))
  ball.x = 10
  place(4, 1)
  assert.ok(camera.position.x < -2)
  console.log(motion, "full speed, overhead, reversal, pause and seek OK")
}
