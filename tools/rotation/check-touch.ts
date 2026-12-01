/**
 * `gap` (src/rotation/flight.ts) against the page's RocketSim: a car flies at
 * a still ball under random keys, boosting; the tick of the first touch should
 * be the same in both. The ball is put near the model's own path, off by up to
 * its reach, so many runs graze it.
 *
 *   node_modules/.bin/jiti tools/rotation/check-touch.ts
 */
import { copyFlight, fly, type Flight } from "../../src/rotation/air"
import { gap, throttleOf } from "../../src/rotation/flight"
import { Rs } from "../techniques/rs"

const rs = await Rs.create()
const wasm = (rs as unknown as { wasm: any }).wasm
const input = (rs as unknown as { input: number }).input

let seed = 5
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const c = Math.cos(0.5)
const sn = Math.sin(0.5)
const start: Flight = { forward: [c, 0, sn], right: [0, 1, 0], up: [-sn, 0, c], spin: [0, 0, 0], pos: [-1500, 0, 500], vel: [1000 * c, 0, 1000 * sn], boosting: -1 }
let same = 0
let near = 0
let differ = 0
let missed = 0
const gapsAtTouch: number[] = []
for (let run = 0; run < 300; run++) {
  const turns = [...Array(120)].map((_, tick) => tick).map(() => ({ pitch: 0, yaw: 0, roll: 0 }))
  for (let tick = 0; tick < 120; tick++) {
    if (tick % 15 === 0) {
      const pick = () => Math.floor(random() * 3) - 1
      const turn = { pitch: pick(), yaw: pick(), roll: pick() }
      for (let i = tick; i < Math.min(120, tick + 15); i++) turns[i] = turn
    }
  }
  // Where the model is at a random tick, and a ball off it by up to 200 uu.
  const at = 40 + Math.floor(random() * 70)
  const probe = copyFlight(start)
  for (let tick = 0; tick < at; tick++) fly(probe, turns[tick], true, throttleOf(turns[tick]))
  const ball = probe.pos.map((x) => x + (random() * 2 - 1) * 200)
  const s = copyFlight(start)
  wasm._rs_renew_car(0)
  rs.ball(ball[0], ball[1], ball[2])
  wasm.HEAPF32.set([...s.pos, ...s.forward, ...s.right, ...s.up, ...s.vel, 0, 0, 0, 100, 1, 1, 0, 5, 0], input / 4)
  wasm._rs_set_car(0, input)
  let model = -1
  let game = -1
  for (let tick = 0; tick < 120 && (model < 0 || game < 0); tick++) {
    if (model < 0 && gap(s, ball) <= -Number(process.env.DEEP ?? 0)) model = tick
    const t = turns[tick]
    wasm._rs_controls(0, throttleOf(t), 0, t.pitch, t.yaw, t.roll, 0, 1, 0)
    wasm._rs_step(1)
    fly(s, t, true, throttleOf(t))
    if (game < 0 && rs.touched() >= 0) (game = tick), gapsAtTouch.push(gap(s, ball))
  }
  if (model < 0 && game < 0) missed++
  else if (model === game) same++
  else if (model >= 0 && game >= 0 && Math.abs(model - game) === 1) near++
  else {
    differ++
    if (process.env.SHOW) console.log(`model ${model}, game ${game}`)
  }
}
gapsAtTouch.sort((a, b) => a - b)
console.log(`model's gap on the game's touch: ${gapsAtTouch[0].toFixed(2)} … ${gapsAtTouch[gapsAtTouch.length - 1].toFixed(2)} uu`)
console.log(`${same} touched on the same tick, ${near} a tick apart, ${differ} further apart or only in one, ${missed} missed in both`)
