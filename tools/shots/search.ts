/**
 * The hardest shot for each situation: random tries, then walking each of the
 * best one parameter at a time while it helps. Also keeps the best per part of
 * the car touched, to see whether the corner really is where the power is.
 *
 *   node_modules/.bin/jiti tools/shots/search.ts [situation…]
 */
import { writeFileSync, mkdirSync } from "node:fs"
import { BASE, type Shot, type Result, setup, shoot, approach } from "./shot"

const ROBUST = process.env.ROBUST === "1"
type Range = [number, number, number] // min, max, step
interface Situation {
  name: string
  base: Partial<Shot>
  ranges: Partial<Record<keyof Shot, Range>>
  /** Choices taken together (a keyboard's flip directions). */
  choices?: Partial<Shot>[]
  /** Only shots going within this many degrees of straight ahead count (0: any). */
  aim?: number
}

const KEYS: Partial<Shot>[] = [
  { flipFwd: 1, flipSide: 0 },
  { flipFwd: 1, flipSide: 1 },
  { flipFwd: 0, flipSide: 1 },
]

function situations(): Situation[] {
  const list: Situation[] = []
  for (const speed of [1400, 2300]) {
    const boost = speed > 1410
    const t = approach({ ...BASE, speed }).ticks
    const ta = approach({ ...BASE, mode: "ar", speed }).ticks
    for (const ballZ of [93.15, 200, 320]) {
      const b = { speed, boost, ballZ }
      const h = ballZ > 100 ? `${Math.round(ballZ)}` : "chao"
      if (ballZ < 100) list.push({ name: `chao-reto-${speed}-${h}`, base: b, ranges: { dy: [-130, 130, 4] } })
      list.push({
        name: `chao-pulo-${speed}-${h}`,
        base: b,
        ranges: { dy: [-130, 130, 4], jumpTick: [t - 70, t - 1, 1], jumpHold: [1, 24, 1], rotTick: [-1, t, 1], rotPitch: [-1, 1, 1] },
      })
      list.push({
        name: `chao-flip-${speed}-${h}`,
        base: b,
        ranges: { dy: [-130, 130, 4], jumpTick: [t - 70, t - 1, 1], jumpHold: [1, 24, 1], flipTick: [t - 60, t + 5, 1] },
        choices: KEYS,
      })
    }
    for (const dz of [0]) {
      const b = { mode: "ar" as const, speed, boost: false, ballZ: 700 }
      list.push({
        name: `ar-reto-${speed}`,
        base: b,
        ranges: { dy: [-130, 130, 4], dz: [-110, 110, 4], pitch0: [-90, 90, 5], yaw0: [-60, 60, 5], roll0: [-180, 180, 15] },
      })
      list.push({
        name: `ar-gira-${speed}`,
        base: b,
        ranges: { dy: [-130, 130, 4], dz: [-110, 110, 4], pitch0: [-90, 90, 5], yaw0: [-60, 60, 5], roll0: [-180, 180, 15], rotTick: [0, ta, 1], rotPitch: [-1, 1, 1], rotYaw: [-1, 1, 1] },
      })
      list.push({
        name: `ar-flip-${speed}`,
        base: b,
        ranges: { dy: [-130, 130, 4], dz: [-110, 110, 4], pitch0: [-90, 90, 5], yaw0: [-60, 60, 5], roll0: [-180, 180, 15], flipTick: [ta - 50, ta + 3, 1] },
        choices: KEYS,
      })
      void dz
    }
  }
  return list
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

interface Tried {
  shot: Shot
  result: Result
  score: number
}

function score(s: Situation, r: Result) {
  if (!r.touched) return 0
  if (s.aim && (Math.abs(r.right) > s.aim || Math.abs(r.up) > 45)) return r.speed * 0.2
  return r.speed
}

function run(s: Situation, tries = Number(process.env.TRIES ?? 4000)) {
  const random = mulberry(7)
  const keys = Object.keys(s.ranges) as (keyof Shot)[]
  const all: Tried[] = []
  const tryShot = (shot: Shot) => {
    const result = shoot(shot)
    let value = score(s, result)
    // A human's flip is off by a tick or two: the mean over ±2 ticks (±17 ms).
    if (ROBUST && shot.flipTick >= 0 && value > 0) {
      let sum = value
      for (const d of [-2, -1, 1, 2]) sum += score(s, shoot({ ...shot, flipTick: shot.flipTick + d }))
      value = sum / 5
    }
    const t = { shot, result, score: value }
    all.push(t)
    return t
  }
  const make = () => {
    const shot: Shot = { ...BASE, ...s.base }
    for (const k of keys) (shot as any)[k] = pick(s.ranges[k]!, random)
    if (s.choices) Object.assign(shot, s.choices[Math.floor(random() * s.choices.length)])
    if (shot.flipTick >= 0 && shot.mode === "chao" && shot.flipTick <= shot.jumpTick + shot.jumpHold) shot.flipTick = shot.jumpTick + shot.jumpHold + 1
    return shot
  }
  for (let i = 0; i < tries; i++) tryShot(make())
  // Walk the best few.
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
          const t = tryShot({ ...best.shot, [k]: v })
          if (t.score > best.score + 0.5) {
            best = t
            better = true
          }
        }
      }
      for (const c of s.choices ?? []) {
        const t = tryShot({ ...best.shot, ...c })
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

await setup()
const wanted = process.argv.slice(2)
mkdirSync(new URL("./out/", import.meta.url), { recursive: true })
const fmt = (t: Tried) => {
  const r = t.result
  const changed = Object.entries(t.shot).filter(([k, v]) => (BASE as any)[k] !== v && !["mode", "speed", "boost", "ballZ"].includes(k)).map(([k, v]) => `${k}=${v}`).join(" ")
  return `${Math.round(r.kmh)} km/h (${Math.round(r.speed)} uu/s) ${r.region} | carro ${Math.round(r.carSpeed)} giro ${r.spin.toFixed(1)} ponto ${Math.round(r.pointSpeed)} | sai ${r.right.toFixed(0)}° lado ${r.up.toFixed(0)}° cima | ${changed}`
}
for (const s of situations()) {
  if (wanted.length && !wanted.some((w) => s.name.startsWith(w))) continue
  const started = performance.now()
  const { best, byRegion, count } = run(s)
  console.log(`\n## ${s.name}  (${count} chutes, ${((performance.now() - started) / 1000).toFixed(0)} s)`)
  console.log("melhor: " + fmt(best) + (ROBUST ? ` | média ±2 ticks ${Math.round(best.score * 0.036)} km/h` : ""))
  for (const t of byRegion.slice(0, 8)) console.log("  " + fmt(t))
  writeFileSync(new URL(`./out/${s.name}${ROBUST ? "-folga" : ""}.json`, import.meta.url), JSON.stringify({ best, byRegion }, null, 1))
}
