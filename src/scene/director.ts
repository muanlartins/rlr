import type { Replay } from "../replay/model"

/**
 * The director: who the camera follows, as Rocket League's spectator "Director" camera does, the car about to play
 * the ball. The game guesses; a replay knows, so the director reads the touches ahead and plans its cuts once for the
 * whole replay (the same at any playhead, scrubbing included).
 */

/** A touch: when the ball's velocity jumped with a car against it. */
export interface Touch {
  time: number
  car: number
}

/** A stretch the director holds on one car, from `start` until the next cut. */
export interface Shot {
  start: number
  car: number
}

/** Gravity's pull between two frames is far below this (m/s); a hit, a bump or a bounce is above it. */
const KICK = 2
/** A car's centre this close to the ball's (m) at a kick is touching it: the ball's radius, the car's half length, a frame's travel. */
const REACH = 3.4
/** Two kicks by the same car closer than this (s) are one touch (a dribble's push lasts a few frames). */
const SAME_TOUCH = 0.15

export function touches(replay: Replay): Touch[] {
  const { times, ball, cars } = replay
  const found: Touch[] = []
  for (let i = 0; i + 1 < times.length; i++) {
    if (!ball.present[i] || !ball.present[i + 1]) continue
    const dt = times[i + 1] - times[i]
    if (dt <= 0 || dt > 0.2) continue
    const dx = ball.vel[i * 3 + 3] - ball.vel[i * 3]
    const dy = ball.vel[i * 3 + 4] - ball.vel[i * 3 + 1] + 6.5 * dt
    const dz = ball.vel[i * 3 + 5] - ball.vel[i * 3 + 2]
    if (Math.hypot(dx, dy, dz) < KICK) continue
    let best = -1
    let nearest = REACH
    for (let c = 0; c < cars.length; c++) {
      for (const f of [i, i + 1]) {
        if (!cars[c].present[f]) continue
        const d = Math.hypot(cars[c].pos[f * 3] - ball.pos[f * 3], cars[c].pos[f * 3 + 1] - ball.pos[f * 3 + 1], cars[c].pos[f * 3 + 2] - ball.pos[f * 3 + 2])
        if (d < nearest) {
          nearest = d
          best = c
        }
      }
    }
    if (best < 0) continue
    const last = found.at(-1)
    if (last && last.car === best && times[i] - last.time < SAME_TOUCH) continue
    found.push({ time: times[i], car: best })
  }
  return found
}

/** Looking further ahead than this (s) for the next touch, the director stays on whoever touched it last. */
const HORIZON = 2.5
/** The least a shot is held (s) before an ordinary cut. */
const HOLD = 1.8
/**
 * A touch this close (s) by another car cuts sooner, once the shot has lasted SHORTEST. Early enough for the camera's
 * glide to the new car (`glide`, at most GLIDE.longest) to land before the touch.
 */
const URGENT = 1.1
/** No shot is shorter than this (s): a 50/50 between two cars would flicker between them. */
const SHORTEST = 1.4
const STEP = 0.1

/** Each replay's plan, made once (the camera and the name tags both ask). */
const plans = new WeakMap<Replay, Shot[]>()

export function plan(replay: Replay): Shot[] {
  let shots = plans.get(replay)
  if (!shots) plans.set(replay, (shots = makePlan(replay)))
  return shots
}

