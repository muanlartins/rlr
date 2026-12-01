/**
 * Flying to a ball: the car is already in the air, boosting, and a ball hangs
 * somewhere off its path. Boost only pushes along the nose, so steering the
 * flight is turning the nose; a plan is a few key combinations held one after
 * another, boost held all along, then every turning key let go. The quickest
 * plan is the one that touches the ball first, with the car's front.
 */
import { STILL, copyFlight, fly, type Flight, type Turn } from "./air"

/** The Octane's hitbox (RocketSim's numbers, half of each side) and where it sits ahead of and above the car's centre. */
const HALF = [120.507 / 2, 86.6994 / 2, 38.6591 / 2]
const OFFSET = [13.8757, 0, 20.755]
export const BALL_RADIUS = 91.25
/** The farthest a hitbox corner is from the car's centre. */
const CORNER = Math.hypot(HALF[0] + OFFSET[0], HALF[1], HALF[2] + OFFSET[2])

/** The ball's centre in the hitbox's own axes (ahead, right, up), from the hitbox's centre. */
function local(s: Flight, ball: number[]) {
  const { forward: f, right: r, up: u, pos } = s
  return [f, r, u].map((along) => {
    let d = 0
    for (let i = 0; i < 3; i++) d += (ball[i] - pos[i] - f[i] * OFFSET[0] - u[i] * OFFSET[2]) * along[i]
    return d
  })
}

/** How far the ball is from touching the car's hitbox, in uu: 0 or less is a touch. */
export function gap(s: Flight, ball: number[]) {
  let outside = 0
  local(s, ball).forEach((d, axis) => {
    const beyond = Math.abs(d) - HALF[axis]
    if (beyond > 0) outside += beyond * beyond
  })
  return Math.sqrt(outside) - BALL_RADIUS
}

/**
 * Whether the car touches the ball, and how: 1 with its front (the ball's
 * centre ahead of the front face, as an aerial wants it), -1 with anything
 * else (the ball's knocked away wrong), 0 not yet.
 */
export function hit(s: Flight, ball: number[]): -1 | 0 | 1 {
  if (gap(s, ball) > 0) return 0
  return local(s, ball)[0] >= HALF[0] ? 1 : -1
}

const TICK = 1 / 120
/** The most a car's speed can grow in a tick: boost, throttle and gravity all one way. */
const MOST_ACCEL = (3175 / 3 + 200 / 3 + 650) * TICK
const MAX_SPEED = 2300

/** The farthest a car going `speed` can get in `ticks`, whichever way it goes. */
function reach(speed: number, ticks: number) {
  const until = Math.max(0, Math.min(ticks, Math.ceil((MAX_SPEED - speed) / MOST_ACCEL)))
  return (until * speed + (MOST_ACCEL * until * (until + 1)) / 2 + (ticks - until) * MAX_SPEED) * TICK
}

/** Whether a car can't touch the ball before tick `beat`, wherever it steers. */
function hopeless(s: Flight, tick: number, ball: number[], beat: number) {
  if (beat === Infinity) return false
  const room = beat - 1 - tick
  if (room < 0) return true
  const far = Math.hypot(ball[0] - s.pos[0], ball[1] - s.pos[1], ball[2] - s.pos[2]) - BALL_RADIUS - CORNER
  return far > reach(Math.hypot(s.vel[0], s.vel[1], s.vel[2]), room)
}

/** The throttle the keys give with a pitch, on a keyboard: W is nose down and forward. */
export const throttleOf = (turn: Turn) => -turn.pitch

export interface Segment {
  turn: Turn
  ticks: number
}

export interface Found {
  plan: Segment[]
  /** The tick it touches the ball (after that many ticks), or Infinity. */
  touch: number
}

/** After the keys, how long a plan may fly on before it counts as a miss. */
const HORIZON = 300

function advance(s: Flight, turn: Turn) {
  fly(s, turn, true, throttleOf(turn))
}

/** Lets go of the turning keys, still boosting, until it touches the ball or can't before `beat`. */
function coast(s: Flight, tick: number, ball: number[], beat = Infinity) {
  for (let end = tick + HORIZON; tick < Math.min(end, beat); tick++) {
    const touch = hit(s, ball)
    if (touch) return touch > 0 ? tick : Infinity
    if (hopeless(s, tick, ball, beat)) return Infinity
    advance(s, STILL)
  }
  return hit(s, ball) > 0 && tick < beat ? tick : Infinity
}

