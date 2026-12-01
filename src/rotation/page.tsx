/**
 * Girar no ar (`?girar`): the car hangs in the air and only turns, as on
 * RocketSim's air control (`air.ts`). Pick a way to face and watch the
 * quickest keys to it without air roll and with it, side by side, then try
 * it yourself against them; or turn freely and see the axis the car spins
 * around. Options in `rlr:rotation`.
 */
import { OrbitControls } from "@react-three/drei"
import { Canvas, useFrame } from "@react-three/fiber"
import { useEffect, useMemo, useRef, useState } from "react"
import { type Group, type Mesh, type MeshStandardMaterial, Matrix4, Quaternion, Vector3 } from "three"
import { keyName, type Bindings } from "../physics/bindings"
import { Input } from "../physics/input"
import { ControlsSheet } from "../play/controls-sheet"
import { useCarModel } from "../scene/car"
import { controlsFor, type Hold, type Key } from "../techniques/keys"
import { Cap, Choices, Option } from "../ui/choices"
import { PadIcon } from "../ui/icons"
import { STILL, copy, level, step, type Spin, type Turn } from "./air"
import { DESTINATIONS, TOLERANCE } from "./destinations"
import { off, play, type Target } from "./plan"
import { RECIPES, type Recipe } from "./recipes"

type Way = "plain" | "roll"
type Mode = "watch" | "try"

interface Options {
  /** A destination's id, or "free" to turn without one. */
  destination: string
  mode: Mode
  speed: number
}

const SAVED = "rlr:rotation"
const SPEEDS = [1, 0.5, 0.25]
const DEFAULTS: Options = { destination: DESTINATIONS[1].id, mode: "watch", speed: 1 }

function loadOptions(): Options {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SAVED) ?? "{}") }
  } catch {
    return DEFAULTS
  }
}

const ms = (ticks: number) => Math.round((ticks * 1000) / 120)

/** The ways side by side: their name, their car's colour (team) and where it hangs. */
const WAYS: { id: Way; name: string; team: 0 | 1; lane: number }[] = [
  { id: "plain", name: "Sem air roll", team: 0, lane: -1.15 },
  { id: "roll", name: "Com air roll", team: 1, lane: 1.15 },
]

/** A plan played out: the car at every tick (frame i is after i ticks), the keys of each tick, when it's there. */
interface Run {
  frames: Spin[]
  turns: Turn[]
  arrive: number
}

/** Ticks shown after a plan's keys and arrival, the car settling. */
const AFTER = 60

function record(recipe: Recipe): Run {
  const s = level()
  const frames = [copy(s)]
  const turns: Turn[] = []
  for (const [pitch, yaw, roll, ticks] of recipe.plan) {
    for (let i = 0; i < ticks; i++) {
      turns.push({ pitch, yaw, roll })
      step(s, turns[turns.length - 1])
      frames.push(copy(s))
    }
  }
  const end = Math.max(recipe.arrive, turns.length) + AFTER
  while (turns.length < end) {
    turns.push(STILL)
    step(s, STILL)
    frames.push(copy(s))
  }
  return { frames, turns, arrive: recipe.arrive }
}

/** The keys a tick's turn takes on the keyboard, by the bindings (air roll on its own keys). */
function keysOf(turn: Turn, invertPitch: boolean): Key[] {
  const keys: Key[] = []
  const up = invertPitch ? "forward" : "back"
  const down = invertPitch ? "back" : "forward"
  if (turn.pitch > 0) keys.push(up)
  if (turn.pitch < 0) keys.push(down)
  if (turn.yaw > 0) keys.push("right")
  if (turn.yaw < 0) keys.push("left")
  if (turn.roll > 0) keys.push("rollRight")
  if (turn.roll < 0) keys.push("rollLeft")
  return keys
}

/** The keys of each tick as holds, as the techniques' key rolls have them. */
function holdsOf(turns: Turn[], invertPitch: boolean): Hold[] {
  const holds: Hold[] = []
  const open = new Map<Key, Hold>()
  turns.forEach((turn, tick) => {
    const down = new Set(keysOf(turn, invertPitch))
    for (const [key, hold] of open) if (!down.has(key)) (hold.to = tick), open.delete(key)
    for (const key of down) if (!open.has(key)) open.set(key, holds[holds.push({ key, from: tick, to: tick + 1 }) - 1])
  })
  for (const hold of open.values()) hold.to = turns.length
  return holds
}

