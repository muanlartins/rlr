/**
 * Girar no ar's "Por quê": why directional air roll turns the nose sooner.
 * Seen from behind the car, each key pushes the nose its own way and its own
 * strength (the air torques: pitch 130, yaw 95), and two together push along
 * the corner of that box, 36° off the roof and stronger than either. Without
 * air roll that corner serves four ways only; rolling around the nose (which
 * leaves the nose, and so the boost, where it is) turns the box until a corner
 * points where the nose has to go. Beside it, the measured time to swing the
 * nose 90° and hold it, by direction (`AIMS`, from `tools/rotation/aim-map.ts`).
 */
import { useEffect, useState } from "react"
import { keyName, type Bindings } from "../physics/bindings"
import { AIMS } from "./aims"
import type { Way } from "./flight"

const PITCH = 130
const YAW = 95
/** Where W+D (and the others) push, in degrees off the roof. */
const CORNER = (Math.atan2(YAW, PITCH) * 180) / Math.PI
const DIAGONAL = Math.hypot(PITCH, YAW)
const RAD = Math.PI / 180

/** The strongest push along `psi` (degrees off the roof, clockwise seen from behind) without air roll. */
const plainPush = (psi: number) => Math.min(PITCH / Math.max(1e-9, Math.abs(Math.cos(psi * RAD))), YAW / Math.max(1e-9, Math.abs(Math.sin(psi * RAD))))
/** How far to roll so a corner points along `psi`. */
const rollFor = (psi: number) => {
  const corners = [CORNER, 180 - CORNER, -CORNER, CORNER - 180]
  const nearest = corners.reduce((a, b) => (Math.abs(psi - b) < Math.abs(psi - a) ? b : a))
  return psi - nearest
}

const COLOURS: Record<Way, string> = { plain: "#85a7ff", free: "#5fe0a0", directional: "#ffa45c" }
const NAMES: Record<Way, string> = { plain: "Sem air roll", free: "Air roll livre", directional: "Air roll direcional" }
const WAYS: Way[] = ["plain", "free", "directional"]
/** The chart's lines: the three ways, and directional air roll held the whole time (dashed). */
type Line = Way | "held"
const LINES: Line[] = [...WAYS, "held"]
const LINE_COLOURS: Record<Line, string> = { ...COLOURS, held: "#c9ced8" }
const LINE_NAMES: Record<Line, string> = { ...NAMES, held: "Air roll segurado" }

const seconds = (ticks: number) => `${(ticks / 120).toFixed(2).replace(".", ",")} s`
const where = (psi: number) =>
  psi === 0
    ? "pro teto"
    : psi === 180
      ? "pro chão"
      : psi === 90
        ? "pra direita"
        : psi < 90
          ? `pra direita, ${90 - psi}° pro lado do teto`
          : `pra direita, ${psi - 90}° pro lado do chão`

