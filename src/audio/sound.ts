import { Vector3 } from "three"
import type { Playback } from "../playback"
import { momentAt } from "../replay/sample"
import { BOOSTING, DODGING, DOUBLE_JUMPING, JUMPING, type Body, type Replay } from "../replay/model"

/**
 * The replay's game sounds, from Rocket League's own banks (public/audio, built
 * by tools/rl/extract_audio.py): every car's boost jet and engine loop, boosted
 * and spatialised relative to the camera, jumps/dodges/supersonics, ball hits
 * and rolling / flying air, boost pad pickups, the goal horn/explosion/crowd
 * cheer, demolition blasts, the crowd bed and the crowd's final-ten-seconds
 * countdown. Everything is read from the playhead, never from wall time, so
 * pausing and scrubbing stay in step with the picture. One-shots fire when the
 * playhead crosses their event while playing forward; loops follow the current
 * state. The overall volume and the goals' have their own buses (`SoundLevels`).
 */

const NAMES = [
  "boost_loop", "boost_start", "boost_pickup", "ball_fly", "ball_roll", "ball_hit", "ball_hit_hard",
  "jump", "double_jump", "dodge", "supersonic", "supersonic_loop", "engine_octane", "engine_fennec", "demo",
  "goal_explosion", "goal_event", "goal_horn", "crowd", "crowd_cheer",
  "count_01", "count_02", "count_03", "count_04", "count_05", "count_06", "count_07", "count_08", "count_09", "count_10",
] as const
type SoundName = (typeof NAMES)[number]
const LOOPS = ["ball_fly", "ball_roll", "crowd"] as const
type LoopName = (typeof LOOPS)[number]

/** The player's volume levels (0–1): the whole game sound, and the goals' horn, explosion, event and cheer. */
export interface SoundLevels {
  master: number
  goal: number
}

export const DEFAULT_LEVELS: SoundLevels = { master: 0.9, goal: 1 }

const clampLevel = (value: number, fallback: number) => Math.max(0, Math.min(1, Number.isFinite(value) ? value : fallback))

const base = import.meta.env.BASE_URL

/** How strongly a source at `p` reaches the listener at `ear` (0–1). */
function hear(p: Vector3, ear: Vector3, range: number) {
  const d = p.distanceTo(ear)
  const k = Math.max(0, 1 - d / range)
  return k * k
}

/** Stereo pan of a source at `p` relative to the camera's right vector (`right` is the camera's X axis). */
function panOf(p: Vector3, ear: Vector3, right?: Vector3) {
  if (!right) return 0
  const dx = p.x - ear.x, dy = p.y - ear.y, dz = p.z - ear.z
  const d = Math.hypot(dx, dy, dz) || 1
  return Math.max(-1, Math.min(1, (dx * right.x + dy * right.y + dz * right.z) / d)) * 0.8
}

function hash(n: number) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

interface LoopVoice {
  source: AudioBufferSourceNode
  gain: GainNode
  pan?: StereoPannerNode
}

interface CarVoice {
  boost: LoopVoice
  engine: LoopVoice
  supersonic: LoopVoice
  prevFlags: number
  prevSupersonic: boolean
}

export class ReplaySound {
  private ctx?: AudioContext
  private master?: GainNode
  private goal?: GainNode
  private levels: SoundLevels = { ...DEFAULT_LEVELS }
  private buffers?: Record<SoundName, AudioBuffer>
  private loops = new Map<LoopName, { source: AudioBufferSourceNode; gain: GainNode }>()
  private cars: CarVoice[] = []
  private replay?: Replay
  private enabled = false
  private loading?: Promise<void>
  private lastTime?: number
  private lastClock?: number
  private lastJump = -1
  private wasPlaying = false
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

  /** Sets the overall and goal volumes, live. */
  setLevels(levels: SoundLevels) {
    this.levels = { master: clampLevel(levels.master, DEFAULT_LEVELS.master), goal: clampLevel(levels.goal, DEFAULT_LEVELS.goal) }
    this.applyMaster()
  }

