/**
 * Girar no ar's "Girar parado": a ball somewhere around the car, which hangs
 * level and still in the air; turn the nose onto it and stop there, at 100%,
 * 50% or 25% speed. Beside you, on the same clock, the gabarito: the quickest
 * keys found with directional air roll (`marks.ts`). Both drawn as in
 * "Movimento" (`rig.tsx`); after your try both play back together.
 */
import { OrbitControls } from "@react-three/drei"
import { Canvas, useFrame } from "@react-three/fiber"
import { useEffect, useMemo, useRef, useState } from "react"
import { keyName, type Bindings } from "../physics/bindings"
import type { Input } from "../physics/input"
import { controlsFor, type Key } from "../techniques/keys"
import { Choices, Option, Switch } from "../ui/choices"
import { copy, level, step, type Spin, type Turn } from "./air"
import { TOLERANCE } from "./marks"
import { Bloom, DELTAS, Dial, Framing, ballAt, Lights, NoseRig, PSIS, Rear, Status, degreesOff, markOf, plansFor, swing, type Mark, type Track } from "./rig"
import { type Clock, Lane, Ticker, Transport, seconds } from "./stage"

const YOU = { name: "Você", colour: "#9fb0d8", body: "#c9ced8" }
const KEY = { name: "Gabarito · air roll direcional", colour: "#ffa45c" }

/** The keys that turn the car; the first press of one starts a try. */
const TURN_KEYS: Key[] = ["forward", "back", "left", "right", "powerslide", "rollLeft", "rollRight"]
/** Stopped: within the ball and spinning slower than this (rad/s). */
const STOPPED = 0.5
/** A try that hasn't stopped on the ball after this many ticks has missed it. */
const LIMIT = 600
/** After the gabarito arrives, this long to see it settle. */
const AFTER = 36

/** Your try as it goes, ticked by the scene and read by everything else. */
interface Live {
  phase: "ready" | "running" | "done"
  s: Spin
  frames: Spin[]
  turns: Turn[]
  keys: Key[][]
  /** Since which tick the nose has been within the ball (-1 if it isn't). */
  since: number
  /** When the next tick is due (`performance.now()`'s clock), once running; since when a press starts the try. */
  next?: number
  from: number
}

const fresh = (from: number): Live => ({ phase: "ready", s: level(), frames: [level()], turns: [], keys: [], since: -1, from })

/** A finished try. */
interface Try {
  frames: Spin[]
  turns: Turn[]
  keys: Key[][]
  /** The tick it came within the ball for good, if it stopped on it. */
  arrive?: number
  /** How far from the ball's centre it stopped, in degrees. */
  error: number
}

const markKey = (mark: Mark) => `${mark.delta}:${mark.psi}`
const sameMark = (a: Mark, b: Mark) => a.delta === b.delta && (a.delta === 180 || a.psi === b.psi)

/** A ball somewhere else than `now`, from the ones with a gabarito. */
export function randomMark(now?: Mark): Mark {
  for (;;) {
    const delta = DELTAS[Math.floor(Math.random() * DELTAS.length)]
    const mark = { delta, psi: delta === 180 ? 0 : PSIS[Math.floor(Math.random() * PSIS.length)] }
    if (!now || !sameMark(mark, now)) return mark
  }
}

