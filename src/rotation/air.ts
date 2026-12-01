/**
 * A car turning in the air, and nothing else: RocketSim's air control
 * (`Car::_UpdateAirTorque`), Bullet's step and the spin cap, tick by tick, in
 * the game's axes (Z up). Where a car is and how fast it moves never changes
 * how it turns, so this is the whole story of a rotation without a jump,
 * flip or wall, cheap enough to search thousands of key plans a second.
 * `tools/rotation/check.ts` holds it to the wasm tick by tick.
 */

export const TICK = 1 / 120

/** RLConst: pitch, yaw, roll. */
const TORQUE = [130, 95, 400]
const DAMPING = [30, 20, 50]
const TORQUE_SCALE = ((2 * Math.PI) / (1 << 16)) * 1000
const MAX_SPIN = 5.5

/** What the keys make of the stick and air roll: -1, 0 or 1 each on a keyboard. */
export interface Turn {
  pitch: number
  yaw: number
  roll: number
}

export const STILL: Turn = { pitch: 0, yaw: 0, roll: 0 }

/** A car's own axes in the world and its spin (rad/s), all in the game's axes. */
export interface Spin {
  forward: number[]
  right: number[]
  up: number[]
  spin: number[]
}

/** Level, facing +x (its right towards +y, as the game's left-handed axes have it), still. */
export const level = (): Spin => ({ forward: [1, 0, 0], right: [0, 1, 0], up: [0, 0, 1], spin: [0, 0, 0] })

export const copy = (s: Spin): Spin => ({ forward: [...s.forward], right: [...s.right], up: [...s.up], spin: [...s.spin] })

const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** One tick of air control on `s`, in place. */
export function step(s: Spin, t: Turn) {
  const { forward: f, right: r, up: u, spin: w } = s
  // RocketSim's directions: pitch about -right, yaw about up, roll about -forward.
  const wp = -dot(r, w)
  const wy = dot(u, w)
  const wr = -dot(f, w)
  const p = TORQUE[0] * t.pitch - DAMPING[0] * (1 - Math.abs(t.pitch)) * wp
  const y = TORQUE[1] * t.yaw - DAMPING[1] * (1 - Math.abs(t.yaw)) * wy
  const rl = TORQUE[2] * t.roll - DAMPING[2] * wr
  const k = TORQUE_SCALE * TICK
  for (let i = 0; i < 3; i++) w[i] += k * (-r[i] * p + u[i] * y - f[i] * rl)
  // Bullet turns the body by the new spin over the tick, exactly.
  const speed = Math.hypot(w[0], w[1], w[2])
  if (speed > 1e-9) {
    const angle = speed * TICK
    const ax = w[0] / speed
    const ay = w[1] / speed
    const az = w[2] / speed
    const c = Math.cos(angle)
    const sn = Math.sin(angle)
    for (const v of [f, r, u]) {
      const d = (ax * v[0] + ay * v[1] + az * v[2]) * (1 - c)
      const cx = ay * v[2] - az * v[1]
      const cy = az * v[0] - ax * v[2]
      const cz = ax * v[1] - ay * v[0]
      v[0] = v[0] * c + cx * sn + ax * d
      v[1] = v[1] * c + cy * sn + ay * d
      v[2] = v[2] * c + cz * sn + az * d
    }
    // The cap comes after the move, so a capped car turns a hair faster than the cap for one tick.
    if (speed > MAX_SPIN) for (let i = 0; i < 3; i++) w[i] *= MAX_SPIN / speed
  }
}

/** RLConst, in uu/s². */
const BOOST_ACCEL = 3175 / 3
const THROTTLE_ACCEL = 200 / 3
const GRAVITY = -650
const MAX_SPEED = 2300

/** A car flying: how it faces and spins, and where it is and how fast it goes (uu, uu/s). */
export interface Flight extends Spin {
  pos: number[]
  vel: number[]
  /** How long it's been boosting, in seconds, or -1 when it isn't: a boost lasts at least 0.1 s however short the press. */
  boosting: number
}

export const copyFlight = (s: Flight): Flight => ({ ...copy(s), pos: [...s.pos], vel: [...s.vel], boosting: s.boosting })

const BOOST_MIN_TIME = 0.1

/**
 * One tick of flight on `s`, in place: the boost and the throttle push along
 * the nose as it was at the start of the tick, gravity pulls down, Bullet moves
 * the car by the new speed and the speed cap comes after, as with the spin.
 * On a keyboard the throttle is W/S, the same keys as the pitch. Boost is
 * taken to never run out.
 */
export function fly(s: Flight, t: Turn, boost: boolean, throttle: number) {
  const f = s.forward
  // RocketSim's `_UpdateBoost`, with boost to spare.
  s.boosting = boost || (s.boosting >= 0 && s.boosting < BOOST_MIN_TIME) ? Math.fround(Math.max(0, s.boosting) + Math.fround(TICK)) : -1
  const push = (s.boosting >= 0 ? BOOST_ACCEL : 0) + THROTTLE_ACCEL * throttle
  const v = s.vel
  for (let i = 0; i < 3; i++) v[i] += (f[i] * push + (i === 2 ? GRAVITY : 0)) * TICK
  step(s, t)
  for (let i = 0; i < 3; i++) s.pos[i] += v[i] * TICK
  const speed = Math.hypot(v[0], v[1], v[2])
  if (speed > MAX_SPEED) for (let i = 0; i < 3; i++) v[i] *= MAX_SPEED / speed
}
