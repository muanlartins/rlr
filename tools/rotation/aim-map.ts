/**
 * How long it takes to swing the nose 90° (or `DELTA`) and hold it there, by
 * which way it has to go in the car's own frame: 0° is the roof's way (pitch),
 * 90° the right's (yaw), 180° the floor's. Without air roll, free and
 * directional, on `src/rotation/air.ts`, from level and still.
 *
 *   node_modules/.bin/jiti tools/rotation/aim-map.ts <psi> <way> [delta]   → out/aim-<delta>-<psi>-<way>.json
 *   node_modules/.bin/jiti tools/rotation/aim-map.ts build                  → src/rotation/aims.ts (the 90° ones)
 *
 * `pnpm aims` runs every 90° search at once (a few minutes), then the build.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { level, type Turn } from "../../src/rotation/air"
import { combos, type Way } from "../../src/rotation/flight"
import { quickest } from "./aim"

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))
/** The directions searched, in degrees: every 15°, and 36°, where W+D pushes the nose. */
export const PSIS = [0, 15, 30, 36, 45, 60, 75, 90, 105, 120, 135, 150, 165, 180]
const WAYS: Way[] = ["plain", "free", "directional"]

if (process.argv[2] === "build") {
  const rows = PSIS.map((psi) => {
    const arrive = (way: string) => JSON.parse(readFileSync(here(`out/aim-90-${psi}-${way}.json`), "utf8")).arrive as number
    const ticks = WAYS.map((way) => `${way}: ${arrive(way)}`)
    return `  [${psi}, { ${ticks.join(", ")}, held: ${Math.min(arrive("held-left"), arrive("held-right"))} }],`
  })
  writeFileSync(
    here("../../src/rotation/aims.ts"),
    `/**
 * Written by \`pnpm aims\` (tools/rotation/aim-map.ts): the ticks it takes,
 * from level and still, to swing the nose 90° one way and hold it there
 * (within 6°, until still), by which way in the car's own frame (degrees: 0
 * towards the roof, 90 to the right, 180 towards the floor; to the left is the
 * mirror), without air roll, with free air roll and with directional; \`held\`
 * with directional air roll held the whole time (the quicker of left and right).
 */
import type { Way } from "./flight"

export const AIMS: [number, Record<Way | "held", number>][] = [
${rows.join("\n")}
]
`,
  )
  console.log("wrote src/rotation/aims.ts")
  // The plans themselves, for watching the movement: without air roll and with directional.
  const moves = PSIS.map((psi) => {
    const plan = (way: string) => {
      const found = JSON.parse(readFileSync(here(`out/aim-90-${psi}-${way}.json`), "utf8")) as { plan: { turn: Turn; ticks: number }[]; arrive: number }
      const holds = found.plan.map(({ turn, ticks }) => `[${turn.pitch}, ${turn.yaw}, ${turn.roll}, ${ticks}]`).join(", ")
      return `{ arrive: ${found.arrive}, plan: [${holds}] }`
    }
    return `  [${psi}, { plain: ${plan("plain")}, directional: ${plan("directional")} }],`
  })
  writeFileSync(
    here("../../src/rotation/moves.ts"),
    `/**
 * Written by \`pnpm aims\` (tools/rotation/aim-map.ts): the quickest keys found,
 * from level and still, to swing the nose 90° one way and hold it there, by
 * which way in the car's own frame (degrees: 0 towards the roof, 90 to the
 * right, 180 towards the floor; to the left is the mirror, yaw and roll the
 * other way). A plan is holds of [pitch, yaw, roll, ticks], then every key let
 * go; \`arrive\` is the tick from which the nose stays within 6°.
 */
export interface Move {
  arrive: number
  plan: [number, number, number, number][]
}

export const MOVES: [number, { plain: Move; directional: Move }][] = [
${moves.join("\n")}
]
`,
  )
  console.log("wrote src/rotation/moves.ts")
  process.exit(0)
}

const [psiArg, way, deltaArg = "90"] = process.argv.slice(2)
const RAD = Math.PI / 180
const psi = Number(psiArg) * RAD
const delta = Number(deltaArg) * RAD
const from = level()
const side = from.up.map((u, i) => Math.cos(psi) * u + Math.sin(psi) * from.right[i])
const forward = from.forward.map((f, i) => Math.cos(delta) * f + Math.sin(delta) * side[i])
const started = performance.now()
/** "held-left"/"held-right": directional air roll held the whole time, with any pitch and yaw. */
const held = way.startsWith("held-") ? (way === "held-right" ? 1 : -1) : 0
const turns = held ? combos("directional").filter((t) => t.roll === held) : combos(way as Way)
const found = quickest(from, { forward, tolerance: 6 }, turns)
mkdirSync(here("out"), { recursive: true })
writeFileSync(here(`out/aim-${deltaArg}-${psiArg}-${way}.json`), JSON.stringify(found))
const keys = found.plan.map((x) => `[${x.turn.pitch},${x.turn.yaw},${x.turn.roll}]×${x.ticks}`).join(" ")
console.log(`${deltaArg}° at ${psiArg}° ${way}: ${Math.round((found.arrive * 1000) / 120)} ms  ${keys}  (${Math.round((performance.now() - started) / 1000)} s)`)
