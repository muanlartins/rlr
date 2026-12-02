/**
 * Girar no ar's "Movimento": the nose swung 90° to the same mark without air
 * roll and with directional air roll, side by side on one clock, with what the
 * keys do drawn on each car. The nose's tip runs on a sphere; at the tip sits
 * the box of pushes the keys can give it (W/S 130 along the roof, A/D 95 along
 * the side, the corners 161), the push of this moment as its two parts and
 * their sum, the way to the mark, and the roll turning the box around the
 * nose. Seen from behind, the same in a flat panel: the box turns with the
 * car's roll while the mark stays put, and the push splits into what goes
 * towards the mark and what goes off to the side.
 */
import { Line, OrbitControls } from "@react-three/drei"
import { Canvas, useFrame, useThree } from "@react-three/fiber"
import { useEffect, useMemo, useRef, useState } from "react"
import {
  BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  Line as ThreeLine,
  Mesh,
  MeshBasicMaterial,
  type PerspectiveCamera,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
} from "three"
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js"
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js"
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js"
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js"
import type { Line2 } from "three/examples/jsm/lines/Line2.js"
import { keyName, type Bindings } from "../physics/bindings"
import type { Key } from "../techniques/keys"
import { STILL, copy, level, step, type Spin, type Turn } from "./air"
import { MOVES, type Move } from "./moves"
import { CarModel, type Clock, Lane, Ticker, Transport, keysOf, quaternionOf, seconds } from "./stage"

const PITCH = 130
const YAW = 95
const DIAGONAL = Math.hypot(PITCH, YAW)
const RAD = Math.PI / 180

/** The two ways watched, each with its colour (line, keys), its car's paint and its trail. */
const WAYS = [
  { id: "plain", name: "Sem air roll", colour: "#85a7ff", body: "#2f6bff" },
  { id: "directional", name: "Air roll direcional", colour: "#ffa45c", body: "#ff8a1f" },
] as const
type WayId = (typeof WAYS)[number]["id"]

/** What's drawn, the same in the scene and the panel. */
const INK = { pitch: "#5ea8ff", yaw: "#c58cff", push: "#ffd23d", roll: "#ff8a2b", mark: "#ffffff", box: "#c9d6ff" }

/** The directions to choose from, degrees off the roof, clockwise seen from behind (to the left negative). */
export const PSIS = [...MOVES.map(([psi]) => psi), ...MOVES.map(([psi]) => -psi).filter((psi) => psi !== 0 && psi !== -180)].sort((a, b) => a - b)

/** After the later of the two arrives, this long to see them settle. */
const AFTER = 36

/** A swing played out: the car at every tick (frame i is after i ticks), the turn and keys of each tick. */
interface Swing {
  frames: Spin[]
  turns: Turn[]
  keys: Key[][]
  arrive: number
}

function swing(move: Move, mirror: boolean, ticks: number, invertPitch: boolean, way: WayId): Swing {
  const s = level()
  const frames = [copy(s)]
  const turns: Turn[] = move.plan.flatMap(([pitch, yaw, roll, n]) => Array<Turn>(n).fill({ pitch, yaw: mirror ? -yaw : yaw, roll: mirror ? -roll : roll }))
  const all: Turn[] = []
  const keys: Key[][] = []
  for (let i = 0; i < ticks; i++) {
    const turn = turns[i] ?? STILL
    all.push(turn)
    keys.push(keysOf(turn, way, invertPitch))
    step(s, turn)
    frames.push(copy(s))
  }
  return { frames, turns: all, keys, arrive: move.arrive }
}

/** Where the nose has to point (game axes): 90° from level, `psi` around the nose. */
const markOf = (psi: number) => [0, Math.sin(psi * RAD), Math.cos(psi * RAD)]

const where = (psi: number) => {
  const side = psi < 0 ? "esquerda" : "direita"
  const a = Math.abs(psi)
  if (a === 0) return "pro teto"
  if (a === 180) return "pro chão"
  if (a === 90) return `pra ${side}`
  return a < 90 ? `pra ${side} e pro teto (${a}° do teto)` : `pra ${side} e pro chão (${180 - a}° do chão)`
}

