/**
 * Girar no ar's "Sombras": see-through cars come at yours one after another,
 * each turned some way; turn yours to fit each one as it reaches you (nose,
 * roof and sides: the whole car, roll too). Your car keeps whatever spin it
 * has between them, so stopping is part of it. A round is ten; each is graded
 * by how far your car is from its shadow when it arrives, in degrees. A sky,
 * a floor far below with each car's shadow on it, and gates along their way
 * give the depth a black background didn't.
 */
import { OrbitControls } from "@react-three/drei"
import { Canvas, useFrame } from "@react-three/fiber"
import { useEffect, useMemo, useRef, useState } from "react"
import { Color, Group, Mesh, MeshStandardMaterial, Vector3 } from "three"
import { keyName } from "../physics/bindings"
import type { Input } from "../physics/input"
import { useCarModel } from "../scene/car"
import { controlsFor, type Key } from "../techniques/keys"
import { Choices, Option } from "../ui/choices"
import { level, step, type Spin } from "./air"
import { Backdrop, Bloom, FLOOR, Framing, Lights, RAD, floorSpot } from "./rig"
import { CarModel, quaternionOf } from "./stage"

/** The keys that turn the car; the first press of one starts a round. */
const TURN_KEYS: Key[] = ["forward", "back", "left", "right", "powerslide", "rollLeft", "rollRight"]
/** Shadows in a round. */
const ROUND = 10
/** Fitted: within this many degrees of the shadow when it arrives. Close: within twice it. */
export const FIT = 15
/** How far apart the shadows come, in metres, and how many are seen at once. */
const GAP = 4
const AHEAD = 3
/** Fitted (green) this many ticks in a row, the shadow coming rushes in, in this many, and the rest move up with it. */
const HOLD = 120
const RUSH = 24
/** How long a shadow stays on your car after arriving, in ticks. */
const LINGER = 30
/** They come from ahead, where the camera looks. */
const FROM = new Vector3(1, 0, 0)

/** Seconds between shadows: the three ready ones, and how far the fine setting goes either way, by half seconds. */
export const PACES = [
  { name: "Fácil", seconds: 5 },
  { name: "Médio", seconds: 3 },
  { name: "Difícil", seconds: 1 },
]
export const PACE_RANGE = [0.5, 10] as const
export const validPace = (pace: unknown) => typeof pace === "number" && pace >= PACE_RANGE[0] && pace <= PACE_RANGE[1] && Number.isInteger(pace * 2)
/** How far each shadow is turned from the one before, in degrees. */
export const TURNS = { small: [30, 60], medium: [60, 110], large: [110, 170] } as const
export type TurnSize = keyof typeof TURNS
const TURN_NAMES: Record<TurnSize, string> = { small: "Pequeno", medium: "Médio", large: "Grande" }

const YOU = { body: "#c9ced8", spot: "#85a7ff" }
const INK = { fit: "#5be38a", close: "#ffd23d", miss: "#ff6b6b", coming: "#9fb0d8" }

type Frame = Pick<Spin, "forward" | "right" | "up">

const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** How far apart two orientations are: the angle of the one turn that takes one to the other, in degrees. */
export function degreesApart(a: Frame, b: Frame) {
  const trace = dot(a.forward, b.forward) + dot(a.right, b.right) + dot(a.up, b.up)
  return Math.acos(Math.max(-1, Math.min(1, (trace - 1) / 2))) / RAD
}

/** `v` turned `angle` radians about the unit `axis` (Rodrigues). */
function turned(v: number[], axis: number[], angle: number) {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  const k = dot(axis, v) * (1 - c)
  const x = [axis[1] * v[2] - axis[2] * v[1], axis[2] * v[0] - axis[0] * v[2], axis[0] * v[1] - axis[1] * v[0]]
  return [0, 1, 2].map((i) => v[i] * c + x[i] * s + axis[i] * k)
}

/** A round's shadows: each turned from the one before by an angle within `size`, about any axis. */
export function shadowsFor(size: TurnSize, count = ROUND): Frame[] {
  const [lo, hi] = TURNS[size]
  const out: Frame[] = []
  let from: Frame = level()
  for (let i = 0; i < count; i++) {
    const z = Math.random() * 2 - 1
    const t = Math.random() * 2 * Math.PI
    const axis = [Math.sqrt(1 - z * z) * Math.cos(t), Math.sqrt(1 - z * z) * Math.sin(t), z]
    const angle = (lo + Math.random() * (hi - lo)) * RAD
    from = { forward: turned(from.forward, axis, angle), right: turned(from.right, axis, angle), up: turned(from.up, axis, angle) }
    out.push(from)
  }
  return out
}

