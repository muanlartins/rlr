/**
 * Chute forte (`?chute`): where on the car the hardest shot comes from, in the
 * way of Girar no ar's "O segredo": four shots side by side on one clock, their
 * touches lined up, nothing to set. A car at 2300 uu/s at a ball resting on the
 * floor (`demos.ts`, written by `pnpm shots` on the page's RocketSim): a hop
 * onto the nose's low edge, driving straight in, a flip begun too early, and a
 * powerslide onto the mirror. Drawn on each: the Octane's hitbox, its centre of
 * mass, and at the touch the push's line (the ball's centre through the
 * touching point), which the hardest shot sends through the centre of mass.
 */
import { Grid, OrbitControls } from "@react-three/drei"
import { Canvas, useFrame } from "@react-three/fiber"
import { useEffect, useMemo, useRef, useState } from "react"
import { BoxGeometry, BufferGeometry, EdgesGeometry, Float32BufferAttribute, type Group, Line, LineBasicMaterial, Quaternion, Vector3 } from "three"
import { loadBindings } from "../physics/bindings"
import { UU } from "../replay/model"
import { Bloom, GameBall, INK, Lights } from "../rotation/rig"
import { type Clock, CarModel, Lane, Ticker, Transport, quaternionOf } from "../rotation/stage"
import { BEFORE, DEMOS, type Demo } from "./demos"

/** What each shot is called, its colour, the part of the car it touched with, and where its camera starts (scene metres from the touch). */
const LOOKS: Record<string, { name: string; colour: string; part: string; camera: [number, number, number] }> = {
  ponto: { name: "No ponto: pulinho", colour: INK.push, part: "a quina de baixo do bico", camera: [-1.2, 0.35, 3.3] },
  reto: { name: "Sem pulinho", colour: INK.pitch, part: "a quina de cima do bico", camera: [-1.2, 0.35, 3.3] },
  flip: { name: "Flipou cedo", colour: INK.yaw, part: "o teto: o carro já tinha virado", camera: [-1.2, 0.35, 3.3] },
  retrovisor: { name: "Retrovisor", colour: INK.roll, part: "a lateral, no retrovisor", camera: [-1.4, 1.6, 2.6] },
}

/** The Octane's hitbox (RocketSim's), in the car's own axes (X ahead, Y up, Z right), metres. */
const HITBOX = { size: [1.20507, 0.386591, 0.866994], offset: [0.138757, 0.20755, 0] }

const SAVED = "rlr:shots"
const ORIGIN = new Vector3()
const scene = (v: number[], to = new Vector3()) => to.set(v[0] * UU, v[2] * UU, v[1] * UU)

/**
 * The push's line (the touching point through the ball's centre): how far it passes from the car's centre of mass
 * (cm), and how far it points off the car's way just before the touch (degrees).
 */
function line(demo: Demo) {
  const b = new Vector3(...demo.ball)
  const push = b.clone().sub(new Vector3(...demo.contact)).normalize()
  const miss = new Vector3(...demo.com).sub(b).cross(push).length()
  const [p, q] = [demo.car[BEFORE - 2], demo.car[BEFORE - 1]]
  const way = new Vector3(q[0] - p[0], q[1] - p[1], q[2] - p[2]).normalize()
  return { miss: Math.round(miss), off: Math.round((Math.acos(Math.min(1, way.dot(push))) * 180) / Math.PI) }
}

