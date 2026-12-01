/**
 * Every plan in src/rotation/flights.ts played on the page's RocketSim, the
 * ball still where its situation puts it: the game's touch should come on the
 * plan's tick.
 *
 *   node_modules/.bin/jiti tools/rotation/check-flights.ts
 */
import { copyFlight, fly } from "../../src/rotation/air"
import { SITUATIONS, START, hit, throttleOf } from "../../src/rotation/flight"
import { FLIGHTS } from "../../src/rotation/flights"
import { Rs } from "../techniques/rs"
const rs = await Rs.create()
const wasm = (rs as unknown as { wasm: any }).wasm
const input = (rs as unknown as { input: number }).input
for (const situation of SITUATIONS)
  for (const way of ["plain", "free", "directional"] as const) {
    const flown = FLIGHTS[situation.id][way]
    const turns = flown.plan.flatMap(([pitch, yaw, roll, ticks]) => Array(ticks).fill({ pitch, yaw, roll }))
    const s = copyFlight(START)
    // High over the middle, so no wall or floor is near.
    const lift = [0, 0, 600]
    wasm._rs_renew_car(0)
    rs.ball(situation.ball[0] + lift[0], situation.ball[1] + lift[1], situation.ball[2] + lift[2])
    wasm.HEAPF32.set([...s.pos.map((x, i) => x + lift[i]), ...s.forward, ...s.right, ...s.up, ...s.vel, 0, 0, 0, 100, 1, 1, 0, 5, 0], input / 4)
    wasm._rs_set_car(0, input)
    let model = -1
    let game = -1
    for (let tick = 0; tick < 300 && (model < 0 || game < 0); tick++) {
      if (model < 0 && hit(s, situation.ball)) model = tick
      const t = turns[tick] ?? { pitch: 0, yaw: 0, roll: 0 }
      wasm._rs_controls(0, throttleOf(t), 0, t.pitch, t.yaw, t.roll, 0, 1, 0)
      wasm._rs_step(1)
      fly(s, t, true, throttleOf(t))
      if (game < 0 && rs.touched() >= 0) game = tick
    }
    console.log(situation.id.padEnd(11), way.padEnd(12), `recipe ${flown.touch}  model ${model}  game ${game}`)
  }
