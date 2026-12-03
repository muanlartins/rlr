/**
 * The air model held to the game itself: a jogo-….rlr from the key recorder (a private match, a jump and then
 * turning keys, again and again), each jump's flight played on `air.ts` from the replay's state at the frame
 * before the first turning key, with the recorded keys, and compared with the replay's rotation frame by frame
 * until it lands (or 1.5 s). Also with the stick split, as a round gate would (pitch and yaw at 1/√2 each when
 * both are held), to see which the game does. The clocks are lined up by the jumps, then each flight's offset
 * is searched (the replay only updates a car's spin every ~11 ticks, so a frame or two either way is noise).
 *
 *   node_modules/.bin/jiti tools/rotation/check-game.ts <jogo-….rlr> [rollRight code] [rollLeft code]
 *
 * The roll codes default to E and Q; Luan's are Mouse3 and Mouse4 (the side buttons). Jump is the right button and
 * free air roll left Shift, as his. Flights with a flip, a double jump or free air roll are listed, not fitted.
 */
import { readFileSync } from "node:fs"
import init, { get_replay_frames_data } from "../../vendor/subtr-actor/rl_replay_subtr_actor.js"
import { step, type Spin, type Turn } from "../../src/rotation/air"
import { splitBundle } from "../../src/techniques/from-game"

const [file, rollRight = "KeyE", rollLeft = "KeyQ"] = process.argv.slice(2)
const { keys, replay } = splitBundle(readFileSync(file, "utf8"))
await init({ module_or_path: readFileSync(new URL("../../vendor/subtr-actor/rl_replay_subtr_actor_bg.wasm", import.meta.url)) })
const parsed = get_replay_frames_data(new Uint8Array(replay.bytes))
const T: number[] = parsed.frame_data.metadata_frames.map((f: { time: number }) => f.time)

interface RB { location: { z: number }; rotation: { x: number; y: number; z: number; w: number }; angular_velocity: { x: number; y: number; z: number } | null }
type PlayerFrame = "Empty" | { Data: { rigid_body: RB; jump_active: boolean; double_jump_active: boolean; dodge_active: boolean } }
const events = keys
  .split(/\r?\n/)
  .filter((line) => /^\d/.test(line))
  .map((line) => line.split("\t"))
  .filter(([, what]) => what === "down" || what === "up")
  .map(([ms, what, code]) => ({ ms: Number(ms), down: what === "down", code }))
const heldAt = (ms: number) => {
  const held = new Set<string>()
  for (const e of events) {
    if (e.ms > ms) break
    if (e.down) held.add(e.code)
    else held.delete(e.code)
  }
  return held
}
const TURNING = ["KeyW", "KeyS", "KeyA", "KeyD", rollRight, rollLeft]
const jump = "Mouse2"
const powerslide = "ShiftLeft"
const presses = events.filter((e) => e.down && e.code === jump).map((e) => e.ms)

type Model = "game" | "split"
function turnOf(held: Set<string>, model: Model): Turn {
  let pitch = (held.has("KeyS") ? 1 : 0) - (held.has("KeyW") ? 1 : 0)
  let yaw = (held.has("KeyD") ? 1 : 0) - (held.has("KeyA") ? 1 : 0)
  const roll = (held.has(rollRight) ? 1 : 0) - (held.has(rollLeft) ? 1 : 0)
  if (model === "split" && pitch && yaw) {
    pitch /= Math.SQRT2
    yaw /= Math.SQRT2
  }
  return { pitch, yaw, roll }
}

/** `v` turned by the quaternion (the game's axes, as the replay has it). */
function turned(q: RB["rotation"], v: number[]) {
  const { x, y, z, w } = q
  const tx = 2 * (y * v[2] - z * v[1])
  const ty = 2 * (z * v[0] - x * v[2])
  const tz = 2 * (x * v[1] - y * v[0])
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)]
}
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const apart = (a: Spin, b: Spin) => (Math.acos(Math.max(-1, Math.min(1, (dot(a.forward, b.forward) + dot(a.right, b.right) + dot(a.up, b.up) - 1) / 2))) * 180) / Math.PI

