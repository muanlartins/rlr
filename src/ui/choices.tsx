/**
 * The small controls the pages share: a row of choices, a line of the
 * settings with its switch, and a key cap.
 */
import type { ReactNode } from "react"
import { keyName } from "../physics/bindings"

export function Cap({ code }: { code: string }) {
  return <kbd className="rounded border border-current/30 px-1 font-sans text-[10px] opacity-80">{keyName(code)}</kbd>
}

/** A line of the settings: its name (and what it does, small) and its control. */
export function Setting({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div>
        <p className="text-white/85">{label}</p>
        {hint && <p className="mt-0.5 text-[11px] leading-snug text-white/45">{hint}</p>}
      </div>
      {children}
    </div>
  )
}

export function Switch({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} role="switch" aria-checked={on} className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${on ? "bg-[#85a7ff]" : "bg-white/15"}`}>
      <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
    </button>
  )
}

export function Choices({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-0.5 rounded-xl bg-[#0b1430]/85 p-0.5 backdrop-blur" role="group" aria-label={label}>
      {label && <span className="px-2 text-[12px] text-white/40">{label}</span>}
      {children}
    </div>
  )
}

export function Option({ active, onClick, hint, children }: { active: boolean; onClick: () => void; hint?: string; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      title={hint}
      aria-pressed={active}
      className={`h-7 rounded-lg px-2.5 text-[12px] tabular-nums transition-colors ${active ? "bg-[#f4f5f7] text-[#002fa7]" : "text-white/70 hover:bg-white/10 hover:text-white"}`}
    >
      {children}
    </button>
  )
}