/** A round as it goes, ticked by the scene and read by everything else. */
interface Round {
  phase: "ready" | "running" | "done"
  s: Spin
  shadows: Frame[]
  /** Ticks between shadows; the first arrives after one interval. */
  every: number
  tick: number
  /** Where the shadows are, in ticks: with the car's, but faster while one rushes in. */
  clock: number
  /** Ticks in a row fitted to the one coming, and how fast the shadows' clock runs while it rushes in (0: not rushing). */
  green: number
  rush: number
  /** Degrees off each shadow that has arrived. */
  results: number[]
  next?: number
  from: number
}

const fresh = (size: TurnSize, every: number, from: number): Round => ({
  phase: "ready",
  s: level(),
  shadows: shadowsFor(size),
  every,
  tick: 0,
  clock: 0,
  green: 0,
  rush: 0,
  results: [],
  from,
})

const inkOf = (degrees: number) => (degrees <= FIT ? INK.fit : degrees <= 2 * FIT ? INK.close : INK.miss)
const degrees = (d: number) => `${Math.round(d)}°`

export function ShadowsView({
  pace,
  onPace,
  size,
  onSize,
  input,
  paused,
  speed,
  onSpeed,
}: {
  pace: number
  onPace: (pace: number) => void
  size: TurnSize
  onSize: (size: TurnSize) => void
  input: Input
  paused: boolean
  speed: number
  onSpeed: (speed: number) => void
}) {
  const every = Math.round(pace * 120)
  const round = useRef<Round>(fresh(size, every, performance.now()))
  const [results, setResults] = useState<number[]>([])
  const [phase, setPhase] = useState<Round["phase"]>("ready")
  const [best, setBest] = useState<Record<string, number>>({})
  const setting = `${pace}:${size}`
  const off = useRef<HTMLSpanElement>(null)
  const held = useRef<HTMLDivElement>(null)

  // Other settings start over.
  useEffect(() => {
    round.current = fresh(size, every, performance.now())
    setResults([])
    setPhase("ready")
  }, [size, every])

  const onTick = (r: Round, arrived: boolean) => {
    if (arrived) setResults([...r.results])
    setPhase(r.phase)
    if (r.phase === "done") {
      const fitted = r.results.filter((d) => d <= FIT).length
      setBest((was) => ({ ...was, [setting]: Math.max(was[setting] ?? 0, fitted) }))
    }
  }

  const fitted = results.filter((d) => d <= FIT).length
  const mean = results.length ? results.reduce((a, b) => a + b, 0) / results.length : 0
  const headline =
    phase === "done"
      ? `${fitted} de ${ROUND} encaixadas · erro médio ${degrees(mean)}`
      : phase === "running"
        ? `${results.length} de ${ROUND}`
        : "Parado: a primeira tecla de giro começa"

  return (
    <div className="absolute inset-0 flex flex-col pt-14">
      <div className="relative min-h-0 flex-1 bg-[#050a1a]">
        <Canvas dpr={[1, 2]} camera={{ fov: 44, near: 0.05, far: 100 }} gl={{ antialias: true }}>
          <Lights />
          <Backdrop />
          <Lane />
          <Framing towards={FROM} />
          <Playing input={input} round={round} size={size} every={every} speed={speed} paused={paused} off={off} held={held} onTick={onTick} />
          <OrbitControls makeDefault enablePan={false} minDistance={1} maxDistance={20} />
          <Bloom />
        </Canvas>
        <div className="pointer-events-none absolute left-4 top-3 rounded-xl bg-[#0b1430]/80 px-3 py-2 backdrop-blur">
          <p className="text-[13px] font-medium">{headline}</p>
          <p className="mt-0.5 text-[22px] font-medium tabular-nums" style={{ color: INK.coming }}>
            <span ref={off}>–</span>
            <span className="ml-2 text-[12px] font-normal text-white/50">da próxima sombra</span>
          </p>
          <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/10" title="Verde por 1 s: a próxima vem logo">
            <div ref={held} className="h-full w-0 rounded-full" style={{ background: INK.fit }} />
          </div>
        </div>
      </div>

      <div data-ui className="border-t border-white/10 bg-[#0b1430]/95 px-4 py-3 text-[12px]">
        <div className="mx-auto max-w-[1100px]">
          <div className="flex flex-wrap items-center gap-2">
            <Choices label="Uma a cada">
              {PACES.map((p) => (
                <Option key={p.seconds} active={pace === p.seconds} onClick={() => onPace(p.seconds)} hint={`Uma sombra a cada ${p.seconds} s`}>
                  {p.name} <span className="opacity-60">{p.seconds} s</span>
                </Option>
              ))}
            </Choices>
            <div className="flex h-9 items-center gap-1 rounded-xl bg-white/5 px-1.5" title="Ajuste fino, de meio em meio segundo">
              <button
                onClick={() => onPace(Math.max(PACE_RANGE[0], pace - 0.5))}
                disabled={pace <= PACE_RANGE[0]}
                className="h-7 w-7 rounded-lg text-[15px] text-white/75 hover:bg-white/10 disabled:opacity-30"
              >
                −
              </button>
              <span className="w-11 text-center tabular-nums text-white/85">{String(pace).replace(".", ",")} s</span>
              <button
                onClick={() => onPace(Math.min(PACE_RANGE[1], pace + 0.5))}
                disabled={pace >= PACE_RANGE[1]}
                className="h-7 w-7 rounded-lg text-[15px] text-white/75 hover:bg-white/10 disabled:opacity-30"
              >
                +
              </button>
            </div>
            <Choices label="Giro entre elas">
              {(Object.keys(TURNS) as TurnSize[]).map((s) => (
                <Option key={s} active={size === s} onClick={() => onSize(s)} hint={`${TURNS[s][0]}° a ${TURNS[s][1]}° de uma pra outra`}>
                  {TURN_NAMES[s]}
                </Option>
              ))}
            </Choices>
            <Choices label="Velocidade">
              {[1, 0.5, 0.25].map((s) => (
                <Option key={s} active={speed === s} onClick={() => onSpeed(s)}>
                  {s * 100}%
                </Option>
              ))}
            </Choices>
            {best[setting] !== undefined && (
              <span className="ml-auto text-white/55">
                melhor aqui: {best[setting]} de {ROUND}
              </span>
            )}
          </div>
          <p className="mt-2 text-[14px] font-medium">
            Encaixe o carro em cada sombra quando ela chegar.{" "}
            <span className="font-normal text-white/55">
              Nariz, teto e lados: o carro inteiro, então o air roll entra. O seu carro continua girando de uma sombra pra outra, então parar também conta. A sombra mais perto muda
              de cor: <span style={{ color: INK.fit }}>verde</span> até {FIT}°, <span style={{ color: INK.close }}>amarela</span> até {2 * FIT}°. Ficou verde por 1 s, ela vem logo
              e as outras andam junto.
            </span>
          </p>
          <div className="mt-2.5 flex gap-1.5">
            {[...Array(ROUND).keys()].map((i) => (
              <div
                key={i}
                className="flex h-9 flex-1 items-center justify-center rounded-lg bg-white/5 text-[13px] tabular-nums"
                style={results[i] !== undefined ? { background: `${inkOf(results[i])}26`, color: inkOf(results[i]) } : undefined}
              >
                {results[i] !== undefined ? degrees(results[i]) : ""}
              </div>
            ))}
          </div>
          <p className="mt-2 text-right text-[11px] text-white/40">
            {phase === "done" ? "a próxima tecla de giro começa outra rodada · " : ""}
            {keyName(input.bindings.keys.reset)} recomeça · arraste pra olhar em volta
          </p>
        </div>
      </div>
    </div>
  )
}

