/**
 * `pnpm shots`: the page's shots ("Chute forte", `src/shots/`), played on the
 * page's RocketSim and written to `src/shots/demos.ts`: a car at a ball resting
 * on the floor, hit four ways in each of three scenes. Each keeps its ticks from `BEFORE`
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
const SLOW = { speed: 1400, boost: false }

/**
 * The page's three scenes. "onde": where on the car, at 2300. "flip": which flip, at 1400 without boost (the best
 * of each from `flips.ts`). "lado": the ball sent 45° right of the car's way (the best of each from `angle.ts`), and
 * the same shot as "onde"'s best with the run turned 45° beforehand (`turn`).
 */
const SCENES: { id: string; demos: { id: string; shot: Partial<Shot>; turn?: number }[] }[] = [
  {
    id: "onde",
    demos: [
      { id: "ponto", shot: HOP },
      { id: "reto", shot: {} },
      { id: "flip", shot: { ...HOP, flipTick: 66 } },
      { id: "retrovisor", shot: { steerTick: 40, steer: -1, slide: true, dy: -80 } },
    ],
  },
  {
    id: "flip",
    demos: [
      { id: "frontal", shot: { ...SLOW, dy: -2, jumpTick: 54, jumpHold: 3, flipTick: 130 } },
      { id: "diagonal", shot: { ...SLOW, dy: 66, jumpTick: 63, jumpHold: 1, flipTick: 124, flipSide: 1 } },
      { id: "lateral", shot: { ...SLOW, dy: 102, jumpTick: 116, jumpHold: 19, flipTick: 138, flipFwd: 0, flipSide: 1 } },
      { id: "semflip", shot: { ...SLOW, dy: -2, jumpTick: 52, jumpHold: 5 } },
    ],
  },
  {
    id: "lado",
    demos: [
      { id: "abriu", shot: HOP, turn: 45 },
      { id: "flipLado", shot: { dy: 116, jumpTick: 59, jumpHold: 15, flipTick: 86, flipFwd: 0, flipSide: 0.5 } },
      { id: "vira", shot: { dy: 132, jumpTick: 84, jumpHold: 17, steerTick: 67, steer: 0.75 } },
      { id: "linha", shot: { dy: 110 } },
    ],
  },
]

const round = (v: number[], digits: number) => v.map((x) => Number(x.toFixed(digits)))

/** Turns game coordinates `deg` to the right (towards +y) round the vertical through `about`. */
const turner = (deg: number, about: number[]) => {
  const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)]
  const dir = (v: number[]) => [c * v[0] - s * v[1], s * v[0] + c * v[1], v[2]]
  const pos = (v: number[]) => {
    const d = dir([v[0] - about[0], v[1] - about[1], v[2]])
    return [d[0] + about[0], d[1] + about[1], d[2]]
  }
  return { dir, pos }
}

await setup()
const make = ({ id, shot, turn = 0 }: { id: string; shot: Partial<Shot>; turn?: number }) => {
  const frames: Frame[] = []
  const result = shoot({ ...BASE, ...shot }, frames)
  if (!result.touched) throw new Error(`${id} never touches`)
  const from = result.tick - BEFORE
  if (from < 0) throw new Error(`${id} touches too soon`)
  const kept = frames.slice(from, result.tick + AFTER + 1)
  if (kept.length !== BEFORE + AFTER + 1) throw new Error(`${id} ends too soon`)
  const { dir, pos } = turner(turn, result.ball)
  return {
    id,
    kmh: Math.round(result.kmh),
    // Its way out, degrees right of +x and up.
    right: Math.round(result.right + turn),
    up: Math.round(result.up),
    region: result.region,
    contact: round(pos(result.contact), 1),
    com: round(pos(result.com), 1),
    ball: round(pos(result.ball), 1),
    // Per tick: the car's centre of mass, forward and up (the game's axes), the ball's centre, and what was pressed.
    car: kept.map((f) => [...round(pos(f.car.pos), 1), ...round(dir(f.car.forward), 4), ...round(dir(f.car.up), 4)]),
    balls: kept.map((f) => round(pos(f.ball), 1)),
    keys: kept.map((f) => {
      const c = f.controls
      const keys: string[] = []
      if (c.boost) keys.push("boost")
      if (c.throttle > 0 || c.pitch < 0) keys.push("forward")
      // In the air the same keys yaw (and so set a flip's side).
      if (c.steer < 0 || c.yaw < 0) keys.push("left")
      if (c.steer > 0 || c.yaw > 0) keys.push("right")
      if (c.jump) keys.push("jump")
      if (c.handbrake) keys.push("powerslide")
      return keys
    }),
  }
}
const out = SCENES.map((scene) => ({ id: scene.id, demos: scene.demos.map(make) }))
for (const scene of out) for (const d of scene.demos) console.log(scene.id, d.id, d.kmh, "km/h", d.region, `${d.right}° right`, `${d.up}° up`)
writeFileSync(
  new URL("../../src/shots/demos.ts", import.meta.url),
  `// Written by \`pnpm shots\` (tools/shots/demos.ts) from the page's RocketSim; don't edit.\nimport type { Key } from "../techniques/keys"\n\nexport const BEFORE = ${BEFORE}\n\nexport interface Demo {\n  id: string\n  kmh: number\n  right: number\n  up: number\n  region: string\n  contact: number[]\n  com: number[]\n  ball: number[]\n  car: number[][]\n  balls: number[][]\n  keys: Key[][]\n}\n\nexport const SCENES: { id: string; demos: Demo[] }[] = ${JSON.stringify(out)}\n`,
)
