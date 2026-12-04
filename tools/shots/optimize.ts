/**
 * The search the shot tools share: random tries, then walking each of the best
 * one parameter at a time while it helps.
 */
import { BASE, type Shot, type Result, shoot } from "./shot"

export type Range = [number, number, number] // min, max, step
export interface Situation {
  name: string
  base: Partial<Shot>
  ranges: Partial<Record<keyof Shot, Range>>
  /** Choices taken together (a keyboard's flip directions). */
  choices?: Partial<Shot>[]
  /** How good a shot is (default: the ball's speed). */
  score?: (r: Result, shot: Shot) => number
  /** Score as the mean over the flip ±2 ticks: a human's flip is off by a tick or two. */
  robust?: boolean
}

export interface Tried {
  shot: Shot
  result: Result
  score: number
}

function pick([min, max, step]: Range, random: () => number) {
  const n = Math.floor((max - min) / step)
  return min + Math.floor(random() * (n + 1)) * step
}

function mulberry(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function run(s: Situation, tries = Number(process.env.TRIES ?? 4000)) {
  const random = mulberry(7)
  const keys = Object.keys(s.ranges) as (keyof Shot)[]
  const all: Tried[] = []
  const value = (shot: Shot, r: Result) => (r.touched ? (s.score ? s.score(r, shot) : r.speed) : 0)
  const tryShot = (shot: Shot) => {
    const result = shoot(shot)
    let v = value(shot, result)
    if (s.robust && shot.flipTick >= 0 && v > 0) {
      let sum = v
      for (const d of [-2, -1, 1, 2]) {
        const other = { ...shot, flipTick: shot.flipTick + d }
        sum += value(other, shoot(other))
      }
      v = sum / 5
    }
    const t = { shot, result, score: v }
    all.push(t)
    return t
  }
  const fix = (shot: Shot) => {
    if (shot.flipTick >= 0 && shot.mode === "chao" && shot.jumpTick >= 0 && shot.flipTick <= shot.jumpTick + shot.jumpHold) shot.flipTick = shot.jumpTick + shot.jumpHold + 1
    return shot
  }
  const make = () => {
    const shot: Shot = { ...BASE, ...s.base }
    for (const k of keys) (shot as any)[k] = pick(s.ranges[k]!, random)
    if (s.choices) Object.assign(shot, s.choices[Math.floor(random() * s.choices.length)])
    return fix(shot)
  }
  for (let i = 0; i < tries; i++) tryShot(make())
  const seeds = [...all].sort((a, b) => b.score - a.score).slice(0, 8)
  const walked: Tried[] = []
  for (let best of seeds) {
    let better = true
    while (better) {
      better = false
      for (const k of keys) {
        const [min, max, step] = s.ranges[k]!
        for (const d of [-step, step, -2 * step, 2 * step]) {
          const v = (best.shot[k] as number) + d
          if (v < min || v > max) continue
          const t = tryShot(fix({ ...best.shot, [k]: v }))
          if (t.score > best.score + 0.5) {
            best = t
            better = true
          }
        }
      }
      for (const c of s.choices ?? []) {
        const t = tryShot(fix({ ...best.shot, ...c }))
        if (t.score > best.score + 0.5) {
          best = t
          better = true
        }
      }
    }
    walked.push(best)
  }
  walked.sort((a, b) => b.score - a.score)
  const byRegion = new Map<string, Tried>()
  for (const t of all) {
    if (!t.result.touched) continue
    const had = byRegion.get(t.result.region)
    if (!had || t.score > had.score) byRegion.set(t.result.region, t)
  }
  return { best: walked[0], walked, byRegion: [...byRegion.values()].sort((a, b) => b.score - a.score), count: all.length }
}

/** A shot in one line: its speed, where it touched, how it left and what was changed from BASE. */
export function describe(t: Tried) {
  const r = t.result
  const changed = Object.entries(t.shot).filter(([k, v]) => (BASE as any)[k] !== v && !["mode", "speed", "boost", "ballZ"].includes(k)).map(([k, v]) => `${k}=${v}`).join(" ")
  return `${Math.round(r.kmh)} km/h (${Math.round(r.speed)} uu/s) ${r.region} | carro ${Math.round(r.carSpeed)} giro ${r.spin.toFixed(1)} ponto ${Math.round(r.pointSpeed)} | sai ${r.right.toFixed(0)}° lado ${r.up.toFixed(0)}° cima | ${changed}`
}