export function MoveView({
  psi,
  onPsi,
  bindings,
  clock,
  playing,
  setPlaying,
  speed,
  onSpeed,
}: {
  psi: number
  onPsi: (psi: number) => void
  bindings: Bindings
  clock: React.RefObject<Clock>
  playing: boolean
  setPlaying: (playing: boolean) => void
  speed: number
  onSpeed: (speed: number) => void
}) {
  const invertPitch = bindings.invertPitch
  const swings = useMemo(() => {
    const [, moves] = MOVES.find(([p]) => p === Math.abs(psi)) ?? MOVES[7]
    const ticks = Math.max(moves.plain.arrive, moves.directional.arrive) + AFTER
    return Object.fromEntries(WAYS.map((way) => [way.id, swing(moves[way.id], psi < 0, ticks, invertPitch, way.id)])) as Record<WayId, Swing>
  }, [psi, invertPitch])
  const end = swings.plain.frames.length - 1
  clock.current.end = end
  const mark = markOf(psi)
  const [plain, directional] = [swings.plain.arrive, swings.directional.arrive]
  const k = {
    roof: invertKey(bindings, "roof"),
    floor: invertKey(bindings, "floor"),
    left: keyName(bindings.keys.left),
    right: keyName(bindings.keys.right),
    rollLeft: keyName(bindings.keys.rollLeft),
    rollRight: keyName(bindings.keys.rollRight),
  }

  return (
    <div className="absolute inset-0 flex flex-col pt-14">
      <div className="grid min-h-0 flex-1 grid-cols-2 gap-px bg-white/10">
        {WAYS.map((way, i) => (
          <div key={way.id} className="relative min-h-0 bg-[#050a1a]">
            <Canvas dpr={[1, 2]} camera={{ fov: 44, near: 0.05, far: 100 }} gl={{ antialias: true }}>
              <color attach="background" args={["#050a1a"]} />
              <hemisphereLight args={["#c9d6ff", "#0b1430", 1.1]} />
              <directionalLight position={[-3, 6, 2]} intensity={2.2} />
              <directionalLight position={[4, 2, -3]} intensity={0.6} color="#85a7ff" />
              {i === 0 && <Ticker clock={clock} speed={speed} />}
              <Framing psi={psi} />
              <Swinging run={swings[way.id]} body={way.body} trail={way.colour} mark={mark} clock={clock} />
              <OrbitControls makeDefault enablePan={false} minDistance={3} maxDistance={20} />
              <Bloom />
            </Canvas>
            <div className="pointer-events-none absolute left-3 top-3 rounded-xl bg-[#0b1430]/80 px-3 py-2 backdrop-blur">
              <p className="flex items-center gap-1.5 text-[14px] font-medium">
                <span className="h-2 w-2 rounded-full" style={{ background: way.colour }} />
                {way.name}
              </p>
              <Arrived run={swings[way.id]} clock={clock} />
            </div>
            <Rear run={swings[way.id]} mark={mark} clock={clock} bindings={bindings} />
          </div>
        ))}
      </div>

      <div data-ui className="border-t border-white/10 bg-[#0b1430]/95 px-4 py-3 text-[12px]">
        <div className="mx-auto flex max-w-[1100px] gap-5">
          <Dial psi={psi} onPsi={onPsi} />
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-medium">
              Virar o nariz 90° {where(psi)}: {plain - directional > 1 ? `o direcional chega ${Math.round(((plain - directional) * 1000) / 120)} ms antes` : "dá na mesma"} (
              {seconds(directional)} contra {seconds(plain)}).
            </p>
            <p className="mt-1 leading-relaxed text-white/55">
              A caixa na ponta do nariz é tudo o que as teclas conseguem empurrar:{" "}
              <span style={{ color: INK.pitch }}>
                {k.floor}/{k.roof} 100%
              </span>
              ,{" "}
              <span style={{ color: INK.yaw }}>
                {k.left}/{k.right} 73%
              </span>
              , e as duas juntas somam na quina, <span style={{ color: INK.push }}>124%</span>. A <span style={{ color: INK.push }}>seta amarela</span> é a soma de agora; a branca,
              o caminho até o alvo. Sem air roll a caixa não gira, e a quina só serve se o alvo cair nela. Com o direcional, um toque de{" "}
              <span style={{ color: INK.roll }}>
                {k.rollLeft}/{k.rollRight}
              </span>{" "}
              gira a caixa em volta do nariz até a quina apontar pro alvo.
            </p>
            <div className="mt-2.5 space-y-1.5">
              {WAYS.map((way) => (
                <Lane
                  key={way.id}
                  name={way.name}
                  colour={way.colour}
                  run={{ keys: swings[way.id].keys, touch: swings[way.id].arrive }}
                  span={end}
                  bindings={bindings}
                  clock={clock}
                  note={`chega em ${seconds(swings[way.id].arrive)}`}
                />
              ))}
            </div>
            <Transport clock={clock} playing={playing} setPlaying={setPlaying} speed={speed} onSpeed={onSpeed} />
          </div>
        </div>
      </div>
    </div>
  )
}

