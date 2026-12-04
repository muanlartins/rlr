/**
 * One shot on the page's RocketSim: a car comes at a still ball along +x and
 * hits it; what comes out is the ball's speed as it leaves the car and where on
 * the car it was touched. Game units (uu, Z up, left-handed: a car facing +x has
 * its right towards +y).
 *
 * The speed the game shows after a goal is km/h: uu/s × 0.036.
 */
import { Rs } from "../techniques/rs"

export const KMH = 0.036
const RAD = Math.PI / 180
const GRAVITY = 650

/** The Octane's hitbox (RocketSim's CarConfig): size and its centre's offset from the centre of mass. */
export const HITBOX = { half: [120.507 / 2, 86.6994 / 2, 38.6591 / 2], offset: [13.8757, 0, 20.755] }

export interface Shot {
  /** "chao": the car drives at the ball on its wheels; "ar": it flies at it, already off the ground. */
  mode: "chao" | "ar"
  /** The car's speed coming in, uu/s. */
  speed: number
  /** The ball's centre: height (uu, 93 rests on the floor) and how far it is right of the car's line. */
  ballZ: number
  dy: number
  /** In the air: how far the ball is above the car's centre of mass when they meet (the car's line). */
  dz: number
  /** The ball moving at the car (uu/s, along -x): a ball coming back at you. */
  ballVel: number
  /** In the air: the car's nose turned off its way, degrees (up, right) and its roll (degrees, roof to the left). */
  pitch0: number
  yaw0: number
  roll0: number
  /** On the ground: the tick the jump is pressed (-1: no jump) and for how many ticks it's held. */
  jumpTick: number
  jumpHold: number
  /** Air control held from `rotTick` (-1: none): pitch, yaw and roll, each -1..1. */
  rotTick: number
  rotPitch: number
  rotYaw: number
  rotRoll: number
  /** The flip's tick (-1: no flip) and its direction: forward (1 is nose down) and to the right. */
  flipTick: number
  flipFwd: number
  flipSide: number
  /** On the ground: steering from `steerTick` (-1: none), -1..1, with powerslide or not. */
  steerTick: number
  steer: number
  slide: boolean
  /** Boost held all the way. */
  boost: boolean
}

export const BASE: Shot = {
  mode: "chao", speed: 2300, ballZ: 93.15, dy: 0, dz: 0, ballVel: 0,
  pitch0: 0, yaw0: 0, roll0: 0,
  jumpTick: -1, jumpHold: 10,
  rotTick: -1, rotPitch: 0, rotYaw: 0, rotRoll: 0,
  flipTick: -1, flipFwd: 1, flipSide: 0,
  steerTick: -1, steer: 0, slide: false,
  boost: true,
}

/** How far before the ball the car starts, and so the tick it would reach it going straight. */
export function approach(shot: Shot) {
  const distance = shot.mode === "chao" ? 1800 : 700
  const reach = distance - (shot.mode === "chao" ? 150 : 110)
  return { distance, ticks: Math.round((reach / (shot.speed + shot.ballVel)) * 120) }
}

export interface Result {
  touched: boolean
  /** The ball's speed as the car last let go of it, uu/s. */
  speed: number
  kmh: number
  /** Its way out: degrees right of the car's way and up. */
  right: number
  up: number
  /** The first touch: the tick, the car's speed and spin there, and the point on the car (its hitbox, car axes, from its centre). */
  tick: number
  carSpeed: number
  spin: number
  /** The touching point's own speed (the car's speed plus its spin's), uu/s. */
  pointSpeed: number
  point: [number, number, number]
  region: string
  touches: number
  /** At the first touch, as the tick began (game units): the touching point, the car's centre of mass and the ball's centre. */
  contact: number[]
  com: number[]
  ball: number[]
}

