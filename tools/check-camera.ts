// node_modules/.bin/jiti tools/check-camera.ts
import assert from "node:assert/strict"
import { PerspectiveCamera, Quaternion, Vector3 } from "three"
import { Chase } from "../src/scene/follow"
import { GameChase, groundContact, type GameInput } from "../src/scene/rlCamera"
import type { CameraSettings } from "../src/replay/model"

const deg = (r: number) => (r * 180) / Math.PI
const rad = (d: number) => (d * Math.PI) / 180
const SETTINGS: CameraSettings = { fov: 110, height: 100, angle: -3, distance: 270, stiffness: 0.35, swivel: 2, transition: 1.5 }

/** The director's smoother still works (its own view, behind a car at speed). */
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
    car.z = (i * 23) / 60 - 46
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
  console.log("Chase", motion, "full speed, overhead, reversal, pause and seek OK")
}

// --- The game's own player camera ---

const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 2000)
const up = new Vector3(0, 1, 0)
const forwardOf = () => new Vector3(0, 0, -1).applyQuaternion(camera.quaternion)
const pitchOf = () => deg(Math.asin(forwardOf().y))
const yawOf = () => deg(Math.atan2(forwardOf().z, forwardOf().x))

function frame(
  chase: GameChase,
  time: number,
  car: Vector3,
  rotation: Quaternion,
  velocity: Vector3,
  ball: Vector3,
  ballCam: boolean,
  extra: Partial<GameInput> = {},
) {
  const target: GameInput = {
    settings: SETTINGS, ballCam, car, rotation, velocity, ball,
    onGround: true, groundNormal: up, supersonic: false, shot: 0, time, seek: 0, ...extra,
  }
  return chase.place(camera, target, 1 / 60)
}