/** The floored tick of the clock, as state: re-renders on each new tick. */
function useTick(clock: React.RefObject<Clock>, last: number) {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let frame = 0
    const loop = () => {
      frame = requestAnimationFrame(loop)
      const now = Math.min(Math.floor(clock.current.tick), last)
      setTick((was) => (was === now ? was : now))
    }
    frame = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(frame)
  }, [clock, last])
  return tick
}

function Arrived({ run, clock }: { run: Swing; clock: React.RefObject<Clock> }) {
  const tick = useTick(clock, run.frames.length - 1)
  const done = tick >= run.arrive
  return (
    <p className={`mt-0.5 tabular-nums ${done ? "text-white" : "text-white/55"}`}>
      {done ? `chegou: ${seconds(run.arrive)}` : `${seconds(tick)} · faltam ${Math.round(degreesOff(run.frames[tick], run.frames[run.frames.length - 1]))}°`}
    </p>
  )
}

const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const degreesOff = (s: Spin, end: Spin) => Math.acos(Math.max(-1, Math.min(1, dot(s.forward, end.forward)))) / RAD

/** Each way's own camera: behind the car, above, on the side away from the mark, looking between the nose and the mark. */
function Framing({ psi }: { psi: number }) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera
  const { width, height } = useThree((state) => state.size)
  // The picture drawn a little to the left, clear of the panel at the right.
  useEffect(() => {
    camera.setViewOffset(width, height, Math.min(110, width * 0.12), 0, width, height)
    camera.updateProjectionMatrix()
  }, [camera, width, height])
  const controls = useThree((state) => state.controls) as { target: Vector3; update: () => void } | null
  useEffect(() => {
    // Looking at the middle of the nose's way, from behind it and off to the side away from the mark.
    const mark = toScene(markOf(psi), new Vector3())
    const at = new Vector3(1, 0, 0).add(mark).multiplyScalar(R * 0.42)
    const away = new Vector3(0, 0.55, 0).addScaledVector(mark, -0.75)
    if (Math.abs(psi) < 30) away.set(0, -0.4, psi < 0 ? 1 : -1)
    camera.position.copy(at).add(new Vector3(-5.2, 0, 0).addScaledVector(away, 2.5))
    camera.lookAt(at)
    if (controls) {
      controls.target.copy(at)
      controls.update()
    }
  }, [psi, camera, controls])
  return null
}

/** Bloom on what's drawn bright (the arrows, the mark), as the Losfeld visualizer has it. */
function Bloom() {
  const { gl, scene, camera, size } = useThree()
  const composer = useMemo(() => {
    const made = new EffectComposer(gl)
    made.addPass(new RenderPass(scene, camera))
    made.addPass(new UnrealBloomPass(new Vector2(256, 256), 0.6, 0.4, 0.72))
    made.addPass(new OutputPass())
    return made
  }, [gl, scene, camera])
  useEffect(() => {
    composer.setPixelRatio(gl.getPixelRatio())
    composer.setSize(size.width, size.height)
  }, [composer, gl, size])
  useEffect(() => () => composer.dispose(), [composer])
  useFrame((_, delta) => composer.render(delta), 1)
  return null
}

/** How far out the nose's tip is drawn, in metres, and how long a push of 100% (W/S) is. */
const R = 2.6
const K = 0.55 / PITCH

const Y = new Vector3(0, 1, 0)
const toScene = (v: number[], to: Vector3) => to.set(v[0], v[2], v[1])

