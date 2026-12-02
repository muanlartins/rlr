/**
 * Does rolling change where the ball goes? A car flies straight at a still
 * ball, nose first, at `SPEED`; only its roll differs from run to run, so its
 * path is the same every time. For each place the ball can be off the car's
 * line (`dy` to the right, `dz` up, uu, from the car's centre), on the page's
 * RocketSim: whether it touches, and the ball's way out (degrees right of the
 * car's way and up) and speed, for every roll.
 *
 *   node_modules/.bin/jiti tools/rotation/contact.ts
 */
import { Rs } from "../techniques/rs"

const rs = await Rs.create()
const wasm = (rs as unknown as { wasm: any }).wasm
const input = (rs as unknown as { input: number }).input

const SPEED = Number(process.env.SPEED ?? 1400)
const BALL = [0, 0, 600]
const BEFORE = 420
const T = BEFORE / SPEED
const RAD = Math.PI / 180

export interface Shot {
  touched: boolean
  right: number
  up: number
  speed: number
}

/** The car rolled `roll` degrees (0: roof up, 90: roof to the left), the ball `dy` right and `dz` up off its line. */
function shoot(roll: number, dy: number, dz: number): Shot {
  const c = Math.cos(roll * RAD)
  const s = Math.sin(roll * RAD)
  wasm._rs_renew_car(0)
  rs.ball(BALL[0], BALL[1], BALL[2])
  // Up a little so gravity brings it to the ball's line just as it gets there.
  const pos = [BALL[0] - BEFORE, BALL[1] - dy, BALL[2] - dz - 0.5 * 650 * T * T]
  const vel = [SPEED, 0, 650 * T]
  wasm.HEAPF32.set([...pos, 1, 0, 0, 0, c, s, 0, -s, c, ...vel, 0, 0, 0, 100, 1, 1, 0, 5, 0], input / 4)
  wasm._rs_set_car(0, input)
  wasm._rs_controls(0, 0, 0, 0, 0, 0, 0, 0, 0)
  for (let tick = 0; tick < 60; tick++) {
    wasm._rs_step(1)
    if (rs.touched() >= 0) {
      wasm._rs_step(2)
      const v = rs.ballState().vel
      return { touched: true, right: Math.atan2(v[1], v[0]) / RAD, up: Math.atan2(v[2], Math.hypot(v[0], v[1])) / RAD, speed: Math.hypot(...v) }
    }
  }
  return { touched: false, right: 0, up: 0, speed: 0 }
}

const ROLLS = [...Array(24)].map((_, i) => i * 15)
const rows: string[] = []
for (const dz of [90, 60, 30, 0, -30, -60, -90])
  for (const dy of [0, 30, 60, 90, 120, 150]) {
    const shots = ROLLS.map((roll) => ({ roll, ...shoot(roll, dy, dz) }))
    const hit = shots.filter((x) => x.touched)
    if (!hit.length) {
      rows.push(`dy ${dy} dz ${dz}: never touches`)
      continue
    }
    const span = (k: "right" | "up" | "speed") => `${Math.min(...hit.map((x) => x[k])).toFixed(0)}…${Math.max(...hit.map((x) => x[k])).toFixed(0)}`
    const misses = shots.filter((x) => !x.touched).map((x) => x.roll)
    rows.push(
      `dy ${dy} dz ${dz}: touches at ${hit.length}/24 rolls${misses.length ? ` (misses at ${misses.join(",")})` : ""}; right ${span("right")}°, up ${span("up")}°, speed ${span("speed")}`,
    )
    if (process.env.ALL)
      for (const x of shots) rows.push(`   roll ${x.roll}: ${x.touched ? `right ${x.right.toFixed(1)} up ${x.up.toFixed(1)} speed ${x.speed.toFixed(0)}` : "miss"}`)
  }
console.log(rows.join("\n"))
