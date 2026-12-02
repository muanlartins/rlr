/**
 * The marks' plans made better where a few holds more help: from each found
 * plan (and, at 90°, the old 6° plans of `pnpm aims` still in out/, which
 * stopped short of the centre), insert a hold of any keys anywhere, swap a
 * hold's keys, or drop one, while that arrives sooner (centred, as `marks.ts`
 * asks), then polish the switches. The 3-hold search can't stop on the centre
 * off the axes without air roll (it gave 1117 ms at 45°), a 4th or 5th hold can.
 *
 *   node_modules/.bin/jiti tools/rotation/refine-marks.ts [delta psi way]   → rewrites out/mark-*.json where better
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { level, type Turn } from "../../src/rotation/air"
import { combos, type Way } from "../../src/rotation/flight"
import { play, type Found, type Segment, type Target } from "./aim"

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const RAD = Math.PI / 180
const MOST_HOLDS = 6

function targetOf(delta: number, psi: number): Target {
  const side = [0, Math.sin(psi * RAD), Math.cos(psi * RAD)]
  return { forward: [Math.cos(delta * RAD), Math.sin(delta * RAD) * side[1], Math.sin(delta * RAD) * side[2]], tolerance: 6, rest: 1.5 }
}

const same = (a: Turn, b: Turn) => a.pitch === b.pitch && a.yaw === b.yaw && a.roll === b.roll

/**
 * How good a plan is, lower better: its arrival when it arrives centred, or
 * else far worse and by how far from the centre it comes to rest, so that a
 * plan stopping short can be walked onto the centre one change at a time.
 */
function score(target: Target, plan: Segment[]) {
  const outcome = play(level(), plan, target)
  return outcome.arrive < Infinity ? outcome.arrive : 10_000 + outcome.error * 100
}

function refine(target: Target, start: Found, turns: Turn[]): Found {
  let best = { plan: start.plan.map((x) => ({ ...x })), score: score(target, start.plan) }
  const tryPlan = (plan: Segment[]) => {
    const kept = plan.filter((x) => x.ticks > 0)
    const value = score(target, kept)
    if (value < best.score || (value === best.score && kept.length < best.plan.length)) {
      best = { plan: kept.map((x) => ({ ...x })), score: value }
      return true
    }
    return false
  }
  for (let improved = true; improved;) {
    improved = false
    const plan = best.plan
    // Move a switch, or make a hold longer or shorter.
    for (let i = 0; i < plan.length && !improved; i++)
      for (let change = -6; change <= 6 && !improved; change++) {
        if (!change || plan[i].ticks + change < 0) continue
        const moved = plan.map((x) => ({ ...x }))
        moved[i].ticks += change
        improved = tryPlan(moved)
        if (!improved && i + 1 < plan.length && moved[i + 1].ticks - change >= 0) {
          moved[i + 1].ticks -= change
          improved = tryPlan(moved)
        }
      }
    // Drop a hold.
    for (let i = 0; i < plan.length && !improved; i++) improved = tryPlan(plan.filter((_, j) => j !== i))
    // Swap a hold's keys.
    for (let i = 0; i < plan.length && !improved; i++)
      for (const turn of turns) {
        if (same(turn, plan[i].turn)) continue
        if ((improved = tryPlan(plan.map((x, j) => (j === i ? { turn, ticks: x.ticks } : x))))) break
      }
    // Insert a hold anywhere, taking its ticks from the hold before it or adding them.
    if (plan.length < MOST_HOLDS)
      for (let at = 0; at <= plan.length && !improved; at++)
        for (const turn of turns) {
          for (let ticks = 1; ticks <= 40 && !improved; ticks++) {
            const added = [...plan.slice(0, at), { turn, ticks }, ...plan.slice(at)]
            improved = tryPlan(added)
            if (!improved && at > 0 && plan[at - 1].ticks > ticks) {
              const taken = added.map((x) => ({ ...x }))
              taken[at - 1].ticks -= ticks
              improved = tryPlan(taken)
            }
          }
          if (improved) break
        }
  }
  return { plan: best.plan, arrive: best.score < 10_000 ? best.score : Infinity }
}

const files = readdirSync(here("out")).filter((f) => /^mark-\d+-\d+-\w+\.json$/.test(f))
const only = process.argv.slice(2)
for (const name of files) {
  const [, delta, psi, way] = name.match(/^mark-(\d+)-(\d+)-(\w+)\.json$/)!
  if (only.length && (only[0] !== delta || only[1] !== psi || only[2] !== way)) continue
  const target = targetOf(Number(delta), Number(psi))
  const turns = combos(way as Way)
  const found = JSON.parse(readFileSync(here(`out/${name}`), "utf8")) as Found
  const seeds = [found]
  const old = here(`out/aim-${delta}-${psi}-${way}.json`)
  if (existsSync(old)) seeds.push(JSON.parse(readFileSync(old, "utf8")) as Found)
  // Plain plans are directional plans too: the directional search starts from plain's best as well.
  const plain = here(`out/mark-${delta}-${psi}-plain.json`)
  if (way === "directional" && existsSync(plain)) seeds.push(JSON.parse(readFileSync(plain, "utf8")) as Found)
  const best = seeds.map((seed) => refine(target, seed, turns)).sort((a, b) => a.arrive - b.arrive || a.plan.length - b.plan.length)[0]
  if (best.arrive < found.arrive) {
    writeFileSync(here(`out/${name}`), JSON.stringify(best))
    console.log(`${delta}° at ${psi}° ${way}: ${Math.round((found.arrive * 1000) / 120)} → ${Math.round((best.arrive * 1000) / 120)} ms`)
  }
}
