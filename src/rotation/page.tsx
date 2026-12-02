/**
 * Girar no ar (`?girar`): steering a flight. The car comes flying, boosting,
 * and the ball is 6 m to the side of its path; boost only pushes along the nose, so
 * reaching the ball is turning the nose. Watch the quickest keys without air
 * roll, with free air roll and with directional air roll, on the same clock,
 * paused, stepped and scrubbed at will; then fly it yourself and compare. Or
 * turn in place and see the axis the car spins around, or see why directional
 * air roll turns the nose sooner ("Por quê", `why.tsx`). Options in
 * `rlr:rotation`.
 */
import { Line, OrbitControls, useGLTF } from "@react-three/drei"
import { Canvas, useFrame, useThree } from "@react-three/fiber"
import { useEffect, useMemo, useRef, useState } from "react"
import { AdditiveBlending, Box3, type Group, type Mesh, type MeshStandardMaterial, Matrix4, type PerspectiveCamera, Quaternion, Vector3 } from "three"
import { keyName, type Bindings } from "../physics/bindings"
import { Input } from "../physics/input"
import { ControlsSheet } from "../play/controls-sheet"
import { useCarModel } from "../scene/car"
import { controlsFor, type Key } from "../techniques/keys"
import { Cap, Choices, Option } from "../ui/choices"
import { PadIcon } from "../ui/icons"
import { STILL, copyFlight, fly, level, step, type Flight, type Spin, type Turn } from "./air"
import { BALL_RADIUS, PASS, PASSES, SITUATIONS, START, hit, throttleOf, type Situation, type Way } from "./flight"
import { FLIGHTS, type Flown } from "./flights"
import { Why } from "./why"

type Mode = "watch" | "try"

interface Options {
  /** A situation's id, "free" to turn in place, or "why" for why air roll helps. */
  situation: string
  mode: Mode
  speed: number
}

/** The orbit controls, as far as framing needs them. */
type Orbit = { target: Vector3; update: () => void }

const SAVED = "rlr:rotation"
const SPEEDS = [1, 0.5, 0.25]
const DEFAULTS: Options = { situation: "right-down", mode: "watch", speed: 0.5 }

function loadOptions(): Options {
  try {
    const saved = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SAVED) ?? "{}") }
    return saved.situation === "free" || saved.situation === "why" || SITUATIONS.some((s) => s.id === saved.situation) ? saved : DEFAULTS
  } catch {
    return DEFAULTS
  }
}

const seconds = (ticks: number) => `${(ticks / 120).toFixed(2).replace(".", ",")} s`
const ms = (ticks: number) => Math.round((ticks * 1000) / 120)

/** The three ways of turning, each with its colour (line, keys) and its car's paint. */
const WAYS: { id: Way; name: string; colour: string; body: string }[] = [
  { id: "plain", name: "Sem air roll", colour: "#85a7ff", body: "#2f6bff" },
  { id: "free", name: "Air roll livre", colour: "#5fe0a0", body: "#1fae6a" },
  { id: "directional", name: "Air roll direcional", colour: "#ffa45c", body: "#ff8a1f" },
]
const YOU = { name: "Você", colour: "#ffffff", body: "#c9ced8" }

/** A flight played out: the car at every tick (frame i is after i ticks), the keys of each tick, when it touched. */
interface Run {
  frames: Flight[]
  keys: Key[][]
  /** The tick it touched the ball with its front, or undefined if it never did. */
  touch?: number
  /** It touched the ball, but not with its front. */
  side?: boolean
}

/** The keys a tick's turn takes on the keyboard, for a way of turning: free air roll is its key with left or right. */
function keysOf(turn: Turn, way: Way, invertPitch: boolean): Key[] {
  const keys: Key[] = []
  const up = invertPitch ? "forward" : "back"
  const down = invertPitch ? "back" : "forward"
  if (turn.pitch > 0) keys.push(up)
  if (turn.pitch < 0) keys.push(down)
  if (way === "free" && turn.roll) keys.push("powerslide", turn.roll > 0 ? "right" : "left")
  else {
    if (turn.yaw > 0) keys.push("right")
    if (turn.yaw < 0) keys.push("left")
    if (turn.roll > 0) keys.push("rollRight")
    if (turn.roll < 0) keys.push("rollLeft")
  }
  return keys
}

function record(flown: Flown, way: Way, ball: number[], invertPitch: boolean): Run {
  const s = copyFlight(START)
  const frames = [copyFlight(s)]
  const keys: Key[][] = []
  const turns: Turn[] = flown.plan.flatMap(([pitch, yaw, roll, ticks]) => Array<Turn>(ticks).fill({ pitch, yaw, roll }))
  while (frames.length - 1 < flown.touch && !hit(s, ball)) {
    const turn = turns[keys.length] ?? STILL
    keys.push(keysOf(turn, way, invertPitch))
    fly(s, turn, true, throttleOf(turn))
    frames.push(copyFlight(s))
  }
  return { frames, keys, touch: frames.length - 1 }
}

