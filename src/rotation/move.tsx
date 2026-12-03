/**
 * Girar no ar's "Movimento": the nose swung 90° to the same mark without air
 * roll and with directional air roll, side by side on one clock, with what the
 * keys do drawn on each car (`rig.tsx`).
 */
import { OrbitControls } from "@react-three/drei"
import { Canvas } from "@react-three/fiber"
import { useMemo } from "react"
import { keyName, type Bindings } from "../physics/bindings"
import { Bloom, Dial, Framing, ballAt, INK, Lights, NoseRig, Rear, Status, pitchKey, plansFor, swing, type Mark, type Swing } from "./rig"
import { type Clock, Lane, Ticker, Transport, seconds } from "./stage"

/** The two ways watched, each with its colour (line, keys) and its car's team paint. */
const WAYS = [
  { id: "plain", name: "Sem air roll", colour: "#85a7ff", team: 0 },
  { id: "directional", name: "Air roll direcional", colour: "#ffa45c", team: 1 },
] as const
type WayId = (typeof WAYS)[number]["id"]

/** After the later of the two arrives, this long to see them settle. */
const AFTER = 36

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
  const mark: Mark = useMemo(() => ({ delta: 90, psi }), [psi])
  const swings = useMemo(() => {
    const plans = plansFor(mark)
    const both = { plain: plans.plain ?? plans.directional, directional: plans.directional }
    const ticks = Math.max(both.plain.arrive, both.directional.arrive) + AFTER
    return Object.fromEntries(WAYS.map((way) => [way.id, swing(both[way.id], ticks, way.id, invertPitch)])) as Record<WayId, Swing>
  }, [mark, invertPitch])
  const end = Math.max(swings.plain.frames.length, swings.directional.frames.length) - 1
  clock.current.end = end
  const reads = useMemo(
    () =>
      Object.fromEntries(WAYS.map((way) => [way.id, () => ({ ...swings[way.id], tick: Math.min(Math.floor(clock.current.tick), swings[way.id].frames.length - 1) })])) as Record<
        WayId,
        () => Swing & { tick: number }
      >,
    [swings, clock, end],
  )
  const [plain, directional] = [swings.plain.arrive, swings.directional.arrive]
  const k = {
    roof: pitchKey(bindings, "roof"),
    floor: pitchKey(bindings, "floor"),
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
              <Lights />
              {i === 0 && <Ticker clock={clock} speed={speed} />}
              <Framing towards={ballAt(mark)} />
              <NoseRig read={reads[way.id]} team={way.team} trail={way.colour} mark={mark} />
              <OrbitControls makeDefault enablePan={false} minDistance={1} maxDistance={20} />
              <Bloom />
            </Canvas>
            <Status name={way.name} colour={way.colour} read={reads[way.id]} mark={mark} />
            <Rear read={reads[way.id]} mark={mark} bindings={bindings} />
          </div>
        ))}
      </div>

      <div data-ui className="border-t border-white/10 bg-[#0b1430]/95 px-4 py-3 text-[12px]">
        <div className="mx-auto flex max-w-[1100px] items-center gap-5">
          <Dial psi={psi} onPsi={onPsi} />
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-medium">
              Virar o nariz 90° {where(psi)} e parar no centro:{" "}
              {plain - directional > 1 ? `o direcional chega ${Math.round(((plain - directional) * 1000) / 120)} ms antes` : "dá na mesma"} ({seconds(directional)} contra{" "}
              {seconds(plain)}).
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
              o caminho até a bola. Sem air roll a caixa não gira, e a quina só serve se a bola cair nela. Com o direcional, um toque de{" "}
              <span style={{ color: INK.roll }}>
                {k.rollLeft}/{k.rollRight}
              </span>{" "}
              gira a caixa em volta do nariz até a quina apontar pra bola.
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
