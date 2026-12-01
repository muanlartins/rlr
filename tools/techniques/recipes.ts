/**
 * `pnpm techniques`: finds each technique's keys and writes
 * `src/techniques/recipes.ts`. Two steps, so the slow one runs in parallel:
 *
 *   jiti tools/techniques/recipes.ts search <way> <spot> <seed>   one search, into tools/techniques/out/
 *   jiti tools/techniques/recipes.ts build                 the best of each, pruned, with timing windows
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import type { Hold } from "../../src/techniques/keys"
import { boostOnly, FOREVER, frontCancel, frontFlip, kickoff, KICKOFF_BOOST, speedflip, speedflipRight, SPOTS, type KickoffTemplate, type SpotName } from "./kickoff"
import { Rs } from "./rs"
import { named, playHolds, robust, search } from "./search"

const OUT = fileURLToPath(new URL("out/", import.meta.url))
const RECIPES = fileURLToPath(new URL("../../src/techniques/recipes.ts", import.meta.url))
const WAYS = { boost: boostOnly, "front-flip": frontFlip, "front-cancel": frontCancel, speedflip, "speedflip-right": speedflipRight }
type WayName = keyof typeof WAYS
/** How far each step is moved when measuring its window, in ticks either way. */
const REACH = 10
/** A step is in time while the car still arrives properly (on its wheels, near enough straight) and no more than this many ticks later. */
const SLACK = 1

const template = (name: WayName, spot: SpotName) => kickoff(WAYS[name], SPOTS[spot])

/** Values saved before a param was added get its lowest. */
const padded = (t: KickoffTemplate, values: number[]) => t.params.map((p, i) => values[i] ?? p.lo)

async function searchOne(name: WayName, spot: SpotName, seed: number) {
  const rs = await Rs.create()
  const t = template(name, spot)
  const started = performance.now()
  const starts = [WAYS[name].seed, ...(WAYS[name].starts ?? [])].map((start) => padded(t, start))
  let start = starts[(seed - 1) % starts.length]
  // Nearer the ball than the centre: the centre's starts with everything before the jump earlier.
  if (spot !== "centre") {
    const earlier = 15 + 10 * ((seed - 1) % 3)
    start = start.map((v, i) => (["angleFrom", "jump"].includes(t.params[i].name) ? Math.max(t.params[i].lo, v - earlier) : v))
  }
  const best = search(rs, t, { kicks: name.startsWith("speedflip") ? 40 : 25, seed, start })
  mkdirSync(OUT, { recursive: true })
  writeFileSync(`${OUT}${name}@${spot}-${seed}.json`, JSON.stringify({ name, spot, seed, values: best.values, outcome: best.outcome }, null, 2))
  console.log(name, spot, seed, best.outcome.cost.toFixed(2), JSON.stringify(best.outcome.notes), `${((performance.now() - started) / 1000).toFixed(0)} s`)
}

/** Each optional hold at 0 if that costs less than a third of a tick: fewer keys to learn. */
function prune(rs: Rs, t: KickoffTemplate, values: number[]) {
  let best = robust(rs, t, values).cost
  for (const name of t.optional) {
    const i = t.params.findIndex((p) => p.name === name)
    if (values[i] === 0) continue
    const tried = [...values]
    tried[i] = 0
    const cost = robust(rs, t, tried).cost
    if (cost < best + 1 / 3) {
      console.log(`  pruned ${name} (${(cost - best).toFixed(2)} ticks)`)
      values = tried
      best = Math.min(best, cost)
    }
  }
  return values
}

/** Holds of the same key that touch, merged: back to back they're one press. */
function tidy(holds: Hold[]): Hold[] {
  const sorted = holds.filter((h) => h.to > h.from).sort((a, b) => a.key.localeCompare(b.key) || a.from - b.from)
  const out: Hold[] = []
  for (const h of sorted) {
    const last = out[out.length - 1]
    if (last && last.key === h.key && h.from <= last.to) last.to = Math.max(last.to, h.to)
    else out.push({ ...h })
  }
  return out.sort((a, b) => a.from - b.from || a.key.localeCompare(b.key))
}

/** Everything at or after `tick` moved by `delta`: the player doing this step, and all after it, early or late. */
function shifted(holds: Hold[], tick: number, delta: number): Hold[] {
  return holds
    .map((h) => ({ ...h, from: h.from >= tick ? h.from + delta : h.from, to: h.to >= tick && h.to < FOREVER ? h.to + delta : h.to }))
    .filter((h) => h.to > h.from && h.to > 0)
    .map((h) => ({ ...h, from: Math.max(0, h.from) }))
}

/** The ticks something changes on: presses and releases, together when on the same tick. */
function stepsOf(holds: Hold[]) {
  const ticks = new Set<number>()
  for (const h of holds) {
    if (h.from > 0) ticks.add(h.from)
    if (h.to < FOREVER) ticks.add(h.to)
  }
  return [...ticks].sort((a, b) => a - b)
}

