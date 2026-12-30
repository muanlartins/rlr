import { Vector3 } from "three"
import type { Playback } from "../playback"
import { momentAt } from "../replay/sample"
import { BOOSTING, type Replay } from "../replay/model"

/**
 * The replay's game sounds, from Rocket League's own banks (public/audio, built
 * by tools/rl/extract_audio.py): the player car's boost, ball hits and rolling /
 * flying air, the goal horn/explosion/crowd, demolition blasts and the crowd
 * bed. Everything is read from the playhead, never from wall time, so pausing
 * and scrubbing stay in step with the picture. One-shots fire when the playhead
 * crosses their event while playing forward; loops follow the current state.
 */

const NAMES = [
  "boost_loop", "boost_start", "ball_fly", "ball_roll", "ball_hit", "ball_hit_hard",
  "goal_explosion", "goal_event", "goal_horn", "crowd",
] as const
type SoundName = (typeof NAMES)[number]
const LOOPS = ["boost_loop", "ball_fly", "ball_roll", "crowd"] as const
type LoopName = (typeof LOOPS)[number]

const base = import.meta.env.BASE_URL

/** How strongly a source at `p` reaches the listener at `ear` (0–1). */
function hear(p: Vector3, ear: Vector3, range: number) {
  const d = p.distanceTo(ear)
  const k = Math.max(0, 1 - d / range)
  return k * k
}

function hash(n: number) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

export class ReplaySound {
  private ctx?: AudioContext
  private master?: GainNode
  private buffers?: Record<SoundName, AudioBuffer>
  private loops = new Map<LoopName, { source: AudioBufferSourceNode; gain: GainNode }>()
  private enabled = false
  private loading?: Promise<void>
  private lastTime?: number
  private lastJump = -1
  private wasPlaying = false
  private boosting: boolean[] = []
  /** Bumped by dispose, so a load still in flight knows its context is stale. */
  private generation = 0
  private unlock = () => void this.resume()

  /** Turns the sound on or off. Enabling creates the AudioContext and loads the samples; browsers may keep it
   * suspended until the next gesture, so a pointer or key listener resumes it. */
  setEnabled(on: boolean) {
    this.enabled = on
    if (on) {
      window.addEventListener("pointerdown", this.unlock, { capture: true })
      window.addEventListener("keydown", this.unlock, { capture: true })
      void this.load().then(() => {
        if (this.enabled) void this.resume()
        this.applyMaster()
      })
    } else {
      this.removeUnlock()
      this.applyMaster()
    }
  }

  private applyMaster() {
    if (!this.ctx || !this.master) return
    const now = this.ctx.currentTime
    this.master.gain.cancelScheduledValues(now)
    this.master.gain.setTargetAtTime(this.enabled ? 0.9 : 0, now, 0.03)
    if (!this.enabled) {
      this.lastTime = undefined
      this.wasPlaying = false
      this.boosting.fill(false)
    }
  }

  private removeUnlock() {
    window.removeEventListener("pointerdown", this.unlock, { capture: true })
    window.removeEventListener("keydown", this.unlock, { capture: true })
  }

  private resume() {
    if (!this.enabled || !this.ctx) return
    if (this.ctx.state === "suspended") void this.ctx.resume().catch(() => undefined)
  }

  private closeContext(ctx?: AudioContext) {
    if (!ctx || ctx.state === "closed") return
    try {
      void ctx.close().catch(() => undefined)
    } catch {
      // already closed
    }
  }