/** The keys a try is played with. */
const TURN_KEYS: Key[] = ["forward", "back", "left", "right", "rollLeft", "rollRight", "powerslide"]

/** Your try, ticked by the page and read by the scene. */
interface Live {
  s: Spin
  phase: "ready" | "running" | "done"
  turns: Turn[]
  /** Since when the car has been within the tolerance (-1 if it isn't now). */
  since: number
  /** When the next tick is due (`performance.now()`'s clock), once running; since when a press starts the try. */
  next?: number
  from: number
}

const fresh = (from: number): Live => ({ s: level(), phase: "ready", turns: [], since: -1, from })

export function RotationPage({ onClose }: { onClose: () => void }) {
  const [options, setOptions] = useState(loadOptions)
  const [input, setInput] = useState<Input>()
  const [controls, setControls] = useState(false)
  /** Your last and best try, in ticks, for this destination. */
  const [tries, setTries] = useState<{ destination: string; last?: Run; best?: number }>({ destination: options.destination })
  const [running, setRunning] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  /** Where watching is, in ticks; and your try. Both read every frame without React. */
  const clock = useRef({ tick: 0 })
  const live = useRef<Live>(fresh(0))

  const destination = DESTINATIONS.find((d) => d.id === options.destination)
  const mode: Mode = destination ? options.mode : "try"
  const runs = useMemo(() => (destination ? { plain: record(RECIPES[destination.id].plain), roll: record(RECIPES[destination.id].roll) } : undefined), [destination])
  const mine = tries.destination === options.destination ? tries : { destination: options.destination }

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

  // A new destination or mode starts over: watching from the top, your try from level.
  useEffect(() => {
    clock.current.tick = 0
    live.current = fresh(performance.now())
    setRunning(false)
  }, [options.destination, mode])

  const onDone = (run: Run) =>
    setTries((was) => {
      const same = was.destination === options.destination
      const best = same && was.best !== undefined ? Math.min(was.best, run.arrive) : run.arrive
      return { destination: options.destination, last: run, best }
    })

  const plain = runs?.plain.arrive
  const roll = runs?.roll.arrive
  const span = Math.max(runs ? Math.max(runs.plain.turns.length, runs.roll.turns.length) - AFTER / 2 : 0, mine.last ? mine.last.arrive + 12 : 0, 60)

  return (
    <div ref={stage} className="fixed inset-0 select-none bg-[#050a1a] font-['Space_Grotesk',system-ui,sans-serif] text-white">
      <Canvas dpr={[1, 2]} camera={{ position: [-5.2, 1.2, 0], fov: 42, near: 0.05, far: 200 }} gl={{ antialias: true }}>
        <color attach="background" args={["#050a1a"]} />
        <hemisphereLight args={["#c9d6ff", "#0b1430", 1.1]} />
        <directionalLight position={[-3, 6, 2]} intensity={2.2} />
        <directionalLight position={[4, 2, -3]} intensity={0.6} color="#85a7ff" />
        <Floor />
        {input &&
          (mode === "watch" && runs && destination
            ? WAYS.map((way) => <Watched key={way.id} run={runs[way.id]} team={way.team} lane={way.lane} target={destination.target} clock={clock} speed={options.speed} other={runs[way.id === "plain" ? "roll" : "plain"]} />)
            : <Trying input={input} live={live} target={destination?.target} speed={options.speed} paused={controls} onStart={() => setRunning(true)} onDone={(run) => (setRunning(false), onDone(run))} onReset={() => setRunning(false)} />)}
        <OrbitControls target={[0, -0.75, 0]} enablePan={false} minDistance={2} maxDistance={12} />
      </Canvas>

      <div data-ui className="absolute left-4 top-4 flex max-w-[calc(100%-2rem)] flex-wrap items-center gap-2 text-[12px]">
        <button onClick={onClose} className="rounded-full border border-white/10 bg-[#0b1430]/85 px-3.5 py-1.5 text-white/80 backdrop-blur hover:bg-white/10">
          ← Início
        </button>
        <Choices label="Destino">
          {DESTINATIONS.map((d) => (
            <Option key={d.id} active={d.id === options.destination} onClick={() => change({ destination: d.id })} hint={d.why}>
              {d.name}
            </Option>
          ))}
          <Option active={!destination} onClick={() => change({ destination: "free" })} hint="Sem destino: gire à vontade e veja em volta de que eixo o carro gira">
            Livre
          </Option>
        </Choices>
        {destination && (
          <Choices label="">
            <Option active={mode === "watch"} onClick={() => change({ mode: "watch" })} hint="Os dois caminhos mais rápidos, lado a lado, em loop">
              Ver
            </Option>
            <Option active={mode === "try"} onClick={() => change({ mode: "try" })} hint="Você gira: o tempo começa na sua primeira tecla">
              Tentar
            </Option>
          </Choices>
        )}
        <Choices label="Velocidade">
          {SPEEDS.map((speed) => (
            <Option key={speed} active={options.speed === speed} onClick={() => change({ speed })}>
              {speed * 100}%
            </Option>
          ))}
        </Choices>
        <button
          onClick={() => setControls(true)}
          className="flex h-8 items-center gap-1.5 rounded-xl bg-[#0b1430]/85 px-3 text-white/75 backdrop-blur hover:text-white"
          title="As teclas do seu jogo"
        >
          <PadIcon />
          Controles
        </button>
      </div>

      <div data-ui className="absolute inset-x-4 bottom-4 mx-auto max-w-[920px] rounded-2xl border border-white/10 bg-[#0b1430]/90 p-4 text-[12px] backdrop-blur">
        {destination && runs && plain !== undefined && roll !== undefined && input ? (
          <>
            <p className="text-[15px] font-medium">{verdict(plain, roll)}</p>
            <p className="mt-1 text-white/55">
              {destination.why} Chegar é ficar a até {TOLERANCE}° e parar ali, soltando as teclas. Os tempos são com as teclas no tick certo: errando 17 ms numa
              troca, o carro já para uns 10–15° fora, então na prática você corrige com toques. Pro outro lado, as mesmas teclas espelhadas.
            </p>
            <div className="mt-3 space-y-2.5">
              {WAYS.map((way) => (
                <Lane
                  key={way.id}
                  name={way.name}
                  team={way.team}
                  run={runs[way.id]}
                  span={span}
                  bindings={input.bindings}
                  playhead={mode === "watch" ? () => clock.current.tick : undefined}
                />
              ))}
              {mode === "try" && (
                <Lane
                  name="Você"
                  team={2}
                  run={mine.last}
                  span={span}
                  bindings={input.bindings}
                  live={running ? live : undefined}
                  target={destination.target}
                  note={
                    running
                      ? "girando…"
                      : mine.last
                        ? `${ms(mine.last.arrive)} ms${mine.best !== undefined && mine.best < mine.last.arrive ? ` · seu melhor: ${ms(mine.best)} ms` : ""}`
                        : "Gire até o fantasma e solte as teclas"
                  }
                />
              )}
            </div>
          </>
        ) : (
          input && (
            <>
              <p className="text-[15px] font-medium">Gire à vontade</p>
              <p className="mt-1 text-white/55">
                A seta branca é o eixo em volta do qual o carro está girando, apontada pro lado do nariz. Repare como o air roll ({keyName(input.bindings.keys.rollLeft)}/
                {keyName(input.bindings.keys.rollRight)}) inclina esse eixo quando junta com {keyName(input.bindings.keys.forward)}, {keyName(input.bindings.keys.left)},{" "}
                {keyName(input.bindings.keys.back)} ou {keyName(input.bindings.keys.right)}.
              </p>
              <div className="mt-3">
                <Lane name="Você" team={2} span={240} bindings={input.bindings} live={live} />
              </div>
            </>
          )
        )}
        {input && (
          <p className="mt-2 text-right text-[11px] text-white/40">
            {keyName(input.bindings.keys.reset)} recomeça · arraste pra olhar em volta
          </p>
        )}
      </div>

      {controls && input && <ControlsSheet input={input} onClose={() => setControls(false)} />}
    </div>
  )
}