/** An arrow from `from` along `vec`: a shaft and a head, `radius` thick. */
function makeArrow(colour: string, radius: number, opacity = 1) {
  const material = new MeshBasicMaterial({ color: colour, toneMapped: false, transparent: opacity < 1, opacity })
  const group = new Group()
  const length = radius * 7
  const shaft = new Mesh(new CylinderGeometry(radius, radius, 1, 10).translate(0, 0.5, 0), material)
  const head = new Mesh(new ConeGeometry(radius * 2.6, length, 16).translate(0, length / 2, 0), material)
  group.add(shaft, head)
  const along = new Vector3()
  return {
    group,
    set(from: Vector3, vec: Vector3) {
      const total = vec.length()
      group.visible = total > 1e-3
      if (!group.visible) return
      group.position.copy(from)
      group.quaternion.setFromUnitVectors(Y, along.copy(vec).divideScalar(total))
      const h = Math.min(length, total * 0.45)
      shaft.scale.set(1, total - h, 1)
      head.position.y = total - h
      head.scale.setScalar(h / length)
    },
  }
}

/** A line whose points change every frame; dashed or not. */
function makeLine(colour: string, points: number, { dashed = false, opacity = 1 } = {}) {
  const geometry = new BufferGeometry()
  geometry.setAttribute("position", new Float32BufferAttribute(new Float32Array(points * 3), 3))
  const material = dashed
    ? new LineDashedMaterial({ color: colour, dashSize: 0.06, gapSize: 0.05, transparent: true, opacity, toneMapped: false })
    : new LineBasicMaterial({ color: colour, transparent: true, opacity, toneMapped: false })
  const line = new ThreeLine(geometry, material)
  return {
    line,
    set(vectors: Vector3[]) {
      const at = geometry.getAttribute("position") as Float32BufferAttribute
      vectors.forEach((v, i) => at.setXYZ(i, v.x, v.y, v.z))
      at.needsUpdate = true
      geometry.computeBoundingSphere()
      if (dashed) line.computeLineDistances()
    },
  }
}

