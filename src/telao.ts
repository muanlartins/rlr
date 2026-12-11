/**
 * The telão: RLR on the live's video wall (the muanlartins channel's RLCS studio, `public/stream/rlcs.html` in Luan's
 * site), in an iframe Luan clicks through OBS's Interact window. `?telao=1` with `?replay=<url>` and maybe `&t=<seconds>`;
 * `&rlcs=<relay>` names the stream PC's relay (scripts/rlcs/rlcs.mjs there) that lists the event's replays.
 */
const query = new URLSearchParams(location.search)

export const TELAO = query.has("telao") && query.get("telao") !== "0"

/** Where the replay starts, from `&t=`: seconds on RLR's timeline (from the recording's start), not the match clock. */
const start = Number(query.get("t") ?? NaN)
export const START = Number.isFinite(start) ? start : undefined

/** The relay: `&rlcs=`, else the replay's own origin when it's the stream PC's, else its usual address. */
export function relayBase() {
  const given = query.get("rlcs")
  if (given) return given.replace(/\/$/, "")
  try {
    const replay = new URL(query.get("replay") ?? "", location.href)
    if (/^(127\.0\.0\.1|localhost)$/.test(replay.hostname) && replay.origin !== location.origin) return replay.origin
  } catch {
    // no replay in the address
  }
  return "http://127.0.0.1:8803"
}

/**
 * How much bigger the controls are drawn, so they read at the stream's size: `&escala=`, else by the page's width (a
 * 1920 px wide frame shown on a wall about 1500 px across reads like a laptop's screen at about 1.6).
 */
export function telaoScale() {
  const given = Number(query.get("escala"))
  if (given > 0) return given
  return Math.min(2, Math.max(1.15, window.innerWidth / 1150))
}

/** The relay's replays and series, as its GET /estado has them (only what RLR uses). */
export interface RelayReplay {
  id: string
  serie: string | null
  grupo?: string
  data?: string
  azul?: string
  laranja?: string
  golsAzul?: number
  golsLaranja?: number
  arquivo: boolean
}
export interface RelaySeries {
  id: string
  nome: string
  fase?: string
  quando?: string
  a?: { nome: string; curto: string; cor: string } | null
  b?: { nome: string; curto: string; cor: string } | null
  placarA?: number
  placarB?: number
}
export interface RelayState {
  series: RelaySeries[]
  replays: RelayReplay[]
}

export async function relayState(base = relayBase()): Promise<RelayState> {
  const response = await fetch(`${base}/estado`, { cache: "no-store" })
  if (!response.ok) throw new Error(`relay ${response.status}`)
  return response.json()
}

export const replayUrl = (id: string, base = relayBase()) => `${base}/replays/${id}.replay`
