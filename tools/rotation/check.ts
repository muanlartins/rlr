/**
 * `src/rotation/air.ts` against the page's RocketSim, tick by tick: a car high
 * over the middle, its keys changing every few ticks at random, for two
 * seconds at a time. Prints the worst gap in the car's axes (degrees) and spin.
 *
 *   node_modules/.bin/jiti tools/rotation/check.ts
 */
import { copy, level, step, type Spin } from "../../src/rotation/air"
import { Rs } from "../techniques/rs"

const rs = await Rs.create()
const wasm = (rs as unknown as { wasm: any; input: number }).wasm
const input = (rs as unknown as { input: number }).input

const angle = (a: number[], b: number[]) => (Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * 180) / Math.PI
let worst = 0
let worstSpin = 0
let seed = 7
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
for (let run = 0; run < 20; run++) {
  const s: Spin = level()
  wasm._rs_renew_car(0)
  // High over the middle, falling from still: two seconds before it nears the floor.
  wasm.HEAPF32.set([0, 0, 1900, ...s.forward, ...s.right, ...s.up, 0, 0, 0, 0, 0, 0, 100, 1, 1, 0, 5, 0], input / 4)
  wasm._rs_set_car(0, input)
  let turn = { pitch: 0, yaw: 0, roll: 0 }
  for (let tick = 0; tick < 230; tick++) {
    if (tick % 7 === 0) {
      const pick = () => Math.floor(random() * 3) - 1
      turn = { pitch: pick(), yaw: pick(), roll: pick() }
    }
    wasm._rs_controls(0, 0, 0, turn.pitch, turn.yaw, turn.roll, 0, 0, 0)
    wasm._rs_step(1)
    step(s, turn)
    const car = rs.car()
    worst = Math.max(worst, angle(car.forward, s.forward), angle(car.up, s.up))
    worstSpin = Math.max(worstSpin, Math.hypot(car.spin[0] - s.spin[0], car.spin[1] - s.spin[1], car.spin[2] - s.spin[2]))
    if (car.pos[2] < 300) throw new Error("too low")
  }
}
void copy
console.log(`worst axis gap ${worst.toFixed(4)}°, worst spin gap ${worstSpin.toFixed(5)} rad/s over 20 runs of 230 ticks`)