/** The keys that fly a try. */
const FLY_KEYS: Key[] = ["boost", "forward", "back", "left", "right", "powerslide", "rollLeft", "rollRight"]
/** A try that hasn't touched the ball after this many ticks has missed it. */
const LIMIT = 360

/** Your try, ticked by the page and read by the scene. */
interface Live {
  s: Flight
  phase: "ready" | "running" | "done"
  frames: Flight[]
  keys: Key[][]
  /** When the next tick is due (`performance.now()`'s clock), once running; since when a press starts the try. */
  next?: number
  from: number
}

const freshFlight = (from: number): Live => ({ s: copyFlight(START), phase: "ready", frames: [copyFlight(START)], keys: [], from })

/** Where watching is, in ticks, shared by every car on the page and the controls under it. */
interface Clock {
  tick: number
  playing: boolean
  end: number
}

/** A pause at the end before playing again from the top, in ticks. */
const HOLD = 90

export function RotationPage({ onClose }: { onClose: () => void }) {
  const [options, setOptions] = useState(loadOptions)
  const [input, setInput] = useState<Input>()
  const [controls, setControls] = useState(false)
  const [playing, setPlaying] = useState(true)
  /** Your last try and your best, per situation. */
  const [tries, setTries] = useState<{ situation: string; last?: Run; best?: number }>({ situation: options.situation })
  const [running, setRunning] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  const clock = useRef<Clock>({ tick: 0, playing: true, end: 0 })
  const live = useRef<Live>(freshFlight(0))

  const situation = SITUATIONS.find((s) => s.id === options.situation)
  const why = options.situation === "why"
  const mode: Mode = options.mode
  const invertPitch = input?.bindings.invertPitch ?? false
  const runs = useMemo(
    () => situation && (Object.fromEntries(WAYS.map((way) => [way.id, record(FLIGHTS[situation.id][way.id], way.id, situation.ball, invertPitch)])) as Record<Way, Run>),
    [situation, invertPitch],
  )
  const mine = tries.situation === options.situation ? tries : { situation: options.situation, last: undefined, best: undefined }
  /** Whether the clock plays: watching, or looking back at your try (not while you fly). */
  const shown = mode === "watch" || (!!mine.last && !running)
  const end = runs ? Math.max(...WAYS.map((w) => runs[w.id].frames.length - 1), mode === "try" && mine.last ? mine.last.frames.length - 1 : 0) : 0
  clock.current.end = end

  const change = (patch: Partial<Options>) =>
    setOptions((was) => {
      const next = { ...was, ...patch }
      try {
        localStorage.setItem(SAVED, JSON.stringify(next))
      } catch {
        // Kept for this visit only.
      }
      return next
    })

  useEffect(() => {
    const made = new Input(stage.current!)
    setInput(made)
    return () => made.dispose()
  }, [])

  // A new situation or mode starts over: watching from the top, your try from the start.
  useEffect(() => {
    clock.current.tick = 0
    live.current = freshFlight(performance.now())
    setRunning(false)
    setPlaying(true)
  }, [options.situation, mode])

  useEffect(() => {
    clock.current.playing = playing
  }, [playing])

  // Space plays and pauses; the arrows step a tick (with Shift, a tenth of a second); Home goes back to the start.
  useEffect(() => {
    if (!shown) return
    const onKey = (event: KeyboardEvent) => {
      const c = clock.current
      if (event.code === "Space") {
        if (c.tick >= c.end) c.tick = 0
        setPlaying(!c.playing)
      } else if (event.code === "ArrowLeft" || event.code === "ArrowRight") {
        const by = (event.shiftKey ? 12 : 1) * (event.code === "ArrowLeft" ? -1 : 1)
        c.tick = Math.max(0, Math.min(c.end, Math.floor(c.tick) + by))
        setPlaying(false)
      } else if (event.code === "Home") {
        c.tick = 0
        setPlaying(false)
      } else return
      event.preventDefault()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [shown])

  const onDone = (run: Run) => {
    setRunning(false)
    clock.current.tick = 0
    setPlaying(true)
    setTries((was) => {
      const same = was.situation === options.situation
      const before = same ? was.best : undefined
      const best = run.touch === undefined ? before : before === undefined ? run.touch : Math.min(before, run.touch)
      return { situation: options.situation, last: run, best }
    })
  }

  const span = Math.max(end, 60)
  const yours = mode === "try" && mine.last && !running ? mine.last : undefined

  return (
    <div ref={stage} className="fixed inset-0 select-none bg-[#050a1a] font-['Space_Grotesk',system-ui,sans-serif] text-white">
      {!why && (
        <Canvas dpr={[1, 2]} camera={{ position: [-5.2, 1.2, 0], fov: 42, near: 0.05, far: 400 }} gl={{ antialias: true }}>
          <color attach="background" args={["#050a1a"]} />
          <hemisphereLight args={["#c9d6ff", "#0b1430", 1.1]} />
          <directionalLight position={[-3, 6, 2]} intensity={2.2} />
          <directionalLight position={[4, 2, -3]} intensity={0.6} color="#85a7ff" />
          {situation && runs ? (
            <>
              <Ticker clock={clock} speed={options.speed} />
              <Framing situation={situation} />
              <Floor y={-6} />
              <BallModel at={situation.ball} />
              <StraightPath />
              {WAYS.map((way) => (
                <Path key={way.id} run={runs[way.id]} colour={way.colour} faint={!shown} />
              ))}
              {shown && WAYS.map((way) => <Flown key={way.id} run={runs[way.id]} body={way.body} clock={clock} boosting />)}
              {yours && <Path run={yours} colour={YOU.colour} />}
              {yours && <Flown run={yours} body={YOU.body} clock={clock} />}
              {mode === "try" && input && (
                <Flying
                  input={input}
                  live={live}
                  ball={situation.ball}
                  speed={options.speed}
                  paused={controls}
                  onStart={() => setRunning(true)}
                  onDone={onDone}
                  onReset={() => setRunning(false)}
                />
              )}
              <OrbitControls makeDefault enabled={mode === "watch"} enablePan={false} minDistance={4} maxDistance={90} />
            </>
          ) : (
            <>
              <FreeFraming />
              <Floor y={-1.8} arrow />
              {input && <Turning input={input} paused={controls} />}
              <OrbitControls makeDefault enablePan={false} minDistance={2} maxDistance={12} />
            </>
          )}
        </Canvas>
      )}
      {why && input && <Why bindings={input.bindings} />}

      <div data-ui className="absolute left-4 top-4 flex max-w-[calc(100%-2rem)] flex-wrap items-center gap-2 text-[12px]">
        <button onClick={onClose} className="rounded-full border border-white/10 bg-[#0b1430]/85 px-3.5 py-1.5 text-white/80 backdrop-blur hover:bg-white/10">
          ← Início
        </button>
        <Choices label="A bola, 6 m à direita">
          {SITUATIONS.map((s) => (
            <Option key={s.id} active={s.id === options.situation} onClick={() => change({ situation: s.id })} hint={`${s.name} do seu caminho, a ${s.off / 100} m`}>
              <span className="text-[14px]">→</span> {s.short}
            </Option>
          ))}
        </Choices>
        <Choices label="">
          <Option active={why} onClick={() => change({ situation: "why" })} hint="Por que o air roll direcional vira o nariz mais rápido">
            Por quê
          </Option>
          <Option active={!situation && !why} onClick={() => change({ situation: "free" })} hint="Sem voo nem bola: gire parado e veja em volta de que eixo o carro gira">
            Girar parado
          </Option>
        </Choices>
        {situation && (
          <Choices label="">
            <Option active={mode === "watch"} onClick={() => change({ mode: "watch" })} hint="Os três jeitos mais rápidos, no mesmo relógio">
              Ver
            </Option>
            <Option active={mode === "try"} onClick={() => change({ mode: "try" })} hint="Você voa: o tempo começa na sua primeira tecla">
              Tentar
            </Option>
          </Choices>
        )}
        <button
          onClick={() => setControls(true)}
          className="flex h-8 items-center gap-1.5 rounded-xl bg-[#0b1430]/85 px-3 text-white/75 backdrop-blur hover:text-white"
          title="As teclas do seu jogo"
        >
          <PadIcon />
          Controles
        </button>
      </div>

      {!why && (
        <div data-ui className="absolute inset-x-4 bottom-4 mx-auto max-w-[960px] rounded-2xl border border-white/10 bg-[#0b1430]/90 p-4 text-[12px] backdrop-blur">
          {situation && runs && input ? (
            <>
              <p className="text-[15px] font-medium">{verdict(situation, runs)}</p>
              <p className="mt-1 text-white/55" title="Nariz 30° pra cima, a 1100 uu/s, boost segurado o tempo todo nos três. Pro outro lado, as mesmas teclas espelhadas.">
                Você vem voando com boost e a bola está a {situation.off / 100} m {situation.name.toLowerCase()} de onde você passaria em {PASSES.toFixed(1).replace(".", ",")} s (o
                tracejado). O boost só empurra pra onde o nariz aponta: chegar na bola é virar o nariz.{" "}
                <button onClick={() => change({ situation: "why" })} className="text-[#85a7ff] underline-offset-2 hover:underline">
                  Por que o air roll ajuda?
                </button>
              </p>
              <div className="mt-2.5 space-y-1.5">
                {WAYS.map((way) => (
                  <Lane key={way.id} name={way.name} colour={way.colour} run={runs[way.id]} span={span} bindings={input.bindings} clock={shown ? clock : undefined} />
                ))}
                {mode === "try" && (
                  <Lane
                    name={YOU.name}
                    colour={YOU.colour}
                    run={running ? undefined : mine.last}
                    live={running ? live : undefined}
                    span={span}
                    bindings={input.bindings}
                    clock={shown ? clock : undefined}
                    note={
                      running
                        ? "voando…"
                        : mine.last
                          ? `${mine.last.touch !== undefined ? `tocou em ${seconds(mine.last.touch)}` : mine.last.side ? "bateu de lado" : "passou da bola"}${mine.best !== undefined && mine.best !== mine.last.touch ? ` · melhor ${seconds(mine.best)}` : ""}`
                          : `segure ${keyName(input.bindings.keys.boost)} e voe até a bola`
                    }
                  />
                )}
              </div>
              {shown && <Transport clock={clock} playing={playing} setPlaying={setPlaying} speed={options.speed} onSpeed={(speed) => change({ speed })} />}
              {mode === "try" && (
                <p className="mt-2 text-right text-[11px] text-white/40">
                  {running ? "" : "a próxima tecla de voo começa outra tentativa · "}
                  {keyName(input.bindings.keys.reset)} recomeça
                </p>
              )}
            </>
          ) : (
            input && (
              <>
                <p className="text-[15px] font-medium">Gire à vontade</p>
                <p className="mt-1 text-white/55">
                  O carro fica parado no ar. A seta branca é o eixo em volta do qual ele está girando, apontada pro lado do nariz. Repare como o air roll (
                  {keyName(input.bindings.keys.rollLeft)}/{keyName(input.bindings.keys.rollRight)}) inclina esse eixo quando junta com {keyName(input.bindings.keys.forward)},{" "}
                  {keyName(input.bindings.keys.left)}, {keyName(input.bindings.keys.back)} ou {keyName(input.bindings.keys.right)}.
                </p>
                <div className="mt-3">
                  <TurningLane bindings={input.bindings} />
                </div>
                <p className="mt-2 text-right text-[11px] text-white/40">{keyName(input.bindings.keys.reset)} volta o carro · arraste pra olhar em volta</p>
              </>
            )
          )}
        </div>
      )}

      {controls && input && <ControlsSheet input={input} onClose={() => setControls(false)} />}
    </div>
  )
}

/** What the three ways say about air roll here. */
function verdict(situation: Situation, runs: Record<Way, Run>) {
  const t = (way: Way) => runs[way].touch ?? Infinity
  const plain = t("plain")
  const free = t("free")
  const directional = t("directional")
  const best = Math.min(free, directional)
  if (plain - best <= 2) return `Aqui o air roll não ajuda: ${seconds(plain)} com ou sem ele.`
  if (free <= directional + 2) return `Aqui o air roll chega ${ms(plain - best)} ms antes, livre ou direcional: ${seconds(best)}, contra ${seconds(plain)} sem.`
  const also = plain - free > 2 ? `; o livre, ${ms(plain - free)} ms` : "; o livre não ajuda"
  return `Aqui o air roll direcional chega ${ms(plain - directional)} ms antes: ${seconds(directional)}, contra ${seconds(plain)} sem air roll${also}.`
}

/** Moves the clock while it plays, looping after a pause at the end. */
function Ticker({ clock, speed }: { clock: React.RefObject<Clock>; speed: number }) {
  useFrame((_, delta) => {
    const c = clock.current
    if (!c.playing) return
    c.tick += Math.min(delta, 0.1) * 120 * speed
    if (c.tick >= c.end + HOLD) c.tick = 0
  })
  return null
}

/** Play, pause, a tick back or ahead, a slider along the whole flight, and the speed. */
function Transport({
  clock,
  playing,
  setPlaying,
  speed,
  onSpeed,
}: {
  clock: React.RefObject<Clock>
  playing: boolean
  setPlaying: (playing: boolean) => void
  speed: number
  onSpeed: (speed: number) => void
}) {
  const slider = useRef<HTMLInputElement>(null)
  const time = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let frame = 0
    const loop = () => {
      frame = requestAnimationFrame(loop)
      const c = clock.current
      const tick = Math.min(Math.floor(c.tick), c.end)
      if (slider.current) {
        slider.current.max = String(c.end)
        slider.current.value = String(tick)
      }
      if (time.current) time.current.textContent = `${seconds(tick)} / ${seconds(c.end)}`
    }
    frame = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(frame)
  }, [clock])
  const by = (ticks: number) => {
    const c = clock.current
    c.tick = Math.max(0, Math.min(c.end, Math.floor(c.tick) + ticks))
    setPlaying(false)
  }
  const button = "flex h-8 w-8 items-center justify-center rounded-lg text-white/75 hover:bg-white/10 hover:text-white"
  return (
    <div className="mt-2.5 flex items-center gap-1 border-t border-white/10 pt-2.5">
      <button className={button} onClick={() => ((clock.current.tick = 0), setPlaying(false))} title="Voltar pro começo (Home)" aria-label="Voltar pro começo">
        <Icon d="M3 2h1.6v10H3zM12 2v10L5.5 7z" />
      </button>
      <button className={button} onClick={() => by(-1)} title="Um tick pra trás (←; com Shift, 0,1 s)" aria-label="Um tick pra trás">
        <Icon d="M10 2.5v9L4 7z" />
      </button>
      <button
        className={`${button} w-10 bg-white/10 text-white`}
        onClick={() => {
          const c = clock.current
          if (!playing && c.tick >= c.end) c.tick = 0
          setPlaying(!playing)
        }}
        title="Tocar ou pausar (espaço)"
        aria-label={playing ? "Pausar" : "Tocar"}
      >
        {playing ? <Icon d="M3.5 2h2.6v10H3.5zM7.9 2h2.6v10H7.9z" /> : <Icon d="M3.5 1.8v10.4L12 7z" />}
      </button>
      <button className={button} onClick={() => by(1)} title="Um tick pra frente (→; com Shift, 0,1 s)" aria-label="Um tick pra frente">
        <Icon d="M4 2.5v9L10 7z" />
      </button>
      <input
        ref={slider}
        type="range"
        min={0}
        step={1}
        className="mx-2 h-1 flex-1 accent-white"
        onInput={(event) => {
          clock.current.tick = Number((event.target as HTMLInputElement).value)
          setPlaying(false)
        }}
        aria-label="Momento do voo"
      />
      <span ref={time} className="w-[96px] text-right tabular-nums text-white/60" />
      <Choices label="">
        {SPEEDS.map((s) => (
          <Option key={s} active={speed === s} onClick={() => onSpeed(s)}>
            {s * 100}%
          </Option>
        ))}
      </Choices>
    </div>
  )
}

