/**
 * The bridge to the live's Sala de Análise (`public/stream/analise.html` in Luan's site), which shows RLR on its video
 * wall and the same moment on its tactics table: with `?ponte=1` RLR draws only the picture (no scoreboard, no
 * controls) and hands the page around it, of the same origin, the replay and the playhead as `window.__rlr`.
 * `&nomes=a,b,…` renames the cars, in the replay's order (a demo, or a viewer's Twitch name over their in-game one).
 */
import type { Camera } from "three"
import type { Playback } from "./playback"
import type { Replay } from "./replay/model"
import type { View } from "./scene/cameras"
import type { Tool } from "./ui/sketch"

const query = new URLSearchParams(location.search)

export const PONTE = query.has("ponte") && query.get("ponte") !== "0"

export interface Ponte {
  replay: Replay
  playback: Playback
  setView: (view: View) => void
  /** Drawing over the paused picture. */
  setTool: (tool?: Tool) => void
  setInk: (color: string) => void
  clear: () => void
  /** Renames the open match's cars, in its order (empty keeps a name): on the tags and as the goals' and demos' own. */
  rename: (names: string[]) => void
}

declare global {
  interface Window {
    __rlr?: Ponte
    /** The picture's camera, for the page to mark a car or the ball over it. */
    __rlrCamera?: Camera
    /** Opens another replay in place. */
    /** Why the last file handed over didn't open; empty while it's fine. */
    __rlrError?: string
    __rlrOpen?: (bytes: ArrayBuffer, name: string) => void
  }
}

/** The replay with the names `&nomes=` gives, where it gives one. */
export function renamed(replay: Replay): Replay {
  // read now, not at load: the page takes them off the address before it opens another match
  const names = PONTE ? (new URLSearchParams(location.search).get("nomes") ?? "").split(",") : []
  if (!names.some(Boolean)) return replay
  const by = new Map(replay.cars.map((car, index) => [car.name, names[index] || car.name]))
  const name = (old: string) => by.get(old) ?? old
  return {
    ...replay,
    cars: replay.cars.map((car) => ({ ...car, name: name(car.name) })),
    goals: replay.goals.map((goal) => ({ ...goal, scorer: goal.scorer && name(goal.scorer) })),
    demos: replay.demos.map((demo) => ({ ...demo, attacker: name(demo.attacker), victim: name(demo.victim) })),
  }
}

/** The same, in the match already open: its cars, goals and demos take the names where they are. */
export function renameInPlace(replay: Replay, names: string[]) {
  const by = new Map(replay.cars.map((car, index) => [car.name, names[index] || car.name]))
  const name = (old: string) => by.get(old) ?? old
  for (const goal of replay.goals) if (goal.scorer) goal.scorer = name(goal.scorer)
  for (const demo of replay.demos) Object.assign(demo, { attacker: name(demo.attacker), victim: name(demo.victim) })
  for (const car of replay.cars) car.name = name(car.name)
}