/** What the two ways say about air roll here. */
function verdict(plain: number, roll: number) {
  const gain = plain - roll
  if (gain <= 2) return `Aqui o air roll não ajuda: o mais rápido é ${ms(plain)} ms, sem ele.`
  return `Aqui o air roll ganha ${ms(gain)} ms: ${ms(roll)} ms com ele, ${ms(plain)} ms sem (${Math.round((gain / plain) * 100)}% mais rápido).`
}

const KEY_ORDER: Key[] = ["forward", "back", "left", "right", "rollLeft", "rollRight", "powerslide"]

/**
 * One way's keys along time, on the same scale as the others: a row per key it
 * uses, the moment it's there, and the playhead while it plays.
 */
function Lane({
  name,
  team,
  run,
  span,
  bindings,
  playhead,
  live,
  target,
  note,
}: {
  name: string
  team: 0 | 1 | 2
  run?: Run
  span: number
  bindings: Bindings
  playhead?: () => number
  live?: React.RefObject<Live>
  /** Your try's way to face, to say how far off it is. */
  target?: Target
  note?: string
}) {
  const head = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState<Turn[]>()
  /** How far your try is from the way to face, in degrees. */
  const [away, setAway] = useState<number>()
  // The playhead moves without React; your try's keys are read back a few times a second.
  useEffect(() => {
    let frame = 0
    let last = 0
    const loop = (time: number) => {
      frame = requestAnimationFrame(loop)
      if (head.current && playhead) {
        const tick = playhead()
        head.current.style.left = `${Math.min(100, (tick / span) * 100)}%`
        head.current.style.opacity = tick <= span ? "1" : "0"
      }
      if (live && time - last > 60) {
        last = time
        setShown(live.current.phase === "ready" ? undefined : [...live.current.turns])
        if (target) setAway(Math.round(off(live.current.s, target)))
      }
    }
    frame = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(frame)
  }, [playhead, live, span, target])

  // Turning freely, the keys scroll by: the last `span` ticks.
  const turns = live ? (target ? (shown ?? []) : (shown ?? []).slice(-span)) : (run?.turns ?? [])
  const holds = holdsOf(turns, bindings.invertPitch)
  const keys = KEY_ORDER.filter((key) => holds.some((hold) => hold.key === key))
  const colour = team === 0 ? "bg-[#85a7ff]" : team === 1 ? "bg-[#ff9d4d]" : "bg-white/85"
  const at = (tick: number) => `${Math.min(100, (tick / span) * 100)}%`
  const arrive = live ? undefined : run?.arrive

  return (
    <div className="grid grid-cols-[124px_1fr] items-center gap-3">
      <div>
        <p className="flex items-center gap-1.5 text-white/85">
          <span className={`h-2 w-2 rounded-full ${colour}`} />
          {name}
        </p>
        <p className="mt-0.5 tabular-nums text-white/50">{live && target && away !== undefined && shown ? `a ${away}° do destino` : (note ?? (arrive !== undefined ? `${ms(arrive)} ms` : ""))}</p>
      </div>
      <div className="relative min-h-[28px] rounded-lg bg-white/[0.04] py-1">
        {keys.map((key) => (
          <div key={key} className="relative h-[18px]">
            <span className="absolute -left-0.5 top-0 z-10 -translate-x-full pr-1 text-white/60">
              <Cap code={bindings.keys[key]} />
            </span>
            {holds
              .filter((hold) => hold.key === key)
              .map((hold, index) => (
                <span key={index} className={`absolute top-[3px] h-3 rounded-sm ${colour} opacity-80`} style={{ left: at(hold.from), width: `calc(${at(hold.to)} - ${at(hold.from)})` }} />
              ))}
          </div>
        ))}
        {arrive !== undefined && (
          <span className="absolute inset-y-0 w-0.5 bg-white" style={{ left: at(arrive) }} title={`Chegou: ${ms(arrive)} ms`}>
            <span className="absolute -top-0.5 left-1 whitespace-nowrap text-[10px] text-white/70">chegou</span>
          </span>
        )}
        {playhead && <div ref={head} className="pointer-events-none absolute inset-y-0 w-px bg-white/50" />}
        {[...Array(Math.floor(span / 12) + 1).keys()].map((n) => (
          <span key={n} className="absolute bottom-0 h-1 w-px bg-white/15" style={{ left: at(n * 12) }} />
        ))}
      </div>
    </div>
  )
}

