/**
 * Checks `src/techniques/from-game.ts` on made-up data: the recipe played on the physics, sampled like a replay
 * (uneven ~30 frames a second, a goal replay's gap), and its keys written like the recorder's file with the
 * clocks apart. The fit must find the clocks' offset and the kickoff's start back.
 * `node_modules/.bin/jiti tools/teclas/check.ts`
 */
import { Rs, SETTLE } from "../techniques/rs"
import { controlsAt, type Hold } from "../../src/techniques/keys"
import { RECIPES, SPOTS } from "../../src/techniques/recipes"
import { DEFAULTS } from "../../src/physics/bindings"
import { Held, kickoffsOf, matchKeys, parseKeylog, type Simulate } from "../../src/techniques/from-game"
import { JUMPING, DODGING, type Replay, type Car } from "../../src/replay/model"
import { changesOf } from "../../src/techniques/catalog"

void SETTLE
const rs = await Rs.create()
const simulate: Simulate = (holds, ticks, spot) => {
  rs.kickoff(spot.x, spot.y, spot.yaw, 100 / 3)
  const out = new Float64Array(ticks * 2)
  for (let k = 0; k < ticks; k++) {
    rs.controls(controlsAt(holds, k))
    rs.step()
    const c = rs.car()
    out[k * 2] = c.pos[0]
    out[k * 2 + 1] = c.pos[1]
  }
  return out
}

const recipe = RECIPES.find((r) => r.id === "speedflip" && r.spot === "centre")!
const holds: Hold[] = recipe.holds.filter((h) => !h.free).map((h) => ({ ...h, to: Math.min(h.to, 400) }))
const spot = SPOTS.centre
const TICKS = 300
const xy = simulate(holds, TICKS, spot)

// The replay: a first stretch with a few jumps, a goal replay's gap, then the kickoff.
const LAG_A = 123456.7 // ms, the first stretch
const LAG_B = LAG_A - 2100 // the replay lost 2.1 s across the goal replay
const GO = 70.0137 // the real start, between two frames
const times: number[] = []
let t = 10
while (t < 40) { times.push(t); t += 0.033 + Math.random() * 0.026 }
t = 63
while (t < GO + TICKS / 120) { times.push(t); t += 0.033 + Math.random() * 0.026 }
const n = times.length
const car: Car = {
  id: "me", name: "Eu", team: 0, body: "octane",
  pos: new Float32Array(n * 3), quat: new Float32Array(n * 4), vel: new Float32Array(n * 3), spin: new Float32Array(n * 3),
  present: new Uint8Array(n).fill(1), boost: new Float32Array(n), flags: new Uint8Array(n), steer: new Float32Array(n),
}
const ball = { pos: new Float32Array(n * 3), quat: new Float32Array(n * 4), vel: new Float32Array(n * 3), spin: new Float32Array(n * 3), present: new Uint8Array(n).fill(1) }
// Jumps in the first stretch, at these replay times (each shows a frame or so after its press).
const early = [12.3, 17.9, 22.05, 30.4, 35.77]
const lines: string[] = ["# rlr-teclas 1", "# inicio 2026-11-28T21:00:00.000Z", "ms\tevento\ttecla"]
const ev: [number, string, string][] = []
for (const j of early) { ev.push([j * 1000 - LAG_A - 15, "down", "Mouse2"]); ev.push([j * 1000 - LAG_A + 80, "up", "Mouse2"]) }
// The kickoff's keys, held from before the go (as one does during the countdown).
const codes: Record<string, string> = { ...DEFAULTS.keys }
for (const c of changesOf(holds)) {
  const tick = c.tick === 0 && c.down ? -60 : c.tick
  ev.push([(GO + tick / 120) * 1000 - LAG_B + (Math.random() - 0.5) * 2, c.down ? "down" : "up", codes[c.key]])
}
ev.sort((a, b) => a[0] - b[0])
for (const [ms, what, code] of ev) lines.push(`${ms.toFixed(3)}\t${what}\t${code}`)
const jumpTicks = changesOf(holds).filter((c) => c.key === "jump" && c.down).map((c) => c.tick)
for (let i = 0; i < n; i++) {
  const time = times[i]
  if (time < 50) {
    car.pos.set([0, 0.17, -20], i * 3)
    if (early.some((j) => time >= j && time < j + 0.3)) car.flags[i] = JUMPING
    continue
  }
  const k = (time - GO) * 120 - 1
  let x = spot.x, y = spot.y
  if (k >= 0) {
    const a = Math.min(Math.floor(k), TICKS - 2), f = k - a
    x = xy[a * 2] + (xy[a * 2 + 2] - xy[a * 2]) * f
    y = xy[a * 2 + 1] + (xy[a * 2 + 3] - xy[a * 2 + 1]) * f
  }
  car.pos.set([x / 100, 0.17, y / 100], i * 3)
  const tick = (time - GO) * 120
  if (tick >= jumpTicks[0] + 1 && tick < jumpTicks[0] + 25) car.flags[i] |= JUMPING
  if (jumpTicks[1] !== undefined && tick >= jumpTicks[1] + 1 && tick < jumpTicks[1] + 70) car.flags[i] |= DODGING
}
const goFrame = times.findIndex((time) => time >= GO)
const replay = {
  name: "check", map: "", date: "", times: Float32Array.from(times), clock: new Float32Array(n), ball, cars: [car], goals: [],
  kickoffs: [{ countdown: GO - 3, go: times[goFrame] }], demos: [], pads: [],
} as unknown as Replay

const log = parseKeylog(lines.join("\n"), "check.tsv")
const held = new Held(log, DEFAULTS)
const match = matchKeys(replay, held)!
console.log("runs", match.runs.map((r) => ({ from: r.from.toFixed(1), lag: r.lag.toFixed(1), matched: `${r.matched}/${r.jumps}` })))
const began = Date.now()
const found = await kickoffsOf(replay, held, match, simulate)
console.log("took", Date.now() - began, "ms")
for (const k of found) {
  const lagFound = (k as unknown as { lag?: number }).lag
  console.log({ kind: k.kind, startOff_ms: ((k.start - GO) * 1000).toFixed(2), fit_uu: k.fit.toFixed(2), worst: k.worst.toFixed(1), frames: k.frames, arrival: k.arrival?.toFixed(2), recipe: recipe.time.toFixed(2), lagFound })
  const mine = k.holds.filter((h) => h.from < 200).map((h) => `${h.key} ${h.from}-${h.to}`).join(", ")
  const want = holds.filter((h) => h.from < 200).map((h) => `${h.key} ${h.from}-${Math.min(h.to, 480)}`).join(", ")
  console.log("mine", mine)
  console.log("want", want)
}
