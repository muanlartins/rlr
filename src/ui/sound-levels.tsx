import { useEffect, useRef, useState } from "react"
import { DEFAULT_LEVELS, type SoundLevels } from "../audio/sound"
import { SlidersIcon } from "./icons"
import { ToolButton } from "./toolbar"

/**
 * The button beside Som that opens the sound mixer: the overall volume and the
 * goals' (horn, explosion, event and cheer). `levels` are 0–1, kept by the player.
 */
export function SoundMixer({ levels, onChange }: { levels: SoundLevels; onChange: (levels: SoundLevels) => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const down = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false)
    }
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }
    window.addEventListener("pointerdown", down)
    window.addEventListener("keydown", key)
    return () => {
      window.removeEventListener("pointerdown", down)
      window.removeEventListener("keydown", key)
    }
  }, [open])
  return (
    <div ref={box} className="relative flex">
      <ToolButton active={open} onClick={() => setOpen(!open)} hint="Volumes do som: geral e gols">
        <SlidersIcon />
      </ToolButton>
      {open && (
        <div
          className="absolute bottom-full left-0 z-30 mb-2 w-60 rounded-xl border border-white/10 bg-[#0b1430]/95 p-3 shadow-2xl backdrop-blur"
          onKeyDown={(event) => {
            if (event.key !== "Escape") event.stopPropagation()
          }}
        >
          <div className="space-y-3">
            <Level label="Volume geral" value={levels.master} onChange={(master) => onChange({ ...levels, master })} />
            <Level label="Gols" value={levels.goal} onChange={(goal) => onChange({ ...levels, goal })} />
          </div>
          <button onClick={() => onChange({ ...DEFAULT_LEVELS })} className="mt-2 text-[12px] text-white/50 hover:text-white">
            Restaurar o padrão
          </button>
        </div>
      )}
    </div>
  )
}

function Level({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <label className="block">
      <span className="flex items-center justify-between text-[12px] text-white/70">
        <span>{label}</span>
        <span className="tabular-nums text-white/45">{Math.round(value * 100)}%</span>
      </span>
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="mt-1 w-full accent-[#85a7ff]"
        aria-label={label}
      />
    </label>
  )
}