/** What a tick was, for drawing: the car and the ball after it, and what was pressed. */
export interface Frame {
  car: { pos: number[]; forward: number[]; right: number[]; up: number[] }
  ball: number[]
  controls: { throttle: number; steer: number; pitch: number; yaw: number; roll: number; jump: boolean; boost: boolean; handbrake: boolean }
}

let rs: Rs
let wasm: any
let input = 0

export async function setup() {
  rs = await Rs.create()
  wasm = (rs as unknown as { wasm: any }).wasm
  input = (rs as unknown as { input: number }).input
}

const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/** The car's axes for its nose turned up `pitch`, right `yaw` and rolled `roll`, degrees (forward, right, up). */
function axes(pitch: number, yaw: number, roll: number) {
  const [cp, sp, cy, sy, cr, sr] = [Math.cos(pitch * RAD), Math.sin(pitch * RAD), Math.cos(yaw * RAD), Math.sin(yaw * RAD), Math.cos(roll * RAD), Math.sin(roll * RAD)]
  const forward = [cp * cy, cp * sy, sp]
  const right0 = [-sy, cy, 0]
  const up0 = cross(right0, forward).map((v) => -v)
  // Roll turns the roof towards the left (towards -right).
  const up = up0.map((v, i) => cr * v - sr * right0[i])
  const right = right0.map((v, i) => cr * v + sr * up0[i])
  return { forward, right, up }
}

/** Where a point on the hitbox is, by face: what a player would call it. */
export function regionOf(local: number[]): string {
  const near = (i: number) => Math.abs(local[i]) / HITBOX.half[i] > 0.85
  const parts: string[] = []
  if (near(0)) parts.push(local[0] > 0 ? "frente" : "traseira")
  if (near(2)) parts.push(local[2] > 0 ? "teto" : "fundo")
  if (near(1)) parts.push(local[1] > 0 ? "direita" : "esquerda")
  if (!parts.length) return "dentro"
  if (parts.length === 1) return parts[0]
  return (parts.length === 3 ? "canto " : "quina ") + parts.join("-")
}