{
  // Car cam at rest on the floor: focus Height above the car, Distance behind along Angle, at the FOV.
  const chase = new GameChase()
  const car = new Vector3(0, 0.17, 0), q = new Quaternion(), v = new Vector3(), ball = new Vector3(50, 0.93, 0)
  let hfov = 0
  for (let i = 1; i <= 120; i++) hfov = frame(chase, i / 60, car, q, v, ball, false)
  const focus = new Vector3(0, 1.17, 0)
  const dir = new Vector3(Math.cos(rad(-3)), Math.sin(rad(-3)), 0)
  const expected = focus.clone().addScaledVector(dir, -2.7)
  assert.ok(camera.position.distanceTo(expected) < 0.01, `car cam rest ${camera.position.toArray()} vs ${expected.toArray()}`)
  assert.ok(Math.abs(pitchOf() + 3) < 0.1, `car cam rest pitch ${pitchOf()}`)
  assert.ok(Math.abs(yawOf()) < 0.1, `car cam rest yaw ${yawOf()}`)
  assert.ok(Math.abs(hfov - 110) < 0.1, `rest fov ${hfov}`)
  console.log("game car cam rests behind the car at Distance, Height, Angle OK")

  // Ball cam on a low ball: pitch stays Angle while the ball is within ~22° of level.
  const c2 = new GameChase()
  for (let i = 1; i <= 120; i++) frame(c2, i / 60, car, q, v, ball, true)
  assert.ok(camera.position.distanceTo(expected) < 0.02, `ball cam low ball ${camera.position.toArray()}`)
  assert.ok(Math.abs(pitchOf() + 3) < 0.2, `ball cam low ball pitch ${pitchOf()}`)
  console.log("game ball cam holds Angle on low balls OK")

  // A high ball: the pitch eases in over 22°–44° and then takes 80% of the ball's pitch; the focus rises a little;
  // the camera dips and the floor clamp holds it 10 uu above the ground.
  const c3 = new GameChase()
  const high = new Vector3(10, 10.17, 0)
  for (let i = 1; i <= 150; i++) frame(c3, i / 60, car, q, v, high, true)
  // Iterate the game's own sums for the expected pitch.
  let pitch = rad(deg(Math.atan2(high.y - 1.17, 10)))
  let raisedFocus = 0
  for (let k = 0; k < 20; k++) {
    raisedFocus = (Math.abs(pitch) * (32768 / Math.PI)) * 0.005 * 0.01
    pitch = Math.atan2(high.y - 1.17 - raisedFocus, 10)
  }
  const units = pitch * (32768 / Math.PI)
  const strength = Math.min(1, Math.max(0, (Math.abs(units) - 4000) / 4000))
  const expectedPitch = deg(rad(-3) + (pitch - rad(-3)) * 0.8 * strength)
  assert.ok(Math.abs(pitchOf() - expectedPitch) < 0.3, `high ball pitch ${pitchOf()} vs ${expectedPitch}`)
  const c4 = new GameChase()
  const overhead = new Vector3(0.001, 10.17, 0)
  for (let i = 1; i <= 150; i++) frame(c4, i / 60, car, q, v, overhead, true)
  assert.ok(pitchOf() > 65, `overhead pitch ${pitchOf()}`)
  assert.ok(Math.abs(camera.position.y - 0.1) < 1e-6, `floor clamp ${camera.position.y}`)
  console.log(`game ball cam pitch scale (45° ball -> ${expectedPitch.toFixed(1)}°, overhead -> clamped) OK`)

  // Ball cam yaw is smoothed at 8.59 rad/s.
  const c5 = new GameChase()
  const ahead = new Vector3(50, 1.0, 0)
  for (let i = 1; i <= 120; i++) frame(c5, i / 60, car, q, v, ahead, true)
  frame(c5, 121 / 60, car, q, v, new Vector3(0, 1.0, 50), true)
  const alpha = 1 - Math.exp(-8.59 / 60)
  assert.ok(Math.abs(yawOf() - deg(alpha * Math.PI / 2)) < 0.3, `ball cam yaw after one frame ${yawOf()}`)
  for (let i = 122; i <= 200; i++) frame(c5, i / 60, car, q, v, new Vector3(0, 1.0, 50), true)
  assert.ok(Math.abs(yawOf() - 90) < 0.2, `ball cam yaw settled ${yawOf()}`)
  console.log("game ball cam turns toward the ball at RotationRate OK")

  // FOV widens with speed (+5° up to max speed, +10° supersonic).
  const c6 = new GameChase()
  const fast = new Vector3(20, 0, 0)
  let fov = 0
  for (let i = 1; i <= 150; i++) fov = frame(c6, i / 60, car, q, fast, ahead, false, { onGround: true })
  assert.ok(Math.abs(fov - (110 + 5 * (20 / 23))) < 0.05, `speed fov ${fov}`)
  const c7 = new GameChase()
  for (let i = 1; i <= 150; i++) fov = frame(c7, i / 60, car, q, new Vector3(23, 0, 0), ahead, false, { supersonic: true })
  assert.ok(Math.abs(fov - 120) < 0.05, `supersonic fov ${fov}`)
  console.log("game FOV widens with speed and supersonic OK")

  // Ball cam toggle: the old view fades out over lerp(0.5, 0, Transition - 1) s as (remaining/time)².
  const run = (transition: number, frames: number) => {
    const c = new GameChase()
    const overheadBall = new Vector3(0.001, 10.17, 0)
    const s: CameraSettings = { ...SETTINGS, transition }
    let t = 0
    for (let i = 1; i <= 150; i++) {
      t = i / 60
      c.place(camera, { settings: s, ballCam: true, car, rotation: q, velocity: v, ball: overheadBall, onGround: true, groundNormal: up, supersonic: false, shot: 0, time: t, seek: 0 }, 1 / 60)
    }
    const before = pitchOf()
    for (let i = 1; i <= frames; i++) {
      t = 150 / 60 + i / 60
      c.place(camera, { settings: s, ballCam: false, car, rotation: q, velocity: v, ball: overheadBall, onGround: true, groundNormal: up, supersonic: false, shot: 0, time: t, seek: 0 }, 1 / 60)
    }
    return { before, after: pitchOf() }
  }
  const half = run(1.0, 15) // 0.25 s into a 0.5 s blend: 25% of the offset left
  const expectHalf = -3 + (half.before + 3) * 0.25
  assert.ok(Math.abs(half.after - expectHalf) < 2, `blend half ${half.after} vs ${expectHalf}`)
  const done = run(1.0, 40)
  assert.ok(Math.abs(done.after + 3) < 0.5, `blend done ${done.after}`)
  const quick = run(2.0, 1)
  assert.ok(Math.abs(quick.after + 3) < 0.5, `transition 2 snaps ${quick.after}`)
  const slow = run(1.0, 22) // 0.367 s in: still a little of the offset ((0.5-0.367)/0.5)² = 7%
  const slowExpected = -3 + (slow.before + 3) * 0.07
  assert.ok(Math.abs(slow.after - slowExpected) < 2, `blend late ${slow.after} vs ${slowExpected}`)
  console.log(`game ball cam transition (1.0: half ${half.after.toFixed(1)}°, done ${done.after.toFixed(1)}°; 2.0 snaps) OK`)

  // In the air the car cam ignores the car's spins and drags behind its travel.
  const c8 = new GameChase()
  const flying = new Vector3(0, 8, 0), velLet = new Vector3(0, 0, 15), spin = new Quaternion()
  let t = 0
  for (let i = 1; i <= 90; i++) {
    t = i / 60
    flying.addScaledVector(velLet, 1 / 60)
    spin.setFromAxisAngle(new Vector3(0.3, 0.7, 0.2).normalize(), i * 0.4)
    frame(c8, t, flying, spin, velLet, ahead, false, { onGround: false, groundNormal: up })
  }
  const f = forwardOf()
  assert.ok(f.z > 0.9 && Math.abs(f.x) < 0.3, `air cam follows travel ${f.toArray()}`)
  const pitchAir = pitchOf()
  assert.ok(Number.isFinite(pitchAir) && camera.position.y > 0)
  console.log("game car cam in the air drags behind travel and ignores car spins OK")

  // Demolished: backs off 400 uu from above the wreck at FOV 120, keeping the view direction, fading in over 0.25 s.
  const c9 = new GameChase()
  for (let i = 1; i <= 120; i++) frame(c9, i / 60, car, q, v, ball, true)
  let t9 = 120 / 60
  let dfov = 0
  for (let i = 1; i <= 30; i++) {
    t9 += 1 / 60
    dfov = frame(c9, t9, car, q, v, ball, true, { demolished: true })
  }
  const wreckFocus = new Vector3(0, 1.17, 0)
  const expectedWreck = wreckFocus.clone().addScaledVector(new Vector3(0, 0, -1).applyQuaternion(camera.quaternion), -4.0)
  assert.ok(camera.position.distanceTo(expectedWreck) < 0.05, `demolished cam ${camera.position.toArray()} vs ${expectedWreck.toArray()}`)
  assert.ok(Math.abs(dfov - 120) < 0.1, `demolished fov ${dfov}`)
  console.log("game demolished camera pulls back to 400 uu at FOV 120 OK")
}

