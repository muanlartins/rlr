import type { Replay, Track } from "./model"

/**
 * The path drawn between a replay's frames. A replay's rigid bodies are network snapshots: each frame's position and
 * velocity don't quite agree (the snapshot's moment isn't the frame's), so a curve through the positions shaped by the
 * recorded velocities wobbles. On two RLCS games the ball in free flight came out with ~210 m/s² of jitter on top of
 * gravity at 120 samples a second. This fuses both: each position is predicted from the one before with the
 * velocities, pulled towards the recorded one, forwards and backwards, and the two passes averaged (no lag); the curve's
 * tangents then come from the smoothed positions themselves. Measured on the same games: ~9 m/s², the path within
 * 0.1 m of the recorded points (median; 0.5 m at the 99th percentile). Where the velocity jumps (a touch, a bounce, a
 * bump) the prediction is dropped for the recorded point, so a touch stays where it happened.
 *
 * Only what's drawn uses it (`drawn`, `tangent` on the track, read by `poseAt`); the physics and the touches keep the
 * recorded `pos` and `vel`.
 */

/** How much of each step trusts the prediction over the recorded point. */
const TRUST = 0.92
/** A velocity change past this between two frames (m/s, gravity taken off for the ball) is a hit, not noise. */
const BALL_KICK = 3
const CAR_KICK = 4
/** Frames further apart than this (s) aren't joined (a goal replay's hole). */
const GAP = 0.2

export function smoothReplay(replay: Replay) {
  smoothTrack(replay.ball, replay.times, true)
  for (const car of replay.cars) smoothTrack(car, replay.times, false)
}

function smoothTrack(track: Track, times: Float32Array, ball: boolean) {
  const n = times.length
  const { pos, vel, present } = track
  const kick = ball ? BALL_KICK : CAR_KICK
  // Whether frame i follows on from i - 1 smoothly (both there, close in time, no hit between).
  const joined = new Uint8Array(n)
  for (let i = 1; i < n; i++) {
    const dt = times[i] - times[i - 1]
    if (!present[i] || !present[i - 1] || dt <= 0 || dt > GAP) continue
    const dx = vel[i * 3] - vel[i * 3 - 3]
    const dy = vel[i * 3 + 1] - vel[i * 3 - 2] + (ball ? 6.5 * dt : 0)
    const dz = vel[i * 3 + 2] - vel[i * 3 - 1]
    joined[i] = Math.hypot(dx, dy, dz) < kick ? 1 : 0
  }
  const forward = new Float32Array(n * 3)
  const backward = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      const a = i * 3 + k
      if (i > 0 && joined[i]) {
        const predicted = forward[a - 3] + ((vel[a - 3] + vel[a]) / 2) * (times[i] - times[i - 1])
        forward[a] = TRUST * predicted + (1 - TRUST) * pos[a]
      } else forward[a] = pos[a]
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let k = 0; k < 3; k++) {
      const a = i * 3 + k
      if (i < n - 1 && joined[i + 1]) {
        const predicted = backward[a + 3] - ((vel[a + 3] + vel[a]) / 2) * (times[i + 1] - times[i])
        backward[a] = TRUST * predicted + (1 - TRUST) * pos[a]
      } else backward[a] = pos[a]
    }
  }
  const drawn = new Float32Array(n * 3)
  for (let a = 0; a < n * 3; a++) drawn[a] = (forward[a] + backward[a]) / 2
  // Tangents across each frame from its smoothed neighbours; at a hit or an end, the recorded velocity on that side.
  const tangent = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    const before = i > 0 && joined[i]
    const after = i < n - 1 && joined[i + 1]
    for (let k = 0; k < 3; k++) {
      const a = i * 3 + k
      if (before && after) tangent[a] = (drawn[a + 3] - drawn[a - 3]) / (times[i + 1] - times[i - 1])
      else tangent[a] = vel[a]
    }
  }
  track.drawn = drawn
  track.tangent = tangent
}
