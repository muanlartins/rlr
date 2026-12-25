/**
 * A technique on the physics, no React: watching the recipe play itself, or
 * trying it with your own keys, timed tick by tick from your first press.
 * Practising one part (a `Span`), the keys that aren't yours are the recipe's.
 * Each run starts from a kickoff spot with the kickoff's boost and ends at the
 * same finish line the search scored (`tools/techniques/kickoff.ts`): the
 * car's middle 158 uu from the ball's, about where its nose meets the ball.
 */
import { Quaternion, Vector3 } from "three"
import type { KeyAction } from "../physics/bindings"
import { IDLE, ON_GROUND, type BodyState, type CarState, type Sim } from "../physics/sim"
import { owns, type Span } from "./catalog"
import { controlsFor, keysAt, KEYS, type Hold, type Key } from "./keys"
import { BOOST } from "./recipes"

/** Where the finish line is from the ball's middle, in metres (scene space). */
const FINISH = 1.58
/** Ticks the car rests on its spot before a run, as in the search. */
const SETTLE = 30
/** A try that hasn't arrived by then (8 s) is over. */
const GIVE_UP = 960
/** How long the car keeps going after the finish line before the next try or loop, in ticks. */
const AFTER = 90
/** Aiming at the ball when the page drives after landing, as the search does: ticks to react, and how far off before a tap (rad). */
const REACT = 6
const AIM = 0.012
/** A key the recipe holds as your part starts stays the recipe's until you press it, from this many ticks before. */
const TAKE = 12
/** How long past the end of your part the page waits for its last press before taking over anyway (150 ms). */
const LATE = 18

export interface Spot {
  x: number
  y: number
  yaw: number
}

/** A run from a moment of a replay instead of a kickoff spot: the car (and ball) as they were, for so many ticks. */
export interface Start {
  car: CarState
  ball?: BodyState
  ticks: number
}

/** Where the ball goes when a run from a replay's moment has none to put: far off, out of the way. */
const AWAY: BodyState = { pos: new Vector3(0, 30, 0), quat: new Quaternion(), vel: new Vector3(), spin: new Vector3() }

/** Waiting for your first press (`ready`), going (`running`), or past the line (`after`). */
export type Phase = "ready" | "running" | "after"

export interface Arrival {
  /** Ticks from the first press (or the recipe's start) to the finish line, to a fraction of a tick. */
  time: number
  /** How far off the straight line to the ball, uu. */
  side: number
  /** Whether it landed on its wheels before the line. */
  landed: boolean
}

/** One tick of the car, for drawing the recipe's run as a ghost. */
export interface Pose {
  pos: Vector3
  quat: Quaternion
}

const at = new Vector3()
const turned = new Quaternion()
const forward = new Vector3()
const right = new Vector3()

export class Attempt {
  phase: Phase = "ready"
  /** Ticks since the start of the run. */
  tick = 0
  steer = 0
  /** Your keys on each tick of the try, from the first press. */
  keys: Set<Key>[] = []
  arrival?: Arrival
  /** Counts runs, so the page knows when one ended. */
  runs = 0
  private before = Infinity
  private jumped = false
  private landed = false
  private landedAt = -1
  private afterFor = 0
  /** The recipe's own holds, without the aiming taps of its run. */
  private timed: Hold[]
  /** When each of your keys last went down. */
  private pressed = new Map<Key, number>()
  private was = new Set<Key>()
  /** Your part's last press in the recipe (the jump, the cancel), which hands the rest back to the page. */
  private last?: { tick: number; key: Key }
  /** The tick the page took the keys back on, and how far behind (or ahead of) the recipe you were then. */
  private handed?: number
  private offset = 0