/** The car turning by its plan, and on the tip of its nose what the keys do. */
function Swinging({ run, body, trail, mark, clock }: { run: Swing; body: string; trail: string; mark: number[]; clock: React.RefObject<Clock> }) {
  const car = useRef<Group>(null)
  const path = useRef<Line2>(null)
  const parts = useMemo(() => {
    const dotMaterial = (colour: string, opacity = 1) => new MeshBasicMaterial({ color: colour, toneMapped: false, transparent: opacity < 1, opacity })
    const tip = new Mesh(new SphereGeometry(0.05, 16, 12), dotMaterial("#ffffff"))
    const corners = [...Array(8)].map(() => new Mesh(new SphereGeometry(0.022, 10, 8), dotMaterial(INK.box, 0.6)))
    const lit = new Mesh(new SphereGeometry(0.045, 12, 10), dotMaterial(INK.push))
    const nose = makeLine("#ffffff", 2, { opacity: 0.3 })
    const box = makeLine(INK.box, 5, { opacity: 0.55 })
    const diagonals = new LineSegments(new BufferGeometry(), new LineDashedMaterial({ color: INK.box, dashSize: 0.04, gapSize: 0.04, transparent: true, opacity: 0.3 }))
    diagonals.geometry.setAttribute("position", new Float32BufferAttribute(new Float32Array(4 * 3), 3))
    const sides = new LineSegments(new BufferGeometry(), new LineDashedMaterial({ color: "#ffffff", dashSize: 0.03, gapSize: 0.03, transparent: true, opacity: 0.45 }))
    sides.geometry.setAttribute("position", new Float32BufferAttribute(new Float32Array(4 * 3), 3))
    const pitch = makeArrow(INK.pitch, 0.012)
    const yaw = makeArrow(INK.yaw, 0.012)
    const push = makeArrow(INK.push, 0.022)
    const way = makeArrow(INK.mark, 0.008, 0.7)
    const rolls = [makeLine(INK.roll, 24), makeLine(INK.roll, 24)]
    const heads = [0, 1].map(() => new Mesh(new ConeGeometry(0.045, 0.12, 14).translate(0, 0.06, 0), dotMaterial(INK.roll)))
    const group = new Group()
    group.add(tip, lit, ...corners, nose.line, box.line, diagonals, sides, pitch.group, yaw.group, push.group, way.group, ...rolls.map((r) => r.line), ...heads)
    return { group, tip, corners, lit, nose, box, diagonals, sides, pitch, yaw, push, way, rolls, heads }
  }, [])

  const markAt = useMemo(() => toScene(mark, new Vector3()).multiplyScalar(R), [mark])
  const trailPoints = useMemo(() => run.frames.map((f) => toScene(f.forward, new Vector3()).multiplyScalar(R)), [run])
  /** The shortest way for the nose, from where it starts to the mark: a quarter of a great circle. */
  const arc = useMemo(() => {
    const start = new Vector3(1, 0, 0)
    const to = toScene(mark, new Vector3())
    return [...Array(33).keys()].map((i) => {
      const a = (i / 32) * (Math.PI / 2)
      return start.clone().multiplyScalar(Math.cos(a)).addScaledVector(to, Math.sin(a)).multiplyScalar(R)
    })
  }, [mark])

  const v = useMemo(
    () => ({ f: new Vector3(), u: new Vector3(), r: new Vector3(), m: new Vector3(), tip: new Vector3(), a: new Vector3(), b: new Vector3(), c: new Vector3(), d: new Vector3() }),
    [],
  )

  useFrame(() => {
    const tick = Math.min(Math.floor(clock.current.tick), run.frames.length - 1)
    const s = run.frames[tick]
    const turn = run.turns[tick] ?? STILL
    if (car.current) quaternionOf(s, car.current.quaternion)
    if (path.current) path.current.geometry.instanceCount = Math.max(0, tick)

    const { f, u, r, m, tip, a, b, c, d } = v
    toScene(s.forward, f)
    toScene(s.up, u)
    toScene(s.right, r)
    tip.copy(f).multiplyScalar(R)
    const p = parts
    p.tip.position.copy(tip)
    p.nose.set([new Vector3(), tip])

    // The box of pushes, in the plane square to the nose: roof up, right to the right.
    const corner = (i: number, j: number, to: Vector3) =>
      to
        .copy(tip)
        .addScaledVector(u, i * PITCH * K)
        .addScaledVector(r, j * YAW * K)
    p.box.set([corner(1, -1, new Vector3()), corner(1, 1, new Vector3()), corner(-1, 1, new Vector3()), corner(-1, -1, new Vector3()), corner(1, -1, new Vector3())])
    const spots: [number, number][] = [
      [1, 0],
      [1, 1],
      [0, 1],
      [-1, 1],
      [-1, 0],
      [-1, -1],
      [0, -1],
      [1, -1],
    ]
    spots.forEach(([i, j], n) => corner(i, j, p.corners[n].position))
    const diagonals = p.diagonals.geometry.getAttribute("position") as Float32BufferAttribute
    ;[corner(1, 1, a), corner(-1, -1, b), corner(1, -1, c), corner(-1, 1, d)].forEach((x, n) => diagonals.setXYZ(n, x.x, x.y, x.z))
    diagonals.needsUpdate = true
    p.diagonals.computeLineDistances()

    // This tick's push, as its two parts and their sum.
    const pitchPart = a.copy(u).multiplyScalar(turn.pitch * PITCH * K)
    const yawPart = b.copy(r).multiplyScalar(turn.yaw * YAW * K)
    const sum = c.copy(pitchPart).add(yawPart)
    p.pitch.set(tip, pitchPart)
    p.yaw.set(tip, yawPart)
    p.push.set(tip, sum)
    p.pitch.group.visible &&= !!turn.yaw
    p.yaw.group.visible &&= !!turn.pitch
    p.lit.visible = !!(turn.pitch || turn.yaw)
    p.lit.position.copy(tip).add(sum)
    const sides = p.sides.geometry.getAttribute("position") as Float32BufferAttribute
    const both = !!(turn.pitch && turn.yaw)
    p.sides.visible = both
    if (both) {
      const ends = [d.copy(tip).add(pitchPart), m.copy(tip).add(sum)]
      sides.setXYZ(0, ends[0].x, ends[0].y, ends[0].z)
      sides.setXYZ(1, ends[1].x, ends[1].y, ends[1].z)
      ends[0].copy(tip).add(yawPart)
      sides.setXYZ(2, ends[0].x, ends[0].y, ends[0].z)
      sides.setXYZ(3, ends[1].x, ends[1].y, ends[1].z)
      sides.needsUpdate = true
      p.sides.computeLineDistances()
    }

    // The way to the mark from where the nose is: along the sphere, as long as a push of 100%.
    m.copy(markAt).normalize()
    const towards = d.copy(m).addScaledVector(f, -m.dot(f))
    const off = Math.acos(Math.max(-1, Math.min(1, m.dot(f))))
    p.way.set(tip, tick < run.arrive && off > RAD ? towards.normalize().multiplyScalar(PITCH * K * 1.25) : towards.set(0, 0, 0))

    // The roll: two arcs around the nose, beyond the box, the way the roof goes.
    const turning = turn.roll
    p.rolls.forEach((line, n) => {
      line.line.visible = !!turning
      p.heads[n].visible = !!turning
      if (!turning) return
      const radius = DIAGONAL * K + 0.12
      const from = (n * 180 - 35) * RAD
      const sweep = 100 * RAD
      const points = [...Array(24).keys()].map((i) => {
        const angle = from + (i / 23) * sweep
        return new Vector3()
          .copy(tip)
          .addScaledVector(u, Math.cos(angle) * radius)
          .addScaledVector(r, Math.sin(angle) * radius)
      })
      line.set(points)
      // E rolls the roof to the right: the angle from the roof towards the right grows.
      const endAngle = turning > 0 ? from + sweep : from
      const head = p.heads[n]
      head.position.copy(turning > 0 ? points[23] : points[0])
      const tangent = a.copy(u).multiplyScalar(-Math.sin(endAngle)).addScaledVector(r, Math.cos(endAngle)).multiplyScalar(turning)
      head.quaternion.setFromUnitVectors(Y, tangent.normalize())
    })
  })

  return (
    <>
      <group ref={car}>
        <CarModel body={body} />
      </group>
      <primitive object={parts.group} />
      <Line ref={path} points={trailPoints} color={trail} lineWidth={3} transparent opacity={0.9} />
      <Line points={arc} color="#ffffff" lineWidth={1} dashed dashSize={0.08} gapSize={0.08} transparent opacity={0.35} />
      <Ring />
      <group position={markAt} quaternion={new Group().quaternion.setFromUnitVectors(new Vector3(0, 0, 1), markAt.clone().normalize())}>
        <mesh>
          <torusGeometry args={[R * Math.tan(6 * RAD), 0.012, 8, 48]} />
          <meshBasicMaterial color={INK.mark} toneMapped={false} />
        </mesh>
        <mesh>
          <sphereGeometry args={[0.035, 12, 10]} />
          <meshBasicMaterial color={INK.mark} toneMapped={false} />
        </mesh>
      </group>
    </>
  )
}

