/**
 * The keys along the clock: a row per key, a bar for each time the recipe
 * holds it, your try's bars under the recipe's, each of your moments' timing
 * window shaded on its key's row, and a playhead that follows the run. The key
 * caps light up while you hold them. Rows the page plays for you are dimmed.
 */
import { useEffect, useRef } from "react"
import type { Bindings } from "../physics/bindings"
import { keyName } from "../physics/bindings"
import { KEY_NAMES, ms, outBy, type Graded, type Moment } from "./catalog"
import type { Hold, Key } from "./keys"

const ROW = 30

export interface Mark {
  tick: number
  label: string
}

export function Roll({
  keys,
  yours,
  ideal,
  mine,
  moments,
  graded,
  view,
  marks,
  bindings,
  playhead,
  held,
}: {
  keys: Key[]
  /** Whether a key is yours to press on a tick; a key never yours in this part is dimmed. */
  yours: (key: Key, tick?: number) => boolean
  ideal: Hold[]
  mine?: Hold[]
  /** Your moments, with their windows. */
  moments: Moment[]
  graded?: Graded[]
  /** The ticks drawn, first to last. */
  view: [number, number]
  marks: Mark[]
  bindings: Bindings
  /** The run's tick now, read every frame. */
  playhead: () => number | undefined
  /** The keys you're holding now, read every frame. */
  held: () => Set<Key>
}) {
  const [first, last] = view
  const span = Math.max(1, last - first)
  const head = useRef<HTMLDivElement>(null)
  const caps = useRef(new Map<Key, HTMLElement>())

  useEffect(() => {
    let frame = 0
    const move = () => {
      const tick = playhead()
      if (head.current) {
        const shown = tick !== undefined && tick >= first && tick <= last
        head.current.style.display = shown ? "block" : "none"
        if (shown) head.current.style.left = `${((tick - first) / span) * 100}%`
      }
      const down = held()
      for (const [key, cap] of caps.current) cap.dataset.down = String(down.has(key))
      frame = requestAnimationFrame(move)
    }
    frame = requestAnimationFrame(move)
    return () => cancelAnimationFrame(frame)
  }, [playhead, held, first, last, span])

  const clamp = (tick: number) => Math.max(first, Math.min(last, tick))
  const x = (tick: number) => `${((clamp(tick) - first) / span) * 100}%`
  const w = (from: number, to: number) => `${((clamp(to) - clamp(from)) / span) * 100}%`
  const shown = (hold: Hold) => hold.to > first && hold.from < last
  // A faint line every 100 ms (12 ticks).
  const grid = Array.from({ length: Math.floor(last / 12) - Math.ceil(first / 12) + 1 }, (_, i) => (Math.ceil(first / 12) + i) * 12)

  return (
    <div className="flex select-none text-[11px]">
      <div className="w-[176px] shrink-0 pt-5">
        {keys.map((key) => (
          <div key={key} style={{ height: ROW }} className={`flex items-center gap-2 ${yours(key) ? "" : "opacity-40"}`}>
            <kbd
              ref={(cap) => void (cap ? caps.current.set(key, cap) : caps.current.delete(key))}
              data-down="false"
              className="min-w-[38px] shrink-0 whitespace-nowrap rounded-md border border-white/20 bg-white/[0.06] px-1.5 py-0.5 text-center font-sans text-[12px] font-semibold text-white/85 transition-colors data-[down=true]:border-white data-[down=true]:bg-white data-[down=true]:text-[#002fa7]"
            >
              {keyName(bindings.keys[key]).replace("Clique esquerdo", "Mouse esq.").replace("Clique direito", "Mouse dir.")}
            </kbd>
            <span className="truncate text-white/60">{yours(key) ? KEY_NAMES[key] : "automático"}</span>
          </div>
        ))}
      </div>
      <div className="relative min-w-0 flex-1">
        <div className="relative h-5">
          {marks
            .filter((mark) => mark.tick >= first && mark.tick <= last)
            .map((mark) => (
              <span key={mark.label} className="absolute top-0.5 -translate-x-1/2 whitespace-nowrap text-white/50" style={{ left: x(mark.tick) }}>
                {mark.label}
              </span>
            ))}
        </div>
        <div className="relative" style={{ height: keys.length * ROW }}>
          {grid.map((tick) => (
            <div key={tick} className="absolute inset-y-0 w-px bg-white/[0.05]" style={{ left: x(tick) }} />
          ))}
          {marks
            .filter((mark) => mark.tick >= first && mark.tick <= last)
            .map((mark) => (
              <div key={mark.label} className="absolute inset-y-0 w-px border-l border-dashed border-white/20" style={{ left: x(mark.tick) }} />
            ))}
          {keys.map((key, row) => (
            <div key={key} className={`absolute inset-x-0 ${row % 2 ? "bg-white/[0.015]" : ""}`} style={{ top: row * ROW, height: ROW }}>
              {moments.map((moment) => {
                const step = moment.step
                if (!step || !moment.changes.some((change) => change.key === key)) return null
                const g = graded?.find((one) => one.moment === moment)
                const tone = !g ? "bg-[#85a7ff]/[0.13]" : outBy(g) === 0 ? "bg-emerald-400/20" : "bg-orange-400/25"
                return (
                  <div
                    key={moment.tick}
                    title={`folga: ${ms(step.early)} ms antes, ${ms(step.late)} ms depois`}
                    className={`absolute inset-y-[3px] rounded ${tone}`}
                    style={{ left: x(moment.tick - step.early), width: w(moment.tick - step.early, moment.tick + step.late + 1) }}
                  />
                )
              })}
              {ideal
                .filter((hold) => hold.key === key && shown(hold))
                .map((hold, i) => (
                  <div
                    key={i}
                    title={hold.free ? "Mirando na bola depois de cair: à vontade" : undefined}
                    className={`absolute top-[7px] h-[10px] rounded-[3px] ${hold.free ? "border border-dashed border-white/30" : yours(key, hold.from) || yours(key, hold.to - 1) ? "bg-[#85a7ff]" : "bg-white/25"}`}
                    style={{ left: x(hold.from), width: w(hold.from, hold.to), minWidth: 3 }}
                  />
                ))}
              {mine
                ?.filter((hold) => hold.key === key && shown(hold))
                .map((hold, i) => (
                  <div key={i} className="absolute top-[20px] h-[5px] rounded-[2px] bg-[#f4f5f7]" style={{ left: x(hold.from), width: w(hold.from, hold.to), minWidth: 3 }} />
                ))}
              {graded
                ?.filter((g) => outBy(g) > 0 && g.moment.changes[0].key === key && g.moment.tick >= first && g.moment.tick <= last)
                .map((g) => (
                  <span
                    key={g.moment.tick}
                    className="absolute -top-1 z-10 -translate-x-1/2 whitespace-nowrap rounded-full bg-orange-400 px-1.5 text-[10px] font-semibold leading-4 text-[#1a0d00]"
                    style={{ left: x(g.moment.tick) }}
                  >
                    {g.off === undefined || g.missing.length ? "faltou" : `${g.off > 0 ? "+" : "−"}${Math.abs(ms(g.off))} ms`}
                  </span>
                ))}
            </div>
          ))}
          <div ref={head} className="pointer-events-none absolute -top-5 bottom-0 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_8px_rgba(255,255,255,0.6)]" />
        </div>
      </div>
    </div>
  )
}
