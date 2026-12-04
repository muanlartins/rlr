/**
 * `pnpm shots`: the page's shots ("Chute forte", `src/shots/`), played on the
 * page's RocketSim and written to `src/shots/demos.ts`: a car at 2300 uu/s at a
 * ball resting on the floor, hit four ways. Each keeps its ticks from `BEFORE`
 * before its first touch to `AFTER` after, so the page lines the touches up.
 *
 *   node_modules/.bin/jiti tools/shots/demos.ts
 */
import { writeFileSync } from "node:fs"
import { BASE, type Frame, type Shot, setup, shoot } from "./shot"

const BEFORE = 66
const AFTER = 54

/** The hop: the jump pressed 48 ticks (0.4 s) before the touch, held 6; anywhere from 60 to 30 ticks before, held 3 to 6, gives 115–117 km/h. */
const HOP = { jumpTick: 38, jumpHold: 6 }

const DEMOS: { id: string; shot: Partial<Shot> }[] = [
  { id: "ponto", shot: HOP },
  { id: "reto", shot: {} },
  { id: "flip", shot: { ...HOP, flipTick: 66 } },
  { id: "retrovisor", shot: { steerTick: 40, steer: -1, slide: true, dy: -80 } },
]

const round = (v: number[], digits: number) => v.map((x) => Number(x.toFixed(digits)))

await setup()
const out = DEMOS.map(({ id, shot }) => {
  const frames: Frame[] = []
  const result = shoot({ ...BASE, ...shot }, frames)
  if (!result.touched) throw new Error(`${id} never touches`)
  const from = result.tick - BEFORE
  if (from < 0) throw new Error(`${id} touches too soon`)
  const kept = frames.slice(from, result.tick + AFTER + 1)
  if (kept.length !== BEFORE + AFTER + 1) throw new Error(`${id} ends too soon`)
  return {
    id,
    kmh: Math.round(result.kmh),
    // Its way out, degrees up.
    up: Math.round(result.up),
    region: result.region,
    contact: round(result.contact, 1),
    com: round(result.com, 1),
    ball: round(result.ball, 1),
    // Per tick: the car's centre of mass, forward and up (the game's axes), the ball's centre, and what was pressed.
    car: kept.map((f) => [...round(f.car.pos, 1), ...round(f.car.forward, 4), ...round(f.car.up, 4)]),
    balls: kept.map((f) => round(f.ball, 1)),
    keys: kept.map((f) => {
      const c = f.controls
      const keys: string[] = []
      if (c.boost) keys.push("boost")
      if (c.throttle > 0 || c.pitch < 0) keys.push("forward")
      if (c.steer < 0) keys.push("left")
      if (c.steer > 0) keys.push("right")
      if (c.jump) keys.push("jump")
      if (c.handbrake) keys.push("powerslide")
      return keys
    }),
  }
})
for (const d of out) console.log(d.id, d.kmh, "km/h", d.region, `${d.up}° up`)
writeFileSync(
  new URL("../../src/shots/demos.ts", import.meta.url),
  `// Written by \`pnpm shots\` (tools/shots/demos.ts) from the page's RocketSim; don't edit.\nimport type { Key } from "../techniques/keys"\n\nexport const BEFORE = ${BEFORE}\n\nexport interface Demo {\n  id: string\n  kmh: number\n  up: number\n  region: string\n  contact: number[]\n  com: number[]\n  ball: number[]\n  car: number[][]\n  balls: number[][]\n  keys: Key[][]\n}\n\nexport const DEMOS: Demo[] = ${JSON.stringify(out)}\n`,
)