/** Every mark 90° from where the nose starts: a hoop around the car, square to the start. */
function Ring() {
  const points = useMemo(() => [...Array(97).keys()].map((i) => new Vector3(0, Math.cos((i / 96) * 2 * Math.PI) * R, Math.sin((i / 96) * 2 * Math.PI) * R)), [])
  return <Line points={points} color="#5b78d6" lineWidth={1} transparent opacity={0.35} />
}

/**
 * Seen from behind, the box as the car's roll leaves it, the way to the mark
 * where it is, the push of this moment, and how much of it goes towards the
 * mark. The frame is the car's as it would be without rolling: the start's,
 * carried with the nose the shortest way.
 */
function Rear({ run, mark, clock, bindings }: { run: Swing; mark: number[]; clock: React.RefObject<Clock>; bindings: Bindings }) {
  const tick = useTick(clock, run.frames.length - 1)
  const s = run.frames[tick]
  const turn = run.turns[tick] ?? STILL
  const { roofAngle, markAngle } = rearFrame(s, mark)
  const k = 52 / PITCH
  const w = YAW * k
  const h = PITCH * k
  const push = [turn.yaw * YAW, -turn.pitch * PITCH]
  const strength = Math.hypot(push[0], push[1])
  // How the push splits along the way to the mark and across it, in the car's own frame.
  const toMark = (markAngle - roofAngle) * RAD
  const along = (turn.pitch * PITCH * Math.cos(toMark) + turn.yaw * YAW * Math.sin(toMark)) / PITCH
  const across = Math.abs(-turn.pitch * PITCH * Math.sin(toMark) + turn.yaw * YAW * Math.cos(toMark)) / PITCH
  const arrived = tick >= run.arrive
  const roof = invertKey(bindings, "roof")
  const floor = invertKey(bindings, "floor")
  const left = keyName(bindings.keys.left)
  const right = keyName(bindings.keys.right)
  const labels: [number, number, string][] = [
    [0, -h - 9, roof],
    [0, h + 15, floor],
    [-w - 11, 4, left],
    [w + 11, 4, right],
    [-w - 13, -h - 6, `${roof}+${left}`],
    [w + 13, -h - 6, `${roof}+${right}`],
    [-w - 13, h + 12, `${floor}+${left}`],
    [w + 13, h + 12, `${floor}+${right}`],
  ]
  const ray = (angle: number, length: number) => [Math.sin(angle * RAD) * length, -Math.cos(angle * RAD) * length]
  const [mx, my] = ray(markAngle, 92)
  const roll = turn.roll
  return (
    <div className="pointer-events-none absolute right-3 top-3 rounded-xl bg-[#0b1430]/80 p-2 backdrop-blur">
      <p className="text-center text-[11px] text-white/50">visto de trás</p>
      <svg viewBox="-104 -104 208 208" width={176} height={176}>
        <circle r={DIAGONAL * k} fill="none" stroke="white" strokeOpacity={0.08} strokeDasharray="2 4" />
        {!arrived && (
          <g opacity={0.85}>
            <line x1={0} y1={0} x2={mx} y2={my} stroke={INK.mark} strokeDasharray="4 3" strokeWidth={1.2} />
            <circle cx={mx} cy={my} r={4} fill="none" stroke={INK.mark} strokeWidth={1.5} />
          </g>
        )}
        <g transform={`rotate(${roofAngle})`}>
          <rect x={-w} y={-h} width={2 * w} height={2 * h} rx={2} fill={INK.box} fillOpacity={0.05} stroke={INK.box} strokeOpacity={0.5} />
          <line x1={-w} y1={-h} x2={w} y2={h} stroke={INK.box} strokeOpacity={0.15} strokeDasharray="3 3" />
          <line x1={w} y1={-h} x2={-w} y2={h} stroke={INK.box} strokeOpacity={0.15} strokeDasharray="3 3" />
          <rect x={-17} y={-4} width={34} height={12} rx={3} fill="#2a3352" stroke="#c9ced8" strokeOpacity={0.5} />
          <path d="M -10 -4 L -7 -10 L 7 -10 L 10 -4 Z" fill="#3a4466" stroke="#c9ced8" strokeOpacity={0.5} />
          {labels.map(([x, y, text]) => (
            <text key={text} x={x} y={y} transform={`rotate(${-roofAngle} ${x} ${y})`} textAnchor="middle" fontSize={8.5} fill="white" fillOpacity={0.5}>
              {text}
            </text>
          ))}
          {turn.pitch !== 0 && turn.yaw !== 0 && (
            <>
              <line x1={0} y1={push[1] * k} x2={push[0] * k} y2={push[1] * k} stroke="white" strokeOpacity={0.4} strokeDasharray="2 2" />
              <line x1={push[0] * k} y1={0} x2={push[0] * k} y2={push[1] * k} stroke="white" strokeOpacity={0.4} strokeDasharray="2 2" />
            </>
          )}
          {turn.pitch !== 0 && <line x1={0} y1={0} x2={0} y2={push[1] * k} stroke={INK.pitch} strokeWidth={2} />}
          {turn.yaw !== 0 && <line x1={0} y1={0} x2={push[0] * k} y2={0} stroke={INK.yaw} strokeWidth={2} />}
          {strength > 0 && (
            <>
              <line x1={0} y1={0} x2={push[0] * k} y2={push[1] * k} stroke={INK.push} strokeWidth={3} strokeLinecap="round" />
              <circle cx={push[0] * k} cy={push[1] * k} r={3.5} fill={INK.push} />
            </>
          )}
        </g>
        {roll !== 0 && (
          <g stroke={INK.roll} strokeWidth={2.2} fill="none" transform={roll < 0 ? "scale(-1 1)" : undefined}>
            <path d="M -30 -88 A 92 92 0 0 1 60 -70" />
            <path d="M 60 -70 l -9 -1 M 60 -70 l -3 8" strokeLinecap="round" />
          </g>
        )}
      </svg>
      <div className="mt-1 w-[176px] space-y-1 text-[11px]">
        {arrived ? (
          <p className="py-[3px] text-center text-white/60">{strength > 0 ? "no alvo: o resto é frear o giro" : "no alvo"}</p>
        ) : (
          <>
            <Bar label={along < -0.01 ? "freia" : "pro alvo"} value={Math.abs(along)} colour={along < -0.01 ? "#8d97b5" : INK.push} />
            <Bar label="desvia" value={across} colour="#ff6b6b" />
          </>
        )}
      </div>
    </div>
  )
}