export function shoot(shot: Shot, record?: Frame[]): Result {
  const { distance, ticks: arrive } = approach(shot)
  wasm._rs_renew_car(0)
  const ballPos = [0, shot.dy, shot.ballZ]
  if (shot.mode === "chao") {
    const still = [-distance, 0, 17, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 100, 0, 0, 0, 0, 0]
    wasm.HEAPF32.set(still, input / 4)
    wasm._rs_set_car(0, input)
    wasm._rs_controls(0, 0, 0, 0, 0, 0, 0, 0, 0)
    wasm._rs_step(30)
    still[12] = shot.speed
    wasm.HEAPF32.set(still, input / 4)
    wasm._rs_set_car(0, input)
  } else {
    // Up a little so that gravity brings it to the ball's line as it gets there.
    const t = distance / shot.speed
    const { forward, right, up } = axes(shot.pitch0, shot.yaw0, shot.roll0)
    const state = [-distance, 0, shot.ballZ - shot.dz - 0.5 * GRAVITY * t * t, ...forward, ...right, ...up, shot.speed, 0, GRAVITY * t, 0, 0, 0, 100, 1, 0, 0, 0.3, 0]
    wasm.HEAPF32.set(state, input / 4)
    wasm._rs_set_car(0, input)
  }
  wasm.HEAPF32.set([...ballPos, 1, 0, 0, 0, 1, 0, 0, 0, 1, -shot.ballVel, 0, 0, 0, 0, 0], input / 4)
  wasm._rs_set_ball(input)

  let first = -1
  let firstCar: ReturnType<Rs["car"]> | null = null
  let firstBall: number[] = []
  let last = -1
  let touches = 0
  const speeds: number[][] = []
  const end = arrive + 90
  for (let tick = 0; tick < end; tick++) {
    const car = rs.car()
    const c = { throttle: 0, steer: 0, pitch: 0, yaw: 0, roll: 0, jump: false, boost: false, handbrake: false }
    if (shot.mode === "chao") {
      const v = Math.hypot(car.vel[0], car.vel[1])
      // Below the throttle's 1410 it lets go of the gas once there, so the car keeps the speed asked.
      c.throttle = shot.speed < 1400 && v > shot.speed ? 0 : 1
      // Boost held at full speed too, as a player does (it only holds 2300 there); without it, the throttle's 1410.
      c.boost = shot.boost && (shot.speed >= 2300 || (tick > shot.jumpTick && shot.jumpTick >= 0) || v < shot.speed - 5)
      if (shot.jumpTick >= 0 && tick >= shot.jumpTick && tick < shot.jumpTick + shot.jumpHold) c.jump = true
      if (shot.steerTick >= 0 && tick >= shot.steerTick) {
        c.steer = shot.steer
        c.handbrake = shot.slide
      }
    } else c.boost = shot.boost
    if (shot.rotTick >= 0 && tick >= shot.rotTick) {
      c.pitch = shot.rotPitch
      c.yaw = shot.rotYaw
      c.roll = shot.rotRoll
    }
    if (shot.flipTick >= 0 && tick >= shot.flipTick) {
      // The flip's direction held from its press on, as a player keeps the keys down through it.
      c.pitch = -shot.flipFwd
      c.yaw = shot.flipSide
      c.roll = 0
      if (tick === shot.flipTick) c.jump = true
    }
    rs.controls(c)
    const before = rs.touched()
    const ballBefore = rs.ballState().pos
    rs.step()
    const now = rs.touched()
    const ball = rs.ballState()
    speeds[tick] = ball.vel
    if (record) {
      const after = rs.car()
      record.push({ car: { pos: after.pos, forward: after.forward, right: after.right, up: after.up }, ball: ball.pos, controls: c })
    }
    if (now >= 0 && now !== before) {
      touches++
      last = tick
      if (first < 0) {
        first = tick
        // As they were as the tick began: the touch is inside it.
        firstCar = car
        firstBall = ballBefore
      }
    }
    if (first >= 0 && (record ? tick >= first + 60 : tick > last + 20)) break
  }
  if (first < 0 || !firstCar) return { touched: false, speed: 0, kmh: 0, right: 0, up: 0, tick: -1, carSpeed: 0, spin: 0, pointSpeed: 0, point: [0, 0, 0], region: "", touches: 0, contact: [], com: [], ball: [] }
  // The ball's speed a tick after the car last pushed it (the push is added at the end of a tick).
  const v = speeds[Math.min(last + 1, speeds.length - 1)] ?? speeds[last]
  const car = firstCar
  const centre = [0, 1, 2].map((i) => car.pos[i] + car.forward[i] * HITBOX.offset[0] + car.up[i] * HITBOX.offset[2])
  const d = [0, 1, 2].map((i) => firstBall[i] - centre[i])
  const local = [dot(d, car.forward), dot(d, car.right), dot(d, car.up)].map((x, i) => Math.max(-HITBOX.half[i], Math.min(HITBOX.half[i], x)))
  const world = [0, 1, 2].map((i) => centre[i] + car.forward[i] * local[0] + car.right[i] * local[1] + car.up[i] * local[2])
  const r = world.map((x, i) => x - car.pos[i])
  const spinVel = cross(car.spin, r)
  const pointVel = car.vel.map((x, i) => x + spinVel[i])
  const speed = Math.hypot(...v)
  return {
    touched: true,
    speed,
    kmh: speed * KMH,
    right: Math.atan2(v[1], v[0]) / RAD,
    up: Math.atan2(v[2], Math.hypot(v[0], v[1])) / RAD,
    tick: first,
    carSpeed: Math.hypot(...car.vel),
    spin: Math.hypot(...car.spin),
    pointSpeed: Math.hypot(...pointVel),
    point: local as [number, number, number],
    region: regionOf(local),
    touches,
    contact: world,
    com: car.pos,
    ball: firstBall,
  }
}
