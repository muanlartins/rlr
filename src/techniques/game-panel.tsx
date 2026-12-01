/**
 * "Do jogo": your speedflips from a replay and the keys recorded meanwhile (`from-game.ts`), loaded here and
 * listed in the side panel: the kickoffs (against the recipe off that spot) and the loose ones done anywhere
 * (against the recipe from your own start). Picking one plays your keys on the physics, with the replay's car
 * and the recipe's beside it.
 */
import { useCallback, useRef, useState } from "react"
import { Quaternion, Vector3 } from "three"
import type { Bindings } from "../physics/bindings"
import { Sim } from "../physics/sim"
import { bodyAt, carAt, emptyCar } from "../play/rewind"
import { loadReplay } from "../replay/load"
import { ghostOf, type Arrival, type Spot, type Start } from "./attempt"
import { KICKOFFS, momentsOf, ms, played, seconds, TECHNIQUES, type Kickoff, type Moment } from "./catalog"
import {
  flippedRight,
  Held,
  idealFrom,
  kickoffsOf,
  looseFlipsOf,
  matchKeys,
  parseKeylog,
  splitBundle,
  type GameKickoff,
  type LooseFlip,
  type Simulate,
  type SimulateFrom,
  type SpotKind,
} from "./from-game"
import type { Hold, Key } from "./keys"
import type { Recipe } from "./recipes"

/** A loose flip with the recipe from its start and what the difference costs. */
export interface Flip extends LooseFlip {
  ideal: Hold[]
  recipe: Recipe
  /** How far behind the recipe from the same start you were 1.25 s after the jump, in ms (by the physics). */
  loss: number
}

export interface Game {
  replay: string
  keys: string
  player: string
  /** Of the player's jumps in the replay, how many had a press of jump just before. */
  matched: number
  jumps: number
  kickoffs: GameKickoff[]
  flips: Flip[]
}

const SPEEDFLIP = TECHNIQUES.find((t) => t.id === "speedflip")!

export const KIND_NAMES: Record<SpotKind, string> = {
  centre: "Meio",
  "diagonal-left": "Diagonal esq.",
  "diagonal-right": "Diagonal dir.",
  "off-centre-left": "Lateral esq.",
  "off-centre-right": "Lateral dir.",
}

export const hasRecipe = (kind: SpotKind): kind is Kickoff => KICKOFFS.some((k) => k.id === kind)

/** The speedflip recipe a kickoff of yours is compared with: its spot, and the side you flipped to. */
export const recipeFor = (kickoff: GameKickoff) => (hasRecipe(kickoff.kind) ? played(SPEEDFLIP, kickoff.kind, flippedRight(kickoff.holds)) : undefined)

/** Ticks a loose flip's run lasts after the jump: past landing. */
const LOOSE_TICKS = 190
/** Where progress is measured after the jump, ticks (1.25 s). */
const MEASURE = 150

/**
 * What a loose flip costs against the recipe from the same start: both played on the physics, how much further
 * the recipe's car had gone along your starting direction at `MEASURE` ticks after the jump, at its speed then.
 */
function lossOf(flip: LooseFlip, ideal: Hold[], simulate: SimulateFrom): number {
  const at = flip.jump + MEASURE
  // Where the nose pointed: a speedflip goes that way (the velocity is noise when starting slow).
  const heading = new Vector3(1, 0, 0).applyQuaternion(flip.from.quat).setY(0).normalize()
  // Scene x and z are the game's x and y.
  const along = (out: Float64Array, k: number) => (out[k * 3] - flip.from.pos.x * 100) * heading.x + (out[k * 3 + 1] - flip.from.pos.z * 100) * heading.z
  const mine = simulate(flip.holds, at + 1, flip.from, flip.ball)
  const theirs = simulate(ideal, at + 1, flip.from, flip.ball)
  const speed = (along(theirs, at) - along(theirs, at - 1)) * 120
  return speed > 300 ? ((along(theirs, at) - along(mine, at)) / speed) * 1000 : NaN
}