function Icon({ d }: { d: string }) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden>
      <path d={d} />
    </svg>
  )
}

const KEY_ORDER: Key[] = ["boost", "forward", "back", "left", "right", "powerslide", "rollLeft", "rollRight"]

interface Hold {
  key: Key
  from: number
  to: number
}

function holdsOf(keys: Key[][]): Hold[] {
  const holds: Hold[] = []
  const open = new Map<Key, Hold>()
  keys.forEach((down, tick) => {
    const now = new Set(down)
    for (const [key, hold] of open) if (!now.has(key)) ((hold.to = tick), open.delete(key))
    for (const key of now) if (!open.has(key)) open.set(key, holds[holds.push({ key, from: tick, to: tick + 1 }) - 1])
  })
  for (const hold of open.values()) hold.to = keys.length
  return holds
}

/**
 * One way's keys along time, on the same scale as the others: a row per key it
 * uses, the moment it touches the ball, and the playhead.
 */
function Lane({
  name,
  colour,
  run,
  live,
  span,
  bindings,
  clock,
  note,
}: {
  name: string
  colour: string
  run?: Run
  live?: React.RefObject<Live>
  span: number
  bindings: Bindings
  clock?: React.RefObject<Clock>
  note?: string
}) {
  const head = useRef<HTMLDivElement>(null)
  const [flying, setFlying] = useState<Key[][]>()
  useEffect(() => {
    let frame = 0
    let last = 0
    const loop = (time: number) => {
      frame = requestAnimationFrame(loop)
      if (head.current && clock) {
        const tick = Math.min(clock.current.tick, clock.current.end)
        head.current.style.left = `${Math.min(100, (tick / span) * 100)}%`
      }
      if (live && time - last > 60) {
        last = time
        setFlying(live.current.phase === "ready" ? undefined : [...live.current.keys])
      }
    }
    frame = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(frame)
  }, [clock, live, span])

  const keys = live ? (flying ?? []) : (run?.keys ?? [])
  const holds = holdsOf(keys)
  const rows = KEY_ORDER.filter((key) => holds.some((hold) => hold.key === key))
  const at = (tick: number) => `${Math.min(100, (tick / span) * 100)}%`
  const touch = live ? undefined : run?.touch

  return (
    <div className="grid grid-cols-[150px_1fr] items-center gap-3">
      <div>
        <p className="flex items-center gap-1.5 text-white/85">
          <span className="h-2 w-2 rounded-full" style={{ background: colour }} />
          {name}
        </p>
        <p className="mt-0.5 tabular-nums text-white/50">{note ?? (touch !== undefined ? `tocou em ${seconds(touch)}` : "")}</p>
      </div>
      <div className="relative min-h-[24px] rounded-lg bg-white/[0.04] py-0.5">
        {rows.map((key) => (
          <div key={key} className="relative h-[14px]">
            <span className="absolute -left-0.5 top-0 z-10 -translate-x-full pr-1 text-white/60">
              <Cap code={bindings.keys[key]} />
            </span>
            {holds
              .filter((hold) => hold.key === key)
              .map((hold, index) => (
                <span
                  key={index}
                  className="absolute top-[3px] h-2 rounded-sm opacity-80"
                  style={{ left: at(hold.from), width: `calc(${at(hold.to)} - ${at(hold.from)})`, background: colour }}
                />
              ))}
          </div>
        ))}
        {touch !== undefined && <span className="absolute inset-y-0 w-0.5 bg-white" style={{ left: at(touch) }} title={`Tocou: ${seconds(touch)}`} />}
        {clock && <div ref={head} className="pointer-events-none absolute inset-y-0 w-px bg-white/60" />}
        {[...Array(Math.floor(span / 12) + 1).keys()].map((n) => (
          <span key={n} className={`absolute bottom-0 w-px ${n % 10 ? "h-1 bg-white/15" : "h-2 bg-white/30"}`} style={{ left: at(n * 12) }} />
        ))}
      </div>
    </div>
  )
}