export function play(from: Flight, plan: Segment[], ball: number[]): number {
  const s = copyFlight(from)
  let tick = 0
  for (const { turn, ticks } of plan)
    for (let i = 0; i < ticks; i++) {
      const touch = hit(s, ball)
      if (touch) return touch > 0 ? tick : Infinity
      advance(s, turn)
      tick++
    }
  return coast(s, tick, ball)
}

/** The keyboard's combinations for a way of turning. */
export type Way = "plain" | "free" | "directional"

/**
 * Without air roll: pitch and yaw. Free air roll (held on its own key) makes
 * left and right roll instead of yaw, so it rolls with pitch but never with
 * yaw. Directional air roll (Q/E) has its own keys: any of the three together.
 * Not all three 0.
 */
export function combos(way: Way): Turn[] {
  const out: Turn[] = []
  for (const pitch of [-1, 0, 1])
    for (const yaw of [-1, 0, 1])
      for (const roll of [-1, 0, 1]) {
        if (!pitch && !yaw && !roll) continue
        if (roll && way === "plain") continue
        if (roll && yaw && way === "free") continue
        out.push({ pitch, yaw, roll })
      }
  return out
}

/**
 * Every plan of up to `most` holds from `turns` (after the first, letting go
 * for a while is a hold too), each a multiple of `grain` ticks long and at most
 * `longest`, then flying on; keeps the `keep` quickest. Plans that can't beat
 * the slowest kept are cut short.
 */
export function search(from: Flight, ball: number[], turns: Turn[], { most = 2, grain = 2, longest = 96, keep = 6 } = {}): Found[] {
  const kept: Found[] = []
  const worst = () => (kept.length < keep ? Infinity : kept[kept.length - 1].touch)
  const add = (found: Found) => {
    kept.push(found)
    kept.sort((a, b) => a.touch - b.touch)
    if (kept.length > keep) kept.pop()
  }
  const plan: Segment[] = []
  const walk = (s: Flight, tick: number, last: Turn | null) => {
    if (plan.length === most) return
    for (const turn of plan.length ? [STILL, ...turns] : turns) {
      if (turn === last) continue
      const held = copyFlight(s)
      plan.push({ turn, ticks: 0 })
      for (let ticks = 1; ticks <= longest; ticks++) {
        if (hit(held, ball) || hopeless(held, tick + ticks - 1, ball, worst())) break
        advance(held, turn)
        if (ticks % grain) continue
        plan[plan.length - 1].ticks = ticks
        const touch = coast(copyFlight(held), tick + ticks, ball, worst())
        if (touch < worst()) add({ plan: plan.map((x) => ({ ...x })), touch })
        walk(held, tick + ticks, turn)
      }
      plan.pop()
    }
  }
  walk(from, 0, null)
  return kept
}

/** The shortest hold a plan may have, in ticks: quicker taps than this aren't something to learn by heart. */
export const SHORTEST = 4

/**
 * Improves `found` a step at a time while it helps: each switch between holds
 * earlier or later, each hold longer or shorter, a hold's keys swapped for any
 * others in `turns` (or none), a hold split in two with new keys for its second
 * half, a hold dropped. Holds stay at least `SHORTEST` ticks and at most `most`.
 * Ties go to the plan with fewer holds, then fewer ticks of keys.
 */
