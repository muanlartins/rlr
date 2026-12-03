/**
 * Girar no ar's "O segredo": without air roll, the nose swung 90° and stopped
 * three ways side by side on one clock: up (W/S alone, 100%), to the side
 * (A/D alone, 73%) and on the diagonal (both at once, their sum, 124%). The
 * keys add, they don't share, so the corner is the quickest, but only for a
 * ball on it; "Movimento" (`move.tsx`) is how air roll puts it there.
 */
import { OrbitControls } from "@react-three/drei"
import { Canvas } from "@react-three/fiber"
import { useMemo } from "react"
import { keyName, type Bindings } from "../physics/bindings"
import { Bloom, Framing, INK, ballAt, Lights, NoseRig, Status, pitchKey, plansFor, swing, type Mark, type Swing } from "./rig"
import { type Clock, Lane, Ticker, Transport, seconds } from "./stage"

/** Which corner of the box: towards the roof or the floor, the right or the left. */
export interface Corner {
  roof: boolean
  right: boolean
}

export const CORNERS: Corner[] = [
  { roof: true, right: false },
  { roof: true, right: true },
  { roof: false, right: false },
  { roof: false, right: true },
]

/** After the last arrives, this long to see them settle. */
const AFTER = 36

export function SecretView({
  corner,
  onCorner,
  bindings,
  clock,
  playing,
  setPlaying,
  speed,
  onSpeed,
}: {
  corner: Corner
  onCorner: (corner: Corner) => void
  bindings: Bindings
  clock: React.RefObject<Clock>
  playing: boolean
  setPlaying: (playing: boolean) => void
  speed: number
  onSpeed: (speed: number) => void
}) {
  const invertPitch = bindings.invertPitch
  const k = {
    vertical: pitchKey(bindings, corner.roof ? "roof" : "floor"),
    side: keyName(corner.right ? bindings.keys.right : bindings.keys.left),
  }
  const ways = useMemo(() => {
    const side = corner.right ? 1 : -1
    return [
      { id: "vertical", name: corner.roof ? "Pra cima" : "Pra baixo", colour: INK.pitch, mark: { delta: 90, psi: corner.roof ? 0 : 180 } },
      { id: "side", name: corner.right ? "Pra direita" : "Pra esquerda", colour: INK.yaw, mark: { delta: 90, psi: 90 * side } },
      { id: "corner", name: "Na diagonal", colour: INK.push, mark: { delta: 90, psi: (corner.roof ? 36 : 144) * side } },
    ] satisfies { id: string; name: string; colour: string; mark: Mark }[]
  }, [corner])
  const swings = useMemo(() => {
    const plans = ways.map((way) => plansFor(way.mark).plain!)
    const ticks = Math.max(...plans.map((plan) => plan.arrive)) + AFTER
    return plans.map((plan) => swing(plan, ticks, "plain", invertPitch))
  }, [ways, invertPitch])
  const end = Math.max(...swings.map((s) => s.frames.length)) - 1
  clock.current.end = end
  const reads = useMemo(
    () => swings.map((s: Swing) => () => ({ ...s, tick: Math.min(Math.floor(clock.current.tick), s.frames.length - 1) })),
    // `end` follows the swings; the clock is the same ref throughout.
    [swings, clock],
  )
  const [vertical, side, diagonal] = swings.map((s) => s.arrive)
  // A ball off the corner, without air roll: 60° from the roof (or the floor) on the same side.
  const off = plansFor({ delta: 90, psi: (corner.roof ? 60 : 120) * (corner.right ? 1 : -1) }).plain!.arrive
  const name = (c: Corner) => `${pitchKey(bindings, c.roof ? "roof" : "floor")}+${keyName(c.right ? bindings.keys.right : bindings.keys.left)}`

  return (
    <div className="absolute inset-0 flex flex-col pt-14">
      <div className="grid min-h-0 flex-1 grid-cols-3 gap-px bg-white/10">
        {ways.map((way, i) => (
          <div key={way.id} className="relative min-h-0 bg-[#050a1a]">
            <Canvas dpr={[1, 2]} camera={{ fov: 44, near: 0.05, far: 100 }} gl={{ antialias: true }}>
              <Lights />
              {i === 0 && <Ticker clock={clock} speed={speed} />}
              <Framing towards={ballAt(way.mark)} />
              <NoseRig read={reads[i]} team={0} trail={way.colour} mark={way.mark} />
              <OrbitControls makeDefault enablePan={false} minDistance={1} maxDistance={20} />
              <Bloom />
            </Canvas>
            <Status name={way.name} colour={way.colour} read={reads[i]} mark={way.mark} />
          </div>
        ))}
      </div>

      <div data-ui className="border-t border-white/10 bg-[#0b1430]/95 px-4 py-3 text-[12px]">
        <div className="mx-auto max-w-[1100px]">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <p className="text-[15px] font-medium">
              Virar o nariz 90° e parar, sem air roll: <span style={{ color: INK.pitch }}>{seconds(vertical)}</span> só com {k.vertical},{" "}
              <span style={{ color: INK.yaw }}>{seconds(side)}</span> só com {k.side},{" "}
              <span style={{ color: INK.push }}>
                {seconds(diagonal)} com {k.vertical}+{k.side}
              </span>
              .
            </p>
            <div className="ml-auto flex items-center gap-1 text-[11px] text-white/55">
              Quina
              {CORNERS.map((c) => (
                <button
                  key={name(c)}
                  onClick={() => onCorner(c)}
                  className={`h-7 rounded-lg px-2 font-mono ${c.roof === corner.roof && c.right === corner.right ? "bg-white/15 text-white" : "text-white/60 hover:bg-white/10"}`}
                >
                  {name(c)}
                </button>
              ))}
            </div>
          </div>
          <p className="mt-1 leading-relaxed text-white/55">
            O segredo é que as teclas não dividem a força, somam. {k.vertical} sozinho empurra o nariz com <span style={{ color: INK.pitch }}>100%</span>, {k.side} sozinho com{" "}
            <span style={{ color: INK.yaw }}>73%</span>, e os dois juntos dão os dois inteiros ao mesmo tempo: a <span style={{ color: INK.push }}>seta amarela</span> é a soma,
            124%, na quina da caixa. Empurrão maior acelera mais e freia mais, então chega antes. Só que a quina aponta pra um lugar só (36° do {corner.roof ? "teto" : "chão"}):
            com a bola a 60° do {corner.roof ? "teto" : "chão"}, sem air roll, leva {seconds(off)}, mais que todos aqui. Girar a caixa pra pôr a quina na bola é o air roll: aba
            Movimento.
          </p>
          <div className="mt-2.5 space-y-1.5">
            {ways.map((way, i) => (
              <Lane
                key={way.id}
                name={way.name}
                colour={way.colour}
                run={{ keys: swings[i].keys, touch: swings[i].arrive }}
                span={end}
                bindings={bindings}
                clock={clock}
                note={`chega em ${seconds(swings[i].arrive)}`}
              />
            ))}
          </div>
          <Transport clock={clock} playing={playing} setPlaying={setPlaying} speed={speed} onSpeed={onSpeed} />
        </div>
      </div>
    </div>
  )
}