async function build() {
  const rs = await Rs.create()
  const found = new Map<string, { name: WayName; spot: SpotName; values: number[]; cost: number }>()
  for (const file of readdirSync(OUT).filter((f) => f.endsWith(".json"))) {
    const run = JSON.parse(readFileSync(OUT + file, "utf8")) as { name: WayName; spot?: SpotName; values: number[] }
    const spot = run.spot ?? "centre"
    const t = template(run.name, spot)
    const values = padded(t, run.values)
    const cost = robust(rs, t, values).cost
    const key = `${run.name}@${spot}`
    const was = found.get(key)
    if (!was || cost < was.cost) found.set(key, { name: run.name, spot, values, cost })
  }
  const recipes = []
  for (const { name, spot, values } of found.values()) {
    const t = template(name, spot)
    console.log(name, spot)
    const kept = prune(rs, t, values)
    const p = named(t, kept)
    const holds = tidy(t.build(p))
    const outcome = playHolds(rs, t, holds)
    const time = outcome.notes.time as number
    // The player's own aiming after landing in that run, to show with the recipe (and play back when watching).
    const aimed = t.aimed.map((hold) => ({ ...hold }))
    const steps = stepsOf(holds).map((tick) => {
      // Ticks lost (or won) for each shift from -REACH to REACH; a run that doesn't arrive properly counts as lost.
      const curve = Array.from({ length: 2 * REACH + 1 }, (_, i) => {
        const tried = playHolds(rs, t, shifted(holds, tick, i - REACH)).notes
        return tried.fair && typeof tried.time === "number" ? +(tried.time - time).toFixed(2) : 99
      })
      let early = 0
      while (early < REACH && curve[REACH - early - 1] <= SLACK) early++
      let late = 0
      while (late < REACH && curve[REACH + late + 1] <= SLACK) late++
      return { tick, early, late, curve }
    })
    console.log(`  ${outcome.cost.toFixed(2)} ticks`, JSON.stringify(outcome.notes))
    for (const s of steps) console.log(`  tick ${s.tick}: -${s.early}/+${s.late}`)
    const marks = { ...(WAYS[name].marks?.(p) ?? {}), ...(typeof outcome.notes.landed === "number" && outcome.notes.landed >= 0 ? { land: outcome.notes.landed + 1 } : {}) }
    recipes.push({ id: name, spot, time, notes: outcome.notes, marks, holds: [...holds, ...aimed], steps })
  }
  const order: WayName[] = ["speedflip", "speedflip-right", "front-cancel", "front-flip", "boost"]
  const spots: SpotName[] = ["centre", "diagonal"]
  recipes.sort((a, b) => spots.indexOf(a.spot) - spots.indexOf(b.spot) || order.indexOf(a.id) - order.indexOf(b.id))
  writeFileSync(
    RECIPES,
    `/**
 * Written by \`pnpm techniques\` (tools/techniques/recipes.ts): don't edit by hand.
 *
 * Each technique's keys as found by search on the page's own physics, from
 * a kickoff spot (\`SPOTS\`, the diagonal on the driver's right; the left one
 * is its mirror) with ${KICKOFF_BOOST.toFixed(1)} boost.
 * \`time\` is when the car's nose reaches the ball, in ticks (120 a second).
 * Holds marked \`free\` are the player's own aiming at the ball after landing
 * (a tap whenever the nose is off it), played back to watch but not timed;
 * each step's \`early\`/\`late\` is how many ticks that step (and all after it)
 * can come early or late with the car still arriving on its wheels, near
 * enough straight, no more than ${SLACK} tick later; \`curve\` is the ticks lost
 * for each shift from -${REACH} to +${REACH} (99: didn't arrive properly).
 * \`marks\` name ticks to split the technique into parts by (the first jump,
 * the flip, the cancel, letting go of it, landing).
 */
import type { Hold } from "./keys"

export interface Step {
  tick: number
  early: number
  late: number
  curve: number[]
}

export type SpotName = ${spots.map((s) => JSON.stringify(s)).join(" | ")}

export interface Recipe {
  id: string
  spot: SpotName
  time: number
  notes: Record<string, number | string | boolean>
  marks: Record<string, number>
  holds: Hold[]
  steps: Step[]
}

export const FOREVER = ${FOREVER}
export const SPOTS: Record<SpotName, { x: number; y: number; yaw: number }> = ${JSON.stringify(SPOTS)}
export const BOOST = ${KICKOFF_BOOST}

export const RECIPES: Recipe[] = ${JSON.stringify(recipes, null, 2)}
`,
  )
  console.log(`wrote ${RECIPES}`)
}

const [command, way, spot, seed] = process.argv.slice(2)
if (command === "search") await searchOne(way as WayName, (spot ?? "centre") as SpotName, Number(seed ?? 1))
else if (command === "build") await build()
else console.log("usage: recipes.ts search <way> <spot> <seed> | build")