  private applyMaster() {
    if (!this.ctx || !this.master) return
    const now = this.ctx.currentTime
    this.master.gain.cancelScheduledValues(now)
    this.master.gain.setTargetAtTime(this.enabled ? this.levels.master : 0, now, 0.03)
    if (this.goal) {
      this.goal.gain.cancelScheduledValues(now)
      this.goal.gain.setTargetAtTime(this.levels.goal, now, 0.03)
    }
    if (!this.enabled) {
      this.lastTime = undefined
      this.lastClock = undefined
      this.wasPlaying = false
      this.silenceCars()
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
      this.goal = ctx.createGain()
      this.goal.gain.value = this.levels.goal
      this.goal.connect(this.master)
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

  private panner(pan: number) {
    const ctx = this.ctx
    if (!ctx || typeof ctx.createStereoPanner !== "function") return undefined
    const panner = ctx.createStereoPanner()
    panner.pan.value = pan
    return panner
  }

  private oneShot(name: SoundName, gain: number, rate = 1, maxSeconds?: number, pan = 0, route?: "goal") {
    const ctx = this.ctx
    const buffer = this.buffers?.[name]
    if (!ctx || !buffer || !this.master || gain <= 0.001) return
    const out = route === "goal" ? this.goal ?? this.master : this.master
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = Math.max(0.3, Math.min(3, rate))
    const amp = ctx.createGain()
    amp.gain.value = gain
    const panner = this.panner(pan)
    if (panner) source.connect(amp).connect(panner).connect(out)
    else source.connect(amp).connect(out)
    source.onended = () => {
      source.disconnect()
      amp.disconnect()
      panner?.disconnect()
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

  private makeVoice(name: SoundName): LoopVoice {
    const ctx = this.ctx!
    const source = ctx.createBufferSource()
    source.buffer = this.buffers![name]
    source.loop = true
    const gain = ctx.createGain()
    gain.gain.value = 0
    const pan = this.panner(0)
    if (pan) source.connect(gain).connect(pan).connect(this.master!)
    else source.connect(gain).connect(this.master!)
    source.start()
    return pan ? { source, gain, pan } : { source, gain }
  }

  private makeCar(body: Body): CarVoice {
    return {
      boost: this.makeVoice("boost_loop"),
      engine: this.makeVoice(body === "fennec" ? "engine_fennec" : "engine_octane"),
      supersonic: this.makeVoice("supersonic_loop"),
      prevFlags: 0,
      prevSupersonic: false,
    }
  }

  private stopVoice(voice: LoopVoice) {
    try {
      voice.source.stop()
    } catch {
      // already stopped
    }
    voice.source.disconnect()
    voice.gain.disconnect()
    voice.pan?.disconnect()
  }

  private stopCars() {
    for (const car of this.cars) {
      this.stopVoice(car.boost)
      this.stopVoice(car.engine)
      this.stopVoice(car.supersonic)
    }
    this.cars = []
  }

  private silenceCars() {
    if (!this.ctx) return
    const now = this.ctx.currentTime
    for (const car of this.cars) {
      for (const voice of [car.boost, car.engine, car.supersonic]) voice.gain.gain.setTargetAtTime(0, now, 0.03)
    }
  }

  /** Called every frame while the scene is showing a replay. */
  update(replay: Replay, playback: Playback, ear: Vector3, right?: Vector3) {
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

    // A new replay (or the first update after loading): (re)make the per-car voices.
    if (this.replay !== replay || this.cars.length !== replay.cars.length) {
      this.stopCars()
      this.replay = replay
      this.cars = replay.cars.map((car) => this.makeCar(car.body))
      this.lastClock = undefined
    }

    const { frame } = momentAt(replay.times, time)
    const ball = replay.ball
    const ballPos = new Vector3()
    const ballFound = Boolean(ball.present[frame])
    if (ballFound) ballPos.fromArray(ball.drawn ?? ball.pos, frame * 3)
    const ballVel = ball.vel
    const ballSpeed = ballFound ? Math.hypot(ballVel[frame * 3], ballVel[frame * 3 + 1], ballVel[frame * 3 + 2]) : 0
    const now = this.ctx.currentTime

    // Loops: crowd bed, and the ball's air / rolling sound, all by how close the source is to the camera.
    this.loopGain("crowd", playing ? 0.22 : 0)
    const ballNear = ballFound ? hear(ballPos, ear, 34) : 0
    const fly = ballFound && playing ? Math.max(0, Math.min(1, (ballSpeed - 7) / 22)) * ballNear * 0.42 : 0
    const roll = ballFound && playing && ballPos.y < 1.2 ? Math.max(0, Math.min(1, ballSpeed / 22)) * ballNear * 0.3 : 0
    this.loopGain("ball_fly", fly)
    this.loopGain("ball_roll", roll)

    // Each car: spatialised boost jet, engine (pitch with speed), supersonic rush, and movement one-shots.
    const carPos = new Vector3()
    replay.cars.forEach((car, index) => {
      const voice = this.cars[index]
      if (!voice) return
      if (!car.present[frame]) {
        voice.boost.gain.gain.setTargetAtTime(0, now, 0.05)
        voice.engine.gain.gain.setTargetAtTime(0, now, 0.08)
        voice.supersonic.gain.gain.setTargetAtTime(0, now, 0.08)
        voice.prevFlags = 0
        voice.prevSupersonic = false
        return
      }
      const flags = car.flags[frame]
      const on = (flags & BOOSTING) !== 0
      carPos.fromArray(car.drawn ?? car.pos, frame * 3)
      const near = hear(carPos, ear, 28)
      const pan = panOf(carPos, ear, right)
      const speed = Math.hypot(car.vel[frame * 3], car.vel[frame * 3 + 1], car.vel[frame * 3 + 2])
      const fast = Math.min(1, speed / 23)
      const sup = speed >= 22
      const boosting = on && playing

      voice.boost.gain.gain.setTargetAtTime(boosting ? near * 0.55 : 0, now, 0.055)
      voice.engine.gain.gain.setTargetAtTime(playing ? near * (0.055 + 0.11 * fast + (boosting ? 0.04 : 0)) : 0, now, 0.08)
      voice.engine.source.playbackRate.setTargetAtTime(0.74 + 0.7 * fast + (boosting ? 0.12 : 0), now, 0.1)
      voice.supersonic.gain.gain.setTargetAtTime(playing && sup ? near * 0.26 : 0, now, 0.09)
      if (voice.boost.pan) voice.boost.pan.pan.setTargetAtTime(pan, now, 0.06)
      if (voice.engine.pan) voice.engine.pan.pan.setTargetAtTime(pan, now, 0.06)
      if (voice.supersonic.pan) voice.supersonic.pan.pan.setTargetAtTime(pan, now, 0.06)

      if (playing && !voice.prevSupersonic && sup && forward) {
        this.oneShot("supersonic", near * 0.34, 1, undefined, pan)
      }
      if (forward) {
        if (flags & JUMPING && !(voice.prevFlags & JUMPING)) this.oneShot("jump", near * 0.42, 1, undefined, pan)
        if (flags & DOUBLE_JUMPING && !(voice.prevFlags & DOUBLE_JUMPING)) this.oneShot("double_jump", near * 0.42, 1, undefined, pan)
        if (flags & DODGING && !(voice.prevFlags & DODGING)) this.oneShot("dodge", near * 0.46, 1, undefined, pan)
        if (on && !(voice.prevFlags & BOOSTING)) this.oneShot("boost_start", Math.max(0.05, near) * 0.35, 1, undefined, pan)
      }
      voice.prevFlags = flags
      voice.prevSupersonic = sup
    })

    if (!forward || last === undefined) {
      this.lastClock = playing ? replay.clock[frame] : undefined
      return
    }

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
      this.oneShot(name, (0.22 + 0.65 * loud) * near, 0.94 + 0.12 * hash(contact.time * 7.1 + 1), undefined, panOf(point, ear, right))
    }

    // Goals: horn, explosion, goal event and a crowd cheer together.
    for (const [index, goal] of replay.goals.entries()) {
      if (!crossed(goal.time)) continue
      const rate = 0.97 + 0.06 * hash(index + 2)
      this.oneShot("goal_explosion", 0.62, rate, undefined, 0, "goal")
      this.oneShot("goal_horn", 0.5, rate, undefined, 0, "goal")
      this.oneShot("goal_event", 0.42, rate, undefined, 0, "goal")
      this.oneShot("crowd_cheer", 0.45, rate, 5.5, 0, "goal")
    }

    // Demolitions: the car explosion at the wreck's place.
    for (const [index, demo] of replay.demos.entries()) {
      if (!crossed(demo.time)) continue
      const victim = replay.cars.find((car) => car.name === demo.victim)
      const point = new Vector3()
      if (victim) {
        const f = Math.max(0, Math.min(replay.times.length - 1, momentAt(replay.times, demo.time).frame))
        point.fromArray(victim.drawn ?? victim.pos, f * 3)
      } else point.copy(ear)
      const near = hear(point, ear, 50)
      this.oneShot("demo", Math.max(0.12, near) * 0.62, 0.94 + 0.1 * hash(index + 5), 2.4, panOf(point, ear, right))
    }

    // Boost pad pickups: the game's pad pickup blip at the pad's place.
    for (const pad of replay.pads) {
      for (let k = 0; k < pad.taken.length; k += 2) {
        const when = pad.taken[k]
        if (!crossed(when)) continue
        const point = new Vector3(pad.pos[0], pad.pos[1], pad.pos[2])
        const near = hear(point, ear, 30)
        if (near > 0.01) this.oneShot("boost_pickup", Math.max(0.08, near) * 0.62, pad.big ? 1.0 : 1.04, undefined, panOf(point, ear, right))
      }
    }

    // The crowd's final ten seconds, counted with the match clock.
    const clock = replay.clock[frame]
    if (this.lastClock !== undefined && clock < this.lastClock && this.lastClock - clock < 2) {
      for (let sec = 1; sec <= 10; sec++) {
        if (this.lastClock > sec && clock <= sec) {
          this.oneShot(`count_${String(sec).padStart(2, "0")}` as SoundName, 0.34)
        }
      }
    }
    this.lastClock = clock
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
    if (this.ctx) this.stopCars()
    this.closeContext(this.ctx)
    this.ctx = undefined
    this.master = undefined
    this.goal = undefined
    this.buffers = undefined
    this.loading = undefined
    this.lastTime = undefined
    this.lastClock = undefined
    this.lastJump = -1
    this.wasPlaying = false
    this.cars = []
    this.replay = undefined
  }
}