/** The game's uu (Z up) as the scene's metres (Y up). */
const scene = (v: number[], to = new Vector3()) => to.set(v[0] / 100, v[2] / 100, v[1] / 100)

const basis = new Matrix4()
const fwd = new Vector3()
const upward = new Vector3()
const rightward = new Vector3()

/** A car's axes in the game (Z up) as a scene rotation (Y up), the car's own X ahead, Y up, Z right. */
function quaternionOf(s: { forward: number[]; up: number[]; right: number[] }, out: Quaternion) {
  const axis = (v: number[], to: Vector3) => to.set(v[0], v[2], v[1])
  return out.setFromRotationMatrix(basis.makeBasis(axis(s.forward, fwd), axis(s.up, upward), axis(s.right, rightward)))
}

/**
 * Lifts what the camera sees to the part of the screen above the panel: the
 * picture is drawn as if the screen went `below` of its height further down.
 */
function useLift(below: number, fov: number) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera
  const { width, height } = useThree((state) => state.size)
  useEffect(() => {
    camera.fov = fov
    camera.setViewOffset(width, height, 0, height * below, width, height)
    camera.updateProjectionMatrix()
  }, [camera, width, height, below, fov])
}

/**
 * Behind the start, a little above, looking down the path the car would take
 * holding only boost: the ball shows off it the way the situation says.
 */