  constructor(
    private sim: Sim,
    /** The recipe's holds, played while watching and for the keys that aren't yours. */
    public holds: Hold[],
    /** The recipe plays itself (watching) or waits for your keys (trying). */
    public watching: boolean,
    private spot: Spot,
    /** Your part; all of it if not given. */
    private span: Span = { keys: "all", from: 0, to: Infinity },
    /** Run from a replay's moment rather than the spot, and only so long. */
    private start?: Start,
  ) {
    this.timed = holds.filter((hold) => !hold.free)
    if (span.to < Infinity && !watching) {
      for (const hold of this.timed) {
        if (hold.from < span.from || hold.from >= span.to || !owns(span, hold.key, hold.from)) continue
        if (!this.last || hold.from > this.last.tick) this.last = { tick: hold.from, key: hold.key }
      }
    }
    this.reset()
  }

  /**
   * A brand new car on its spot with the kickoff's boost, the ball and pads as at a kickoff, exactly as the
   * search starts each run (`tools/techniques/rs.ts`): new, since a car's state leaves its suspension as it
   * was, which moves takeoff by a tick; resting `SETTLE` ticks and put back, to sit on its wheels.
   */
  reset() {
    this.sim.renewCar(0)
    this.sim.kickoff(0)
    if (this.start) {
      this.sim.setBall(this.start.ball ?? AWAY)
      this.sim.setCar(0, this.start.car)
    } else {
      this.place()
      this.sim.controls(0, IDLE)
      this.sim.step(SETTLE)
      this.place()
    }
    this.sim.settle()
    this.phase = this.watching ? "running" : "ready"
    this.tick = 0
    this.steer = 0
    this.keys = []
    this.before = Infinity
    this.jumped = this.landed = false
    this.landedAt = -1
    this.afterFor = 0
    this.pressed.clear()
    this.was = new Set()
    this.handed = undefined
    this.offset = 0
  }