function Bar({ label, value, colour }: { label: string; value: number; colour: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="w-[46px] text-white/55">{label}</span>
      <span className="relative h-1.5 flex-1 rounded-full bg-white/10">
        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.min(100, (value / (DIAGONAL / PITCH)) * 100)}%`, background: colour }} />
      </span>
      <span className="w-[32px] text-right tabular-nums text-white/70">{Math.round(value * 100)}%</span>
    </div>
  )
}

/** The key that turns the nose to the roof or the floor, as the player has pitch. */
const invertKey = (bindings: Bindings, to: "roof" | "floor") => keyName(bindings.keys[(to === "roof") !== bindings.invertPitch ? "back" : "forward"])

/**
 * The frame the panel draws in: the start's roof and right carried with the
 * nose the shortest way (so only rolling turns the box in it), the roof's
 * angle in it and the mark's, in degrees clockwise from its roof.
 */
function rearFrame(s: Spin, mark: number[]) {
  const start = level()
  const f = s.forward
  const axis = cross(start.forward, f)
  const sin = Math.hypot(axis[0], axis[1], axis[2])
  const cos = dot(start.forward, f)
  const carry = (v: number[]) => {
    if (sin < 1e-9) return v
    const k = axis.map((x) => x / sin)
    const kv = cross(k, v)
    const kd = dot(k, v)
    return v.map((x, i) => x * cos + kv[i] * sin + k[i] * kd * (1 - cos))
  }
  const up = carry(start.up)
  const right = carry(start.right)
  const angle = (v: number[]) => Math.atan2(dot(v, right), dot(v, up)) / RAD
  const towards = mark.map((x, i) => x - dot(mark, f) * f[i])
  return { roofAngle: angle(s.up), markAngle: angle(towards) }
}

const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/** Where the nose goes, seen from behind: a dot per direction around the car; click one. */
function Dial({ psi, onPsi }: { psi: number; onPsi: (psi: number) => void }) {
  const ray = (angle: number, length: number) => [Math.sin(angle * RAD) * length, -Math.cos(angle * RAD) * length]
  return (
    <figure className="flex shrink-0 flex-col items-center">
      <svg viewBox="-72 -72 144 144" width={150} height={150} role="group" aria-label="Pra onde virar o nariz">
        <circle r={52} fill="none" stroke="#5b78d6" strokeOpacity={0.35} />
        <rect x={-14} y={-3} width={28} height={10} rx={3} fill="#2a3352" stroke="#c9ced8" strokeOpacity={0.5} />
        <path d="M -8 -3 L -6 -8 L 6 -8 L 8 -3 Z" fill="#3a4466" stroke="#c9ced8" strokeOpacity={0.5} />
        {[0, 1, 2, 3].map((n) => {
          const [x, y] = ray(n * 90, 64)
          return (
            <text key={n} x={x} y={y + 3} textAnchor="middle" fontSize={8.5} fill="white" fillOpacity={0.45}>
              {["teto", "dir.", "chão", "esq."][n]}
            </text>
          )
        })}
        {PSIS.map((p) => {
          const [x, y] = ray(p, 52)
          const on = p === psi
          const corner = Math.abs(Math.abs(p) - 36) < 1 || Math.abs(Math.abs(p) - 144) < 1
          return (
            <g key={p} onClick={() => onPsi(p)} className="cursor-pointer">
              <circle cx={x} cy={y} r={9} fill="transparent" />
              <circle cx={x} cy={y} r={on ? 6 : corner ? 3.5 : 2.8} fill={on ? "#ffffff" : corner ? INK.push : "#c9d6ff"} fillOpacity={on ? 1 : 0.6} />
            </g>
          )
        })}
        {(() => {
          const [x, y] = ray(psi, 44)
          return <line x1={0} y1={0} x2={x} y2={y} stroke="white" strokeOpacity={0.6} strokeDasharray="3 3" />
        })()}
      </svg>
      <figcaption className="text-center text-[11px] text-white/45">pra onde virar · visto de trás</figcaption>
    </figure>
  )
}