/** The round: your keys turn the car at 120 ticks a second (slower if asked), from your first press; the shadows come on the same clock. */
function Playing({
  input,
  round,
  size,
  every,
  speed,
  paused,
  off,
  held,
  onTick,
}: {
  input: Input
  round: React.RefObject<Round>
  size: TurnSize
  every: number
  speed: number
  paused: boolean
  off: React.RefObject<HTMLSpanElement | null>
  held: React.RefObject<HTMLDivElement | null>
  onTick: (r: Round, arrived: boolean) => void
}) {
  const car = useRef<Group>(null)
  const ghosts = useRef<(Group | null)[]>([])
  // Where each is over the floor, its shadow there: the depth the eye reads.
  const spots = useMemo(() => [...Array(AHEAD + 3).keys()].map(() => floorSpot()), [])

  useFrame(() => {
    const now = performance.now()
    while (input.reset > 0) {
      input.reset--
      round.current = fresh(size, every, now)
      onTick(round.current, true)
    }
    let r = round.current
    const interval = 1000 / 120 / speed
    // A round starts on a fresh press, every key let go first; once one is done, the next press starts another.
    if (!paused && (r.phase === "ready" || r.phase === "done")) {
      const clear = input.allUpSince(r.from, TURN_KEYS)
      const first = clear === undefined ? undefined : input.firstPressAfter(clear, TURN_KEYS)
      if (first !== undefined) {
        if (r.phase === "done") round.current = r = fresh(size, every, first)
        r.phase = "running"
        r.next = first
        onTick(r, true)
      }
    }
    if (paused && r.next !== undefined) r.next = now
    while (!paused && r.phase === "running" && r.next !== undefined && r.next <= now) {
      // Each tick is turned with the keys of its own moment, so a slow frame changes nothing.
      if (now - r.next > 120 * interval) r.next = now - 120 * interval
      const c = controlsFor(input.heldKeysAt(r.next) as Set<Key>, input.bindings.invertPitch)
      step(r.s, { pitch: c.pitch, yaw: c.yaw, roll: c.roll })
      r.next += interval
      r.tick++
      const due = r.results.length
      const arrive = (due + 1) * r.every
      // Held green for a second, the one coming doesn't make you wait: it rushes in, and the rest move up.
      if (!r.rush) {
        r.green = degreesApart(r.s, r.shadows[due]) <= FIT ? r.green + 1 : 0
        if (r.green >= HOLD) r.rush = Math.max(1, (arrive - r.clock) / RUSH)
      }
      r.clock = Math.min(arrive, r.clock + (r.rush || 1))
      if (r.clock >= arrive) {
        r.green = 0
        r.rush = 0
        r.results.push(degreesApart(r.s, r.shadows[due]))
        if (r.results.length === ROUND) {
          r.phase = "done"
          // The next round waits a moment, so the last key of this one doesn't start it.
          r.from = r.next + 300
        }
        onTick(r, true)
      }
    }

    if (car.current) quaternionOf(r.s, car.current.quaternion)
    spots[0].tint(YOU.spot, 1)
    // The shadows: the one due and those behind it coming, and the last one lingering on your car.
    const due = r.results.length
    ghosts.current.forEach((ghost, slot) => {
      if (!ghost) return
      const i = due - 1 + slot
      const arrive = (i + 1) * r.every
      const left = arrive - r.clock
      const shown = i >= 0 && i < ROUND && left <= AHEAD * r.every && left >= -LINGER
      ghost.visible = shown
      spots[slot + 1].mesh.visible = shown
      if (!shown) return
      ghost.position.copy(FROM).multiplyScalar((GAP * Math.max(0, left)) / r.every)
      quaternionOf(r.shadows[i], ghost.quaternion)
      const colour = i < due ? inkOf(r.results[i]) : i === due ? inkOf(degreesApart(r.s, r.shadows[i])) : INK.coming
      ;(ghost.children[0]?.userData.tint as ((c: string, near: boolean) => void) | undefined)?.(colour, i <= due)
      spots[slot + 1].mesh.position.x = ghost.position.x
      spots[slot + 1].tint(colour, i <= due ? 0.6 : 0.25)
    })
    if (off.current) {
      const next = r.shadows[Math.min(due, ROUND - 1)]
      const d = r.phase === "done" ? undefined : degreesApart(r.s, next)
      off.current.textContent = d === undefined ? "–" : degrees(d)
      off.current.style.color = d === undefined ? INK.coming : inkOf(d)
    }
    if (held.current) held.current.style.width = `${r.rush ? 100 : (100 * r.green) / HOLD}%`
  })

  return (
    <>
      <group ref={car}>
        <CarModel team={0} body={YOU.body} />
      </group>
      {spots.map((spot, n) => (
        <primitive key={n} object={spot.mesh} />
      ))}
      {[...Array(AHEAD + 2).keys()].map((slot) => (
        <Ghost key={slot} ref={(g) => void (ghosts.current[slot] = g)} />
      ))}
    </>
  )
}