function Framing({ situation }: { situation: Situation }) {
  const camera = useThree((state) => state.camera)
  const controls = useThree((state) => state.controls) as Orbit | null
  useLift(0.2, 50)
  useEffect(() => {
    const at = scene(PASS)
    const start = scene(START.pos)
    const ahead = scene(START.forward).normalize()
    const up = scene(START.up).normalize()
    camera.position.copy(start).addScaledVector(ahead, -8).addScaledVector(up, 1.5)
    camera.lookAt(at)
    if (controls) {
      controls.target.copy(at)
      controls.update()
    }
  }, [situation, camera, controls])
  return null
}

/** Turning in place: close behind the car, a little to its left. */
function FreeFraming() {
  const camera = useThree((state) => state.camera)
  const controls = useThree((state) => state.controls) as Orbit | null
  useLift(0, 42)
  useEffect(() => {
    camera.position.set(-5.2, 1.2, 0)
    if (controls) {
      controls.target.set(0, -0.75, 0)
      controls.update()
    }
  }, [camera, controls])
  return null
}

const BALL = `${import.meta.env.BASE_URL}models/ball.glb`

function BallModel({ at }: { at: number[] }) {
  const { scene: model } = useGLTF(BALL)
  const ball = useMemo(() => model.clone(true), [model])
  const scale = useMemo(() => BALL_RADIUS / 100 / (new Box3().setFromObject(model).getSize(new Vector3()).x / 2), [model])
  return (
    <group position={scene(at)}>
      <group scale={scale}>
        <primitive object={ball} />
      </group>
    </group>
  )
}

