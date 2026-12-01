/**
 * Ways to the ball from the back centre kickoff on the keyboard and mouse,
 * as search templates: each is scored by when the car's middle crosses the
 * finish line where its nose would meet the ball (to a fraction of a tick),
 * landed and on its wheels, plus a tick for every 10 uu off the straight line
 * past 25 and every 0.02 rad the nose points off the ball past 0.05. The ball
 * itself is moved out of the way, so a run never hits it.
 *
 * Once the car is back on its wheels the player aims at the ball, as anyone
 * would: after `REACT` ticks, a tap of left or right on each tick the nose
 * points more than `AIM` rad off the ball's middle. Those taps are the
 * player's own, not the recipe's; `aimed` keeps the last run's, to show.
 */
import { mirror, type Hold, type Key } from "../../src/techniques/keys"
import type { Param, Template } from "./search"

export const FOREVER = 100000
/** Where the car's middle is as its nose meets a ball on its spot (measured: 158 uu from the ball's middle). */
const FINISH = 158

/** Ticks from landing until the player starts aiming (50 ms). */
const REACT = 6
/** How far off the ball the nose points before a tap, in radians. */
const AIM = 0.012

export interface Spot {
  x: number
  y: number
  yaw: number
}

export const BACK_CENTRE: Spot = { x: 0, y: -4608, yaw: Math.PI / 2 }
/** The diagonal kickoff on the driver's right (the game's -x); the left one is its mirror. */
export const DIAGONAL: Spot = { x: -2048, y: -2560, yaw: Math.PI / 4 }

export const SPOTS = { centre: BACK_CENTRE, diagonal: DIAGONAL }
export type SpotName = keyof typeof SPOTS

/** The kickoff's boost, a third of the tank. */
export const KICKOFF_BOOST = 100 / 3

/** `key` held from `from` for `length` ticks; nothing if the length is 0. */
export const hold = (key: Key, from: number, length: number): Hold[] => (length > 0 ? [{ key, from: Math.max(0, from), to: Math.max(0, from) + length }] : [])

export interface Way {
  name: string
  params: Param[]
  seed: number[]
  /** Other places to start searching from. */
  starts?: number[][]
  /** Params that are a hold's length: the pruning tries each at 0. */
  optional?: string[]
  /** See `Template.jitter`. */
  jitter?: string[]
  /** It aims at the ball from the start, not only after a landing (it never jumps). */
  aimAlways?: boolean
  build(p: Record<string, number>): Hold[]
  /** The ticks the page names when it splits the technique into parts: the first jump, the flip, ... */
  marks?(p: Record<string, number>): Record<string, number>
}

export type KickoffTemplate = Template & { optional: string[]; aimed: Hold[] }

export function kickoff(way: Way, spot = BACK_CENTRE, boost = KICKOFF_BOOST): KickoffTemplate {
  let leftGround = -1
  let landed = -1
  let before = Infinity
  const template: KickoffTemplate = {
    ...way,
    optional: way.optional ?? [],
    aimed: [],
    drive: (tick, controls, car) => {
      // Only once it has jumped and landed: before that, any steering is the recipe's.
      if (!car || !car.onGround || controls.steer !== 0 || controls.jump) return controls
      if (way.aimAlways ? tick < REACT : landed < 0 || tick < landed + REACT) return controls
      // The ball's middle seen from the car: ahead along its nose, and to its right.
      const to = [-car.pos[0], -car.pos[1]]
      const angle = Math.atan2(to[0] * car.right[0] + to[1] * car.right[1], to[0] * car.forward[0] + to[1] * car.forward[1])
      if (Math.abs(angle) < AIM) return controls
      const turn = Math.sign(angle)
      const key = turn > 0 ? "right" : "left"
      const last = template.aimed[template.aimed.length - 1]
      if (last && last.key === key && last.to === tick) last.to = tick + 1
      else template.aimed.push({ key, from: tick, to: tick + 1, free: true })
      return { ...controls, steer: turn, yaw: turn }
    },
    setup: (rs) => {
      leftGround = landed = -1
      template.aimed = []
      before = Infinity
      rs.kickoff(spot.x, spot.y, spot.yaw, boost)
      rs.ball(3000, 4000, 93)
    },
    ticks: 420,
    judge: (_rs, tick, car) => {
      if (!car.onGround && leftGround < 0) leftGround = tick
      if (car.onGround && leftGround >= 0 && landed < 0) landed = tick
      const distance = Math.hypot(car.pos[0], car.pos[1])
      const was = before
      before = distance
      if (distance > FINISH) return undefined
      // The tick's end is `tick + 1`; the line was crossed part of the way through it.
      const time = tick + 1 - (FINISH - distance) / (was - distance)
      const length = Math.hypot(spot.x, spot.y)
      const side = Math.abs((car.pos[0] - spot.x) * -spot.y - (car.pos[1] - spot.y) * -spot.x) / length
      const askew = Math.abs(Math.atan2(car.forward[0] * -car.pos[1] - car.forward[1] * -car.pos[0], car.forward[0] * -car.pos[0] + car.forward[1] * -car.pos[1]))
      let cost = time + Math.max(0, side - 25) / 10 + Math.max(0, askew - 0.05) * 50
      const jumped = leftGround >= 0
      const wheels = !jumped || (landed >= 0 && car.onGround)
      if (!wheels) cost += 60
      return {
        cost,
        notes: {
          time: +time.toFixed(2),
          fair: wheels && side < 60 && askew < 0.12,
          side: Math.round(side),
          askew: +askew.toFixed(3),
          leftGround,
          landed,
          speed: Math.round(Math.hypot(...car.vel)),
          boost: Math.round(car.boost),
        },
      }
    },
    timeout: () => ({ cost: 1000, notes: { time: "never" } }),
  }
  return template
}

