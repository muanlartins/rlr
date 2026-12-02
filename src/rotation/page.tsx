/**
 * Girar no ar (`?girar`): first the movement ("Movimento", `move.tsx`): the
 * nose swung 90° without air roll and with directional air roll, side by side,
 * with the forces the keys put on it drawn on the car. Then a flight: the car
 * comes flying, boosting, and the ball is 6 m to the side of its path; boost
 * only pushes along the nose, so reaching the ball is turning the nose. Watch
 * the quickest keys both ways on the same clock, paused, stepped and scrubbed
 * at will; then fly it yourself and compare. Or turn in place and see the axis
 * the car spins around, or see why directional air roll turns the nose sooner
 * ("Por quê", `why.tsx`). Options in `rlr:rotation`.
 */
import { Line, OrbitControls, useGLTF } from "@react-three/drei"
import { Canvas, useFrame, useThree } from "@react-three/fiber"
import { useEffect, useMemo, useRef, useState } from "react"
import { Box3, type Group, Vector3 } from "three"
import { keyName, type Bindings } from "../physics/bindings"
import { Input } from "../physics/input"
import { ControlsSheet } from "../play/controls-sheet"
import { controlsFor, type Key } from "../techniques/keys"
import { Choices, Option } from "../ui/choices"
import { PadIcon } from "../ui/icons"
import { STILL, copyFlight, fly, level, step, type Flight, type Spin, type Turn } from "./air"
import { BALL_RADIUS, PASS, PASSES, SITUATIONS, START, hit, throttleOf, type Situation, type Way } from "./flight"
import { FLIGHTS, type Flown } from "./flights"
import { MoveView, PSIS } from "./move"
import { CarModel, type Clock, Flame, Lane, Ticker, Transport, keysOf, ms, quaternionOf, scene, seconds, useLift } from "./stage"
import { Why } from "./why"

type Mode = "watch" | "try"

interface Options {
  /** "move" to watch the nose swing, a situation's id, "free" to turn in place, or "why" for why air roll helps. */
  situation: string
  mode: Mode
  speed: number
  /** Where the nose swings to in "move": degrees off the roof, clockwise seen from behind. */
  psi: number
}

/** The orbit controls, as far as framing needs them. */
type Orbit = { target: Vector3; update: () => void }

const SAVED = "rlr:rotation"

const DEFAULTS: Options = { situation: "move", mode: "watch", speed: 0.5, psi: 90 }

function loadOptions(): Options {
  try {
    const saved = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SAVED) ?? "{}") }
    const known = ["move", "free", "why"].includes(saved.situation) || SITUATIONS.some((s) => s.id === saved.situation)
    return known && PSIS.includes(saved.psi) ? saved : DEFAULTS
  } catch {
    return DEFAULTS
  }
}

/** The two ways of turning watched (free air roll is in the data, not shown), each with its colour (line, keys) and its car's paint. */
const WAYS: { id: "plain" | "directional"; name: string; colour: string; body: string }[] = [
  { id: "plain", name: "Sem air roll", colour: "#85a7ff", body: "#2f6bff" },
  { id: "directional", name: "Air roll direcional", colour: "#ffa45c", body: "#ff8a1f" },
]
const YOU = { name: "Você", colour: "#ffffff", body: "#c9ced8" }

type Runs = Record<"plain" | "directional", Run>

/** A flight played out: the car at every tick (frame i is after i ticks), the keys of each tick, when it touched. */
interface Run {
  frames: Flight[]
  keys: Key[][]
  /** The tick it touched the ball with its front, or undefined if it never did. */
  touch?: number
  /** It touched the ball, but not with its front. */
  side?: boolean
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
  const moving = options.situation === "move"
  const mode: Mode = options.mode
  const invertPitch = input?.bindings.invertPitch ?? false
  const runs = useMemo(
    () => situation && (Object.fromEntries(WAYS.map((way) => [way.id, record(FLIGHTS[situation.id][way.id], way.id, situation.ball, invertPitch)])) as Runs),
    [situation, invertPitch],
  )
  const mine = tries.situation === options.situation ? tries : { situation: options.situation, last: undefined, best: undefined }
  /** Whether the clock plays: watching, or looking back at your try (not while you fly). */
  const shown = moving || mode === "watch" || (!!mine.last && !running)
  const end = runs ? Math.max(...WAYS.map((w) => runs[w.id].frames.length - 1), mode === "try" && mine.last ? mine.last.frames.length - 1 : 0) : 0
  if (!moving) clock.current.end = end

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
  }, [options.situation, mode, options.psi])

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
      {!why && !moving && (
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
      {moving && input && (
        <MoveView
          psi={options.psi}
          onPsi={(psi) => change({ psi })}
          bindings={input.bindings}
          clock={clock}
          playing={playing}
          setPlaying={setPlaying}
          speed={options.speed}
          onSpeed={(speed) => change({ speed })}
        />
      )}

      <div data-ui className="absolute left-4 top-4 flex max-w-[calc(100%-2rem)] flex-wrap items-center gap-2 text-[12px]">
        <button onClick={onClose} className="rounded-full border border-white/10 bg-[#0b1430]/85 px-3.5 py-1.5 text-white/80 backdrop-blur hover:bg-white/10">
          ← Início
        </button>
        <Choices label="">
          <Option active={moving} onClick={() => change({ situation: "move" })} hint="Os dois jeitos de virar o nariz 90°, lado a lado, com as forças desenhadas no carro">
            Movimento
          </Option>
        </Choices>
        <Choices label="Voo até a bola, 6 m à direita">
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
          <Option
            active={!situation && !why && !moving}
            onClick={() => change({ situation: "free" })}
            hint="Sem voo nem bola: gire parado e veja em volta de que eixo o carro gira"
          >
            Girar parado
          </Option>
        </Choices>
        {situation && (
          <Choices label="">
            <Option active={mode === "watch"} onClick={() => change({ mode: "watch" })} hint="Os dois jeitos mais rápidos, no mesmo relógio">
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

      {!why && !moving && (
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

/** What the two ways say about air roll here. */
function verdict(situation: Situation, runs: Runs) {
  const plain = runs.plain.touch ?? Infinity
  const directional = runs.directional.touch ?? Infinity
  if (plain - directional <= 2) return `Aqui o air roll não ajuda: ${seconds(plain)} com ou sem ele.`
  return `Aqui o air roll direcional chega ${ms(plain - directional)} ms antes: ${seconds(directional)}, contra ${seconds(plain)} sem air roll.`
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
  return <Lane name="Você" colour={YOU.colour} run={{ keys }} span={240} bindings={bindings} />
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
