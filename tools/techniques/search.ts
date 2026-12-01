/**
 * Finds a technique's keys by search: a template turns a few whole numbers of
 * ticks (when to jump, how long to hold, ...) into key holds, each candidate is
 * played on the page's own physics (`rs.ts`) and scored, and a hill climb with
 * restarts keeps the best. Deterministic for a seed.
 */
import type { Controls } from "../../src/physics/sim"
import { controlsAt, type Hold } from "../../src/techniques/keys"
import type { Car, Rs } from "./rs"

export interface Param {
  name: string
  lo: number
  hi: number
}

export interface Outcome {
  /** Lower is better. */
  cost: number
  /** Anything worth printing about the run; `time` and `fair` (arrived properly) are read for timing windows. */
  notes: Record<string, number | string | boolean>
}

export interface Template {
  name: string
  params: Param[]
  /**
   * Params a human gets wrong by a tick: each candidate is also played with each of them a tick either way,
   * and a quarter of what that loses (up to 60 ticks a time) is added to its cost, so the search prefers
   * recipes that don't fall apart for being 8 ms off.
   */
  jitter?: string[]
  /** A hand-made starting point, if any. */
  seed?: number[]
  build(p: Record<string, number>): Hold[]
  /** Changes a tick's inputs past what keys can do (an analog stick), for comparing. */
  tweak?(tick: number, controls: Controls, p: Record<string, number>): Controls
  /** Sets the scene up before tick 0. */
  setup(rs: Rs): void
  ticks: number
  /** Called after every tick with the car; returns an outcome to stop early. */
  /** What the player does on their own on top of the keys (aiming after landing), from the car as of the last tick. */
  drive?(tick: number, controls: Controls, car: Car | undefined): Controls
  judge(rs: Rs, tick: number, car: Car, holds: Hold[]): Outcome | undefined
  /** The outcome if `judge` never stopped the run. */
  timeout(rs: Rs): Outcome
}

export const named = (t: Template, values: number[]) => Object.fromEntries(t.params.map((p, i) => [p.name, values[i]]))

export function play(rs: Rs, t: Template, values: number[]): Outcome {
  const p = named(t, values)
  return playHolds(rs, t, t.build(p), p)
}

/** Plays the given holds rather than the template's (`p` only for its `tweak`). */
export function playHolds(rs: Rs, t: Template, holds: Hold[], p: Record<string, number> = {}): Outcome {
  t.setup(rs)
  let car: Car | undefined
  for (let tick = 0; tick < t.ticks; tick++) {
    let controls = controlsAt(holds, tick)
    if (t.tweak) controls = t.tweak(tick, controls, p)
    if (t.drive) controls = t.drive(tick, controls, car)
    rs.controls(controls)
    rs.step()
    car = rs.car()
    const done = t.judge(rs, tick, car, holds)
    if (done) return done
  }
  return t.timeout(rs)
}

/** The run's outcome with the cost of being a tick off on the template's `jitter` params added. */
export function robust(rs: Rs, t: Template, values: number[]): Outcome {
  const outcome = play(rs, t, values)
  let extra = 0
  for (const name of t.jitter ?? []) {
    const i = t.params.findIndex((p) => p.name === name)
    for (const delta of [-1, 1]) {
      const next = [...values]
      next[i] = Math.max(t.params[i].lo, Math.min(t.params[i].hi, next[i] + delta))
      if (next[i] === values[i]) continue
      extra += Math.max(0, Math.min(play(rs, t, next).cost, outcome.cost + 60) - outcome.cost)
    }
  }
  return extra ? { ...outcome, cost: outcome.cost + extra / 4 } : outcome
}

/** A small seeded random generator (mulberry32). */
export function random(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * A pattern search with kicks: nudge one number at a time while it helps,
 * then shake a few and settle again, keeping the shake only if it ends better.
 */
export function search(rs: Rs, t: Template, { kicks = 40, seed = 1, start = t.seed, log = false }: { kicks?: number; seed?: number; start?: number[]; log?: boolean } = {}) {
  const rand = random(seed)
  const pick = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1))
  const clamp = (v: number, p: Param) => Math.max(p.lo, Math.min(p.hi, v))
  const cache = new Map<string, Outcome>()
  const score = (values: number[]) => {
    const key = values.join(",")
    let outcome = cache.get(key)
    if (!outcome) cache.set(key, (outcome = robust(rs, t, values)))
    return outcome
  }
  const settle = (values: number[]) => {
    let outcome = score(values)
    for (let improved = true; improved;) {
      improved = false
      const order = t.params.map((_, i) => i).sort(() => rand() - 0.5)
      for (const i of order) {
        for (const delta of [-1, 1, -2, 2, -3, 3, -5, 5, -8, 8]) {
          const next = [...values]
          next[i] = clamp(next[i] + delta, t.params[i])
          if (next[i] === values[i]) continue
          const tried = score(next)
          if (tried.cost < outcome.cost - 1e-9) {
            values = next
            outcome = tried
            improved = true
            break
          }
        }
      }
    }
    return { values, outcome }
  }
  let best = settle(start ?? t.params.map((p) => pick(p.lo, p.hi)))
  if (log) console.log(`start: ${best.outcome.cost.toFixed(2)}`, JSON.stringify(named(t, best.values)))
  for (let kick = 0; kick < kicks; kick++) {
    const shaken = [...best.values]
    for (let c = pick(2, 4); c > 0; c--) {
      const i = pick(0, t.params.length - 1)
      shaken[i] = clamp(shaken[i] + pick(-10, 10), t.params[i])
    }
    const tried = settle(shaken)
    if (tried.outcome.cost < best.outcome.cost) {
      best = tried
      if (log) console.log(`kick ${kick}: ${best.outcome.cost.toFixed(2)}`, JSON.stringify(named(t, best.values)))
    }
  }
  if (log) console.log(`${cache.size} runs`)
  return best
}