/** Boost and throttle all the way: what every flip is measured against. */
export const boostOnly: Way = {
  name: "boost",
  params: [{ name: "none", lo: 0, hi: 0 }],
  seed: [0],
  aimAlways: true,
  build: () => [...hold("boost", 0, FOREVER), ...hold("forward", 0, FOREVER)],
}

/** A plain front flip, letting go of boost while the car turns over (boosting into the floor is wasted). */
export const frontFlip: Way = {
  name: "front-flip",
  params: [
    { name: "jump", lo: 0, hi: 160 },
    { name: "jumpFor", lo: 3, hi: 24 },
    { name: "flipGap", lo: 1, hi: 30 },
    { name: "boostOffAfter", lo: 0, hi: 40 },
    { name: "boostOffFor", lo: 0, hi: 120 },
  ],
  seed: [105, 11, 4, 29, 64],
  jitter: ["jumpFor", "flipGap"],
  build: (p) => {
    const flip = p.jump + p.jumpFor + p.flipGap
    const off = flip + p.boostOffAfter
    return [
      ...hold("forward", 0, FOREVER),
      ...hold("boost", 0, p.boostOffFor ? off : FOREVER),
      ...hold("boost", off + p.boostOffFor, FOREVER),
      ...hold("jump", p.jump, p.jumpFor),
      ...hold("jump", flip, 4),
    ]
  },
}

/**
 * The front flip cancelled at once: flipped straight ahead with forward, then
 * back held so the nose never goes down, boosting all along.
 */
export const frontCancel: Way = {
  name: "front-cancel",
  params: [
    { name: "jump", lo: 0, hi: 120 },
    { name: "jumpFor", lo: 3, hi: 24 },
    { name: "flipGap", lo: 1, hi: 30 },
    { name: "cancelAfter", lo: 0, hi: 12 },
    { name: "cancelFor", lo: 1, hi: 110 },
  ],
  seed: [52, 4, 1, 0, 78],
  starts: [[47, 3, 3, 0, 78]],
  jitter: ["jumpFor", "flipGap", "cancelAfter"],
  build: (p) => {
    const flip = p.jump + p.jumpFor + p.flipGap
    const cancel = flip + 1 + p.cancelAfter
    return [
      ...hold("boost", 0, FOREVER),
      ...hold("forward", 0, cancel),
      ...hold("back", cancel, p.cancelFor),
      ...hold("forward", cancel + p.cancelFor, FOREVER),
      ...hold("jump", p.jump, p.jumpFor),
      ...hold("jump", flip, 4),
    ]
  },
  marks: (p) => flipMarks(p),
}

function flipMarks(p: Record<string, number>) {
  const flip = p.jump + p.jumpFor + p.flipGap
  const cancel = flip + 1 + p.cancelAfter
  return { jump: p.jump, flip, cancel, recover: cancel + p.cancelFor }
}

