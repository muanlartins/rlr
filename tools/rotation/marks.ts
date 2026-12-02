/**
 * The quickest keys to put the nose on a mark and stop there, from level and
 * still: the mark `delta` degrees off the nose, `psi` degrees around it (seen
 * from behind, clockwise from the roof: 0 the roof's way, 90 the right's, 180
 * the floor's; the left is the mirror). It has arrived from the tick the nose
 * comes within 6° and stays, and it must come to rest within 1.5°: on the
 * mark's centre, not its edge (the 6° alone let every plan stop short at the
 * edge). On `src/rotation/air.ts`, the search in `aim.ts`.
 *
 *   node_modules/.bin/jiti tools/rotation/marks.ts <delta> <psi> <way>   → out/mark-<delta>-<psi>-<way>.json
 *   node_modules/.bin/jiti tools/rotation/marks.ts build                 → src/rotation/marks.ts
 *
 * `pnpm marks` runs every search at once (about an hour on 12 cores; run it
 * detached), then the build.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { level, type Turn } from "../../src/rotation/air"
import { combos, type Way } from "../../src/rotation/flight"
import { quickest } from "./aim"

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))
/** The directions around the nose: every 15°, and 36° and 144°, where two keys push (W+D's corner). */
export const PSIS = [0, 15, 30, 36, 45, 60, 75, 90, 105, 120, 135, 144, 150, 165, 180]
/** How far off the nose; 180 is straight behind, the same whichever way around. */
export const DELTAS = [30, 60, 90, 120, 150, 180]
/** Every mark searched: directional air roll everywhere, and without air roll too at 90° (the "Movimento" view). */
export const JOBS: [number, number, Way][] = DELTAS.flatMap((delta) =>
  (delta === 180 ? [0] : PSIS).flatMap((psi) => [[delta, psi, "directional"], ...(delta === 90 ? [[delta, psi, "plain"]] : [])] as [number, number, Way][]),
)
const TOLERANCE = 6
const REST = 1.5
const RAD = Math.PI / 180
const file = (delta: number, psi: number, way: string) => here(`out/mark-${delta}-${psi}-${way}.json`)

if (process.argv[2] === "build") {
  const plan = (delta: number, psi: number, way: string) => {
    const found = JSON.parse(readFileSync(file(delta, psi, way), "utf8")) as { plan: { turn: Turn; ticks: number }[]; arrive: number }
    const holds = found.plan.map(({ turn, ticks }) => `[${turn.pitch}, ${turn.yaw}, ${turn.roll}, ${ticks}]`).join(", ")
    return `{ arrive: ${found.arrive}, plan: [${holds}] }`
  }
  const missing = JOBS.filter(([delta, psi, way]) => !existsSync(file(delta, psi, way)))
  if (missing.length) throw new Error(`missing: ${missing.map((job) => job.join(" ")).join(", ")}`)
  const rows = DELTAS.flatMap((delta) =>
    (delta === 180 ? [0] : PSIS).map(
      (psi) => `  { delta: ${delta}, psi: ${psi}, directional: ${plan(delta, psi, "directional")}${delta === 90 ? `, plain: ${plan(delta, psi, "plain")}` : ""} },`,
    ),
  )
  writeFileSync(
    here("../../src/rotation/marks.ts"),
    `/**
 * Written by \`pnpm marks\` (tools/rotation/marks.ts): the quickest keys found,
 * from level and still, to put the nose on a mark \`delta\` degrees off it,
 * \`psi\` degrees around it (seen from behind, clockwise from the roof; the left
 * is the mirror, yaw and roll the other way), and stop there. A plan is holds
 * of [pitch, yaw, roll, ticks], then every key let go; \`arrive\` is the tick
 * from which the nose stays within ${TOLERANCE}°, and it comes to rest within ${REST}°.
 * With directional air roll everywhere; without air roll too at 90°.
 */
export interface Plan {
  arrive: number
  plan: [number, number, number, number][]
}

export interface Mark {
  delta: number
  psi: number
  directional: Plan
  plain?: Plan
}

export const TOLERANCE = ${TOLERANCE}

export const MARKS: Mark[] = [
${rows.join("\n")}
]
`,
  )
  console.log("wrote src/rotation/marks.ts")
  process.exit(0)
}

if (process.argv[2] === "jobs") {
  // Furthest first, so the long ones don't start last.
  for (const [delta, psi, way] of [...JOBS].sort((a, b) => b[0] - a[0])) if (!existsSync(file(delta, psi, way))) console.log(delta, psi, way)
  process.exit(0)
}

const [delta, psi] = process.argv.slice(2, 4).map(Number)
const way = process.argv[4] as Way
const from = level()
const side = from.up.map((u, i) => Math.cos(psi * RAD) * u + Math.sin(psi * RAD) * from.right[i])
const forward = from.forward.map((f, i) => Math.cos(delta * RAD) * f + Math.sin(delta * RAD) * side[i])
const started = performance.now()
const found = quickest(from, { forward, tolerance: TOLERANCE, rest: REST }, combos(way))
mkdirSync(here("out"), { recursive: true })
writeFileSync(file(delta, psi, way), JSON.stringify(found))
const keys = found.plan.map((x) => `[${x.turn.pitch},${x.turn.yaw},${x.turn.roll}]×${x.ticks}`).join(" ")
console.log(`${delta}° at ${psi}° ${way}: ${Math.round((found.arrive * 1000) / 120)} ms  ${keys}  (${Math.round((performance.now() - started) / 1000)} s)`)