  private load() {
    if (this.loading) return this.loading
    const gen = this.generation
    this.loading = (async () => {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctx) return
      const ctx = new Ctx({ latencyHint: "interactive" })
      if (gen !== this.generation) {
        this.closeContext(ctx)
        return
      }
      this.ctx = ctx
      this.master = ctx.createGain()
      this.master.gain.value = 0
      this.master.connect(ctx.destination)
      const entries = await Promise.all(
        NAMES.map(async (name) => {
          const response = await fetch(`${base}audio/${name}.ogg`)
          if (!response.ok) throw new Error(`audio/${name}.ogg: ${response.status}`)
          const buffer = await ctx.decodeAudioData(await response.arrayBuffer())
          return [name, buffer] as const
        }),
      )
      if (gen !== this.generation) {
        this.closeContext(ctx)
        return
      }
      this.buffers = Object.fromEntries(entries) as Record<SoundName, AudioBuffer>
      for (const name of LOOPS) {
        const source = ctx.createBufferSource()
        source.buffer = this.buffers[name]
        source.loop = true
        const gain = ctx.createGain()
        gain.gain.value = 0
        source.connect(gain).connect(this.master)
        source.start()
        this.loops.set(name, { source, gain })
      }
    })().catch((error) => {
      console.warn("RLR: sem áudio do jogo:", error)
    })
    return this.loading
  }

  private oneShot(name: SoundName, gain: number, rate = 1, maxSeconds?: number) {
    const ctx = this.ctx
    const buffer = this.buffers?.[name]
    if (!ctx || !buffer || !this.master || gain <= 0.001) return
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = Math.max(0.3, Math.min(3, rate))
    const amp = ctx.createGain()
    amp.gain.value = gain
    source.connect(amp).connect(this.master)
    source.onended = () => {
      source.disconnect()
      amp.disconnect()
    }
    if (maxSeconds !== undefined) {
      const now = ctx.currentTime
      amp.gain.setValueAtTime(gain, now)
      amp.gain.setTargetAtTime(0, now + Math.max(0, maxSeconds - 0.25), 0.08)
      source.start(now, 0, maxSeconds)
    } else source.start()
  }

  private loopGain(name: LoopName, target: number) {
    const loop = this.loops.get(name)
    if (!loop || !this.ctx) return
    const now = this.ctx.currentTime
    loop.gain.gain.setTargetAtTime(target, now, 0.055)
  }

  /** Called every frame while the scene is showing a replay. */
  update(replay: Replay, playback: Playback, ear: Vector3) {
    if (!this.enabled || !this.ctx || !this.buffers) return
    if (this.ctx.state === "suspended") return
    const time = playback.time
    const playing = playback.playing
    const jumped = playback.jumps !== this.lastJump || this.lastTime === undefined || Math.abs(time - this.lastTime) > 0.6
    const last = this.lastTime
    const forward = playing && this.wasPlaying && !jumped && last !== undefined && time > last && time - last < 0.5
    this.lastTime = time
    this.lastJump = playback.jumps
    this.wasPlaying = playing

    if (this.boosting.length !== replay.cars.length) this.boosting = replay.cars.map(() => false)
    const { frame } = momentAt(replay.times, time)
    const ball = replay.ball
    const ballPos = new Vector3()
    const ballFound = Boolean(ball.present[frame])
    if (ballFound) ballPos.fromArray(ball.drawn ?? ball.pos, frame * 3)
    const ballVel = ball.vel
    const ballSpeed = ballFound ? Math.hypot(ballVel[frame * 3], ballVel[frame * 3 + 1], ballVel[frame * 3 + 2]) : 0

    // Loops: crowd, boost, and the ball's air / rolling sound, all by how close the source is to the camera.
    this.loopGain("crowd", playing ? 0.2 : 0)
    let boost = 0
    const carPos = new Vector3()
    replay.cars.forEach((car, index) => {
      if (!car.present[frame]) {
        this.boosting[index] = false
        return
      }
      const on = (car.flags[frame] & BOOSTING) !== 0
      carPos.fromArray(car.drawn ?? car.pos, frame * 3)
      const near = hear(carPos, ear, 26)
      if (on && playing) boost = Math.max(boost, near * 0.55)
      const started = on && !this.boosting[index] && playing && forward
      if (started) this.oneShot("boost_start", Math.max(0.05, near) * 0.35, 1)
      this.boosting[index] = on
    })
    this.loopGain("boost_loop", boost)
    const ballNear = ballFound ? hear(ballPos, ear, 34) : 0
    const fly = ballFound && playing ? Math.max(0, Math.min(1, (ballSpeed - 7) / 22)) * ballNear * 0.42 : 0
    const roll = ballFound && playing && ballPos.y < 1.2 ? Math.max(0, Math.min(1, ballSpeed / 22)) * ballNear * 0.3 : 0
    this.loopGain("ball_fly", fly)
    this.loopGain("ball_roll", roll)

    if (!forward || last === undefined) return

    const crossed = (eventTime: number) => eventTime > last && eventTime <= time

    // Ball touches.
    for (const contact of replay.contacts ?? []) {
      if (!crossed(contact.time)) continue
      const point = new Vector3().fromArray(contact.point)
      const near = hear(point, ear, 40)
      if (near <= 0.005) continue
      const i = Math.max(0, Math.min(replay.times.length - 1, momentAt(replay.times, contact.time).frame))
      const speed = Math.hypot(ballVel[i * 3], ballVel[i * 3 + 1], ballVel[i * 3 + 2])
      const loud = Math.max(0, Math.min(1, (speed + 4) / 30))
      const name = hash(contact.time * 13.7) > 0.72 ? "ball_hit_hard" : "ball_hit"
      this.oneShot(name, (0.22 + 0.65 * loud) * near, 0.94 + 0.12 * hash(contact.time * 7.1 + 1))
    }

    // Goals: horn, explosion and the goal event (crowd) together.
    for (const [index, goal] of replay.goals.entries()) {
      if (!crossed(goal.time)) continue
      const rate = 0.97 + 0.06 * hash(index + 2)
      this.oneShot("goal_explosion", 0.62, rate)
      this.oneShot("goal_horn", 0.5, rate)
      this.oneShot("goal_event", 0.42, rate)
    }

    // Demolitions.
    for (const [index, demo] of replay.demos.entries()) {
      if (!crossed(demo.time)) continue
      this.oneShot("goal_explosion", 0.42, 0.82 + 0.08 * hash(index + 5), 2.2)
      this.oneShot("ball_hit_hard", 0.35, 0.7, 0.5)
    }

    // Boost pad pickups: a soft short blip when the camera is near the pad.
    for (const pad of replay.pads) {
      for (let k = 0; k < pad.taken.length; k += 2) {
        const when = pad.taken[k]
        if (!crossed(when)) continue
        const near = hear(new Vector3(...pad.pos), ear, 24)
        if (near > 0.01) this.oneShot("boost_start", near * 0.14, pad.big ? 1.12 : 1.32, 0.22)
      }
    }
  }

  dispose() {
    this.generation++
    this.removeUnlock()
    for (const loop of this.loops.values()) {
      try {
        loop.source.stop()
      } catch {
        // already stopped
      }
    }
    this.loops.clear()
    this.closeContext(this.ctx)
    this.ctx = undefined
    this.master = undefined
    this.buffers = undefined
    this.loading = undefined
    this.lastTime = undefined
    this.lastJump = -1
    this.wasPlaying = false
    this.boosting = []
  }
}