/** Where the car goes holding only boost: the path the ball is off. */
function StraightPath() {
  const points = useMemo(() => {
    const s = copyFlight(START)
    const out = [scene(s.pos)]
    for (let i = 0; i < 150; i++) {
      fly(s, STILL, true, 0)
      if (i % 3 === 2) out.push(scene(s.pos))
    }
    return out
  }, [])
  return <Line points={points} color="#ffffff" lineWidth={1} dashed dashSize={0.4} gapSize={0.3} transparent opacity={0.4} />
}

/** A run's whole path, as a line. */
function Path({ run, colour, faint }: { run: Run; colour: string; faint?: boolean }) {
  const points = useMemo(() => run.frames.filter((_, i) => i % 2 === 0 || i === run.frames.length - 1).map((f) => scene(f.pos)), [run])
  return <Line points={points} color={colour} lineWidth={faint ? 1.5 : 3} transparent opacity={faint ? 0.35 : 0.85} />
}

/** A run's car on the shared clock; it stays where it touched the ball. */
function Flown({ run, body, clock, boosting }: { run: Run; body: string; clock: React.RefObject<Clock>; boosting?: boolean }) {
  const car = useRef<Group>(null)
  const flame = useRef<Group>(null)
  useFrame(() => {
    const tick = Math.min(Math.floor(clock.current.tick), run.frames.length - 1)
    const s = run.frames[tick]
    if (!car.current) return
    scene(s.pos, car.current.position)
    quaternionOf(s, car.current.quaternion)
    const done = run.touch !== undefined && tick >= run.touch
    if (flame.current) flame.current.visible = !done && (boosting || (run.keys[tick]?.includes("boost") ?? false))
  })
  return (
    <group ref={car}>
      <CarModel body={body} />
      <Flame ref={flame} />
    </group>
  )
}

