/**
 * Your kickoffs from the game: a replay (what the car did, ~30 frames a second, no keys) and the keys you
 * pressed meanwhile, as `tools/teclas/rlr-teclas.ps1` records them on Windows (when, to a fraction of a
 * millisecond, each key and mouse button went down and up while Rocket League was in front). No React.
 *
 * Lining them up: the recorder's clock and the replay's share nothing, so the jumps say it. Every press of
 * jump shows in the replay as a jump, double jump or flip starting; the offset between the two clocks that
 * matches most of them is the one (and the car that matches is yours). Then each kickoff is fitted on the
 * physics: your keys, played from the kickoff's spot, should drive the car where the replay has it, frame by
 * frame. The kickoff's real start (between two of the replay's frames) and the offset to a millisecond are
 * whatever makes them agree best, and how well they agree says how far the physics can be trusted.
 */
import type { Bindings } from "../physics/bindings"
import type { BodyState, CarState } from "../physics/sim"
import { BOOSTING, DODGING, DOUBLE_JUMPING, JUMPING, type Car, type Replay } from "../replay/model"
import type { Kickoff } from "./catalog"
import { holdsFromTicks } from "./catalog"
import { KEYS, keysAt, type Hold, type Key } from "./keys"
import { SPOTS, type Recipe } from "./recipes"

/** A key or mouse button going down or up, `t` ms from the recording's start. */
export interface KeyEvent {
  t: number
  down: boolean
  code: string
}

export interface Keylog {
  name: string
  /** When the recording started (ms since 1970, UTC). */
  start: number
  events: KeyEvent[]
}

/** Reads the recorder's file: a few `#` lines, a header, then `ms  down|up|tap|front|back  code` per line. */
export function parseKeylog(text: string, name: string): Keylog {
  let start = NaN
  const events: KeyEvent[] = []
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("# inicio ")) start = Date.parse(line.slice(9).trim())
    if (!line || line.startsWith("#") || line.startsWith("ms\t")) continue
    const [t, what, code] = line.split("\t")
    if (what === "down" || what === "up") events.push({ t: Number(t), down: what === "down", code })
  }
  if (!events.length && Number.isNaN(start)) throw new Error("Esse arquivo não parece ser do gravador de teclas do RLR.")
  return { name, start, events }
}

