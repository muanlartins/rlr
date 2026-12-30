import { Quaternion, Vector3 } from "three"
import type { Replay, Track } from "./model"

/**
 * The Octane's hitbox, which the Fennec shares, from RocketSim (`CarConfig.cpp`: the sizes that give the game's
 * inertia), in the car's own axes (X ahead, Y up, Z right) and metres: its full size, and its centre's offset from the
 * car's position (the centre of mass). It floats above the floor: its bottom is ~1 cm above the centre of mass, which
 * rides 17 cm up, so the wheels hang below it.
 */
export const HITBOX = {
  size: [1.20507, 0.386591, 0.866994] as const,
  offset: [0.138757, 0.20755, 0] as const,
}
export const BALL_RADIUS = 0.9125

const local = new Vector3()
const inverse = new Quaternion()

/**
 * The point of a car's hitbox nearest to `point` (all in scene space), written into `out`, and how far `point` is
 * from it (negative inside the box, as the depth).
 */
export function nearestOnHitbox(position: Vector3, rotation: Quaternion, point: Vector3, out: Vector3) {
  local.subVectors(point, position).applyQuaternion(inverse.copy(rotation).invert())
  let inside = true
  let depth = Infinity
  for (let axis = 0; axis < 3; axis++) {
    const half = HITBOX.size[axis] / 2
    const centre = HITBOX.offset[axis]
    const v = local.getComponent(axis)
    const clamped = Math.min(centre + half, Math.max(centre - half, v))
    if (clamped !== v) inside = false
    depth = Math.min(depth, half - Math.abs(v - centre))
    out.setComponent(axis, clamped)
  }
  const distance = inside ? -depth : local.distanceTo(out)
  out.applyQuaternion(rotation).add(position)
  return distance
}

/** A touch as drawn: when, by which car, where the ball met it and which way the ball was pushed off it. */
export interface Contact {
  time: number
  car: number
  point: [number, number, number]
  normal: [number, number, number]
}

/** Gravity's pull between two frames is far below this (m/s); a hit, a bump or a bounce is above it. */
const KICK = 2
/** A gentle touch (a dribble push, a flip reset) changes the ball's velocity less; accepted when the hitbox is this
 * close to the ball's surface (m) at its nearest frame. */
const SOFT_KICK = 0.7
const SOFT_REACH = 0.45
/** A car further than this from the ball (between the hitbox and the ball's surface, m) at a kick didn't touch it. */
const REACH = 1.2
/** Two kicks by the same car closer than this (s) are one touch. */
const SAME_TOUCH = 0.15
/** How far either side of the touch (s, a Gaussian's width) the ball's path is bent to meet the car. */
const SPREAD = 0.09

const car = new Vector3()
const rotation = new Quaternion()
const ball = new Vector3()
const nearest = new Vector3()

/**
 * Brings the drawn ball onto the car at each touch. A replay's snapshots of the ball and of a car aren't taken at the
 * same moment, so at a touch the ball often left with the car still 10–80 cm away (two replays, 2026-12-25: median
 * 6 and 21 cm, the worst tenth over 35 and 85 cm): it looked hit by nothing. At each touch the frame where the two are
 * nearest is found, and the ball's drawn path is bent onto the hitbox's surface there, the bend fading out over ~0.2 s
 * each side (its curve's tangents bent alike), so the touch is seen where and when it happened. The touches found are
 * kept as `replay.contacts`, for the impact drawn on the car. `pos` and `vel` stay as recorded.
 */
export function meetAtTouches(replay: Replay) {
  const { times, ball: track, cars } = replay
  const drawn = track.drawn ?? track.pos
  const tangent = track.tangent ?? track.vel
  const contacts: Contact[] = []
  const bend = new Float32Array(times.length * 3)
  const bendRate = new Float32Array(times.length * 3)

  for (let i = 0; i + 1 < times.length; i++) {
    if (!track.present[i] || !track.present[i + 1]) continue
    const dt = times[i + 1] - times[i]
    if (dt <= 0 || dt > 0.2) continue
    const dx = track.vel[i * 3 + 3] - track.vel[i * 3]
    const dy = track.vel[i * 3 + 4] - track.vel[i * 3 + 1] + 6.5 * dt
    const dz = track.vel[i * 3 + 5] - track.vel[i * 3 + 2]
    const kick = Math.hypot(dx, dy, dz)
    if (kick < SOFT_KICK) continue

    // The car whose hitbox is nearest the ball around the kick, and the frame where it's nearest.
    let best: { car: number; frame: number; gap: number } | undefined
    for (let c = 0; c < cars.length; c++) {
      for (const f of [i - 1, i, i + 1, i + 2]) {
        if (f < 0 || f >= times.length || !cars[c].present[f] || !track.present[f]) continue
        const gap = gapAt(cars[c], drawn, f)
        if (gap < REACH && (!best || gap < best.gap)) best = { car: c, frame: f, gap }
      }
    }
    if (!best) continue
    if (kick < KICK && best.gap > SOFT_REACH) continue
    const last = contacts.at(-1)
    if (last && last.car === best.car && times[i] - last.time < SAME_TOUCH) continue

    const { frame } = best
    const gap = gapAt(cars[best.car], drawn, frame, nearest)
    ball.fromArray(drawn, frame * 3)
    const normal = ball.clone().sub(nearest)
    if (normal.lengthSq() < 1e-8) normal.set(0, 1, 0)
    normal.normalize()
    contacts.push({ time: times[frame], car: best.car, point: nearest.toArray() as Contact["point"], normal: normal.toArray() as Contact["normal"] })

    // Only a gap is closed; a ball already in the box (a frame's overlap) is left as it is.
    if (gap <= 0) continue
    const move = normal.multiplyScalar(-gap)
    const centre = times[frame]
    const addBend = (k: number) => {
      const u = (times[k] - centre) / SPREAD
      const weight = Math.exp(-u * u)
      const rate = (weight * -2 * u) / SPREAD
      for (let axis = 0; axis < 3; axis++) {
        bend[k * 3 + axis] += move.getComponent(axis) * weight
        bendRate[k * 3 + axis] += move.getComponent(axis) * rate
      }
    }
    for (let k = frame; k >= 0 && centre - times[k] < SPREAD * 3; k--) addBend(k)
    for (let k = frame + 1; k < times.length && times[k] - centre < SPREAD * 3; k++) addBend(k)
  }

  const bent = new Float32Array(drawn)
  const bentTangent = new Float32Array(tangent)
  for (let a = 0; a < bent.length; a++) {
    bent[a] += bend[a]
    bentTangent[a] += bendRate[a]
  }
  track.drawn = bent
  track.tangent = bentTangent
  replay.contacts = contacts
}

/** The gap between a car's hitbox and the ball's surface at a frame (negative when they overlap). */
function gapAt(carTrack: Track, ballPositions: Float32Array, frame: number, out = new Vector3()) {
  car.fromArray(carTrack.drawn ?? carTrack.pos, frame * 3)
  rotation.fromArray(carTrack.quat, frame * 4)
  ball.fromArray(ballPositions, frame * 3)
  return nearestOnHitbox(car, rotation, ball, out) - BALL_RADIUS
}