export function PracticeView({
  mark,
  onMark,
  showKey,
  onShowKey,
  input,
  paused,
  clock,
  playing,
  setPlaying,
  speed,
  onSpeed,
}: {
  mark: Mark
  onMark: (mark: Mark) => void
  showKey: boolean
  onShowKey: (show: boolean) => void
  input: Input
  paused: boolean
  clock: React.RefObject<Clock>
  playing: boolean
  setPlaying: (playing: boolean) => void
  speed: number
  onSpeed: (speed: number) => void
}) {
  const bindings = input.bindings
  const live = useRef<Live>(fresh(performance.now()))
  const [running, setRunning] = useState(false)
  const [tries, setTries] = useState<{ mark: string; last?: Try; best?: number }>({ mark: markKey(mark) })
  const mine = tries.mark === markKey(mark) ? tries : { mark: markKey(mark), last: undefined, best: undefined }
  const last = running ? undefined : mine.last

  const gabarito = useMemo(() => {
    const plan = plansFor(mark).directional
    return swing(plan, plan.arrive + AFTER, "directional", bindings.invertPitch)
  }, [mark, bindings.invertPitch])
  const end = Math.max(gabarito.frames.length - 1, last ? last.frames.length - 1 : 0)
  clock.current.end = end

  // A new ball starts over.
  useEffect(() => {
    live.current = fresh(performance.now())
    setRunning(false)
    clock.current.tick = 0
    setPlaying(true)
  }, [mark, clock, setPlaying])

  // Enter: another ball, somewhere else.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== "Enter" || live.current.phase === "running") return
      event.preventDefault()
      onMark(randomMark(mark))
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [mark, onMark])

  const tickOf = (frames: Spin[]) => Math.min(Math.floor(clock.current.tick), frames.length - 1)
  const yours = (): Track => {
    const l = live.current
    if (l.phase !== "done" || !last) return { frames: l.frames, turns: l.turns, tick: l.frames.length - 1 }
    return { frames: last.frames, turns: last.turns, tick: tickOf(last.frames), arrive: last.arrive }
  }
  const theirs = (): Track => ({ ...gabarito, tick: tickOf(gabarito.frames) })

  const onStart = () => {
    setRunning(true)
    clock.current.tick = 0
    setPlaying(false)
  }
  const onDone = (run: Try) => {
    setRunning(false)
    clock.current.tick = 0
    setPlaying(true)
    setTries((was) => {
      const before = was.mark === markKey(mark) ? was.best : undefined
      const best = run.arrive === undefined ? before : before === undefined ? run.arrive : Math.min(before, run.arrive)
      return { mark: markKey(mark), last: run, best }
    })
  }

  const span = Math.max(end, 60)
  const note = running
    ? "girando…"
    : last
      ? last.arrive !== undefined
        ? `na bola em ${seconds(last.arrive)} · ${last.error.toFixed(1).replace(".", ",")}° do centro${mine.best !== undefined && mine.best !== last.arrive ? ` · melhor ${seconds(mine.best)}` : ""}`
        : "não parou na bola"
      : `aperte uma tecla de giro`

  return (
    <div className="absolute inset-0 flex flex-col pt-14">
      <div className={`grid min-h-0 flex-1 gap-px bg-white/10 ${showKey ? "grid-cols-2" : "grid-cols-1"}`}>
        <div className="relative min-h-0 bg-[#050a1a]">
          <Canvas dpr={[1, 2]} camera={{ fov: 44, near: 0.05, far: 100 }} gl={{ antialias: true }}>
            <Lights />
            <Ticker clock={clock} speed={speed} />
            <Framing towards={ballAt(mark)} />
            <Practicing input={input} live={live} mark={mark} speed={speed} paused={paused} clock={clock} onStart={onStart} onDone={onDone} />
            <NoseRig read={yours} team={0} body={YOU.body} trail={YOU.colour} mark={mark} />
            <OrbitControls makeDefault enablePan={false} minDistance={1} maxDistance={20} />
            <Bloom />
          </Canvas>
          <Status name={YOU.name} colour={YOU.colour} read={yours} mark={mark} note={!running && !last ? "parado: a primeira tecla começa" : undefined} />
          <Rear read={yours} mark={mark} bindings={bindings} />
        </div>
        {showKey && (
          <div className="relative min-h-0 bg-[#050a1a]">
            <Canvas dpr={[1, 2]} camera={{ fov: 44, near: 0.05, far: 100 }} gl={{ antialias: true }}>
              <Lights />
              <Framing towards={ballAt(mark)} />
              <NoseRig read={theirs} team={1} trail={KEY.colour} mark={mark} />
              <OrbitControls makeDefault enablePan={false} minDistance={1} maxDistance={20} />
              <Bloom />
            </Canvas>
            <Status name={KEY.name} colour={KEY.colour} read={theirs} mark={mark} />
            <Rear read={theirs} mark={mark} bindings={bindings} />
          </div>
        )}
      </div>

      <div data-ui className="border-t border-white/10 bg-[#0b1430]/95 px-4 py-3 text-[12px]">
        <div className="mx-auto flex max-w-[1180px] items-center gap-5">
          <Dial psi={mark.psi} onPsi={(psi) => onMark({ delta: mark.delta === 180 ? 90 : mark.delta, psi })} disabled={mark.delta === 180} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Choices label="Longe do nariz">
                {DELTAS.map((delta) => (
                  <Option key={delta} active={mark.delta === delta} onClick={() => onMark({ delta, psi: delta === 180 ? 0 : mark.delta === 180 ? 90 : mark.psi })}>
                    {delta}°
                  </Option>
                ))}
              </Choices>
              <button
                onClick={() => onMark(randomMark(mark))}
                className="h-8 rounded-xl bg-[#85a7ff]/15 px-3 text-[#c9d6ff] hover:bg-[#85a7ff]/25"
                title="Outra bola, em qualquer lugar (Enter)"
              >
                Bola aleatória <span className="text-white/40">Enter</span>
              </button>
              <label className="ml-auto flex items-center gap-2 text-white/70">
                Gabarito
                <Switch on={showKey} onClick={() => onShowKey(!showKey)} />
              </label>
            </div>
            <p className="mt-2 text-[14px] font-medium">
              Vire o nariz até a bola e pare nela.{" "}
              <span className="font-normal text-white/55">
                O tempo começa na primeira tecla e para quando o nariz fica dentro da bola, quase parado. O gabarito usa air roll direcional e para no centro.
              </span>
            </p>
            <div className="mt-2 space-y-1.5">
              <Lane
                name={YOU.name}
                colour={YOU.colour}
                run={last}
                live={running ? live : undefined}
                span={span}
                bindings={bindings}
                clock={running ? undefined : clock}
                note={note}
              />
              <Lane
                name="Gabarito"
                colour={KEY.colour}
                run={{ keys: gabarito.keys, touch: gabarito.arrive }}
                span={span}
                bindings={bindings}
                clock={clock}
                note={`na bola em ${seconds(gabarito.arrive)}`}
              />
            </div>
            <Transport clock={clock} playing={playing} setPlaying={setPlaying} speed={speed} onSpeed={onSpeed} />
            <p className="mt-1 text-right text-[11px] text-white/40">
              {running ? "" : "a próxima tecla de giro começa outra tentativa · "}
              {keyName(bindings.keys.reset)} volta o carro · arraste pra olhar em volta
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Your try: your keys turn the car at the physics' own 120 a second (slower if asked), from your first press. */
function Practicing({
  input,
  live,
  mark,
  speed,
  paused,
  clock,
  onStart,
  onDone,
}: {
  input: Input
  live: React.RefObject<Live>
  mark: Mark
  speed: number
  paused: boolean
  clock: React.RefObject<Clock>
  onStart: () => void
  onDone: (run: Try) => void
}) {
  const target = useMemo(() => markOf(mark), [mark])
  useFrame(() => {
    const now = performance.now()
    while (input.reset > 0) {
      input.reset--
      live.current = fresh(now)
    }
    let l = live.current
    const interval = 1000 / 120 / speed
    // A try starts on a fresh press, every key let go first; once one is done, the next press starts another.
    if (!paused && (l.phase === "ready" || l.phase === "done")) {
      const clear = input.allUpSince(l.from, TURN_KEYS)
      const first = clear === undefined ? undefined : input.firstPressAfter(clear, TURN_KEYS)
      if (first !== undefined) {
        live.current = l = fresh(first)
        l.phase = "running"
        l.next = first
        onStart()
      }
    }
    if (paused && l.next !== undefined) l.next = now
    while (!paused && l.phase === "running" && l.next !== undefined && l.next <= now) {
      // Each tick is turned with the keys of its own moment, so a slow frame changes nothing.
      if (now - l.next > 120 * interval) l.next = now - 120 * interval
      const held = input.heldKeysAt(l.next) as Set<Key>
      const c = controlsFor(held, input.bindings.invertPitch)
      const turn = { pitch: c.pitch, yaw: c.yaw, roll: c.roll }
      step(l.s, turn)
      l.next += interval
      l.turns.push(turn)
      l.keys.push(TURN_KEYS.filter((key) => held.has(key)))
      l.frames.push(copy(l.s))
      const tick = l.frames.length - 1
      const off = degreesOff(l.s, target)
      l.since = off > TOLERANCE ? -1 : l.since < 0 ? tick : l.since
      const stopped = l.since >= 0 && Math.hypot(l.s.spin[0], l.s.spin[1], l.s.spin[2]) < STOPPED
      if (stopped || tick >= LIMIT) {
        l.phase = "done"
        // The next try waits a moment, so the last key of this one doesn't start it.
        l.from = l.next + 300
        onDone({ frames: l.frames, turns: l.turns, keys: l.keys, arrive: stopped ? l.since : undefined, error: off })
      }
    }
    if (l.phase === "running") clock.current.tick = l.frames.length - 1
  })
  return null
}