/** A jogo-….rlr from the recorder: the keys file, then "# replay <name>", then that replay in base64. */
export function splitBundle(text: string): { keys: string; replay: { name: string; bytes: ArrayBuffer } } {
  const at = text.search(/^# replay /m)
  if (at < 0) throw new Error("Esse .rlr não tem o replay dentro. Escolha o .replay e o teclas-….tsv juntos.")
  const end = text.indexOf("\n", at)
  const name = text.slice(at + 9, end).trim()
  const raw = atob(text.slice(end + 1).replace(/\s+/g, ""))
  const bytes = new Uint8Array(raw.length)
  for (let k = 0; k < raw.length; k++) bytes[k] = raw.charCodeAt(k)
  return { keys: text.slice(0, at), replay: { name, bytes: bytes.buffer } }
}

/** Which of the technique keys each code is bound to (a code may do more than one). */
function actionsOf(bindings: Bindings): Map<string, Key[]> {
  const byCode = new Map<string, Key[]>()
  for (const key of KEYS) {
    const code = bindings.keys[key]
    if (code) byCode.set(code, [...(byCode.get(code) ?? []), key])
  }
  return byCode
}

/** The keys as they were at any moment: per key, the times it went down and up, in order. */
export class Held {
  private changes = new Map<Key, { t: number; down: boolean }[]>()
  /** When jump went down, ms. */
  readonly jumps: number[] = []

  constructor(log: Keylog, bindings: Bindings) {
    const actions = actionsOf(bindings)
    // A key bound twice is down while either code is.
    const codesDown = new Map<Key, Set<string>>()
    for (const event of log.events) {
      for (const key of actions.get(event.code) ?? []) {
        const down = codesDown.get(key) ?? new Set<string>()
        codesDown.set(key, down)
        const was = down.size > 0
        if (event.down) down.add(event.code)
        else down.delete(event.code)
        const now = down.size > 0
        if (now === was) continue
        const list = this.changes.get(key) ?? []
        list.push({ t: event.t, down: now })
        this.changes.set(key, list)
        if (key === "jump" && now) this.jumps.push(event.t)
      }
    }
  }

  /** The keys down at `t` ms. */
  at(t: number): Set<Key> {
    const down = new Set<Key>()
    for (const [key, list] of this.changes) {
      let low = 0
      let high = list.length
      while (low < high) {
        const middle = (low + high) >> 1
        if (list[middle].t <= t) low = middle + 1
        else high = middle
      }
      if (low > 0 && list[low - 1].down) down.add(key)
    }
    return down
  }
}

/** When each jump, double jump or flip started in the replay (the first frame it shows), seconds. */
function jumpStarts(replay: Replay, car: Car): number[] {
  const starts: number[] = []
  const bits = [JUMPING, DOUBLE_JUMPING, DODGING]
  for (let i = 1; i < car.flags.length; i++) {
    if (!car.present[i] || !car.present[i - 1]) continue
    for (const bit of bits) if (car.flags[i] & bit && !(car.flags[i - 1] & bit)) starts.push(replay.times[i])
  }
  return starts
}

/**
 * How the recorder's clock reads the replay's. While the ball is in play the replay's time runs with the wall
 * clock, but it loses about 2 s across each goal replay (see `studio/sync.ts`), so each stretch between the
 * replay's gaps has its own offset: a key at `t` ms happened at replay time `(t + lag) / 1000`.
 */
export interface Run {
  from: number
  to: number
  lag: number
  /** Of the car's jumps in this stretch, how many had a press of jump just before. */
  matched: number
  jumps: number
}

export interface Match {
  car: Car
  runs: Run[]
  matched: number
  jumps: number
}

export const runAt = (match: Match, time: number) => match.runs.find((run) => time >= run.from && time < run.to)

const BIN = 10

/** The offset most of these jump starts agree on with the presses (the most common difference, then the middle of those near it). */
function lagOf(starts: number[], presses: number[]): { lag: number; matched: number } | undefined {
  const bins = new Map<number, number>()
  for (const start of starts) {
    for (const press of presses) {
      const bin = Math.round((start * 1000 - press) / BIN)
      bins.set(bin, (bins.get(bin) ?? 0) + 1)
    }
  }
  let mode = 0
  let most = -1
  for (const [bin] of bins) {
    let near = 0
    for (let d = -3; d <= 3; d++) near += bins.get(bin + d) ?? 0
    if (near > most) {
      most = near
      mode = bin * BIN
    }
  }
  const near: number[] = []
  for (const start of starts) {
    let closest = Infinity
    for (const press of presses) {
      const d = start * 1000 - press - mode
      if (Math.abs(d) < Math.abs(closest)) closest = d
    }
    if (Math.abs(closest) <= 50) near.push(closest + mode)
  }
  if (near.length < 2) return undefined
  near.sort((a, b) => a - b)
  return { lag: near[near.length >> 1], matched: near.length }
}

/** Longer than this between two frames, the game was showing its goal replay (as `replay/sample.ts`). */
const GAP = 0.5

/**
 * Finds whose car the keys drove, and each stretch's offset between the clocks: a replay jump comes a frame or
 * two after its press, so the difference between presses and jump starts that comes up most is the one.
 */
export function matchKeys(replay: Replay, held: Held): Match | undefined {
  const times = replay.times
  const cuts = [times[0]]
  for (let i = 1; i < times.length; i++) if (times[i] - times[i - 1] > GAP) cuts.push(times[i])
  cuts.push(times[times.length - 1] + 1)
  let best: Match | undefined
  for (const car of replay.cars) {
    const starts = jumpStarts(replay, car)
    const runs: Run[] = []
    for (let r = 0; r + 1 < cuts.length; r++) {
      const mine = starts.filter((start) => start >= cuts[r] && start < cuts[r + 1])
      const found = mine.length >= 2 ? lagOf(mine, held.jumps) : undefined
      if (found) runs.push({ from: cuts[r], to: cuts[r + 1], jumps: mine.length, ...found })
    }
    const matched = runs.reduce((sum, run) => sum + run.matched, 0)
    const match = { car, runs, matched, jumps: starts.length }
    if (starts.length && (!best || matched / starts.length > best.matched / Math.max(1, best.jumps))) best = match
  }
  return best && best.matched >= 3 ? best : undefined
}

/** Where a kickoff starts, in Blue's half (the game's units), the way the physics' runs place a car. */
export interface Spot {
  x: number
  y: number
  yaw: number
}

const OFF_CENTRE = 256
export type SpotKind = Kickoff | "off-centre-left" | "off-centre-right"

/** The kickoff spot a car started from (turned round into Blue's half if Orange), or undefined if none. */
function spotOf(x: number, y: number): { kind: SpotKind; spot: Spot } | undefined {
  const near = (a: number, b: number) => Math.abs(a - b) < 60
  const centre = SPOTS.centre
  const diagonal = SPOTS.diagonal
  if (near(x, 0) && near(y, centre.y)) return { kind: "centre", spot: centre }
  // The searched diagonal is on the driver's right, at the game's -x.
  if (near(x, diagonal.x) && near(y, diagonal.y)) return { kind: "diagonal-right", spot: diagonal }
  if (near(x, -diagonal.x) && near(y, diagonal.y)) return { kind: "diagonal-left", spot: { x: -diagonal.x, y: diagonal.y, yaw: Math.PI - diagonal.yaw } }
  if (near(Math.abs(x), OFF_CENTRE) && near(y, -3840)) return { kind: x < 0 ? "off-centre-right" : "off-centre-left", spot: { x, y: -3840, yaw: Math.PI / 2 } }
  return undefined
}

/** Plays holds from a spot on the physics: the car's x, y (game units) after each tick, two numbers a tick. */
export type Simulate = (holds: Hold[], ticks: number, spot: Spot) => Float64Array

/** One of your kickoffs, lined up and fitted. */
export interface GameKickoff {
  /** Which of the replay's kickoffs (0 first). */
  index: number
  kind: SpotKind
  spot: Spot
  /** The kickoff's real start in the replay's time (s), as the fit puts it. */
  start: number
  /** Your keys, ticks from the start. */
  holds: Hold[]
  /** How far the physics, on your keys, was from the replay over the frames compared (uu, root mean square). */
  fit: number
  /** The worst frame (uu). */
  worst: number
  frames: number
  /** The replay's own frames, from the start: ticks since it, and the car's place and rotation as recorded (scene space). */
  path: { tick: number; pos: number[]; quat: number[] }[]
  /** The car was Orange's: turn `path` round to Blue's half to set it beside the physics. */
  orange: boolean
  /** When the car's middle reached 158 uu from the ball's in the replay, ticks from the start (to a fraction). */
  arrival?: number
  /** The nearest the car's middle came to the ball's in the first 3 s (uu): well over 158 is a miss. */
  closest: number
}

/** Ticks of keys kept per kickoff (4 s). */
const KEEP = 480
/** The finish line, as in the search: the car's middle this far from the ball's. */
const FINISH = 158

/**
 * Each kickoff you went for (from a kickoff spot, and towards the ball), fitted on the physics. `simulate` runs
 * your keys from the spot; `progress` hears how far along it is.
 */
export async function kickoffsOf(replay: Replay, held: Held, match: Match, simulate: Simulate, progress?: (done: number, of: number) => void): Promise<GameKickoff[]> {
  const car = match.car
  const flip = car.team === 1 ? -1 : 1
  const pos = (i: number) => ({ x: (car.pos[i * 3] / 0.01) * flip, y: (car.pos[i * 3 + 2] / 0.01) * flip })
  const frameAt = (time: number) => {
    let i = 0
    while (i < replay.times.length - 1 && replay.times[i + 1] <= time) i++
    return i
  }
  const found: GameKickoff[] = []
  for (const [index, kickoff] of replay.kickoffs.entries()) {
    progress?.(index, replay.kickoffs.length)
    await new Promise((resolve) => setTimeout(resolve))
    const first = frameAt(kickoff.go)
    if (!car.present[first]) continue
    const from = pos(first)
    const place = spotOf(from.x, from.y)
    if (!place) continue
    const run = runAt(match, kickoff.go)
    if (!run) continue
    // Went for the ball: got near it within 3 s, hit or missed (whoever went for boost instead never does).
    let closest = Infinity
    for (let i = first; i < replay.times.length && replay.times[i] < kickoff.go + 3; i++) {
      const p = pos(i)
      if (car.present[i]) closest = Math.min(closest, Math.hypot(p.x, p.y))
    }
    if (closest > 900) continue
    // The frames to compare: from just before the go until the car nears the ball (or the ball moves).
    const ballStill = (i: number) => Math.hypot(replay.ball.pos[i * 3], replay.ball.pos[i * 3 + 2]) < 0.05
    const frames: number[] = []
    for (let i = Math.max(0, first - 2); i < replay.times.length && replay.times[i] < kickoff.go + 2.5; i++) {
      const p = pos(i)
      if (!car.present[i] || !ballStill(i) || Math.hypot(p.x, p.y) < FINISH + 120) break
      frames.push(i)
    }
    if (frames.length < 8) continue
    const before = replay.times[Math.max(0, first - 1)]
    const end = replay.times[frames[frames.length - 1]]
    const ticks = Math.ceil((end - before) * 120) + 4
    const keysFrom = (start: number, lag: number, count: number) => {
      const sets: Set<Key>[] = []
      for (let k = 0; k < count; k++) sets.push(held.at((start + k / 120) * 1000 - lag))
      return holdsFromTicks(sets)
    }
    const error = (start: number, lag: number) => {
      const xy = simulate(keysFrom(start, lag, ticks), ticks, place.spot)
      let sum = 0
      let worst = 0
      for (const i of frames) {
        // After tick k the car is where it is at start + (k + 1) / 120.
        const k = (replay.times[i] - start) * 120 - 1
        let x = place.spot.x
        let y = place.spot.y
        if (k >= 0) {
          const a = Math.min(Math.floor(k), ticks - 2)
          const f = Math.min(k - a, 1)
          x = xy[a * 2] + (xy[a * 2 + 2] - xy[a * 2]) * f
          y = xy[a * 2 + 1] + (xy[a * 2 + 3] - xy[a * 2 + 1]) * f
        }
        const p = pos(i)
        const d = Math.hypot(p.x - x, p.y - y)
        sum += d * d
        worst = Math.max(worst, d)
      }
      return { fit: Math.sqrt(sum / frames.length), worst }
    }
    // The real start is after the last frame of the countdown and no later than the first one after it.
    let best = { start: kickoff.go, lag: run.lag, fit: Infinity, worst: Infinity }
    const try_ = (start: number, lag: number) => {
      const e = error(start, lag)
      if (e.fit < best.fit) best = { start, lag, ...e }
    }
    for (let start = kickoff.go; start > before - 1 / 240; start -= 1 / 120) for (let shift = -96; shift <= 96; shift += 8) try_(start, run.lag + shift)
    const coarse = best
    for (const dt of [-1 / 240, 0, 1 / 240]) for (let shift = -7; shift <= 7; shift++) try_(coarse.start + dt, coarse.lag + shift)
    // The replay's arrival: the car's middle crossing the finish line.
    let arrival: number | undefined
    for (let i = first + 1; i < replay.times.length && replay.times[i] < kickoff.go + 4; i++) {
      const a = pos(i - 1)
      const b = pos(i)
      const da = Math.hypot(a.x, a.y)
      const db = Math.hypot(b.x, b.y)
      if (da > FINISH && db <= FINISH) {
        const time = replay.times[i - 1] + ((da - FINISH) / (da - db)) * (replay.times[i] - replay.times[i - 1])
        arrival = (time - best.start) * 120
        break
      }
    }
    const path: GameKickoff["path"] = []
    for (let i = Math.max(0, first - 1); i < replay.times.length && replay.times[i] < best.start + 3; i++) if (car.present[i]) path.push({ tick: (replay.times[i] - best.start) * 120, pos: [...car.pos.subarray(i * 3, i * 3 + 3)], quat: [...car.quat.subarray(i * 4, i * 4 + 4)] })
    found.push({
      index,
      kind: place.kind,
      spot: place.spot,
      start: best.start,
      holds: keysFrom(best.start, best.lag, KEEP),
      fit: best.fit,
      worst: best.worst,
      frames: frames.length,
      path,
      orange: car.team === 1,
      arrival,
      closest,
    })
  }
  progress?.(replay.kickoffs.length, replay.kickoffs.length)
  return found
}

/** The directional air roll held on `tick`, if just one was. */
export function rollAt(holds: Hold[], tick: number): Key | undefined {
  const on = (key: Key) => holds.some((hold) => hold.key === key && hold.from <= tick && hold.to > tick)
  return on("rollRight") === on("rollLeft") ? undefined : on("rollRight") ? "rollRight" : "rollLeft"
}

/** Which way you flipped: right if air roll right (and not left) was held as the second jump went down. */
export function flippedRight(holds: Hold[]): boolean {
  const flip = holds.filter((hold) => hold.key === "jump").sort((a, b) => a.from - b.from)[1]?.from
  if (flip === undefined) return false
  const held = (key: Key) => holds.some((hold) => hold.key === key && hold.from <= flip && hold.to > flip)
  return held("rollRight") && !held("rollLeft")
}

/** Plays holds from a car's state as the replay has it (scene space): the car's x, y, z (game units) after each tick. */
export type SimulateFrom = (holds: Hold[], ticks: number, from: CarState, ball?: BodyState) => Float64Array

/** A speedflip done anywhere (not off a kickoff): a jump on the wheels and a flip soon after, lined up and fitted. */
export interface LooseFlip {
  /** Which of the replay's flips of yours (1 first). */
  number: number
  /** Replay time the run starts at (s), half a second or so before the jump, on the wheels. */
  time: number
  from: CarState
  ball?: BodyState
  /** Your keys, ticks from `time`. */
  holds: Hold[]
  /** Ticks from `time` to your first jump's press and to the flip's (the second press). */
  jump: number
  flip: number
  right: boolean
  /** Speed as you jumped (uu/s), from the replay. */
  speed: number
  fit: number
  worst: number
  frames: number
  /** The replay's frames, ticks from `time`, place and rotation as recorded (scene space). */
  path: { tick: number; pos: number[]; quat: number[] }[]
}

/** How long a loose flip's run is compared and kept: from the start to this long after the jump (s). */
const LOOSE_AFTER = 1.4
const LOOSE_BEFORE = 0.5

/**
 * Every speedflip of yours outside the kickoffs: a jump from the wheels (away from the walls) and a flip within
 * 0.4 s with a directional air roll held. Each is fitted on the physics from the replay's state half a second before the jump, the
 * clocks' offset to a millisecond being whatever makes your keys drive the car where the replay has it.
 */
export async function looseFlipsOf(
  replay: Replay,
  held: Held,
  match: Match,
  simulate: SimulateFrom,
  /** The car and ball at a replay time, as the physics takes them (`techniques/rewind.ts`'s `carAt` and `bodyAt`). */
  stateAt: (car: number, time: number) => { car: CarState; ball?: BodyState },
  progress?: (done: number, of: number) => void,
): Promise<LooseFlip[]> {
  const car = match.car
  const index = replay.cars.indexOf(car)
  const times = replay.times
  const z = (i: number) => car.pos[i * 3 + 1] / 0.01
  const xy = (i: number) => ({ x: car.pos[i * 3] / 0.01, y: car.pos[i * 3 + 2] / 0.01 })
  const grounded = (i: number) => car.present[i] && z(i) < 30 && !(car.flags[i] & (JUMPING | DODGING | DOUBLE_JUMPING))
  const inside = (i: number) => Math.abs(xy(i).x) < 3700 && Math.abs(xy(i).y) < 4700
  const ballAt = (i: number) => ({ x: replay.ball.pos[i * 3] / 0.01, y: replay.ball.pos[i * 3 + 2] / 0.01, z: replay.ball.pos[i * 3 + 1] / 0.01 })
  // The flips: a flip starting within 0.4 s of a jump that started on the wheels.
  const found: { jumpFrame: number; flipFrame: number }[] = []
  let lastFlip = -Infinity
  for (let i = 1; i < times.length; i++) {
    if (!(car.flags[i] & DODGING) || car.flags[i - 1] & DODGING || !car.present[i]) continue
    let j = i
    while (j > 0 && times[i] - times[j] < 0.45 && !(car.flags[j] & JUMPING && !(car.flags[j - 1] & JUMPING))) j--
    if (!(car.flags[j] & JUMPING) || times[i] - times[j] >= 0.45) continue
    if (!grounded(j - 1) || !inside(j) || times[j] - lastFlip < 1.2) continue
    if (replay.kickoffs.some((k) => times[j] >= k.countdown && times[j] < k.go + 3)) continue
    lastFlip = times[i]
    found.push({ jumpFrame: j, flipFrame: i })
  }
  const flips: LooseFlip[] = []
  for (const [n, { jumpFrame }] of found.entries()) {
    if (n % 4 === 0) {
      progress?.(n, found.length)
      await new Promise((resolve) => setTimeout(resolve))
    }
    const run = runAt(match, times[jumpFrame])
    if (!run) continue
    // Start on the wheels about half a second before the jump.
    let s = jumpFrame - 1
    while (s > 0 && times[jumpFrame] - times[s] < LOOSE_BEFORE && grounded(s - 1) && inside(s - 1)) s--
    if (times[jumpFrame] - times[s] < 0.15) continue
    const time = times[s]
    const { car: from, ball: ballState } = stateAt(index, time)
    if (from.off) continue
    // Some replays (a private match with unlimited boost) never say how much boost there is: 0 throughout, yet
    // the car boosts. Then it has plenty.
    if (from.boost < 1) {
      let boosted = false
      for (let i = s; i < times.length && times[i] < times[jumpFrame] + LOOSE_AFTER; i++) if (car.flags[i] & BOOSTING) boosted = true
      if (boosted) from.boost = 100
    }
    // The frames to compare: until well after the jump, while the car keeps off the walls and away from the ball.
    const frames: number[] = []
    for (let i = s; i < times.length && times[i] < times[jumpFrame] + LOOSE_AFTER; i++) {
      if (!car.present[i] || !inside(i) || times[i] - times[i - 1] > 0.5) break
      const b = ballAt(i)
      const p = xy(i)
      if (Math.hypot(b.x - p.x, b.y - p.y, b.z - z(i)) < 400) break
      frames.push(i)
    }
    if (frames.length < 15) continue
    const end = times[frames[frames.length - 1]]
    const ticks = Math.ceil((end - time) * 120) + 2
    const keysFrom = (lag: number, count: number) => {
      const sets: Set<Key>[] = []
      for (let k = 0; k < count; k++) sets.push(held.at((time + k / 120) * 1000 - lag))
      return holdsFromTicks(sets)
    }
    const error = (lag: number) => {
      const out = simulate(keysFrom(lag, ticks), ticks, from, ballState)
      let sum = 0
      let worst = 0
      for (const i of frames) {
        const k = (times[i] - time) * 120 - 1
        const p = xy(i)
        let q = { x: p.x, y: p.y, z: z(i) }
        if (k < 0) q = { x: from.pos.x / 0.01, y: from.pos.z / 0.01, z: from.pos.y / 0.01 }
        else {
          const a = Math.min(Math.floor(k), ticks - 2)
          const f = Math.min(k - a, 1)
          const v = (o: number) => out[a * 3 + o] + (out[a * 3 + 3 + o] - out[a * 3 + o]) * f
          q = { x: v(0), y: v(1), z: v(2) }
        }
        const d = Math.hypot(p.x - q.x, p.y - q.y, z(i) - q.z)
        sum += d * d
        worst = Math.max(worst, d)
      }
      return { fit: Math.sqrt(sum / frames.length), worst }
    }
    let best = { lag: run.lag, fit: Infinity, worst: Infinity }
    const try_ = (lag: number) => {
      const e = error(lag)
      if (e.fit < best.fit) best = { lag, ...e }
    }
    for (let shift = -96; shift <= 96; shift += 8) try_(run.lag + shift)
    const coarse = best.lag
    for (let shift = -7; shift <= 7; shift++) try_(coarse + shift)
    const holds = keysFrom(best.lag, ticks + 60)
    const jumpTick = (times[jumpFrame] - time) * 120
    const jumps = holds.filter((hold) => hold.key === "jump" && hold.from >= jumpTick - 20).sort((a, b) => a.from - b.from)
    // A speedflip, the way it's done on the keyboard: a directional air roll held as the flip goes.
    if (jumps.length < 2 || !rollAt(holds, jumps[1].from)) continue
    const path: LooseFlip["path"] = []
    for (let i = s; i < times.length && times[i] < times[jumpFrame] + LOOSE_AFTER + 0.5; i++) {
      if (car.present[i]) path.push({ tick: (times[i] - time) * 120, pos: [...car.pos.subarray(i * 3, i * 3 + 3)], quat: [...car.quat.subarray(i * 4, i * 4 + 4)] })
    }
    flips.push({
      number: flips.length + 1,
      time,
      from,
      ball: ballState,
      holds,
      jump: jumps[0].from,
      flip: jumps[1].from,
      right: rollAt(holds, jumps[1].from) === "rollRight",
      speed: Math.hypot(car.vel[jumpFrame * 3], car.vel[jumpFrame * 3 + 2]) / 0.01,
      fit: best.fit,
      worst: best.worst,
      frames: frames.length,
      path,
    })
  }
  progress?.(found.length, found.length)
  return flips
}

/**
 * The recipe from your own start: your keys up to your jump, then the recipe's from its first jump on, moved to
 * fall on yours; the recipe itself moved the same way (its moments, windows and marks), for grading against.
 */
export function idealFrom(flip: LooseFlip, recipe: Recipe, recipeHolds: Hold[], length: number): { holds: Hold[]; recipe: Recipe } {
  const d = flip.jump - recipe.marks.jump
  // Without boost, the recipe goes without it too: what's compared is the flip, not the boost.
  const boosted = flip.holds.some((hold) => hold.key === "boost" && hold.to > flip.jump && hold.from < flip.jump + 150)
  const timed = recipeHolds.filter((hold) => !hold.free && (boosted || hold.key !== "boost"))
  const sets: Set<Key>[] = []
  for (let k = 0; k < length; k++) sets.push(k < flip.jump ? keysAt(flip.holds, k) : keysAt(timed, k - d))
  const holds = holdsFromTicks(sets)
  const moved: Record<string, number> = {}
  for (const [name, tick] of Object.entries(recipe.marks)) moved[name] = tick + d
  return {
    holds,
    recipe: { ...recipe, time: recipe.time + d, marks: moved, holds, steps: recipe.steps.map((step) => ({ ...step, tick: step.tick + d })) },
  }
}