export function Why({ bindings }: { bindings: Bindings }) {
  const [index, setIndex] = useState(AIMS.findIndex(([psi]) => psi === 90))
  const [psi, times] = AIMS[index]

  // ←/→ walk the directions.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== "ArrowLeft" && event.code !== "ArrowRight") return
      setIndex((i) => Math.max(0, Math.min(AIMS.length - 1, i + (event.code === "ArrowLeft" ? -1 : 1))))
      event.preventDefault()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const k = bindings.keys
  const roof = keyName(bindings.invertPitch ? k.forward : k.back)
  const floor = keyName(bindings.invertPitch ? k.back : k.forward)
  const left = keyName(k.left)
  const right = keyName(k.right)
  const keys = { roof, floor, left, right }
  const plain = plainPush(psi)
  const roll = rollFor(psi)
  const pct = (x: number) => `${Math.round((x / PITCH) * 100)}%`

  return (
    <div className="absolute inset-x-4 bottom-4 top-16 mx-auto flex max-w-[1060px] flex-col gap-3 overflow-y-auto text-[12px]">
      <div className="rounded-2xl border border-white/10 bg-[#0b1430]/90 p-4">
        <p className="text-[15px] font-medium">Por que o air roll direcional vira o nariz mais rápido</p>
        <p className="mt-1 max-w-[880px] leading-relaxed text-white/60">
          Visto de trás do carro, cada tecla empurra o nariz pra um lado, e com força diferente: {roof}/{floor} com 100%, {left}/{right} com só 73%. Duas juntas ({roof}+{right},
          por exemplo) empurram na diagonal com 124%, mas essa diagonal fica a {Math.round(CORNER)}° do teto, não a 45°. Sem air roll, ela só serve pra quatro direções. O air roll
          direcional gira o carro em volta do nariz até a diagonal apontar pra onde você precisa; girar em volta do nariz não mexe o nariz, então o boost continua empurrando pro
          mesmo lado e o seu caminho não muda. O livre não consegue o mesmo: com ele seguro, {left}/{right} viram roll, e não dá pra rolar e usar a diagonal ao mesmo tempo.
        </p>
      </div>

      <div className="flex flex-wrap gap-3">
        <div className="flex flex-1 flex-wrap justify-center gap-6 rounded-2xl border border-white/10 bg-[#0b1430]/90 p-4">
          <Rear psi={psi} roll={0} push={plain} colour={COLOURS.plain} keys={keys} title="Sem air roll" note={`empurra ${pct(plain)} pra lá · ${seconds(times.plain)}`} />
          <Rear
            psi={psi}
            roll={roll}
            push={DIAGONAL}
            colour={COLOURS.directional}
            keys={keys}
            title={`Air roll direcional: ${Math.abs(Math.round(roll))}° de roll`}
            note={`empurra ${pct(DIAGONAL)} pra lá · ${seconds(times.directional)}`}
          />
        </div>
        <div className="w-full rounded-2xl border border-white/10 bg-[#0b1430]/90 p-4 lg:w-[440px]">
          <Chart index={index} onPick={setIndex} />
        </div>
      </div>

      <div className="rounded-2xl border border-white/10 bg-[#0b1430]/90 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-white/45">O nariz precisa ir</span>
          <input
            type="range"
            min={0}
            max={AIMS.length - 1}
            value={index}
            onChange={(event) => setIndex(Number(event.target.value))}
            className="w-64 accent-[#ffa45c]"
            aria-label="Pra onde o nariz precisa ir"
          />
          <span className="font-medium">{where(psi)}</span>
          <span className="text-white/40">· ←/→ · pra esquerda é o espelho</span>
        </div>
        <p className="mt-2 text-white/60">
          Virar o nariz 90° e parar lá: {WAYS.map((way) => `${NAMES[way].toLowerCase()} ${seconds(times[way])}`).join(", ")}.{" "}
          {times.plain - times.directional <= 1
            ? `Aqui a diagonal já aponta pra onde você precisa, e o air roll não tem o que fazer.`
            : `O direcional chega ${Math.round(((times.plain - times.directional) * 1000) / 120)} ms antes.`}{" "}
          O tempo pra virar cai com a raiz da força: 124% contra 73% é cerca de 23% mais rápido, o que dá na direita pura.
        </p>
        <p className="mt-2 text-white/60">
          E segurar o air roll o tempo todo? Aqui leva {seconds(times.held)}
          {times.held < times.plain ? ", melhor que sem air roll, mas bem pior que só um toque." : ", o mais lento de todos."} Em quase toda direção ele perde até de não usar air
          roll. O giro do carro tem um teto, 5,5 rad/s somando todos os eixos: rolando sem parar, o roll come uns 4,4 e o nariz não passa de uns 3,3 rad/s, 60% do normal. O que
          ajuda é um toque de roll de 0,15 a 0,2 s pra pôr a diagonal no lugar, e soltar.
        </p>
      </div>
    </div>
  )
}

const BOX = 0.55

/** The car from behind, rolled `roll` degrees, the box of pushes its keys give the nose, and the push along `psi`. */
function Rear({
  psi,
  roll,
  push,
  colour,
  keys,
  title,
  note,
}: {
  psi: number
  roll: number
  push: number
  colour: string
  keys: { roof: string; floor: string; left: string; right: string }
  title: string
  note: string
}) {
  const w = YAW * BOX
  const h = PITCH * BOX
  const tip = (r: number, angle: number) => [Math.sin(angle * RAD) * r, -Math.cos(angle * RAD) * r]
  const [tx, ty] = tip(DIAGONAL * BOX + 22, psi)
  const [px, py] = tip(push * BOX, psi)
  const labels: [number, number, string][] = [
    [0, -h - 12, keys.roof],
    [0, h + 16, keys.floor],
    [-w - 14, 4, keys.left],
    [w + 14, 4, keys.right],
    [-w - 14, -h - 8, `${keys.roof}+${keys.left}`],
    [w + 14, -h - 8, `${keys.roof}+${keys.right}`],
    [-w - 14, h + 14, `${keys.floor}+${keys.left}`],
    [w + 14, h + 14, `${keys.floor}+${keys.right}`],
  ]
  return (
    <figure className="flex flex-col items-center">
      <figcaption className="mb-1 text-white/80">{title}</figcaption>
      <svg viewBox="-125 -125 250 250" width={250} height={250} role="img" aria-label={`${title}: ${note}`}>
        <circle r={DIAGONAL * BOX} fill="none" stroke="white" strokeOpacity={0.08} strokeDasharray="2 4" />
        <g transform={`rotate(${roll})`}>
          <rect x={-w} y={-h} width={2 * w} height={2 * h} rx={3} fill={colour} fillOpacity={0.08} stroke={colour} strokeOpacity={0.45} />
          <line x1={0} y1={-h} x2={0} y2={h} stroke="white" strokeOpacity={0.12} />
          <line x1={-w} y1={0} x2={w} y2={0} stroke="white" strokeOpacity={0.12} />
          {/* The car from behind: body, roof, wheels. */}
          <rect x={-26} y={-6} width={52} height={18} rx={4} fill="#2a3352" stroke="#c9ced8" strokeOpacity={0.5} />
          <path d="M -16 -6 L -11 -15 L 11 -15 L 16 -6 Z" fill="#3a4466" stroke="#c9ced8" strokeOpacity={0.5} />
          <rect x={-24} y={11} width={9} height={7} rx={2} fill="#11162a" />
          <rect x={15} y={11} width={9} height={7} rx={2} fill="#11162a" />
          {labels.map(([x, y, text]) => (
            <text key={text} x={x} y={y} transform={`rotate(${-roll} ${x} ${y})`} textAnchor="middle" fontSize={9} fill="white" fillOpacity={0.55}>
              {text}
            </text>
          ))}
        </g>
        <line x1={0} y1={0} x2={tx} y2={ty} stroke="white" strokeOpacity={0.5} strokeDasharray="4 4" />
        <line x1={0} y1={0} x2={px} y2={py} stroke={colour} strokeWidth={3} strokeLinecap="round" />
        <circle cx={px} cy={py} r={4} fill={colour} stroke="#0b1430" strokeWidth={2} />
      </svg>
      <p className="text-white/70">{note}</p>
    </figure>
  )
}

