import type { ReactNode } from "react"

/** A button in the player's toolbar: an icon, maybe a word, lit while `active`. `hint` names it (and its key) on hover. */
export function ToolButton({ active = false, onClick, hint, children }: { active?: boolean; onClick: () => void; hint: string; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      title={hint}
      aria-label={hint}
      aria-pressed={active}
      className={`flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 transition-colors ${active ? "bg-[#f4f5f7] text-[#002fa7]" : "text-white/75 hover:bg-white/10 hover:text-white"}`}
    >
      {children}
    </button>
  )
}

/** Buttons that belong together, set in a shallow well. */
export function Segment({ children }: { children: ReactNode }) {
  return <div className="flex items-center gap-0.5 rounded-xl bg-white/[0.06] p-0.5">{children}</div>
}