// Ground contact: resting 17 uu off a surface with the car's up along its normal.
{
  const q = new Quaternion(), normal = new Vector3()
  assert.ok(groundContact(new Vector3(0, 0.17, 0), q, 0, normal))
  assert.ok(normal.distanceTo(new Vector3(0, 1, 0)) < 1e-6)
  assert.ok(!groundContact(new Vector3(0, 0.17, 0), q, 2, normal)) // jumping
  assert.ok(!groundContact(new Vector3(0, 2, 0), q, 0, normal))
  // Side wall above the floor ramp.
  const wallQuat = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2)
  assert.ok(groundContact(new Vector3(40.96 - 0.17, 3, 0), wallQuat, 0, normal))
  assert.ok(normal.distanceTo(new Vector3(-1, 0, 0)) < 1e-3, `wall normal ${normal.toArray()}`)
  // Side floor ramp: 133 uu in from the wall and 55 uu up (resting on the 256 uu cove).
  const rampNormal = new Vector3(-123, 201, 0).normalize()
  const rampQuat = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), rampNormal)
  assert.ok(groundContact(new Vector3((4096 - 133) / 100, 0.55, 0), rampQuat, 0, normal))
  assert.ok(normal.distanceTo(rampNormal) < 0.02, `ramp normal ${normal.toArray()} vs ${rampNormal.toArray()}`)
  // Hovering 0.3 m off the ramp: no contact.
  assert.ok(!groundContact(new Vector3((4096 - 133) / 100, 0.55, 0).addScaledVector(rampNormal, 0.3), rampQuat, 0, normal))
  // Ceiling.
  const ceilQuat = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI)
  assert.ok(groundContact(new Vector3(0, (2044 - 17) / 100, 0), ceilQuat, 0, normal))
  assert.ok(normal.distanceTo(new Vector3(0, -1, 0)) < 1e-3)
  // Wrong way up at the wall: not grounded.
  assert.ok(!groundContact(new Vector3(40.96 - 0.17, 3, 0), q, 0, normal))
  console.log("ground contact (floor, walls, ramps, ceiling, flags) OK")
}