export function refine(from: Flight, ball: number[], found: Found, turns: Turn[], most = 4): Found {
  let best = found
  const same = (a: Turn, b: Turn) => a.pitch === b.pitch && a.yaw === b.yaw && a.roll === b.roll
  const keyed = (plan: Segment[]) => plan.reduce((sum, x) => sum + (same(x.turn, STILL) ? 0 : x.ticks), 0)
  const tidy = (plan: Segment[]) => {
    const out: Segment[] = []
    for (const x of plan) {
      if (x.ticks <= 0) continue
      const last = out[out.length - 1]
      if (last && same(last.turn, x.turn)) last.ticks += x.ticks
      else out.push({ ...x })
    }
    // Letting go at the end is the coast anyway.
    while (out.length && same(out[out.length - 1].turn, STILL)) out.pop()
    return out
  }
  const better = (plan: Segment[]) => {
    const kept = tidy(plan)
    if (!kept.length || kept.length > most || kept.some((x) => x.ticks < SHORTEST) || same(kept[0].turn, STILL)) return false
    const touch = play(from, kept, ball)
    const wins =
      touch < best.touch ||
      (touch === best.touch && (kept.length < best.plan.length || (kept.length === best.plan.length && keyed(kept) < keyed(best.plan))))
    if (wins) best = { plan: kept, touch }
    return wins
  }
  const options = [STILL, ...turns]
  const moves = function* (plan: Segment[]): Generator<Segment[]> {
    const n = plan.length
    const copy = () => plan.map((x) => ({ ...x }))
    for (let i = 0; i < n; i++)
      for (let change = -6; change <= 6; change++) {
        if (!change) continue
        const longer = copy()
        longer[i].ticks += change
        yield longer
        if (i + 1 < n) {
          const shifted = copy()
          shifted[i].ticks += change
          shifted[i + 1].ticks -= change
          yield shifted
        }
      }
    for (let i = 0; i < n; i++) {
      for (const turn of options) {
        const swapped = copy()
        swapped[i].turn = turn
        yield swapped
      }
      yield [...copy().slice(0, i), ...copy().slice(i + 1)]
      for (const turn of options)
        for (const part of [0.25, 0.5, 0.75]) {
          const split = copy()
          const first = Math.round(split[i].ticks * part)
          split.splice(i, 1, { turn: split[i].turn, ticks: first }, { turn, ticks: split[i].ticks - first })
          yield split
        }
      // A new hold after the last one.
      if (i === n - 1) for (const turn of turns) for (const ticks of [6, 12, 24]) yield [...copy(), { turn, ticks }]
    }
  }
  for (let improved = true; improved; ) {
    improved = false
    for (const plan of moves(best.plan)) if (better(plan)) {
      improved = true
      break
    }
  }
  return best
}

/** Degrees to radians. */
const RAD = Math.PI / 180
const NOSE_UP = 30 * RAD
const SPEED = 1100

/**
 * Where every situation starts: mid-aerial, nose 30° up, flying 1100 uu/s
 * along it, already boosting.
 */
export const START: Flight = {
  forward: [Math.cos(NOSE_UP), 0, Math.sin(NOSE_UP)],
  right: [0, 1, 0],
  up: [-Math.sin(NOSE_UP), 0, Math.cos(NOSE_UP)],
  spin: [0, 0, 0],
  pos: [0, 0, 0],
  vel: [SPEED * Math.cos(NOSE_UP), 0, SPEED * Math.sin(NOSE_UP)],
  boosting: 0.2,
}

/** The ball is off where the car would be after `AHEAD` ticks holding only boost. */
const AHEAD = 110

/** Where the car would be after `AHEAD` ticks holding only boost. */
export const PASS = (() => {
  const s = copyFlight(START)
  for (let i = 0; i < AHEAD; i++) fly(s, STILL, true, 0)
  return s.pos
})()

export interface Situation {
  id: string
  name: string
  /** Which way the ball is off the path, as an arrow. */
  arrow: string
  /** Degrees around the path, seen from behind: 0 is right, 90 up. */
  angle: number
  /** How far off the path, in uu. */
  off: number
  ball: number[]
}

/**
 * The ball off the path one way or another (to the left is the same,
 * mirrored), as far as a car can still reach it in one sweep: 6 m, but going
 * up gravity eats most of the boost, and from 5 m straight up or 6 m up and to
 * the right every way of turning overshoots and comes back around (2 s and more).
 */
export const SITUATIONS: Situation[] = (
  [
    ["up", "Pra cima", "↑", 90, 400],
    ["up-right", "Pra cima e à direita", "↗", 45, 500],
    ["right", "À direita", "→", 0, 600],
    ["down-right", "Pra baixo e à direita", "↘", -45, 600],
    ["down", "Pra baixo", "↓", -90, 600],
  ] as const
).map(([id, name, arrow, angle, off]) => {
  const side = Math.cos(angle * RAD)
  const lift = Math.sin(angle * RAD)
  return { id, name, arrow, angle, off, ball: [0, 1, 2].map((i) => PASS[i] + off * (side * START.right[i] + lift * START.up[i])) }
})

/** When the car would pass the ball holding only boost (seconds). */
export const PASSES = AHEAD / 120