/** Your try: your keys fly the car at the physics' own 120 a second (slower if asked), from your first press. */
function Flying({
  input,
  live,
  ball,
  speed,
  paused,
  onStart,
  onDone,
  onReset,
}: {
  input: Input
  live: React.RefObject<Live>
  ball: number[]
  speed: number
  paused: boolean
  onStart: () => void
  onDone: (run: Run) => void
  onReset: () => void
}) {
  const car = useRef<Group>(null)
  const flame = useRef<Group>(null)
  const trail = useRef<React.ComponentRef<typeof Line>>(null)
  const boosting = useRef(false)

  useFrame(() => {
    const now = performance.now()
    while (input.reset > 0) {
      input.reset--
      live.current = freshFlight(now)
      onReset()
    }
    let l = live.current
    const interval = 1000 / 120 / speed
    // A try starts on a fresh press, every key let go first; once one is done, the next press starts another.
    if (!paused && (l.phase === "ready" || l.phase === "done")) {
      const clear = input.allUpSince(l.from, FLY_KEYS)
      const first = clear === undefined ? undefined : input.firstPressAfter(clear, FLY_KEYS)
      if (first !== undefined) {
        if (l.phase === "done") live.current = l = freshFlight(first)
        l.phase = "running"
        l.next = first
        onStart()
      }
    }
    if (paused) l.next = l.next === undefined ? undefined : now
    while (!paused && l.phase === "running" && l.next !== undefined && l.next <= now) {
      // Each tick is flown with the keys of its own moment, so a slow frame changes nothing.
      if (now - l.next > 120 * interval) l.next = now - 120 * interval
      const held = input.heldKeysAt(l.next) as Set<Key>
      const c = controlsFor(held, input.bindings.invertPitch)
      fly(l.s, { pitch: c.pitch, yaw: c.yaw, roll: c.roll }, c.boost, c.throttle)
      boosting.current = l.s.boosting >= 0
      l.next += interval
      l.keys.push(FLY_KEYS.filter((key) => held.has(key)))
      l.frames.push(copyFlight(l.s))
      const touched = hit(l.s, ball)
      if (touched || l.keys.length >= LIMIT) {
        l.phase = "done"
        // The next try waits a moment, so the last key of this one doesn't start it.
        l.from = l.next + 400
        onDone({ frames: l.frames, keys: l.keys, touch: touched > 0 ? l.keys.length : undefined, side: touched < 0 })
      }
    }
    if (car.current) {
      car.current.visible = l.phase !== "done"
      scene(l.s.pos, car.current.position)
      quaternionOf(l.s, car.current.quaternion)
    }
    if (flame.current) flame.current.visible = l.phase === "running" && boosting.current
    if (trail.current) {
      trail.current.visible = l.phase === "running" && l.frames.length > 2
      if (trail.current.visible) {
        const points: number[] = []
        for (let i = 0; i < l.frames.length; i += 2) points.push(l.frames[i].pos[0] / 100, l.frames[i].pos[2] / 100, l.frames[i].pos[1] / 100)
        trail.current.geometry.setPositions(points)
      }
    }
  })

  return (
    <>
      <group ref={car}>
        <CarModel body={YOU.body} />
        <Flame ref={flame} />
      </group>
      <Line ref={trail} points={[0, 0, 0, 0, 0, 0.01]} color={YOU.colour} lineWidth={2.5} transparent opacity={0.8} />
    </>
  )
}

/** A car painted `body`. */
function CarModel({ body }: { body: string }) {
  const { model } = useCarModel("octane", 0)
  useMemo(
    () =>
      model.traverse((part) => {
        const mesh = part as Mesh
        if (!mesh.isMesh) return
        const material = mesh.material as MeshStandardMaterial
        if (/Body/.test(material.name)) material.color.set(body)
      }),
    [model, body],
  )
  return <primitive object={model} />
}