export function ShotsPage({ onClose }: { onClose: () => void }) {
  const bindings = useMemo(loadBindings, [])
  const [speed, setSpeed] = useState(() => {
    const saved = Number(localStorage.getItem(SAVED))
    return [1, 0.5, 0.25].includes(saved) ? saved : 0.25
  })
  const [playing, setPlaying] = useState(true)
  const span = DEMOS[0].car.length - 1
  const clock = useRef<Clock>({ tick: 0, playing: true, end: span })

  useEffect(() => {
    clock.current.playing = playing
  }, [playing])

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
        {DEMOS.map((demo, i) => (
          <div key={demo.id} className="relative min-h-0 bg-[#050a1a]">
            <Canvas dpr={[1, 2]} camera={{ fov: 40, near: 0.05, far: 200 }} gl={{ antialias: true }}>
              <Lights />
              {i === 0 && <Ticker clock={clock} speed={speed} />}
              <Shot demo={demo} clock={clock} />
              <Bloom />
            </Canvas>
            <Status demo={demo} clock={clock} />
          </div>
        ))}
      </div>

      <div className="border-t border-white/10 bg-[#0b1430]/95 px-4 py-3 text-[12px]">
        <div className="mx-auto max-w-[1100px]">
          <p className="text-[15px] font-medium">
            O chute mais forte não vem da quina: vem da <span style={{ color: INK.push }}>linha do toque</span> passar pelo centro do carro e apontar pra onde ele vai.
          </p>
          <p className="mt-1 leading-relaxed text-white/55">
            A bolinha branca é o centro de massa do carro e a caixa é a hitbox do Octane. A linha do toque vai do ponto que encostou até o centro da bola: é por ela que a bola
            é empurrada. Passando pelo centro de massa, o carro inteiro empurra; passando longe, o carro gira com a pancada e a força vai embora no giro. E só a parte da
            velocidade do carro que vai ao longo da linha vira chute. No Octane o centro de massa fica embaixo, na altura do fundo do bico, e por isso a quina de baixo do bico
            é o ponto. Com a bola parada no chão, dirigindo, ela pega a quina de cima e a linha sai inclinada; um pulinho curto (pular e soltar, uns 0,25 a 0,5 s antes) põe a
            quina de baixo na altura dela.
          </p>
          <p className="mt-1 leading-relaxed text-white/55">
            Flip em supersônico não soma: o jogo corta o carro em 2300 no fim de cada tick, e flipar antes só faz bater com o teto. A exceção é o flip apertado no tick exato
            do toque (8 ms), que chega a 136 km/h. Sem boost, a 1400, o flip vale: de 69 pra 101 km/h, apertado de 0,03 a 0,1 s antes do toque.
          </p>
          <div className="mt-2.5 space-y-1.5">
            {DEMOS.map((demo) => (
              <Lane
                key={demo.id}
                name={LOOKS[demo.id].name}
                colour={LOOKS[demo.id].colour}
                run={{ keys: demo.keys, touch: BEFORE }}
                span={span}
                bindings={bindings}
                clock={clock}
                note={`${demo.kmh} km/h`}
                gutter={210}
              />
            ))}
          </div>
          <Transport clock={clock} playing={playing} setPlaying={setPlaying} speed={speed} onSpeed={onSpeed} />
          <p className="mt-1.5 text-[11px] text-white/35">Física do RocketSim (o mesmo motor do RLR): Octane a 2300 uu/s, bola parada no chão. Ainda não conferido no jogo.</p>
        </div>
      </div>

      <div className="absolute left-4 top-3 flex items-center gap-2 text-[12px]">
        <button onClick={onClose} className="h-9 rounded-full border border-white/10 bg-[#0b1430]/85 px-3.5 text-white/80 backdrop-blur hover:bg-white/10">
          ← Início
        </button>
        <span className="text-[14px] font-medium">Chute forte</span>
      </div>
    </div>
  )
}

const qa = new Quaternion()
const qb = new Quaternion()
const va = new Vector3()
const vb = new Vector3()
const right = (f: number[], u: number[]) => [u[1] * f[2] - u[2] * f[1], u[2] * f[0] - u[0] * f[2], u[0] * f[1] - u[1] * f[0]]

/** One shot: the car (orange: Blue's disappears against the dark; with its hitbox and centre of mass), the ball and its way out, and at the touch, frozen where it happened, the push's line. */
function Shot({ demo, clock }: { demo: Demo; clock: React.RefObject<Clock> }) {
  const look = LOOKS[demo.id]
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
  // The camera looks a little behind the touch, so the car comes out from under the status in the corner.
  const at = useMemo(() => ({ contact: scene(demo.contact), com: scene(demo.com), target: scene(demo.contact).add(new Vector3(-0.35, 0, 0)) }), [demo])

  useFrame(() => {
    const t = Math.max(0, Math.min(clock.current.tick, demo.car.length - 1))
    const i = Math.min(Math.floor(t), demo.car.length - 2)
    const f = t - i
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
        <CarModel team={1} />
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
      <group ref={touch} visible={false}>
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

/** The shot's name, and once it's hit, its km/h, what touched and how far the push's line went from the centre of mass. */
function Status({ demo, clock }: { demo: Demo; clock: React.RefObject<Clock> }) {
  const look = LOOKS[demo.id]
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
  const { miss, off } = line(demo)
  // A few cm on a car 120 long is the centre.
  const centred = miss <= 6
  const along = off <= 5
  return (
    <div className="pointer-events-none absolute left-3 top-3 rounded-xl bg-[#0b1430]/80 px-3 py-2 backdrop-blur">
      <p className="flex items-center gap-1.5 text-[14px] font-medium">
        <span className="h-2 w-2 rounded-full" style={{ background: look.colour }} />
        {look.name}
      </p>
      {after ? (
        <>
          <p className="mt-0.5 text-[22px] font-medium tabular-nums leading-tight">{demo.kmh} km/h</p>
          <p className="text-white/60">bateu com {look.part}</p>
          <p className={centred ? "text-white/85" : "text-[#ff9b9e]"}>{centred ? "✓ linha no centro do carro" : `✗ linha a ${miss} cm do centro do carro`}</p>
          <p className={along ? "text-white/85" : "text-[#ff9b9e]"}>{along ? "✓ na direção em que o carro vai" : `✗ ${off}° fora da direção do carro`}</p>
        </>
      ) : (
        <p className="mt-0.5 text-white/55">chegando a 2300…</p>
      )}
    </div>
  )
}