const basis = new Matrix4()
const fwd = new Vector3()
const upward = new Vector3()
const rightward = new Vector3()

/** A car's axes in the game (Z up) as a scene rotation (Y up), the car's own X ahead, Y up, Z right. */
function quaternionOf(s: { forward: number[]; up: number[]; right: number[] }, out: Quaternion) {
  const scene = (v: number[], to: Vector3) => to.set(v[0], v[2], v[1])
  return out.setFromRotationMatrix(basis.makeBasis(scene(s.forward, fwd), scene(s.up, upward), scene(s.right, rightward)))
}

/** The target's roof when only the nose matters: whichever is nearest to where the car's roof would be. */
function targetAxes(target: Target, arrived: Spin) {
  const f = target.forward
  let u = target.up ?? arrived.up
  if (!target.up) {
    const along = u[0] * f[0] + u[1] * f[1] + u[2] * f[2]
    u = [u[0] - along * f[0], u[1] - along * f[1], u[2] - along * f[2]]
    const length = Math.hypot(u[0], u[1], u[2]) || 1
    u = u.map((x) => x / length)
  }
  // right = up × forward in the game's left-handed axes, as `level()` has it: forward +x, right +y, up +z.
  const r = [u[1] * f[2] - u[2] * f[1], u[2] * f[0] - u[0] * f[2], u[0] * f[1] - u[1] * f[0]]
  return { forward: f, up: u, right: r }
}