/** The boost's flame out of the back of the car, as the replays' cars have it. */
function Flame({ ref }: { ref: React.Ref<Group> }) {
  return (
    <group ref={ref} position={[0.1388 - 0.59, 0.22, 0]} rotation-z={Math.PI / 2}>
      <mesh position-y={0.28}>
        <coneGeometry args={[0.11, 0.56, 16, 1, true]} />
        <meshBasicMaterial color="#ff7a1a" transparent opacity={0.55} blending={AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh position-y={0.16}>
        <coneGeometry args={[0.06, 0.32, 12, 1, true]} />
        <meshBasicMaterial color="#fff1b8" transparent opacity={0.9} blending={AdditiveBlending} depthWrite={false} />
      </mesh>
    </group>
  )
}

/** Turning in place: the car, and the keys of the last few seconds for the lane to read back. */
const turning = { s: level(), keys: [] as Key[][] }

/** The car hanging in the air, turned by your keys at 120 a second, with the axis it spins around. */
function Turning({ input, paused }: { input: Input; paused: boolean }) {
  const car = useRef<Group>(null)
  const spin = useRef<Spin>(turning.s)
  const next = useRef<number>(undefined)
  useFrame(() => {
    const now = performance.now()
    while (input.reset > 0) {
      input.reset--
      turning.s = level()
    }
    if (paused || next.current === undefined) next.current = now
    while (next.current <= now) {
      if (now - next.current > 1000) next.current = now - 1000
      const held = input.heldKeysAt(next.current) as Set<Key>
      const c = controlsFor(held, input.bindings.invertPitch)
      step(turning.s, { pitch: c.pitch, yaw: c.yaw, roll: c.roll })
      turning.keys.push(FLY_KEYS.filter((key) => key !== "boost" && held.has(key)))
      if (turning.keys.length > 1200) turning.keys.splice(0, 600)
      next.current += 1000 / 120
    }
    spin.current = turning.s
    if (car.current) quaternionOf(turning.s, car.current.quaternion)
  })
  return (
    <group>
      <group ref={car}>
        <CarModel body="#2f6bff" />
      </group>
      <SpinAxis spin={spin} />
    </group>
  )
}

/** Turning in place, the keys scroll by: the last two seconds. */
function TurningLane({ bindings }: { bindings: Bindings }) {
  const [keys, setKeys] = useState<Key[][]>([])
  useEffect(() => {
    const timer = setInterval(() => setKeys(turning.keys.slice(-240)), 60)
    return () => clearInterval(timer)
  }, [])
  return <Lane name="Você" colour={YOU.colour} run={{ frames: [], keys }} span={240} bindings={bindings} />
}

const along = new Vector3()
const noseNow = new Vector3()
const Y = new Vector3(0, 1, 0)

/**
 * The axis the car spins around, through its middle, pointing to the side its
 * nose leans to, longer the faster it spins.
 */
function SpinAxis({ spin }: { spin: React.RefObject<Spin> }) {
  const root = useRef<Group>(null)
  useFrame(() => {
    const group = root.current
    if (!group) return
    const s = spin.current
    // The game's spin as a scene vector: the axes swap (a mirror), so it turns the other way round.
    along.set(-s.spin[0], -s.spin[2], -s.spin[1])
    const speed = along.length()
    group.visible = speed > 0.15
    if (!group.visible) return
    along.divideScalar(speed)
    noseNow.set(s.forward[0], s.forward[2], s.forward[1])
    if (along.dot(noseNow) < 0) along.negate()
    group.quaternion.setFromUnitVectors(Y, along)
    group.scale.set(1, 0.4 + (speed / 5.5) * 0.8, 1)
  })
  return (
    <group ref={root}>
      <mesh position={[0, 0, 0]}>
        <cylinderGeometry args={[0.014, 0.014, 2.4, 8]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>
      <mesh position={[0, 1.25, 0]}>
        <coneGeometry args={[0.05, 0.14, 12]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>
    </group>
  )
}

/** A floor far below, so up and down read; turning in place, an arrow on it points ahead, where the car starts facing. */
function Floor({ y, arrow }: { y: number; arrow?: boolean }) {
  return (
    <group position={[0, y, 0]}>
      <gridHelper args={[arrow ? 40 : 120, arrow ? 40 : 60, "#1d3166", "#101c3d"]} />
      {arrow && (
        <>
          <mesh position={[3, 0.01, 0]} rotation-x={-Math.PI / 2}>
            <planeGeometry args={[3, 0.04]} />
            <meshBasicMaterial color="#85a7ff" transparent opacity={0.5} />
          </mesh>
          <mesh position={[4.6, 0.01, 0]} rotation={[-Math.PI / 2, 0, -Math.PI / 2]}>
            <circleGeometry args={[0.12, 3]} />
            <meshBasicMaterial color="#85a7ff" transparent opacity={0.5} />
          </mesh>
        </>
      )}
    </group>
  )
}