  private place() {
    this.sim.setCar(0, {
      pos: new Vector3(this.spot.x / 100, 0.17, this.spot.y / 100),
      // The game's yaw about its Z (scene Y), the other way round in the scene's right-handed axes.
      quat: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -this.spot.yaw),
      vel: new Vector3(),
      spin: new Vector3(),
      boost: BOOST,
      jumped: false,
      doubleJumped: false,
      flipped: false,
      sinceJump: 0,
      off: false,
    })
  }

  /** One tick: the recipe's keys while watching, else yours (the recipe's for the keys that aren't yours now). */
  step(held: Set<KeyAction>) {
    if (this.phase === "ready") {
      const mine = pick(held)
      if (!mine.size) return
      this.phase = "running"
      this.arrival = undefined
    }
    let down: Set<Key>
    if (this.watching) down = keysAt(this.holds, this.tick)
    else {
      const mine = pick(held)
      for (const key of mine) if (!this.was.has(key)) this.pressed.set(key, this.tick)
      this.was = mine
      if (this.phase === "running") this.keys.push(mine)
      this.handOver()
      down = this.merged(mine)
    }
    const controls = controlsFor(down)
    if (!this.watching && !down.has("left") && !down.has("right") && !this.yours("left")) this.aim(controls)
    this.steer = controls.steer
    this.sim.controls(0, controls)
    this.sim.step()
    this.tick++
    if (this.phase === "running") this.judge()
    else if (++this.afterFor >= AFTER) {
      this.runs++
      this.reset()
    }
  }

  /**
   * Your part ends on its last press (the jump, the cancel), early or late, not on the recipe's tick: from the
   * tick after it the page plays on from that point of the recipe, so being a little late doesn't land you in
   * the middle of the recipe's next move. Pressed nowhere near, the page takes over `LATE` ticks past the end.
   */
  private handOver() {
    const last = this.last
    if (!last || this.handed !== undefined || this.tick < this.span.from) return
    const at = this.pressed.get(last.key)
    if (at !== undefined && at >= Math.max(this.span.from, last.tick - 30) && this.tick > at) {
      this.handed = this.tick
      this.offset = at - last.tick
    } else if (this.tick >= this.span.to + LATE) {
      this.handed = this.tick
      this.offset = this.tick - this.span.to
    }
  }

  /** Whether a key is yours on this tick: in your part, and until it's handed back to the page. */
  private yours(key: Key) {
    if (this.watching) return false
    if (this.handed !== undefined) return false
    if (!this.last) return owns(this.span, key, this.tick)
    return (this.span.keys === "all" || this.span.keys.has(key)) && this.tick >= this.span.from
  }

  /**
   * Your keys where they're yours, the recipe's elsewhere (from where you are in it, once it's handed back).
   * One the recipe holds down as your part starts stays down for you until you press it yourself (or the
   * recipe lets go), so taking over needn't be to the tick.
   */
  private merged(mine: Set<Key>): Set<Key> {
    if (this.span.keys === "all" && this.span.from === 0 && !this.last) return mine
    const recipe = keysAt(this.timed, this.tick - this.offset)
    const atStart = keysAt(this.timed, this.span.from)
    const down = new Set<Key>()
    for (const key of KEYS) {
      let on: boolean
      if (!this.yours(key)) on = recipe.has(key)
      else if (atStart.has(key) && recipe.has(key) && (this.pressed.get(key) ?? -Infinity) < this.span.from - TAKE) on = true
      else on = mine.has(key)
      if (on) down.add(key)
    }
    return down
  }

  /** Once landed after a jump, a tap to the side whenever the nose is off the ball, as the search's player does. */
  private aim(controls: ReturnType<typeof controlsFor>) {
    if (this.landedAt < 0 || this.tick < this.landedAt + REACT || controls.jump) return
    // Only on the wheels: in the air a tap to the side would turn the car (and any flip) its own way.
    if ((this.sim.carFlags(0) & ON_GROUND) === 0) return
    this.sim.car(0, 1, at, turned)
    forward.set(1, 0, 0).applyQuaternion(turned)
    // The car's right, its own +y in the game's axes, is scene +z in its own frame.
    right.set(0, 0, 1).applyQuaternion(turned)
    const angle = Math.atan2(-at.x * right.x - at.z * right.z, -at.x * forward.x - at.z * forward.z)
    if (Math.abs(angle) < AIM) return
    controls.steer = controls.yaw = Math.sign(angle)
  }

  private judge() {
    const flags = this.sim.carFlags(0)
    const grounded = (flags & ON_GROUND) !== 0
    if (!grounded) this.jumped = true
    else if (this.jumped && !this.landed) {
      this.landed = true
      this.landedAt = this.tick
    }
    this.sim.car(0, 1, at, turned)
    const distance = Math.hypot(at.x, at.z)
    const was = this.before
    this.before = distance
    // A run from a replay's moment has no ball at the middle to reach: it just runs its length.
    if (!this.start && distance <= FINISH && was > FINISH) {
      // Off the straight line from the spot to the ball's middle (the origin).
      const sx = this.spot.x / 100
      const sz = this.spot.y / 100
      const side = (Math.abs((at.x - sx) * -sz - (at.z - sz) * -sx) / Math.hypot(sx, sz)) * 100
      this.arrival = { time: this.tick - (FINISH - distance) / (was - distance), side, landed: !this.jumped || (this.landed && grounded) }
      this.phase = "after"
    } else if (this.tick >= (this.start?.ticks ?? GIVE_UP)) {
      this.phase = "after"
      this.afterFor = AFTER
    }
  }
}

const KEY_SET = new Set<string>(KEYS)

function pick(held: Set<KeyAction>): Set<Key> {
  const keys = new Set<Key>()
  for (const action of held) if (KEY_SET.has(action)) keys.add(action as Key)
  return keys
}

/** The recipe's run tick by tick, played once on `sim` (which is left at a fresh start). */
export function ghostOf(sim: Sim, holds: Hold[], ticks: number, spot: Spot, start?: Start): Pose[] {
  const attempt = new Attempt(sim, holds, true, spot, undefined, start && { ...start, ticks: Math.max(start.ticks, ticks) })
  const poses: Pose[] = []
  for (let tick = 0; tick < ticks; tick++) {
    attempt.step(new Set())
    const pose = { pos: new Vector3(), quat: new Quaternion() }
    sim.car(0, 1, pose.pos, pose.quat)
    poses.push(pose)
  }
  attempt.reset()
  return poses
}
