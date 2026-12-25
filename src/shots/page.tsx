/**
 * Chute forte (`?chute`): the hardest shot, in the way of Girar no ar's "O
 * segredo": four shots side by side on one clock, their touches lined up, no
 * words beyond their names and km/h. Three scenes (`demos.ts`, written by `pnpm
 * shots` on the page's RocketSim): where on the car at 2300 (a hop onto the
 * nose's low edge, driving straight in, a flip begun too early, a powerslide
 * onto the mirror), which flip at 1400 without boost, and a ball sent 45° to the
 * side (opened up beforehand, a side flip on the touch, the nose turned late,
 * the line alone). Drawn on each: the Octane's hitbox and centre of mass, and at
 * the touch the push's line (the ball's centre through the touching point)
 * beside the car's way through its centre of mass: the hardest shot lays one on
 * the other.
 */
import { Grid, OrbitControls } from "@react-three/drei"
import { Canvas, useFrame } from "@react-three/fiber"
import { useEffect, useMemo, useRef, useState } from "react"
import { BoxGeometry, BufferGeometry, EdgesGeometry, Float32BufferAttribute, type Group, Line, LineBasicMaterial, LineDashedMaterial, Quaternion, Vector3 } from "three"
import { loadBindings } from "../physics/bindings"
import { UU } from "../replay/model"
import { Bloom, GameBall, INK, Lights } from "../rotation/rig"
import { useCarModel } from "../scene/car"
import { poseTravel, turnWheels } from "../scene/wheels"
import { type Clock, Lane, Ticker, Transport, quaternionOf } from "../rotation/stage"
import { BEFORE, SCENES, type Demo } from "./demos"

const LEVEL: [number, number, number] = [-1.2, 0.35, 3.3]
const ABOVE: [number, number, number] = [-2.6, 5.4, -1.6]

/** Each scene's tab, and its shots: what each is called, its colour and where its camera starts (scene metres from the touch). */
const LOOKS: Record<string, { tab: string; sub: string; aim?: number; look?: [number, number, number]; shots: Record<string, { name: string; colour: string; camera: [number, number, number] }> }> = {
  onde: {
    tab: "Onde bater",
    sub: "a 2300",
    shots: {
      ponto: { name: "Com pulinho", colour: INK.push, camera: LEVEL },
      reto: { name: "Sem pulinho", colour: INK.pitch, camera: LEVEL },
      flip: { name: "Flipou cedo", colour: INK.yaw, camera: LEVEL },
      retrovisor: { name: "Retrovisor", colour: INK.roll, camera: [-1.4, 1.6, 2.6] },
    },
  },
  flip: {
    tab: "Qual flip",
    sub: "a 1400, sem boost",
    shots: {
      frontal: { name: "Flip frontal", colour: INK.push, camera: LEVEL },
      diagonal: { name: "Flip diagonal", colour: INK.pitch, camera: LEVEL },
      lateral: { name: "Flip lateral", colour: INK.yaw, camera: LEVEL },
      semflip: { name: "Sem flip", colour: INK.roll, camera: LEVEL },
    },
  },
  lado: {
    tab: "Chute de lado",
    sub: "bola sai a 45°",
    aim: 45,
    look: [0.9, 0, 0.7],
    shots: {
      abriu: { name: "Abriu antes", colour: INK.push, camera: ABOVE },
      flipLado: { name: "Flip de lado no toque", colour: INK.pitch, camera: ABOVE },
      vira: { name: "Virou o bico no fim", colour: INK.yaw, camera: ABOVE },
      linha: { name: "Só bateu de lado", colour: INK.roll, camera: ABOVE },
    },
  },
}
/** The fastest shot on the page: the bars' full length. */
const TOP = Math.max(...SCENES.flatMap((scene) => scene.demos.map((d) => d.kmh)))

/** The Octane's hitbox (RocketSim's), in the car's own axes (X ahead, Y up, Z right), metres. */
const HITBOX = { size: [1.20507, 0.386591, 0.866994], offset: [0.138757, 0.20755, 0] }

const SAVED = "rlr:shots"
const ORIGIN = new Vector3()
const scene = (v: number[], to = new Vector3()) => to.set(v[0] * UU, v[2] * UU, v[1] * UU)

