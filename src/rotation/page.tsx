/**
 * Girar no ar (`?girar`): turning the car in the air, by keyboard. "O segredo"
 * (`secret.tsx`) swings the nose 90° without air roll up, to the side and on
 * the diagonal, the keys' pushes adding up; "Movimento"
 * (`move.tsx`) swings the nose 90° without air roll and with directional air
 * roll side by side, with the forces the keys put on it drawn on the car;
 * "Girar parado" (`practice.tsx`) puts a ball around the car to turn onto,
 * with the gabarito beside you; "Sombras" (`shadows.tsx`) sends see-through
 * cars at yours to fit, roll and all. Options in `rlr:rotation`.
 */
import { useEffect, useRef, useState } from "react"
import { Input } from "../physics/input"
import { ControlsSheet } from "../play/controls-sheet"
import { Choices, Option } from "../ui/choices"
import { PadIcon } from "../ui/icons"
import { MoveView } from "./move"
import { PracticeView } from "./practice"
import { SecretView, type Corner } from "./secret"
import { PACES, ShadowsView, TURNS, type TurnSize } from "./shadows"
import { DELTAS, PSIS, type Mark } from "./rig"
import type { Clock } from "./stage"

type View = "secret" | "move" | "practice" | "shadows"

interface Options {
  view: View
  speed: number
  /** Which corner of the box "O segredo" compares. */
  corner: Corner
  /** Where the nose swings to in "Movimento": degrees off the roof, clockwise seen from behind. */
  psi: number
  /** The ball in "Girar parado". */
  mark: Mark
  /** Whether "Girar parado" shows the gabarito beside you. */
  showKey: boolean
  /** "Sombras": seconds between shadows, and how far each is turned from the one before. */
  pace: number
  turn: TurnSize
}

const SAVED = "rlr:rotation"
const DEFAULTS: Options = { view: "secret", speed: 0.5, corner: { roof: true, right: true }, psi: 90, mark: { delta: 90, psi: 60 }, showKey: true, pace: 2, turn: "medium" }

function loadOptions(): Options {
  try {
    const saved = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SAVED) ?? "{}") } as Options
    const known =
      ["secret", "move", "practice", "shadows"].includes(saved.view) &&
      PSIS.includes(saved.psi) &&
      typeof saved.corner?.roof === "boolean" &&
      PACES.includes(saved.pace) &&
      saved.turn in TURNS

    const mark = saved.mark && DELTAS.includes(saved.mark.delta) && (saved.mark.delta === 180 || PSIS.includes(saved.mark.psi))
    return known && mark ? saved : DEFAULTS
  } catch {
    return DEFAULTS
  }
}

export function RotationPage({ onClose }: { onClose: () => void }) {
  const [options, setOptions] = useState(loadOptions)
  const [input, setInput] = useState<Input>()
  const [controls, setControls] = useState(false)
  const [playing, setPlaying] = useState(true)
  const stage = useRef<HTMLDivElement>(null)
  const clock = useRef<Clock>({ tick: 0, playing: true, end: 0 })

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

  // Another view or another swing plays from the top.
  useEffect(() => {
    clock.current.tick = 0
    setPlaying(true)
  }, [options.view, options.psi, options.corner])

  useEffect(() => {
    clock.current.playing = playing
  }, [playing])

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

  const common = { clock, playing, setPlaying, speed: options.speed, onSpeed: (speed: number) => change({ speed }) }

  return (
    <div ref={stage} className="fixed inset-0 select-none bg-[#050a1a] font-['Space_Grotesk',system-ui,sans-serif] text-white">
      {input && options.view === "secret" && <SecretView corner={options.corner} onCorner={(corner) => change({ corner })} bindings={input.bindings} {...common} />}
      {input && options.view === "move" && <MoveView psi={options.psi} onPsi={(psi) => change({ psi })} bindings={input.bindings} {...common} />}
      {input && options.view === "practice" && (
        <PracticeView
          mark={options.mark}
          onMark={(mark) => change({ mark })}
          showKey={options.showKey}
          onShowKey={(showKey) => change({ showKey })}
          input={input}
          paused={controls}
          {...common}
        />
      )}

      {input && options.view === "shadows" && (
        <ShadowsView
          pace={options.pace}
          onPace={(pace) => change({ pace })}
          size={options.turn}
          onSize={(turn) => change({ turn })}
          input={input}
          paused={controls}
          speed={options.speed}
          onSpeed={(speed) => change({ speed })}
        />
      )}

      <div data-ui className="absolute left-4 top-3 flex max-w-[calc(100%-2rem)] flex-wrap items-center gap-2 text-[12px]">
        <button onClick={onClose} className="h-9 rounded-full border border-white/10 bg-[#0b1430]/85 px-3.5 text-white/80 backdrop-blur hover:bg-white/10">
          ← Início
        </button>
        <Choices label="">
          <Option
            active={options.view === "secret"}
            onClick={() => change({ view: "secret" })}
            hint="Sem air roll: pra cima, pro lado e na diagonal, lado a lado. As duas teclas juntas somam"
          >
            O segredo
          </Option>
          <Option
            active={options.view === "move"}
            onClick={() => change({ view: "move" })}
            hint="Os dois jeitos de virar o nariz 90°, lado a lado, com as forças desenhadas no carro"
          >
            Movimento
          </Option>
          <Option active={options.view === "practice"} onClick={() => change({ view: "practice" })} hint="Uma bola em volta do carro: vire até ela e pare, com o gabarito do lado">
            Girar parado
          </Option>
          <Option
            active={options.view === "shadows"}
            onClick={() => change({ view: "shadows" })}
            hint="Sombras do carro vêm vindo: gire pra encaixar em cada uma quando ela chegar"
          >
            Sombras
          </Option>
        </Choices>
        <button
          onClick={() => setControls(true)}
          className="flex h-9 items-center gap-1.5 rounded-xl bg-[#0b1430]/85 px-3 text-white/75 backdrop-blur hover:text-white"
          title="As teclas do seu jogo"
        >
          <PadIcon />
          Controles
        </button>
      </div>

      {controls && input && <ControlsSheet input={input} onClose={() => setControls(false)} />}
    </div>
  )
}