/** Loads a replay and a keys file (picked together), lines them up and fits each flip on its own physics. */
export function useGame(bindings: Bindings | undefined) {
  const [game, setGame] = useState<Game>()
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()
  const sim = useRef<Promise<Sim>>(undefined)

  const load = useCallback(
    async (files: File[]) => {
      if (!bindings) return
      const bundle = files.find((file) => file.name.toLowerCase().endsWith(".rlr"))
      const replayFile = files.find((file) => file.name.toLowerCase().endsWith(".replay"))
      const keysFile = files.find((file) => /\.(tsv|txt)$/i.test(file.name))
      if (!bundle && (!replayFile || !keysFile)) {
        setError("Escolha o jogo-….rlr (ou, sem ele, o .replay e o teclas-….tsv juntos).")
        return
      }
      setError(undefined)
      try {
        setBusy("Lendo o replay…")
        const read = bundle
          ? await bundle.text().then((text) => {
              const split = splitBundle(text)
              return { replayName: split.replay.name, bytes: split.replay.bytes, keysName: bundle.name, text: split.keys }
            })
          : { replayName: replayFile!.name, bytes: await replayFile!.arrayBuffer(), keysName: keysFile!.name, text: await keysFile!.text() }
        const replay = await loadReplay(read.bytes, read.replayName)
        const held = new Held(parseKeylog(read.text, read.keysName), bindings)
        if (!held.jumps.length) throw new Error(`Nenhum pulo nas teclas. O pulo está em ${bindings.keys.jump} nos Controles do RLR; confira se é a mesma tecla do jogo.`)
        const match = matchKeys(replay, held)
        if (!match) throw new Error("As teclas não batem com nenhum carro desse replay. O gravador estava aberto durante essa partida?")
        setBusy("Carregando a física…")
        sim.current ??= Sim.create().then((made) => {
          made.addCar(0)
          return made
        })
        const physics = await sim.current
        const nowhere: Spot = { x: 0, y: 0, yaw: 0 }
        const simulate: Simulate = (holds, ticks, spot) => {
          const out = new Float64Array(ticks * 2)
          ghostOf(physics, holds, ticks, spot).forEach((pose, k) => {
            out[k * 2] = pose.pos.x * 100
            out[k * 2 + 1] = pose.pos.z * 100
          })
          return out
        }
        const simulateFrom: SimulateFrom = (holds, ticks, from, ball) => {
          const out = new Float64Array(ticks * 3)
          ghostOf(physics, holds, ticks, nowhere, { car: from, ball, ticks }).forEach((pose, k) => {
            out[k * 3] = pose.pos.x * 100
            out[k * 3 + 1] = pose.pos.z * 100
            out[k * 3 + 2] = pose.pos.y * 100
          })
          return out
        }
        const kickoffs = await kickoffsOf(replay, held, match, simulate, (done, of) => setBusy(`Ajustando os kickoffs na física… ${done}/${of}`))
        const stateAt = (car: number, time: number) => ({
          car: carAt(replay, car, time, emptyCar()),
          ball: bodyAt(replay, replay.ball, time, { pos: new Vector3(), quat: new Quaternion(), vel: new Vector3(), spin: new Vector3() }),
        })
        const loose = await looseFlipsOf(replay, held, match, simulateFrom, stateAt, (done, of) => setBusy(`Ajustando os speedflips na física… ${done}/${of}`))
        const flips = loose.map((flip): Flip => {
          const recipe = played(SPEEDFLIP, "centre", flip.right)!
          const ideal = idealFrom(flip, recipe.recipe, recipe.holds, flip.jump + LOOSE_TICKS)
          return { ...flip, ideal: ideal.holds, recipe: ideal.recipe, loss: lossOf(flip, ideal.holds, simulateFrom) }
        })
        if (import.meta.env.DEV) Object.assign(window, { rlrGame: { match: { name: match.car.name, runs: match.runs }, kickoffs, flips } })
        setGame({ replay: read.replayName, keys: read.keysName, player: match.car.name, matched: match.matched, jumps: match.jumps, kickoffs, flips })
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : String(failure))
      } finally {
        setBusy(undefined)
      }
    },
    [bindings],
  )

  return { game, busy, error, load }
}

/** What the page shows for the kickoff or flip picked: your keys, the recipe's, where the run starts, the replay's car. */
export interface Shown {
  id: string
  title: string
  /** Off a kickoff spot (the recipe's own), or a loose flip (the recipe moved to your start). */
  kickoff?: Kickoff
  right: boolean
  holds: Hold[]
  ideal: Hold[]
  recipe: Recipe
  moments: Moment[]
  spot: Spot
  start?: Start
  ghostTicks: number
  path: { tick: number; pos: number[]; quat: number[] }[]
  orange: boolean
  view: [number, number]
  arrival?: Arrival
}

