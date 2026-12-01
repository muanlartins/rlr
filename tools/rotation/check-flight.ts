/**
 * `fly` (src/rotation/air.ts) against the page's RocketSim: a car high over
 * the middle, flying and boosting, its keys changing every few ticks at random.
 * Prints the worst gap in position (uu), speed (uu/s) and axes (degrees).
 *
 *   node_modules/.bin/jiti tools/rotation/check-flight.ts
 */
import { fly, type Flight } from "../../src/rotation/air"
import { Rs } from "../techniques/rs"

const rs = await Rs.create()
const wasm = (rs as unknown as { wasm: any }).wasm
const input = (rs as unknown as { input: number }).input

const angle = (a: number[], b: number[]) => (Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * 180) / Math.PI
let worstPos = 0
let worstVel = 0
let worstAxis = 0
let seed = 11
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
for (let run = 0; run < 20; run++) {
  const c = Math.cos(0.5)
  const sn = Math.sin(0.5)
  // Nose 0.5 rad up, flying 1000 uu/s along it, from low over the middle.
  const s: Flight = { forward: [c, 0, sn], right: [0, 1, 0], up: [-sn, 0, c], spin: [0, 0, 0], pos: [-1500, 0, 400], vel: [1000 * c, 0, 1000 * sn], boosting: -1 }
  wasm._rs_renew_car(0)
  wasm.HEAPF32.set([...s.pos, ...s.forward, ...s.right, ...s.up, ...s.vel, 0, 0, 0, 100, 1, 1, 0, 5, 0], input / 4)
  wasm._rs_set_car(0, input)
  let turn = { pitch: 0, yaw: 0, roll: 0 }
  let boost = true
  for (let tick = 0; tick < 150; tick++) {
    if (tick % 9 === 0) {
      const pick = () => Math.floor(random() * 3) - 1
      turn = { pitch: pick(), yaw: pick(), roll: pick() }
      boost = process.env.FLAKY ? random() < 0.8 : true
    }
    const throttle = -turn.pitch
    wasm._rs_controls(0, throttle, 0, turn.pitch, turn.yaw, turn.roll, 0, +boost, 0)
    wasm._rs_step(1)
    fly(s, turn, boost, throttle)
    const car = rs.car()
    worstPos = Math.max(worstPos, Math.hypot(car.pos[0] - s.pos[0], car.pos[1] - s.pos[1], car.pos[2] - s.pos[2]))
    worstVel = Math.max(worstVel, Math.hypot(car.vel[0] - s.vel[0], car.vel[1] - s.vel[1], car.vel[2] - s.vel[2]))
    worstAxis = Math.max(worstAxis, angle(car.forward, s.forward), angle(car.up, s.up))
    if (car.onGround || car.boost <= 0) throw new Error(`run ${run} tick ${tick}: landed or out of boost`)
  }
}
console.log(`worst gaps: position ${worstPos.toFixed(3)} uu, speed ${worstVel.toFixed(3)} uu/s, axes ${worstAxis.toFixed(4)}° over 20 runs of 150 ticks`)