for (const [, player] of parsed.frame_data.players as [unknown, { frames: PlayerFrame[] }][]) {
  const F = player.frames.map((f) => (f === "Empty" ? undefined : f.Data))
  // Spin in the replay is in hundredths of a radian a second.
  const stateAt = (i: number): Spin => {
    const { rotation: q, angular_velocity: w } = F[i]!.rigid_body
    return { forward: turned(q, [1, 0, 0]), right: turned(q, [0, 1, 0]), up: turned(q, [0, 0, 1]), spin: w ? [w.x / 100, w.y / 100, w.z / 100] : [0, 0, 0] }
  }
  const z = (i: number) => F[i]?.rigid_body.location.z ?? 0
  const frameAt = (t: number) => {
    let i = 0
    while (i < T.length - 1 && T[i + 1] <= t) i++
    return i
  }

  // The clocks: the most common press-to-jump difference, in 10 ms bins.
  const starts = T.filter((_, i) => i > 0 && F[i]?.jump_active && !F[i - 1]?.jump_active)
  const bins = new Map<number, number>()
  for (const s of starts) for (const p of presses) bins.set(Math.round((s * 1000 - p) / 10), (bins.get(Math.round((s * 1000 - p) / 10)) ?? 0) + 1)
  const lag = [...bins].sort((a, b) => b[1] - a[1])[0][0] * 10

  const rows = []
  for (const p of presses) {
    const first = events.find((e) => e.ms > p && e.ms < p + 1500 && e.down && TURNING.includes(e.code))
    if (!first) continue
    let i0 = frameAt((first.ms + lag) / 1000) - 1
    while (z(i0) < 40 && T[i0] * 1000 - lag < p + 600) i0++
    if (z(i0) < 40) continue
    let i1 = i0
    while (i1 + 1 < T.length && z(i1 + 1) > 40 && T[i1 + 1] - T[i0] < 1.5) i1++
    const next = presses.find((q) => q > p + 50)
    if (next !== undefined) while (i1 > i0 && T[i1] * 1000 - lag > next) i1--
    if (i1 - i0 < 15) continue
    // What the model doesn't do: a flip or double jump, the wheels on a wall, free air roll (powerslide).
    let other = ""
    for (let i = i0; i <= i1; i++) {
      if (F[i]?.dodge_active || F[i]?.double_jump_active) other = "flip/2º pulo"
      if (heldAt(T[i] * 1000 - lag).has(powerslide)) other ||= "air roll livre"
    }
    if (other) {
      rows.push({ at: T[i0].toFixed(1), keys: other, turned: "", game: "fora do modelo", split: "" })
      continue
    }
    const run = (offset: number, model: Model) => {
      const s = stateAt(i0)
      let t = T[i0]
      let sum = 0
      let max = 0
      for (let i = i0 + 1; i <= i1; i++) {
        for (; t + 1 / 120 <= T[i] + 1e-9; t += 1 / 120) step(s, turnOf(heldAt(t * 1000 - offset), model))
        const e = apart(s, stateAt(i))
        sum += e * e
        max = Math.max(max, e)
      }
      return { rms: Math.sqrt(sum / (i1 - i0)), max }
    }
    const best = (model: Model) => {
      let found = { rms: Infinity, max: 0 }
      for (let o = lag - 40; o <= lag + 200; o += 2) {
        const r = run(o, model)
        if (r.rms < found.rms) found = r
      }
      return found
    }
    const used = [...new Set(events.filter((e) => e.down && TURNING.includes(e.code) && e.ms >= first.ms && e.ms <= T[i1] * 1000 - lag).map((e) => e.code.replace("Key", "")))]
    const both = used.some((k) => k === "S" || k === "W") && used.some((k) => k === "A" || k === "D")
    const game = best("game")
    rows.push({
      at: T[i0].toFixed(1),
      keys: used.join("+"),
      turned: `${apart(stateAt(i0), stateAt(i1)).toFixed(0)}°`,
      game: `${game.rms.toFixed(1)}° (max ${game.max.toFixed(1)})`,
      split: both ? `${best("split").rms.toFixed(1)}°` : "",
    })
  }
  if (rows.length) console.table(rows)
}