/** The way they come: a gate where each will be one, two and three intervals before arriving. */
function Lane() {
  return (
    <>
      {[1, 2, 3].map((k) => (
        <mesh key={k} position={[GAP * k, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
          <torusGeometry args={[1.25, 0.012, 8, 72]} />
          <meshBasicMaterial color="#3b5bbf" transparent opacity={0.45} toneMapped={false} />
        </mesh>
      ))}
      {/* The rail under them, on the floor. */}
      <mesh position={[GAP * 1.5, FLOOR + 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[GAP * 3 + 2.5, 2.5]} />
        <meshBasicMaterial color="#1a2c66" transparent opacity={0.35} depthWrite={false} />
      </mesh>
    </>
  )
}

/** A see-through Octane; its model's `userData.tint(colour, near)` colours it. */
function Ghost({ ref }: { ref: React.Ref<Group> }) {
  const { model } = useCarModel("octane", 0)
  useMemo(() => {
    const materials: MeshStandardMaterial[] = []
    model.traverse((part) => {
      const mesh = part as Mesh
      if (!mesh.isMesh) return
      const material = new MeshStandardMaterial({ transparent: true, opacity: 0.35, depthWrite: false, roughness: 0.6 })
      mesh.material = material
      mesh.castShadow = false
      materials.push(material)
    })
    const colour = new Color()
    model.userData.tint = (c: string, near: boolean) => {
      colour.set(c)
      for (const m of materials) {
        m.color.copy(colour)
        m.emissive.copy(colour).multiplyScalar(near ? 0.5 : 0.2)
        m.opacity = near ? 0.45 : 0.12
      }
    }
  }, [model])
  return (
    <group ref={ref}>
      <primitive object={model} />
    </group>
  )
}