/**
 * The speedflip to the left, as it's done on the keyboard: angled on the ground (right, or left with
 * `angleSame`), directional air roll left held from the start (it does nothing on the ground), flipped with forward alone (the roll
 * makes the flip diagonal: the game reads yaw and roll together for its direction, so forward and air roll
 * left is the same 45° flip as forward and left), cancelled with back, the roll kept on to come round onto
 * the wheels, then the heading put straight in the air and after landing. Left and right stay free for
 * steering, and are never down on the flip's tick, which would turn the flip.
 */
export const speedflip: Way = {
  name: "speedflip",
  params: [
    { name: "angleFrom", lo: 0, hi: 30 },
    { name: "angleFor", lo: 0, hi: 40 },
    { name: "jump", lo: 0, hi: 120 },
    { name: "jumpFor", lo: 3, hi: 24 },
    { name: "flipGap", lo: 1, hi: 30 },
    { name: "rollFor", lo: 1, hi: 150 },
    { name: "cancelAfter", lo: 0, hi: 12 },
    { name: "cancelFor", lo: 1, hi: 110 },
    { name: "counterAfter", lo: 0, hi: 40 },
    { name: "counterFor", lo: 0, hi: 40 },
    { name: "yawKey", lo: 0, hi: 2 },
    { name: "yawAfter", lo: 1, hi: 80 },
    { name: "yawFor", lo: 0, hi: 60 },
    { name: "fixKey", lo: 0, hi: 2 },
    { name: "fixAfter", lo: 20, hi: 160 },
    { name: "fixFor", lo: 0, hi: 30 },
    { name: "angleSame", lo: 0, hi: 1 },
  ],
  seed: [0, 18, 58, 4, 1, 80, 0, 78, 0, 0, 2, 22, 22, 2, 50, 30, 0],
  starts: [
    [0, 18, 58, 4, 1, 70, 0, 78, 0, 0, 0, 22, 0, 2, 60, 10, 0],
    [10, 14, 57, 5, 1, 90, 0, 77, 5, 10, 2, 18, 24, 1, 54, 17, 0],
    [0, 16, 60, 5, 1, 60, 0, 78, 0, 0, 1, 20, 16, 2, 47, 29, 1],
    [23, 13, 56, 5, 1, 100, 0, 77, 0, 0, 2, 21, 26, 1, 61, 6, 0],
    [0, 19, 64, 3, 3, 50, 9, 69, 0, 20, 2, 1, 11, 2, 28, 16, 0],
  ],
  optional: ["angleFor", "counterFor", "yawFor", "fixFor"],
  jitter: ["jumpFor", "flipGap", "cancelAfter"],
  build: (p) => {
    const flip = p.jump + p.jumpFor + p.flipGap
    const cancel = flip + 1 + p.cancelAfter
    // From the start: on the ground the air roll does nothing, so it's one less thing to time.
    const rollTo = flip + p.rollFor
    const side = (n: number): Key => (n === 1 ? "left" : "right")
    // Left or right down on the flip's tick would turn the flip off the diagonal.
    const angleFor = Math.max(0, Math.min(p.angleFor, flip - p.angleFrom))
    return [
      ...hold("boost", 0, FOREVER),
      ...hold("forward", 0, cancel),
      ...hold("back", cancel, p.cancelFor),
      ...hold("forward", cancel + p.cancelFor, FOREVER),
      ...hold(p.angleSame ? "left" : "right", p.angleFrom, angleFor),
      ...hold("jump", p.jump, p.jumpFor),
      ...hold("jump", flip, 4),
      ...hold("rollLeft", 0, rollTo),
      ...hold("rollRight", rollTo + p.counterAfter, p.counterFor),
      ...(p.yawKey ? hold(side(p.yawKey), flip + p.yawAfter, p.yawFor) : []),
      ...(p.fixKey ? hold(side(p.fixKey), flip + p.fixAfter, p.fixFor) : []),
    ]
  },
  marks: (p) => flipMarks(p),
}

/** The same speedflip to the right: everything mirrored (only worth its own search off the centre). */
export const speedflipRight: Way = { ...speedflip, name: "speedflip-right", build: (p) => mirror(speedflip.build(p)) }