/** A plan playing in its lane, on the shared clock, looping with a pause once both are done. */
function Watched({ run, other, team, lane, target, clock, speed }: { run: Run; other: Run; team: 0 | 1; lane: number; target: Target; clock: React.RefObject<{ tick: number }>; speed: number }) {
  const car = useRef<Group>(null)
  const ghost = useRef<Group>(null)
  const spin = useRef<Spin>(run.frames[0])
  const end = Math.max(run.frames.length, other.frames.length) + 60
  const arrived = run.frames[Math.min(run.arrive, run.frames.length - 1)]
  const goal = useMemo(() => quaternionOf(targetAxes(target, arrived), new Quaternion()), [target, arrived])

  useFrame((_, delta) => {
    // Only the first lane moves the clock.
    if (team === 0) clock.current.tick = (clock.current.tick + Math.min(delta, 0.1) * 120 * speed) % end
    const tick = Math.floor(clock.current.tick)
    const s = run.frames[Math.min(tick, run.frames.length - 1)]
    spin.current = s
    if (car.current) quaternionOf(s, car.current.quaternion)
    if (ghost.current) ghost.current.quaternion.copy(goal)
  })

  return (
    <group position={[0, 0, lane]}>
      <CarModel ref={car} team={team} />
      <GhostModel ref={ghost} />
      <Aim target={target} />
      <SpinAxis spin={spin} />
    </group>
  )
}