const fitNote = (fit: number) => `física a ${Math.round(fit)} uu do replay`

export function shownOf(game: Game, id: string): Shown | undefined {
  const kickoff = game.kickoffs.find((k) => `k${k.index}` === id)
  if (kickoff) {
    const play = recipeFor(kickoff)
    if (!play || !hasRecipe(kickoff.kind)) return undefined
    const recipe = play.recipe
    const parts = [`Kickoff ${kickoff.index + 1} · ${KIND_NAMES[kickoff.kind]}`]
    if (kickoff.arrival !== undefined) {
      parts.push(`${seconds(kickoff.arrival)} s no jogo`)
      parts.push(kickoff.arrival - recipe.time <= 0.5 ? "tempo da receita!" : `${ms(kickoff.arrival - recipe.time)} ms atrás da receita`)
    } else parts.push(`passou a ${Math.round(kickoff.closest)} uu da bola`)
    return {
      id,
      title: parts.join(" · "),
      kickoff: kickoff.kind,
      right: flippedRight(kickoff.holds),
      holds: kickoff.holds,
      ideal: play.holds,
      recipe,
      moments: momentsOf(recipe, play.holds),
      spot: kickoff.spot,
      ghostTicks: Math.ceil(recipe.time) + 90,
      path: kickoff.path,
      orange: kickoff.orange,
      view: [0, Math.max(60, Math.ceil(recipe.marks.land ?? recipe.time) + 18, Math.ceil(kickoff.arrival ?? 0) + 12)],
      arrival: kickoff.arrival === undefined ? undefined : { time: kickoff.arrival, side: 0, landed: true },
    }
  }
  const flip = game.flips.find((f) => `f${f.number}` === id)
  if (!flip) return undefined
  const ticks = flip.jump + LOOSE_TICKS
  return {
    id,
    title: `Speedflip ${flip.number}${Number.isNaN(flip.loss) ? "" : flip.loss <= 4 ? " · no ritmo da receita saindo do mesmo jeito" : ` · ${Math.round(flip.loss)} ms atrás da receita saindo do mesmo jeito`}`,
    right: flip.right,
    holds: flip.holds,
    ideal: flip.ideal,
    recipe: flip.recipe,
    // Only from the jump on: before it you were driving your own way.
    moments: momentsOf(flip.recipe, flip.ideal).filter((moment) => moment.tick >= flip.jump),
    spot: { x: 0, y: 0, yaw: 0 },
    start: { car: flip.from, ball: flip.ball, ticks },
    ghostTicks: ticks,
    path: flip.path,
    orange: false,
    view: [Math.max(0, flip.jump - 24), ticks],
  }
}

/** The replay's car, one pose a tick (between frames, smoothed), turned round to Blue's half if it was Orange's. */
export function posesOf(path: Shown["path"], orange: boolean) {
  const poses: { pos: Vector3; quat: Quaternion }[] = []
  const halfTurn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI)
  const b = new Quaternion()
  const last = Math.floor(path[path.length - 1]?.tick ?? 0)
  for (let tick = 0, i = 0; tick <= last; tick++) {
    // After tick k the physics' car is where it is at k + 1 ticks from the start; the same moment here.
    const at = tick + 1
    while (i < path.length - 2 && path[i + 1].tick <= at) i++
    const from = path[i]
    const to = path[Math.min(i + 1, path.length - 1)]
    const f = to.tick > from.tick ? Math.max(0, Math.min(1, (at - from.tick) / (to.tick - from.tick))) : 0
    const pos = new Vector3().fromArray(from.pos).lerp(new Vector3().fromArray(to.pos), f)
    const quat = new Quaternion().fromArray(from.quat).slerp(b.fromArray(to.quat), f)
    if (orange) {
      pos.set(-pos.x, pos.y, -pos.z)
      quat.premultiply(halfTurn)
    }
    poses.push({ pos, quat })
  }
  return poses
}