function makePlan(replay: Replay): Shot[] {
  const list = touches(replay)
  const { times, kickoffs, cars, ball } = replay
  const start = times[0]
  const end = times[times.length - 1]
  const shots: Shot[] = []
  let k = 0 // the first touch at or after t
  for (let t = start; t <= end; t += STEP) {
    while (k < list.length && list[k].time < t) k++
    const next = list[k]
    const previous = list[k - 1]
    // Before a kickoff is let go, the whole countdown is on whoever takes it.
    const kickoff = kickoffs.some((each) => t >= each.countdown - 1 && t < each.go)
    let wanted: number | undefined
    if (next && (kickoff || next.time - t <= HORIZON)) wanted = next.car
    else if (previous) wanted = previous.car
    else if (next) wanted = next.car
    if (wanted === undefined) wanted = nearestToBall(replay, t) ?? 0
    // A car that isn't there (demolished) can't be followed: the nearest to the ball instead.
    const frame = frameAt(times, t)
    if (!cars[wanted]?.present[frame] && ball.present[frame]) wanted = nearestToBall(replay, t) ?? wanted
    const current = shots.at(-1)
    if (!current) {
      shots.push({ start, car: wanted })
      continue
    }
    if (current.car === wanted) continue
    const urgent = next && next.car === wanted && next.time - t <= URGENT
    const gone = !cars[current.car].present[frame]
    const held = t - current.start
    if (gone || (urgent && held >= SHORTEST) || held >= HOLD) shots.push({ start: t, car: wanted })
  }
  // A shot left shorter than SHORTEST (a demolition's quick cut) goes to the one before; two in a row on one car join.
  const kept: Shot[] = []
  shots.forEach((shot, i) => {
    const length = (shots[i + 1]?.start ?? end) - shot.start
    if (kept.length && length < SHORTEST) return
    if (kept.at(-1)?.car === shot.car) return
    kept.push(shot)
  })
  return kept
}

/** The shot at a time. */
export function shotAt(shots: Shot[], time: number): Shot | undefined {
  return shots[shotIndex(shots, time)]
}

/** The index of the shot at a time (0 before the first). */
export function shotIndex(shots: Shot[], time: number) {
  let low = 0
  let high = shots.length - 1
  if (high < 0 || time < shots[0].start) return 0
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (shots[middle].start <= time) low = middle
    else high = middle - 1
  }
  return low
}

/**
 * How long (s) the camera glides from one shot's car to the next instead of cutting (Luan, 2026-12-25: the cuts at the
 * touches were too abrupt): longer the further apart the two cars are, so the move keeps a steady pace. Read from the
 * replay, so it's the same at any playhead.
 */
const GLIDE = { shortest: 0.5, longest: 1.0, metresPerSecond: 80 }
const glides = new WeakMap<Replay, Map<number, number>>()

export function glide(replay: Replay, shots: Shot[], index: number) {
  if (index <= 0) return 0
  let known = glides.get(replay)
  if (!known) glides.set(replay, (known = new Map()))
  const cached = known.get(index)
  if (cached !== undefined) return cached
  const f = frameAt(replay.times, shots[index].start)
  const a = replay.cars[shots[index - 1].car]
  const b = replay.cars[shots[index].car]
  let seconds = 0
  // A car that has gone (demolished) leaves nothing to glide from: a cut.
  if (a?.present[f] && b?.present[f]) {
    const d = Math.hypot(a.pos[f * 3] - b.pos[f * 3], a.pos[f * 3 + 1] - b.pos[f * 3 + 1], a.pos[f * 3 + 2] - b.pos[f * 3 + 2])
    seconds = Math.min(GLIDE.longest, GLIDE.shortest + d / GLIDE.metresPerSecond)
  }
  known.set(index, seconds)
  return seconds
}

function frameAt(times: Float32Array, time: number) {
  let low = 0
  let high = times.length - 1
  while (high - low > 1) {
    const middle = (low + high) >> 1
    if (times[middle] <= time) low = middle
    else high = middle
  }
  return low
}

function nearestToBall(replay: Replay, time: number) {
  const f = frameAt(replay.times, time)
  if (!replay.ball.present[f]) return undefined
  let best: number | undefined
  let nearest = Infinity
  replay.cars.forEach((car, c) => {
    if (!car.present[f]) return
    const d = Math.hypot(car.pos[f * 3] - replay.ball.pos[f * 3], car.pos[f * 3 + 1] - replay.ball.pos[f * 3 + 1], car.pos[f * 3 + 2] - replay.ball.pos[f * 3 + 2])
    if (d < nearest) {
      nearest = d
      best = c
    }
  })
  return best
}