export function ShotsPage({ onClose }: { onClose: () => void }) {
  const bindings = useMemo(loadBindings, [])
  const [speed, setSpeed] = useState(() => {
    const saved = Number(localStorage.getItem(SAVED))
    return [1, 0.5, 0.25].includes(saved) ? saved : 0.25
  })
  const [playing, setPlaying] = useState(true)
  const [sceneId, setSceneId] = useState("onde")
  const scene = SCENES.find((x) => x.id === sceneId) ?? SCENES[0]
  const look = LOOKS[scene.id]
  const span = scene.demos[0].car.length - 1
  const clock = useRef<Clock>({ tick: 0, playing: true, end: span })

  useEffect(() => {
    clock.current.playing = playing
  }, [playing])

  const onScene = (id: string) => {
    setSceneId(id)
    clock.current.tick = 0
    setPlaying(true)
  }

  const onSpeed = (s: number) => {
    setSpeed(s)
    try {
      localStorage.setItem(SAVED, String(s))
    } catch {
      // Kept for this visit only.
    }
  }

  // Space plays and pauses; the arrows step a tick (with Shift, a tenth of a second); Home goes back to the start.
  useEffect(() => {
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
  }, [])

  return (
    <div className="fixed inset-0 flex select-none flex-col bg-[#050a1a] pt-14 font-['Space_Grotesk',system-ui,sans-serif] text-white">
      <div className="grid min-h-0 flex-1 grid-cols-2 grid-rows-2 gap-px bg-white/10">
        {scene.demos.map((demo, i) => (
          <div key={`${scene.id}-${demo.id}`} className="relative min-h-0 bg-[#050a1a]">
            <Canvas dpr={[1, 2]} camera={{ fov: 40, near: 0.05, far: 200 }} gl={{ antialias: true }}>
              <Lights />
              {i === 0 && <Ticker clock={clock} speed={speed} />}
              <Shot demo={demo} look={look.shots[demo.id]} aim={look.aim} shift={look.look} clock={clock} />
              <Bloom />
            </Canvas>
            <Status demo={demo} look={look.shots[demo.id]} clock={clock} />
          </div>
        ))}
      </div>

      <div className="border-t border-white/10 bg-[#0b1430]/95 px-4 py-2.5 text-[12px]">
        <div className="mx-auto max-w-[1100px] space-y-1.5">
          {scene.demos.map((demo) => (
            <Lane
              key={`${scene.id}-${demo.id}`}
              name={look.shots[demo.id].name}
              colour={look.shots[demo.id].colour}
              run={{ keys: demo.keys, touch: BEFORE }}
              span={span}
              bindings={bindings}
              clock={clock}
              note={`${demo.kmh} km/h`}
              gutter={230}
            />
          ))}
          <Transport clock={clock} playing={playing} setPlaying={setPlaying} speed={speed} onSpeed={onSpeed} />
        </div>
      </div>

      <div className="absolute left-4 top-2.5 flex items-center gap-3 text-[12px]">
        <button onClick={onClose} className="h-9 rounded-full border border-white/10 bg-[#0b1430]/85 px-3.5 text-white/80 backdrop-blur hover:bg-white/10">
          ← Início
        </button>
        <span className="text-[14px] font-medium">Chute forte</span>
        <div className="flex rounded-full border border-white/10 bg-[#0b1430]/85 p-0.5">
          {SCENES.map((x) => (
            <button
              key={x.id}
              onClick={() => onScene(x.id)}
              className={`rounded-full px-3.5 py-1 text-left leading-tight ${x.id === scene.id ? "bg-white/15 text-white" : "text-white/55 hover:text-white/85"}`}
            >
              <span className="block text-[13px]">{LOOKS[x.id].tab}</span>
              <span className="block text-[10px] text-white/45">{LOOKS[x.id].sub}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

const qa = new Quaternion()
const qb = new Quaternion()
const va = new Vector3()
const vb = new Vector3()
const right = (f: number[], u: number[]) => [u[1] * f[2] - u[2] * f[1], u[2] * f[0] - u[0] * f[2], u[0] * f[1] - u[1] * f[0]]

type Look = (typeof LOOKS)[string]["shots"][string]

/**
 * One shot: the car (orange: Blue's disappears against the dark; with its hitbox and centre of mass), the ball and
 * its way out, where it has to go (`aim`, degrees right of the car's way, dashed from the ball), and at the touch,
 * frozen where it happened, the push's line and the car's way through its centre of mass (dashed).
 */
function Shot({ demo, look, aim, shift = [-0.35, 0, 0], clock }: { demo: Demo; look: Look; aim?: number; shift?: [number, number, number]; clock: React.RefObject<Clock> }) {
  const car = useRef<Group>(null)
  const ball = useRef<Group>(null)
  const touch = useRef<Group>(null)
  const quats = useMemo(
    () =>
      demo.car.map((c) => {
        const forward = c.slice(3, 6)
        const up = c.slice(6, 9)
        return quaternionOf({ forward, up, right: right(forward, up) }, new Quaternion())
      }),
    [demo],
  )
  const { model, wheels } = useCarModel("octane", 1)
  const travel = useMemo(() => poseTravel(quats.map((quat, i) => ({ pos: scene(demo.car[i]), quat }))), [demo, quats])
  const edges = useMemo(() => new EdgesGeometry(new BoxGeometry(...(HITBOX.size as [number, number, number]))), [])
  // The ball's way out, drawn as far as it has gone.
  const trail = useMemo(() => {
    const geometry = new BufferGeometry()
    geometry.setAttribute("position", new Float32BufferAttribute(demo.balls.slice(BEFORE).flatMap((b) => scene(b).toArray()), 3))
    return new Line(geometry, new LineBasicMaterial({ color: look.colour, transparent: true, opacity: 0.8, toneMapped: false }))
  }, [demo, look])
  // The push's line: from the ball's centre through the touching point, on past it into the car.
  const line = useMemo(() => {
    const b = scene(demo.ball)
    const c = scene(demo.contact)
    const end = c.clone().add(c.clone().sub(b).normalize().multiplyScalar(1.1))
    return new BufferGeometry().setFromPoints([b, end])
  }, [demo])
  // The car's way just before the touch, through its centre of mass: from behind it on to past the ball.
  const way = useMemo(() => {
    const [p, q] = [scene(demo.car[BEFORE - 2]), scene(demo.car[BEFORE - 1])]
    const dir = q.sub(p).normalize()
    const com = scene(demo.com)
    const l = new Line(
      new BufferGeometry().setFromPoints([com.clone().addScaledVector(dir, -1.4), com.clone().addScaledVector(dir, 3)]),
      new LineDashedMaterial({ color: "#ffffff", dashSize: 0.08, gapSize: 0.06, transparent: true, opacity: 0.75, depthTest: false, toneMapped: false }),
    )
    l.computeLineDistances()
    l.renderOrder = 12
    return l
  }, [demo])
  // Where the ball has to go: dashed from its centre, which its trail lays on when it goes there.
  const target = useMemo(() => {
    if (aim === undefined) return null
    const b = scene(demo.ball)
    const a = (aim * Math.PI) / 180
    const dir = new Vector3(Math.cos(a), 0, Math.sin(a))
    const l = new Line(
      new BufferGeometry().setFromPoints([b, b.clone().addScaledVector(dir, 6)]),
      new LineDashedMaterial({ color: "#ffffff", dashSize: 0.25, gapSize: 0.15, transparent: true, opacity: 0.3, toneMapped: false }),
    )
    l.computeLineDistances()
    return l
  }, [demo, aim])
  // The camera looks a little behind the touch, so the car comes out from under the status in the corner.
  const at = useMemo(() => ({ contact: scene(demo.contact), com: scene(demo.com), target: scene(demo.contact).add(new Vector3(...shift)) }), [demo, shift])

  useFrame(() => {
    const t = Math.max(0, Math.min(clock.current.tick, demo.car.length - 1))
    const i = Math.min(Math.floor(t), demo.car.length - 2)
    const f = t - i
    turnWheels(wheels, travel[i] + f * (travel[i + 1] - travel[i]), 0)
    if (car.current) {
      car.current.position.lerpVectors(scene(demo.car[i], va), scene(demo.car[i + 1], vb), f)
      car.current.quaternion.slerpQuaternions(qa.copy(quats[i]), qb.copy(quats[i + 1]), f)
    }
    if (ball.current) ball.current.position.lerpVectors(scene(demo.balls[i], va), scene(demo.balls[i + 1], vb), f)
    const after = t >= BEFORE
    if (touch.current) touch.current.visible = after
    trail.visible = after
    trail.geometry.setDrawRange(0, Math.max(0, Math.floor(t) - BEFORE + 1))
  })

  return (
    <>
      <StartCamera target={at.target} offset={look.camera} />
      <OrbitControls makeDefault enablePan={false} minDistance={1} maxDistance={30} />
      <Grid
        position={[0, 0, 0]}
        infiniteGrid
        cellSize={1}
        cellThickness={0.6}
        cellColor="#1d3170"
        sectionSize={4}
        sectionThickness={1.1}
        sectionColor="#3557c4"
        fadeDistance={40}
        fadeStrength={1.6}
      />
      <group ref={car}>
        <primitive object={model} />
        <lineSegments geometry={edges} position={HITBOX.offset as [number, number, number]} renderOrder={10}>
          <lineBasicMaterial color="#c9d6ff" transparent opacity={0.55} depthTest={false} toneMapped={false} />
        </lineSegments>
        <mesh renderOrder={11}>
          <sphereGeometry args={[0.045, 16, 12]} />
          <meshBasicMaterial color="#ffffff" depthTest={false} toneMapped={false} />
        </mesh>
      </group>
      <group ref={ball}>
        <GameBall at={ORIGIN} />
      </group>
      <primitive object={trail} />
      {target && <primitive object={target} />}
      <group ref={touch} visible={false}>
        <primitive object={way} />
        <lineSegments geometry={line} renderOrder={12}>
          <lineBasicMaterial color={look.colour} depthTest={false} toneMapped={false} />
        </lineSegments>
        <mesh position={at.contact} renderOrder={13}>
          <sphereGeometry args={[0.05, 16, 12]} />
          <meshBasicMaterial color={look.colour} depthTest={false} toneMapped={false} />
        </mesh>
        {/* The centre of mass as it was at the touch, a ring round it. */}
        <mesh position={at.com} renderOrder={13}>
          <sphereGeometry args={[0.035, 16, 12]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={0.7} depthTest={false} toneMapped={false} />
        </mesh>
      </group>
    </>
  )
}

/** Where each view's camera starts: `offset` from `target`, looking at it. Dragging turns it round from there. */
function StartCamera({ target, offset }: { target: Vector3; offset: [number, number, number] }) {
  const done = useRef(false)
  useFrame(({ camera, controls }) => {
    if (done.current) return
    done.current = true
    camera.position.copy(target).add(new Vector3(...offset))
    camera.lookAt(target)
    const orbit = controls as unknown as { target: Vector3; update: () => void } | null
    if (orbit) {
      orbit.target.copy(target)
      orbit.update()
    }
  })
  return null
}

/** The shot's name, and once it's hit, its km/h and a bar for it. */
function Status({ demo, look, clock }: { demo: Demo; look: Look; clock: React.RefObject<Clock> }) {
  const [after, setAfter] = useState(false)
  useEffect(() => {
    let frame = 0
    const loop = () => {
      frame = requestAnimationFrame(loop)
      setAfter(clock.current.tick >= BEFORE)
    }
    frame = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(frame)
  }, [clock])
  return (
    <div className="pointer-events-none absolute left-3 top-3 w-[220px] rounded-xl bg-[#0b1430]/80 px-3 py-2 backdrop-blur">
      <p className="flex items-center gap-1.5 text-[13px] font-medium">
        <span className="h-2 w-2 rounded-full" style={{ background: look.colour }} />
        {look.name}
      </p>
      <p className={`mt-0.5 text-[26px] font-medium tabular-nums leading-tight transition-opacity ${after ? "opacity-100" : "opacity-0"}`}>
        {demo.kmh} <span className="text-[13px] text-white/55">km/h</span>
      </p>
      <div className="mt-1 h-1.5 rounded-full bg-white/10">
        <div
          className="h-full rounded-full transition-[width] duration-500 ease-out"
          style={{ width: after ? `${(demo.kmh / TOP) * 100}%` : "0%", background: look.colour }}
        />
      </div>
    </div>
  )
}