/** Your try: your keys tick the car at the physics' own 120 a second (slower if asked), from your first press. */
function Trying({
  input,
  live,
  target,
  speed,
  paused,
  onStart,
  onDone,
  onReset,
}: {
  input: Input
  live: React.RefObject<Live>
  target?: Target
  speed: number
  paused: boolean
  onStart: () => void
  onDone: (run: Run) => void
  onReset: () => void
}) {
  const car = useRef<Group>(null)
  const ghost = useRef<Group>(null)
  const spin = useRef<Spin>(live.current.s)
  const goal = useMemo(() => (target ? quaternionOf(targetAxes(target, level()), new Quaternion()) : undefined), [target])

  useFrame(() => {
    const now = performance.now()
    while (input.reset > 0) {
      input.reset--
      live.current = fresh(now)
      onReset()
    }
    let l = live.current
    const interval = 1000 / 120 / speed
    // A try starts on a fresh press, every key let go first; once one is done, the next press starts another from level.
    if (!paused && (l.phase === "ready" || l.phase === "done")) {
      const clear = input.allUpSince(l.from, TURN_KEYS)
      const first = clear === undefined ? undefined : input.firstPressAfter(clear, TURN_KEYS)
      if (first !== undefined) {
        if (l.phase === "done") live.current = l = fresh(first)
        l.phase = "running"
        l.next = first
        onStart()
      }
    }
    if (paused) l.next = l.next === undefined ? undefined : now
    while (!paused && l.phase !== "ready" && l.next !== undefined && l.next <= now) {
      // Each tick is played with the keys of its own moment, so a slow frame changes nothing; only far
      // behind (a hidden tab) are ticks skipped, up to a second's worth.
      if (now - l.next > 120 * interval) l.next = now - 120 * interval
      const held = input.heldKeysAt(l.next) as Set<Key>
      const c = controlsFor(held, input.bindings.invertPitch)
      const turn = l.phase === "running" ? { pitch: c.pitch, yaw: c.yaw, roll: c.roll } : STILL
      step(l.s, turn)
      l.next += interval
      if (l.phase !== "running") continue
      l.turns.push(turn)
      if (!target) {
        // Turning freely: only the last few seconds are kept, for the keys along time.
        if (l.turns.length > 1200) l.turns.splice(0, 600)
        continue
      }
      const within = off(l.s, target) <= target.tolerance
      l.since = !within ? -1 : l.since < 0 ? l.turns.length : l.since
      // There, once every key is up and letting it settle keeps it there.
      if (within && !turn.pitch && !turn.yaw && !turn.roll && play(l.s, [], target).arrive === 0) {
        l.phase = "done"
        // The next try waits a moment, so the last key of this one doesn't start it.
        l.from = l.next + 400
        onDone({ frames: [], turns: [...l.turns], arrive: l.since })
      }
    }
    spin.current = l.s
    if (car.current) quaternionOf(l.s, car.current.quaternion)
    if (ghost.current && goal) ghost.current.quaternion.copy(goal)
  })

  return (
    <group>
      <CarModel ref={car} team={0} />
      {target?.up && <GhostModel ref={ghost} />}
      {target && <Aim target={target} />}
      <SpinAxis spin={spin} />
    </group>
  )
}

function CarModel({ ref, team }: { ref: React.Ref<Group>; team: 0 | 1 }) {
  const { model } = useCarModel("octane", team)
  return (
    <group ref={ref}>
      <primitive object={model} />
    </group>
  )
}

/** The way to face, as a see-through white car. */
function GhostModel({ ref }: { ref: React.Ref<Group> }) {
  const { model } = useCarModel("octane", 0)
  useMemo(
    () =>
      model.traverse((part) => {
        const mesh = part as Mesh
        if (!mesh.isMesh) return
        const material = mesh.material as MeshStandardMaterial
        material.color.set("#ffffff")
        material.transparent = true
        material.opacity = 0.18
        material.depthWrite = false
        mesh.castShadow = false
      }),
    [model],
  )
  return (
    <group ref={ref}>
      <primitive object={model} />
    </group>
  )
}

/** Where the nose should point: a line out from the car and a ring at its end. */
function Aim({ target }: { target: Target }) {
  const direction = useMemo(() => new Vector3(target.forward[0], target.forward[2], target.forward[1]), [target])
  const rotation = useMemo(() => new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), direction), [direction])
  return (
    <group quaternion={rotation}>
      <mesh position={[0, 1.4, 0]}>
        <cylinderGeometry args={[0.006, 0.006, 2, 6]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.35} />
      </mesh>
      <mesh position={[0, 2.4, 0]} rotation-x={Math.PI / 2}>
        <torusGeometry args={[0.12, 0.012, 8, 32]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.7} />
      </mesh>
    </group>
  )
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

/** A floor far below, so up and down read; the arrow on it points ahead, where the car starts facing. */
function Floor() {
  return (
    <group position={[0, -1.8, 0]}>
      <gridHelper args={[40, 40, "#1d3166", "#101c3d"]} />
      <mesh position={[3, 0.01, 0]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[3, 0.04]} />
        <meshBasicMaterial color="#85a7ff" transparent opacity={0.5} />
      </mesh>
      <mesh position={[4.6, 0.01, 0]} rotation={[-Math.PI / 2, 0, -Math.PI / 2]}>
        <circleGeometry args={[0.12, 3]} />
        <meshBasicMaterial color="#85a7ff" transparent opacity={0.5} />
      </mesh>
    </group>
  )
}