/** Time to swing the nose 90° and hold it, by direction, for the three ways. */
function Chart({ index, onPick }: { index: number; onPick: (index: number) => void }) {
  const W = 400
  const H = 210
  const left = 34
  const top = 22
  const bottom = 22
  const lo = 450
  const hi = 850
  const x = (psi: number) => left + (psi / 180) * (W - left - 8)
  const y = (ms: number) => top + (1 - (ms - lo) / (hi - lo)) * (H - top - bottom)
  const msOf = (ticks: number) => (ticks * 1000) / 120
  const [psi, times] = AIMS[index]
  return (
    <figure>
      <figcaption className="mb-1 text-white/80">Virar o nariz 90° e parar, por direção</figcaption>
      <div className="mb-1 flex gap-3 text-[11px] text-white/60">
        {LINES.map((line) => (
          <span key={line} className="flex items-center gap-1">
            <span
              className="inline-block h-0.5 w-3 rounded"
              style={{ background: line === "held" ? `repeating-linear-gradient(90deg, ${LINE_COLOURS[line]} 0 3px, transparent 3px 5px)` : LINE_COLOURS[line] }}
            />
            {LINE_NAMES[line]}
          </span>
        ))}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full cursor-crosshair"
        role="img"
        aria-label="Tempo pra virar o nariz 90° por direção"
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect()
          const at = (((event.clientX - box.left) / box.width) * W - left) / (W - left - 8)
          const nearest = AIMS.reduce((best, [p], i) => (Math.abs(p / 180 - at) < Math.abs(AIMS[best][0] / 180 - at) ? i : best), 0)
          onPick(nearest)
        }}
      >
        {[500, 600, 700, 800].map((ms) => (
          <g key={ms}>
            <line x1={left} x2={W - 8} y1={y(ms)} y2={y(ms)} stroke="white" strokeOpacity={0.07} />
            <text x={left - 5} y={y(ms) + 3} textAnchor="end" fontSize={9} fill="white" fillOpacity={0.4}>
              {(ms / 1000).toFixed(1).replace(".", ",")} s
            </text>
          </g>
        ))}
        {[
          [0, "teto"],
          [36, "36°"],
          [90, "direita"],
          [144, "144°"],
          [180, "chão"],
        ].map(([p, label]) => (
          <text key={p} x={x(Number(p))} y={H - 6} textAnchor={p === 180 ? "end" : p === 0 ? "start" : "middle"} fontSize={9} fill="white" fillOpacity={0.4}>
            {label}
          </text>
        ))}
        <line x1={x(psi)} x2={x(psi)} y1={top - 6} y2={H - bottom} stroke="white" strokeOpacity={0.3} />
        {LINES.map((line) => (
          <polyline
            key={line}
            points={AIMS.map(([p, t]) => `${x(p)},${y(msOf(t[line]))}`).join(" ")}
            fill="none"
            stroke={LINE_COLOURS[line]}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeDasharray={line === "held" ? "4 3" : undefined}
          />
        ))}
        {LINES.map((line) => (
          <circle key={line} cx={x(psi)} cy={y(msOf(times[line]))} r={4} fill={LINE_COLOURS[line]} stroke="#0b1430" strokeWidth={2} />
        ))}
        <text x={x(150)} y={y(msOf(AIMS[11][1].held)) - 6} textAnchor="middle" fontSize={9} fill="white" fillOpacity={0.6}>
          segurado
        </text>
        <text x={x(60) + 4} y={y(msOf(AIMS[5][1].plain)) - 6} fontSize={9} fill="white" fillOpacity={0.6}>
          sem
        </text>
        <text x={x(120)} y={y(msOf(AIMS[9][1].directional)) + 14} textAnchor="middle" fontSize={9} fill="white" fillOpacity={0.6}>
          direcional
        </text>
      </svg>
    </figure>
  )
}
