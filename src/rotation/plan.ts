/**
 * The quickest keys from one way of facing to another: a plan is a few key
 * combinations held one after another, then every key let go, the car's own
 * damping bringing it to rest. It has arrived once it's within the tolerance
 * and stays there until it's still.
 */
import { STILL, copy, step, type Spin, type Turn } from "./air"

/** Where the nose should point and, when it matters, the roof (game axes, unit vectors). */
export interface Target {
  forward: number[]
  up?: number[]
  /** Degrees. */
  tolerance: number
}

export interface Segment {
  turn: Turn
  ticks: number
}

export interface Outcome {
  /** The tick from which it stays within the tolerance, or Infinity. */
  arrive: number
  /** Degrees off once still. */
  error: number
}

/** Coasting ends once the spin is this slow (rad/s), or after this many ticks. */
const STILL_SPIN = 0.02
const COAST = 360
/** The most a car turns in a tick, in degrees: the 5.5 rad/s cap, plus the hair it can pass it by. */
const MOST_PER_TICK = (5.6 * 180) / Math.PI / 120

const deg = (x: number) => (Math.acos(Math.max(-1, Math.min(1, x))) * 180) / Math.PI
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** How far off `s` is, in degrees: the nose's angle, or the larger of the nose's and the roof's. */
export function off(s: Spin, target: Target) {
  const nose = deg(dot(s.forward, target.forward))
  return target.up ? Math.max(nose, deg(dot(s.up, target.up))) : nose
}

/** The fewest ticks before a car this far off could be within the tolerance. */
const atLeast = (degrees: number, target: Target) => Math.max(0, Math.ceil((degrees - target.tolerance) / MOST_PER_TICK))

/**
 * A run in progress: the car, the tick, and since when it has been within the
 * tolerance (-1 if it isn't now).
 */
interface Run {
  s: Spin
  tick: number
  since: number
}

function advance(run: Run, turn: Turn, target: Target) {
  step(run.s, turn)
  run.tick++
  const within = off(run.s, target) <= target.tolerance
  if (!within) run.since = -1
  else if (run.since < 0) run.since = run.tick
}

/** Lets go of every key and watches the car settle; gives up once it can't arrive before `beat`. */
function settle(run: Run, target: Target, beat = Infinity): Outcome {
  for (let i = 0; i < COAST; i++) {
    if (run.since < 0 && run.tick + atLeast(off(run.s, target), target) >= beat) return { arrive: Infinity, error: off(run.s, target) }
    if (Math.hypot(run.s.spin[0], run.s.spin[1], run.s.spin[2]) < STILL_SPIN) break
    advance(run, STILL, target)
  }
  return { arrive: run.since < 0 ? Infinity : run.since, error: off(run.s, target) }
}

const start = (from: Spin, target: Target): Run => ({ s: copy(from), tick: 0, since: off(from, target) <= target.tolerance ? 0 : -1 })

export function play(from: Spin, segments: Segment[], target: Target): Outcome {
  const run = start(from, target)
  for (const { turn, ticks } of segments) for (let i = 0; i < ticks; i++) advance(run, turn, target)
  return settle(run, target)
}

/** Every keyboard combination: pitch, yaw and roll each -1, 0 or 1, but not all three 0. */
export function combos(roll: boolean): Turn[] {
  const out: Turn[] = []
  for (const pitch of [-1, 0, 1]) for (const yaw of [-1, 0, 1]) for (const r of roll ? [-1, 0, 1] : [0]) if (pitch || yaw || r) out.push({ pitch, yaw, roll: r })
  return out
}

export interface Found {
  plan: Segment[]
  arrive: number
}

/**
 * Tries every plan of up to `most` holds from `turns`, each a multiple of
 * `grain` ticks long and at most `longest`, then lets go, and keeps the `keep`
 * quickest. Plans that can't beat the slowest kept are cut short: a car turns
 * at most 5.5 rad/s, so how far off it is bounds how soon it can arrive.
 */
export function search(from: Spin, target: Target, turns: Turn[], { most = 2, grain = 2, longest = 96, keep = 8 } = {}): Found[] {
  const kept: Found[] = []
  const worst = () => (kept.length < keep ? Infinity : kept[kept.length - 1].arrive)
  const add = (found: Found) => {
    kept.push(found)
    kept.sort((a, b) => a.arrive - b.arrive)
    if (kept.length > keep) kept.pop()
  }
  const plan: Segment[] = []
  const walk = (run: Run, last: Turn | null) => {
    if (plan.length === most) return
    for (const turn of turns) {
      if (turn === last) continue
      const held = { s: copy(run.s), tick: run.tick, since: run.since }
      plan.push({ turn, ticks: 0 })
      for (let ticks = 1; ticks <= longest; ticks++) {
        advance(held, turn, target)
        if (held.since < 0 && held.tick + atLeast(off(held.s, target), target) >= worst()) break
        if (ticks % grain) continue
        plan[plan.length - 1].ticks = ticks
        const outcome = settle({ s: copy(held.s), tick: held.tick, since: held.since }, target, worst())
        if (outcome.arrive < worst()) add({ plan: plan.map((x) => ({ ...x })), arrive: outcome.arrive })
        walk({ s: copy(held.s), tick: held.tick, since: held.since }, turn)
      }
      plan.pop()
    }
  }
  walk(start(from, target), null)
  return kept
}

/**
 * `found` to the tick: each hold longer or shorter by up to `reach` ticks, and
 * each switch between two holds earlier or later, while that helps. Ties go
 * to the plan with fewer holds, then fewer ticks of keys.
 */
export function polish(from: Spin, target: Target, found: Found, reach = 4): Found {
  let best = found
  const keyed = (plan: Segment[]) => plan.reduce((sum, x) => sum + x.ticks, 0)
  const better = (plan: Segment[]) => {
    const kept = plan.filter((x) => x.ticks > 0)
    const arrive = play(from, kept, target).arrive
    const wins =
      arrive < best.arrive ||
      (arrive === best.arrive && (kept.length < best.plan.length || (kept.length === best.plan.length && keyed(kept) < keyed(best.plan))))
    if (wins) best = { plan: kept, arrive }
    return wins
  }
  for (let improved = true; improved; ) {
    improved = false
    const n = best.plan.length
    for (let i = 0; i < n && !improved; i++) {
      for (let change = -reach; change <= reach && !improved; change++) {
        if (!change || best.plan[i].ticks + change < 0) continue
        const plan = best.plan.map((x) => ({ ...x }))
        plan[i].ticks += change
        improved = better(plan)
        if (!improved && i + 1 < n && plan[i + 1].ticks - change >= 0) {
          plan[i + 1].ticks -= change
          improved = better(plan)
        }
      }
    }
  }
  return best
}

/** The quickest plan found: two holds on a fine grid and three on a coarser one, the best of them polished. */
export function quickest(from: Spin, target: Target, turns: Turn[]): Found {
  const found = [...search(from, target, turns, { most: 2, grain: 2 }), ...search(from, target, turns, { most: 3, grain: 4 })]
  return found.map((x) => polish(from, target, x)).sort((a, b) => a.arrive - b.arrive || a.plan.length - b.plan.length)[0]
}