/** The id to open a game on: the best kickoff with a recipe, else the loose flip closest to the recipe. */
export function firstOf(game: Game): string | undefined {
  const timed = game.kickoffs.filter((k) => k.arrival !== undefined && recipeFor(k))
  if (timed.length) return `k${timed.reduce((a, b) => (b.arrival! < a.arrival! ? b : a)).index}`
  const flip = bestFlip(game)
  if (flip) return `f${flip.number}`
  const any = game.kickoffs.find((k) => recipeFor(k))
  return any && `k${any.index}`
}

/** Fitted closely enough to trust, the one losing least to the recipe. */
const bestFlip = (game: Game) => game.flips.filter((f) => f.fit < 40 && !Number.isNaN(f.loss)).reduce<Flip | undefined>((a, b) => (!a || b.loss < a.loss ? b : a), undefined)

const held = (holds: Hold[], key: Key, tick: number) => holds.some((hold) => hold.key === key && hold.from <= tick && hold.to > tick)
/** The first press of `key` from `from` on, as ticks after `from`. */
const pressAfter = (holds: Hold[], key: Key, from: number) => {
  const found = holds.filter((hold) => hold.key === key && hold.from >= from - 2).sort((a, b) => a.from - b.from)[0]
  return found && found.from - from
}
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted.length ? sorted[sorted.length >> 1] : undefined
}

/** A flip's own numbers, as the page words them. */
function measures(flip: LooseFlip) {
  const roll = flip.right ? "rollRight" : "rollLeft"
  return {
    gap: flip.flip - flip.jump,
    forward: held(flip.holds, "forward", flip.flip),
    roll: held(flip.holds, roll, flip.flip),
    cancel: pressAfter(flip.holds, "back", flip.flip),
  }
}

