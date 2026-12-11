import { useEffect, useState } from "react"
import { relayBase, relayState, type RelayReplay, type RelayState } from "../telao"

/**
 * The telão's list of games: the event's replays the relay has downloaded, by series (the newest first), each game
 * with its score; picking one opens it. It asks the relay again every 30 s while it's open, as games come in.
 */
export function GamesPanel({ current, onOpen, onClose }: { current?: string; onOpen: (replay: RelayReplay) => void; onClose?: () => void }) {
  const [state, setState] = useState<RelayState>()
  const [error, setError] = useState<string>()

  useEffect(() => {
    let alive = true
    const ask = () =>
      relayState().then(
        (got) => alive && (setState(got), setError(undefined)),
        (failed) => alive && setError(String(failed.message ?? failed)),
      )
    void ask()
    const timer = setInterval(ask, 30_000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [])

  const groups = state ? group(state) : []
  return (
    <div className="pointer-events-auto flex max-h-full w-[26rem] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0b1430]/95 text-[#f4f5f7] shadow-2xl backdrop-blur">
      <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <h2 className="text-[15px] font-medium">Jogos do RLCS</h2>
        {onClose && (
          <button onClick={onClose} className="rounded-lg px-2 py-1 text-[13px] text-white/70 hover:bg-white/10" aria-label="Fechar a lista de jogos">
            Fechar
          </button>
        )}
      </header>
      <div className="flex-1 space-y-4 overflow-y-auto p-3">
        {error && !state && <p className="px-1 text-[13px] text-[#ff9b9e]">
            Sem resposta do relé do RLCS em {relayBase()} ({error}). Tentando de novo a cada 30 s.
          </p>}
        {state && !groups.length && <p className="px-1 text-[13px] text-white/60">Nenhum replay baixado ainda. Eles chegam do ballchasing alguns minutos depois de cada jogo.</p>}
        {groups.map(({ key, title, subtitle, games }) => (
          <section key={key}>
            <h3 className="px-1 text-[13px] font-medium">{title}</h3>
            {subtitle && <p className="px-1 text-[12px] text-white/50">{subtitle}</p>}
            <ul className="mt-1.5 space-y-1">
              {games.map((game, index) => (
                <li key={game.id}>
                  <button
                    onClick={() => onOpen(game)}
                    disabled={!game.arquivo}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] transition-colors disabled:opacity-40 ${
                      game.id === current ? "bg-[#f4f5f7] text-[#002fa7]" : "bg-white/[0.05] enabled:hover:bg-white/10"
                    }`}
                  >
                    <span className="w-14 shrink-0 font-medium">Jogo {index + 1}</span>
                    <span className="flex flex-1 items-center justify-end gap-2 truncate">
                      <span className="truncate">{game.azul}</span>
                      <span className="shrink-0 rounded bg-black/25 px-1.5 font-mono tabular-nums">
                        {game.golsAzul ?? "?"}–{game.golsLaranja ?? "?"}
                      </span>
                      <span className="truncate">{game.laranja}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  )
}

/** The replays by series, the newest series first and each one's games in order. */
function group(state: RelayState) {
  const byKey = new Map<string, RelayReplay[]>()
  for (const replay of state.replays) {
    const key = replay.serie ?? replay.grupo ?? "?"
    byKey.set(key, [...(byKey.get(key) ?? []), replay])
  }
  return [...byKey.entries()]
    .map(([key, games]) => {
      games.sort((a, b) => String(a.data).localeCompare(String(b.data)))
      const series = state.series.find((each) => each.id === key)
      const title = series?.a && series.b ? `${series.a.nome} × ${series.b.nome}` : (games[0].grupo ?? "Série")
      const subtitle = series ? [series.fase, series.placarA !== undefined ? `${series.placarA}–${series.placarB}` : ""].filter(Boolean).join(" · ") : ""
      return { key, title, subtitle, games, last: games.at(-1)?.data ?? "" }
    })
    .sort((a, b) => b.last.localeCompare(a.last))
}