/** The side panel's part: picking the files, a summary of the loose flips, then each kickoff and flip. */
export function GamePanel({
  game,
  busy,
  error,
  pick,
  onPick,
  onLoad,
}: {
  game?: Game
  busy?: string
  error?: string
  pick?: string
  onPick: (id: string) => void
  onLoad: (files: File[]) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const timed = game?.kickoffs.filter((k) => k.arrival !== undefined && recipeFor(k)) ?? []
  const bestKickoff = timed.length ? timed.reduce((a, b) => (b.arrival! < a.arrival! ? b : a)) : undefined
  const best = game && bestFlip(game)
  const all = game?.flips.map(measures) ?? []
  const recipeGap = (() => {
    const recipe = played(SPEEDFLIP, "centre", false)!.recipe
    return recipe.marks.flip - recipe.marks.jump
  })()
  return (
    <div className="mt-3 space-y-2">
      <input ref={input} type="file" multiple accept=".rlr,.replay,.tsv,.txt" className="hidden" onChange={(event) => onLoad([...(event.target.files ?? [])])} />
      <button
        onClick={() => input.current?.click()}
        disabled={Boolean(busy)}
        className="w-full rounded-xl border border-dashed border-white/20 px-3 py-2 text-left text-white/75 hover:bg-white/[0.05] disabled:opacity-50"
      >
        {game ? "Trocar o jogo…" : "Escolher o jogo…"}
        <span className="mt-0.5 block text-[11px] text-white/40">
          O jogo-….rlr em Documentos\RLR\teclas: o gravador junta replay e teclas nele quando você salva o replay com ele aberto. Sem
          ele, escolha o .replay e o teclas-….tsv juntos.
        </span>
      </button>
      {busy && <p className="text-white/60">{busy}</p>}
      {error && <p className="leading-relaxed text-orange-300">{error}</p>}
      {game && (
        <>
          <p className="text-white/45">
            {game.player} · {game.matched} de {game.jumps} pulos batem com as teclas
          </p>

          {all.length > 0 && (
            <div className="rounded-xl bg-white/[0.04] px-3 py-2 leading-relaxed text-white/75">
              <p className="mb-1 text-white/45">Nos {all.length} speedflips soltos</p>
              <p>
                Pulo → flip: <b className="font-semibold tabular-nums">{ms(median(all.map((m) => m.gap))!)} ms</b> na mediana{" "}
                <span className="text-white/45">(receita {ms(recipeGap)})</span>
              </p>
              <p>
                Acelerar ainda segurado no flip: <b className="font-semibold tabular-nums">{all.filter((m) => m.forward).length} de {all.length}</b>{" "}
                <span className="text-white/45">(sem ele o flip sai de lado)</span>
              </p>
              <p>
                Air roll segurado no flip: <b className="font-semibold tabular-nums">{all.filter((m) => m.roll).length} de {all.length}</b>
              </p>
              {all.some((m) => m.cancel !== undefined) && (
                <p>
                  Ré depois do flip: <b className="font-semibold tabular-nums">{ms(median(all.flatMap((m) => (m.cancel === undefined ? [] : [m.cancel])))!)} ms</b> na mediana{" "}
                  <span className="text-white/45">(receita {ms(1)})</span>
                </p>
              )}
            </div>
          )}

          {game.kickoffs.length > 0 && <p className="pt-1 text-white/45">Kickoffs</p>}
          <ul className="space-y-1">
            {game.kickoffs.map((k) => {
              const recipe = recipeFor(k)?.recipe
              const behind = recipe && k.arrival !== undefined ? k.arrival - recipe.time : undefined
              return (
                <Row key={k.index} active={pick === `k${k.index}`} disabled={!recipe} onClick={() => onPick(`k${k.index}`)}>
                  <span className="flex justify-between gap-2">
                    <span className="text-white/85">
                      <span className="mr-1.5 text-white/40">{k.index + 1}</span>
                      {KIND_NAMES[k.kind]}
                      {recipe && <span className="text-white/45"> · flip {flippedRight(k.holds) ? "dir." : "esq."}</span>}
                      {k === bestKickoff && <span className="ml-1.5 text-[#85a7ff]">melhor</span>}
                    </span>
                    <span className="text-white/70">{k.arrival !== undefined ? `${seconds(k.arrival)} s` : "—"}</span>
                  </span>
                  <span className="block text-[11px] text-white/40">
                    {!recipe ? "sem receita pra esse kickoff" : behind !== undefined ? (behind <= 0.5 ? "no tempo da receita" : `${ms(behind)} ms atrás da receita`) : `passou a ${Math.round(k.closest)} uu da bola`}
                    {" · "}
                    <span className={k.fit > 40 ? "text-orange-300/80" : ""}>{fitNote(k.fit)}</span>
                  </span>
                </Row>
              )
            })}
          </ul>

          {game.flips.length > 0 && <p className="pt-1 text-white/45">Speedflips soltos · atrás da receita saindo do mesmo jeito</p>}
          <ul className="space-y-1">
            {game.flips.map((f) => {
              const m = measures(f)
              return (
                <Row key={f.number} active={pick === `f${f.number}`} onClick={() => onPick(`f${f.number}`)}>
                  <span className="flex justify-between gap-2">
                    <span className="text-white/85">
                      <span className="mr-1.5 text-white/40">{f.number}</span>
                      flip {f.right ? "dir." : "esq."}
                      <span className="text-white/45"> · {Math.round(f.speed * 0.036)} km/h</span>
                      {f === best && <span className="ml-1.5 text-[#85a7ff]">melhor</span>}
                    </span>
                    <span className="text-white/70">{Number.isNaN(f.loss) ? "—" : f.loss <= 4 ? "ok" : `+${Math.round(f.loss)} ms`}</span>
                  </span>
                  <span className="block text-[11px] text-white/40">
                    pulo→flip {ms(m.gap)} ms{!m.forward && <span className="text-orange-300/80"> · sem acelerar no flip</span>}
                    {!m.roll && <span className="text-orange-300/80"> · sem air roll</span>}
                    {m.cancel !== undefined && ` · ré +${ms(m.cancel)} ms`} · <span className={f.fit > 40 ? "text-orange-300/80" : ""}>{fitNote(f.fit)}</span>
                  </span>
                </Row>
              )
            })}
          </ul>
          {game.kickoffs.length === 0 && game.flips.length === 0 && <p className="text-white/60">Nenhum speedflip seu nesse replay.</p>}
        </>
      )}
    </div>
  )
}

function Row({ active, disabled, onClick, children }: { active: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <li>
      <button
        onClick={onClick}
        disabled={disabled}
        className={`w-full rounded-xl px-3 py-1.5 text-left tabular-nums transition-colors disabled:cursor-default ${active ? "bg-white/[0.09] ring-1 ring-white/20" : "hover:bg-white/[0.05]"}`}
      >
        {children}
      </button>
    </li>
  )
}
