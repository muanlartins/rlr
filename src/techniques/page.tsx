/**
 * Técnicas: a catalogue of techniques on the keyboard and mouse, each with
 * its keys found by search on this page's own physics, off the centre or a
 * diagonal kickoff, to either side. Watch the recipe play itself, then try
 * it a part at a time (the page plays the keys that aren't yours) or whole:
 * the run starts on your first press, every key is timed to the tick, what
 * was out of time is said in words, and the recipe's run goes alongside as a
 * ghost.
 */
import { useGLTF } from "@react-three/drei"
import { useFrame } from "@react-three/fiber"
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Box3, type Group, type Mesh, type MeshStandardMaterial, Quaternion, Vector3 } from "three"
import { keyName, type Bindings } from "../physics/bindings"
import { Input } from "../physics/input"
import { Sim, TICK_RATE } from "../physics/sim"
import { BALL_MODEL, CAMERA, Ramps, SimCar } from "../play/play"
import { ControlsSheet } from "../play/controls-sheet"
import { Arena } from "../scene/arena"
import { Follow, type Track } from "../scene/cameras"
import { useCarModel } from "../scene/car"
import { BALL_RADIUS } from "../scene/field"
import { PadMarker, showPad } from "../scene/pads"
import { PadIcon, SlidersIcon } from "../ui/icons"
import { Attempt, ghostOf, type Arrival, type Pose } from "./attempt"
import {
  available,
  grade,
  holdsFromTicks,
  KEY_NAMES,
  KICKOFFS,
  keysOf,
  mistakes,
  momentsIn,
  momentsOf,
  ms,
  owns,
  played,
  seconds,
  sideKeys,
  spanOf,
  TECHNIQUES,
  viewOf,
  type Graded,
  type Kickoff,
  type Moment,
} from "./catalog"
import { KEYS, type Hold, type Key } from "./keys"
import type { Recipe } from "./recipes"
import { firstOf, GamePanel, posesOf, shownOf, useGame, type Shown } from "./game-panel"
import { Roll, type Mark } from "./roll"

const MAX_TICKS = 12
const SPEEDS = [1, 0.75, 0.5, 0.25]
const SAVED = "rlr:techniques"

interface Options {
  technique: string
  kickoff: Kickoff
  right: boolean
  /** The part practised, by its place in the technique's list (the last is all of it). */
  stage: number
  watching: boolean
  /** Your kickoffs from a replay and the keys recorded with it, instead of the recipe or a try. */
  fromGame: boolean
  speed: number
  metronome: boolean
  ghost: boolean
}

const DEFAULTS: Options = { technique: "speedflip", kickoff: "centre", right: false, stage: 0, watching: true, fromGame: false, speed: 1, metronome: true, ghost: true }

function loadOptions(): Options {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(SAVED) ?? "{}") as Partial<Options>) }
  } catch {
    return DEFAULTS
  }
}

/** A finished try: its keys, how each of your moments went, and when it arrived. */
interface Try {
  holds: Hold[]
  graded: Graded[]
  arrival?: Arrival
}

const MARK_NAMES: Record<string, string> = { jump: "1º pulo", flip: "flip", cancel: "cancel", recover: "solta a ré", land: "caiu" }

/** `files`, handed from the home, open in "Do jogo". */
export function TechniquesPage({ files, onClose }: { files?: File[]; onClose: () => void }) {
  const [sim, setSim] = useState<Sim>()
  const [error, setError] = useState<string>()
  const [input, setInput] = useState<Input>()
  const [options, setOptions] = useState(loadOptions)
  const [controls, setControls] = useState(false)
  const [settings, setSettings] = useState(false)
  const settingsBox = useRef<HTMLDivElement>(null)
  // The settings close on a press anywhere else.
  useEffect(() => {
    if (!settings) return
    const onDown = (event: PointerEvent) => settingsBox.current?.contains(event.target as Node) || setSettings(false)
    window.addEventListener("pointerdown", onDown)
    return () => window.removeEventListener("pointerdown", onDown)
  }, [settings])
  const [last, setLast] = useState<Try>()
  const [live, setLive] = useState<Hold[]>()
  const [waiting, setWaiting] = useState(false)
  const [best, setBest] = useState<number>()
  /** When the recipe, playing itself, last arrived: the same physics as the search, so it should say the recipe's time. */
  const [watched, setWatched] = useState<Arrival>()
  const stage = useRef<HTMLDivElement>(null)
  const attempt = useRef<Attempt>(undefined)

  const fromGame = useGame(input?.bindings)
  const [pick, setPick] = useState<string>()
  /** Your kickoff or loose flip from the game, picked in "Do jogo". */
  const shown: Shown | undefined = useMemo(() => (options.fromGame && fromGame.game && pick ? shownOf(fromGame.game, pick) : undefined), [options.fromGame, fromGame.game, pick])
  // A kickoff from the game is compared with the speedflip off its spot, to the side you flipped.
  const kickoff = shown?.kickoff ?? (KICKOFFS.some((k) => k.id === options.kickoff) ? options.kickoff : "centre")
  const choices = TECHNIQUES.filter((t) => !t.reference && available(t, kickoff))
  const technique = (shown ? choices.find((t) => t.id === "speedflip") : undefined) ?? choices.find((t) => t.id === options.technique) ?? choices[0]
  const right = shown ? shown.right : options.right
  const play = useMemo(() => played(technique, kickoff, right), [technique, kickoff, right])
  const recipe = shown?.recipe ?? play?.recipe
  const holds = useMemo(() => shown?.ideal ?? play?.holds ?? [], [shown, play])
  const part = technique.stages[Math.min(options.stage, technique.stages.length - 1)]
  const span = useMemo(() => (recipe ? spanOf(part, recipe) : undefined), [part, recipe])
  const moments = useMemo(() => shown?.moments ?? (recipe ? momentsOf(recipe, holds) : []), [shown, recipe, holds])
  const yourMoments = useMemo(() => (span ? momentsIn(moments, span) : []), [moments, span])
  const view = shown ? shown.view : recipe && span ? viewOf(recipe, span) : ([0, 360] as [number, number])
  const ghost = useMemo(() => {
    if (!sim) return []
    if (shown) return ghostOf(sim, shown.ideal, shown.ghostTicks, shown.spot, shown.start)
    return play ? ghostOf(sim, holds, Math.ceil(play.recipe.time) + 90, play.spot) : []
  }, [sim, shown, play, holds])
  const sides = recipe ? sideKeys(recipe, holds) : {}

  const change = useCallback(
    (next: Partial<Options>) =>
      setOptions((was) => {
        const merged = { ...was, ...next }
        try {
          localStorage.setItem(SAVED, JSON.stringify(merged))
        } catch {
          // Kept for this visit only.
        }
        return merged
      }),
    [],
  )

  // Files handed from the home, and any dropped here (a jogo-….rlr, or a replay with its keys), open in "Do jogo".
  const handed = useRef(files?.length ? files : undefined)
  const { load } = fromGame
  useEffect(() => {
    if (!input) return
    const open = (files: File[]) => {
      change({ fromGame: true })
      void load(files)
    }
    if (handed.current) open(handed.current)
    handed.current = undefined
    const onDrop = (event: DragEvent) => {
      event.preventDefault()
      const dropped = [...(event.dataTransfer?.files ?? [])]
      if (dropped.length) open(dropped)
    }
    const onDragOver = (event: DragEvent) => event.preventDefault()
    window.addEventListener("drop", onDrop)
    window.addEventListener("dragover", onDragOver)
    return () => {
      window.removeEventListener("drop", onDrop)
      window.removeEventListener("dragover", onDragOver)
    }
  }, [input, load, change])

  useEffect(() => {
    let cancelled = false
    Sim.create().then(
      (made) => {
        if (cancelled) return
        made.addCar(0)
        setSim(made)
      },
      (failure) => setError(String(failure)),
    )
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!stage.current) return
    const made = new Input(stage.current)
    setInput(made)
    return () => made.dispose()
  }, [])

  // A new attempt whenever what's being practised changes; the ghost was just played on the same sim, so after it.
  useEffect(() => {
    if (!sim || !play) return
    if (options.fromGame) attempt.current = shown ? new Attempt(sim, shown.holds, true, shown.spot, undefined, shown.start) : undefined
    else attempt.current = new Attempt(sim, holds, options.watching, play.spot, options.watching ? undefined : span)
    setLast(undefined)
    setLive(undefined)
    setBest(undefined)
    setWatched(undefined)
  }, [sim, play, holds, span, options.watching, options.fromGame, shown, ghost])

  // A new replay opens on your best kickoff, or your best loose flip.
  useEffect(() => {
    if (fromGame.game) setPick(firstOf(fromGame.game))
  }, [fromGame.game])

  /** Your flip from the game as a try: its keys against the recipe, and the replay's arrival. */
  const gameTry = useMemo<Try | undefined>(() => shown && { holds: shown.holds, graded: grade(shown.moments, shown.holds), arrival: shown.arrival }, [shown])
  /** The replay's car, tick by tick from the run's start. */
  const real = useMemo(() => (shown ? posesOf(shown.path, shown.orange) : undefined), [shown])

  const onArrive = useCallback(
    (done: Attempt) => {
      if (done.watching) {
        setWatched(done.arrival)
        return
      }
      const mine = holdsFromTicks(done.keys)
      setLast({ holds: mine, graded: grade(yourMoments, mine), arrival: done.arrival })
      setLive(undefined)
      if (done.arrival?.landed) setBest((was) => (was === undefined ? done.arrival!.time : Math.min(was, done.arrival!.time)))
    },
    [yourMoments],
  )

  const playhead = useCallback(() => {
    const now = attempt.current
    return now && now.phase !== "ready" ? now.tick : undefined
  }, [])

  const held = useCallback((): Set<Key> => {
    const keys = new Set<Key>()
    if (input) for (const action of input.heldKeys()) if ((KEYS as string[]).includes(action)) keys.add(action as Key)
    return keys
  }, [input])

  const keys = useMemo(
    () => keysOf([...holds, ...(shown?.holds ?? [])].filter((hold) => hold.from < view[1] && hold.to > view[0])),
    [holds, shown, view[0], view[1]],
  )
  const yours = useCallback((key: Key, tick?: number) => !span || (tick === undefined ? span.keys === "all" || span.keys.has(key) : owns(span, key, tick)), [span])
  const marks = useMemo(() => {
    const named = recipe ? Object.entries(recipe.marks).flatMap(([name, tick]) => (MARK_NAMES[name] ? [{ tick, label: MARK_NAMES[name] }] : [])) : []
    // Marks a tick or two apart (the flip and its cancel) share one label.
    return named
      .sort((a, b) => a.tick - b.tick)
      .reduce<Mark[]>((all, mark) => {
        const before = all[all.length - 1]
        if (before && mark.tick - before.tick <= 3) before.label += ` + ${mark.label}`
        else all.push({ ...mark })
        return all
      }, [])
  }, [recipe])
  // Every technique's time to the ball off this kickoff, to compare.
  const times = TECHNIQUES.flatMap((t) => {
    const time = played(t, kickoff, false)?.recipe.time
    return time === undefined ? [] : [{ id: t.id, name: t.name, time }]
  }).sort((a, b) => a.time - b.time)

  return (
    <div ref={stage} className="relative h-screen w-screen overflow-hidden bg-[#050a1a] text-white">
      <Arena>
        {sim && input && (
          <World
            sim={sim}
            input={input}
            attempt={attempt}
            moments={options.fromGame ? [] : options.watching ? moments : yourMoments}
            ghost={options.ghost && (options.fromGame || !options.watching) ? ghost : undefined}
            real={options.fromGame ? real : undefined}
            options={options}
            paused={controls}
            onArrive={onArrive}
            onLive={setLive}
            onWaiting={setWaiting}
          />
        )}
      </Arena>

      <div data-ui className="absolute left-4 top-4 flex max-w-[calc(100%-360px)] flex-wrap items-center gap-2 text-[12px]">
        <button onClick={onClose} className="rounded-full border border-white/10 bg-[#0b1430]/85 px-3.5 py-1.5 text-white/80 backdrop-blur hover:bg-white/10">
          ← Início
        </button>
        {!options.fromGame && (
          <Choices label="Kickoff">
            {KICKOFFS.map((k) => (
              <Option key={k.id} active={k.id === kickoff} onClick={() => change({ kickoff: k.id })}>
                {k.name}
              </Option>
            ))}
          </Choices>
        )}
        {choices.length > 1 && !options.fromGame && (
          <Choices label="Técnica">
            {choices.map((t) => (
              <Option key={t.id} active={t.id === technique.id} onClick={() => change({ technique: t.id, stage: 0 })} hint={t.summary}>
                {t.name}
              </Option>
            ))}
          </Choices>
        )}
        {technique.sides && input && !options.fromGame && (
          <Choices label="Flip para">
            <Option active={!options.right} onClick={() => change({ right: false })}>
              ← Esquerda <Cap code={input.bindings.keys.forward} /> + <Cap code={input.bindings.keys.rollLeft} />
            </Option>
            <Option active={options.right} onClick={() => change({ right: true })}>
              Direita <Cap code={input.bindings.keys.forward} /> + <Cap code={input.bindings.keys.rollRight} /> →
            </Option>
          </Choices>
        )}
        <div ref={settingsBox} className="relative">
          <button
            onClick={() => setSettings(!settings)}
            className={`flex h-8 items-center gap-1.5 rounded-xl px-3 backdrop-blur ${settings ? "bg-[#f4f5f7] text-[#002fa7]" : "bg-[#0b1430]/85 text-white/75 hover:text-white"}`}
          >
            <SlidersIcon />
            Ajustes
          </button>
          {settings && (
            <div className="absolute left-0 top-10 z-10 w-[290px] space-y-3 rounded-2xl border border-white/10 bg-[#0b1430]/95 p-3 backdrop-blur">
              <div>
                <p className="text-white/85">Velocidade</p>
                <div className="mt-1.5 flex gap-0.5 rounded-xl bg-white/[0.05] p-0.5">
                  {SPEEDS.map((speed) => (
                    <Option key={speed} active={options.speed === speed} onClick={() => change({ speed })}>
                      {speed * 100}%
                    </Option>
                  ))}
                </div>
              </div>
              <Setting label="Áudio" hint="Um bipe na hora de cada tecla sua, um tom por tecla, com dois tiques de aviso antes de cada pulo">
                <Switch on={options.metronome} onClick={() => change({ metronome: !options.metronome })} />
              </Setting>
              <Setting label="Fantasma" hint="No treino, o carro da receita, transparente, ao lado do seu">
                <Switch on={options.ghost} onClick={() => change({ ghost: !options.ghost })} />
              </Setting>
              <button
                onClick={() => (setSettings(false), setControls(true))}
                className="flex w-full items-center gap-1.5 rounded-xl bg-white/[0.05] px-3 py-2 text-white/80 hover:bg-white/10 hover:text-white"
              >
                <PadIcon />
                Controles (as teclas do seu jogo)
              </button>
            </div>
          )}
        </div>
      </div>

      {options.fromGame ? (
        <Top>{shown ? `${shown.title}${watched && shown.arrival ? ` · física: ${seconds(watched.time)} s` : ""}` : "Seus speedflips do jogo"}</Top>
      ) : waiting && !options.watching ? (
        <Top>Solte as teclas pra começar a próxima</Top>
      ) : (
        <Banner watching={options.watching} watched={watched} last={last} running={live !== undefined} recipe={recipe} />
      )}

      {input && recipe && (
        <aside data-ui className="absolute right-4 top-4 max-h-[calc(100vh-19rem)] w-[320px] overflow-y-auto rounded-2xl border border-white/10 bg-[#0b1430]/85 p-4 text-[12px] backdrop-blur">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-[15px] font-medium">{technique.name}</h2>
            {!shown?.start && <span className="tabular-nums text-white/60">{seconds(recipe.time)} s</span>}
          </div>
          <p className="mt-1 leading-relaxed text-white/55">{technique.summary}</p>
          <details className="mt-2 text-white/50">
            <summary className="cursor-pointer select-none hover:text-white/75">Tempo até a bola, por técnica</summary>
            <ul className="mt-1.5 space-y-0.5 tabular-nums">
              {times.map((one) => (
                <li key={one.id} className={`flex justify-between ${one.id === technique.id ? "text-white/85" : ""}`}>
                  <span>{one.name}</span>
                  <span>
                    {seconds(one.time)} s{one.id !== times[0].id && <span className="text-white/35"> +{ms(one.time - times[0].time)} ms</span>}
                  </span>
                </li>
              ))}
            </ul>
          </details>

          <div className="mt-3 flex gap-0.5 rounded-xl bg-white/[0.05] p-0.5">
            <Option active={options.watching && !options.fromGame} onClick={() => change({ watching: true, fromGame: false })} hint="A receita se executa sozinha, em loop">
              Ver
            </Option>
            <Option active={!options.watching && !options.fromGame} onClick={() => change({ watching: false, fromGame: false })} hint="Você executa: começa na sua primeira tecla">
              Treinar
            </Option>
            <Option active={options.fromGame} onClick={() => change({ fromGame: true })} hint="Seus kickoffs de um replay, com as teclas gravadas no jogo">
              Do jogo
            </Option>
          </div>

          {options.fromGame && (
            <>
              <GamePanel game={fromGame.game} busy={fromGame.busy} error={fromGame.error} pick={pick} onPick={setPick} onLoad={fromGame.load} />
              {shown && <Report last={gameTry} recipe={recipe} bindings={input.bindings} />}
            </>
          )}

          {!options.fromGame && technique.stages.length > 1 && (
            <ol className="mt-3 space-y-1">
              {technique.stages.map((one, index) => {
                const active = index === Math.min(options.stage, technique.stages.length - 1)
                return (
                  <li key={one.name}>
                    <button
                      onClick={() => change({ stage: index, watching: false })}
                      className={`w-full rounded-xl px-3 py-2 text-left transition-colors ${active ? "bg-white/[0.09] ring-1 ring-white/20" : "hover:bg-white/[0.05]"}`}
                    >
                      <span className={active ? "text-white" : "text-white/70"}>
                        <span className="mr-2 tabular-nums text-white/40">{Array.from({ length: index + 1 }, (_, n) => n + 1).join("+")}</span>
                        {one.name}
                      </span>
                      {active && <p className="mt-1 leading-relaxed text-white/60">{hintOf(one.hint, sides, input.bindings)}</p>}
                    </button>
                  </li>
                )
              })}
            </ol>
          )}

          {!options.watching && !options.fromGame && <Report last={last} best={best} recipe={recipe} bindings={input.bindings} />}
        </aside>
      )}

      <div data-ui className="absolute inset-x-4 bottom-4 rounded-2xl border border-white/10 bg-[#0b1430]/90 px-4 pb-2 pt-3 backdrop-blur">
        {input && recipe && (
          <Roll
            keys={keys}
            yours={options.watching || options.fromGame ? () => true : yours}
            ideal={holds}
            mine={options.fromGame ? shown?.holds : (live ?? last?.holds)}
            moments={options.fromGame ? moments : options.watching ? [] : yourMoments}
            graded={options.fromGame ? gameTry?.graded : live ? undefined : last?.graded}
            view={view}
            marks={marks}
            bindings={input.bindings}
            playhead={playhead}
            held={held}
          />
        )}
        <p className="mt-1.5 flex justify-between gap-4 text-[11px] text-white/40">
          <span>{error ?? (!sim ? "Carregando a física…" : options.fromGame ? "azul: a receita · branco: suas teclas no jogo · carro laranja transparente: o replay · azul transparente: a receita" : "azul: a receita · branco: você · faixa: a folga de cada tecla · cada risco: 0,1 s")}</span>
          {input && (
            <span>
              {keyName(input.bindings.keys.reset)} recomeça · {keyName(input.bindings.keys.ballCam)} ball cam
            </span>
          )}
        </p>
      </div>

      {controls && input && <ControlsSheet input={input} onClose={() => setControls(false)} />}
    </div>
  )
}

function Cap({ code }: { code: string }) {
  return <kbd className="rounded border border-current/30 px-1 font-sans text-[10px] opacity-80">{keyName(code)}</kbd>
}

/** A stage's hint with its side keys as key caps. */
function hintOf(hint: string, sides: { angle?: Key; roll?: Key }, bindings: Bindings): ReactNode[] {
  return hint.split(/(\{angle\}|\{roll\})/).map((piece, i) => {
    const key = piece === "{angle}" ? sides.angle : piece === "{roll}" ? sides.roll : undefined
    if (piece !== "{angle}" && piece !== "{roll}") return piece
    if (!key) return piece === "{angle}" ? "pro lado" : "o air roll"
    return (
      <span key={i} className="whitespace-nowrap">
        {KEY_NAMES[key].toLowerCase()} <Cap code={bindings.keys[key]} />
      </span>
    )
  })
}

/** A moment's changes in words: "solte W e aperte S". */
function said(moment: Moment, bindings: Bindings): ReactNode {
  const list = (keys: Key[]) =>
    keys.flatMap((key, i) => [i ? " + " : "", <Cap key={key} code={bindings.keys[key]} />])
  const presses = moment.changes.filter((c) => c.down).map((c) => c.key)
  const releases = moment.changes.filter((c) => !c.down).map((c) => c.key)
  return (
    <>
      {releases.length > 0 && <>solte {list(releases)}</>}
      {releases.length > 0 && presses.length > 0 && " e "}
      {presses.length > 0 && <>aperte {list(presses)}</>}
    </>
  )
}

/** What being that early or late costs at the ball, by the recipe's curve for the moment (that much off, the rest on time). */
function costOf(g: Graded): string {
  const curve = g.moment.step?.curve
  if (!curve || g.off === undefined) return ""
  const reach = (curve.length - 1) / 2
  const lost = curve[Math.max(0, Math.min(curve.length - 1, reach + Math.round(g.off)))]
  if (lost >= 99) return " · assim o carro não cai de rodas"
  return lost <= 0.5 ? " · quase não muda a chegada" : ` · custa ~${ms(lost)} ms na bola`
}

/** The last try: its time, and what to fix, the worst first. */
function Report({ last, best, recipe, bindings }: { last?: Try; best?: number; recipe: Recipe; bindings: Bindings }) {
  if (!last) return <p className="mt-4 border-t border-white/10 pt-3 text-white/50">Aperte qualquer tecla pra começar. O relógio corre a partir dela.</p>
  const wrong = mistakes(last.graded)
  const right = last.graded.length - wrong.length
  return (
    <div className="mt-4 space-y-2 border-t border-white/10 pt-3">
      <p className="text-white/50">
        {right} de {last.graded.length} no tempo{best !== undefined ? ` · melhor ${seconds(best)} s (receita ${seconds(recipe.time)} s)` : ""}
      </p>
      {wrong.length === 0 ? (
        <p className="text-emerald-300">Tudo dentro da folga.</p>
      ) : (
        <ul className="space-y-1.5">
          {wrong.slice(0, 3).map((g) => (
            <li key={g.moment.tick} className="leading-relaxed text-white/85">
              <span className="mr-1.5 text-orange-300">●</span>
              {g.off === undefined || g.missing.length ? (
                <>
                  Faltou: {said({ ...g.moment, changes: g.missing.length ? g.missing : g.moment.changes }, bindings)}
                </>
              ) : (
                <>
                  {said(g.moment, bindings)} <b className="font-semibold text-orange-300">{Math.abs(ms(g.off))} ms {g.off > 0 ? "mais cedo" : "mais tarde"}</b>
                  <span className="text-white/45">{costOf(g)}</span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** The line at the top: what's happening, or how the last try went. */
function Banner({ watching, watched, last, running, recipe }: { watching: boolean; watched?: Arrival; last?: Try; running: boolean; recipe?: Recipe }) {
  if (!recipe) return null
  if (watching) return <Top>{`Vendo a receita${watched ? ` · chegou em ${seconds(watched.time)} s` : ""}`}</Top>
  if (running) return <Top>Valendo…</Top>
  if (!last) return null
  const arrival = last.arrival
  if (!arrival) return <Top tone="miss">Não chegou na bola</Top>
  const behind = arrival.time - recipe.time
  const clean = arrival.landed && mistakes(last.graded).length === 0
  const text = !arrival.landed
    ? `${seconds(arrival.time)} s, mas sem cair de rodas`
    : behind <= 0.5
      ? `${seconds(arrival.time)} s · tempo da receita!`
      : `${seconds(arrival.time)} s · ${ms(behind)} ms atrás da receita`
  return <Top tone={clean && behind <= 0.5 ? "hit" : undefined}>{text}</Top>
}

function Top({ children, tone }: { children: ReactNode; tone?: "hit" | "miss" }) {
  if (!children) return null
  return (
    <div className="pointer-events-none absolute left-1/2 top-28 -translate-x-1/2">
      <span
        className={`rounded-full px-5 py-1.5 text-[15px] font-semibold shadow-lg ${tone === "hit" ? "bg-[#f4f5f7] text-[#002fa7]" : tone === "miss" ? "bg-[#0b1430]/90 text-white/85 ring-1 ring-white/15" : "bg-[#0b1430]/85 text-white/80"}`}
      >
        {children}
      </span>
    </div>
  )
}

/** A line of the settings: its name (and what it does, small) and its control. */
function Setting({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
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

function Switch({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} role="switch" aria-checked={on} className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${on ? "bg-[#85a7ff]" : "bg-white/15"}`}>
      <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
    </button>
  )
}

function Choices({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-0.5 rounded-xl bg-[#0b1430]/85 p-0.5 backdrop-blur" role="group" aria-label={label}>
      <span className="px-2 text-[12px] text-white/40">{label}</span>
      {children}
    </div>
  )
}

function Option({ active, onClick, hint, children }: { active: boolean; onClick: () => void; hint?: string; children: ReactNode }) {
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

const turn = new Quaternion()

/** Steps the attempt with the clock and draws it; the camera follows the car. */
function World({
  sim,
  input,
  attempt,
  moments,
  ghost,
  real,
  options,
  paused,
  onArrive,
  onLive,
  onWaiting,
}: {
  sim: Sim
  input: Input
  attempt: React.RefObject<Attempt | undefined>
  moments: Moment[]
  ghost?: Pose[]
  /** The replay's car, for your kickoffs from the game. */
  real?: Pose[]
  options: Options
  paused: boolean
  onArrive: (attempt: Attempt) => void
  onLive: (holds: Hold[] | undefined) => void
  /** Whether a try is waiting for keys from the last one to be let go of. */
  onWaiting: (waiting: boolean) => void
}) {
  const { scene: ballScene } = useGLTF(BALL_MODEL)
  const ballScale = useMemo(() => BALL_RADIUS / (new Box3().setFromObject(ballScene).getSize(new Vector3()).x / 2), [ballScene])
  const ballRoot = useRef<Group>(null)
  const padGroups = useRef<(Group | null)[]>([])
  const pads = useMemo(() => sim.padPlaces(), [sim])
  /** When the next tick is due (`performance.now()`'s clock), and since when a press would start a try. */
  const clock = useRef<{ next?: number; since: number; of?: Attempt; shown: number; ballCam: boolean; runs: number; heard: number }>({
    since: 0,
    shown: 0,
    ballCam: true,
    runs: 0,
    heard: 0,
  })
  const beep = useBeep()
  const cues = useMemo(() => cuesOf(moments), [moments])

  useFrame((_, delta) => {
    const now = attempt.current
    if (!now) return
    const state = clock.current
    const time = performance.now()
    if (state.of !== now) {
      state.of = now
      state.since = time
      state.next = undefined
      state.heard = 0
      beep.hush()
    }
    while (input.reset > 0) {
      input.reset--
      now.reset()
      state.since = time
      state.next = undefined
      state.heard = 0
      beep.hush()
      onLive(undefined)
    }
    while (input.ballCam > 0) {
      input.ballCam--
      state.ballCam = !state.ballCam
    }
    if (paused) state.next = undefined
    else {
      // Each tick is played with the keys as they were at its own moment, not once a frame. A try starts on
      // the moment of a fresh press: keys still down from the last try (W and boost, usually) wait to be let
      // go of first, or the clock would run before you start.
      const interval = 1000 / TICK_RATE / options.speed
      if (now.phase === "ready" && !now.watching && state.next === undefined) {
        const clear = input.allUpSince(state.since, KEYS)
        const first = clear === undefined ? undefined : input.firstPressAfter(clear, KEYS)
        if (first !== undefined) state.next = first
        else if (clear !== undefined) state.since = Math.max(state.since, clear)
        onWaiting(clear === undefined)
      } else {
        state.next ??= time
        onWaiting(false)
      }
      // Far behind (the tab was hidden, a long frame): no more than a few ticks to catch up.
      if (state.next !== undefined && time - state.next > MAX_TICKS * interval) state.next = time - MAX_TICKS * interval
      while (state.next !== undefined && state.next <= time) {
        const was = now.phase
        now.step(input.heldKeysAt(state.next))
        state.next += interval
        if (was === "running" && now.phase === "after") onArrive(now)
        if (now.phase === "ready" && was !== "ready") {
          // A new try: it waits for a press after this.
          state.since = state.next
          state.next = undefined
        }
      }
      // The audio is set ahead, each beep on its tick's own moment rather than on the frame that plays it.
      if (state.runs !== now.runs) {
        state.runs = now.runs
        state.heard = 0
        beep.hush()
      }
      if (now.phase !== "running" || !options.metronome || state.next === undefined) state.heard = Math.max(state.heard, now.tick)
      else {
        const next = state.next
        for (const [tick, cue] of cues) {
          const at = next + (tick - now.tick) * interval
          if (tick > state.heard && tick >= now.tick && at <= time + 150) beep(cue, at)
        }
        state.heard = Math.max(state.heard, Math.floor(now.tick + (time + 150 - next) / interval))
      }
    }
    if (ballRoot.current) sim.ball(1, ballRoot.current.position, ballRoot.current.quaternion)
    pads.forEach((_, index) => {
      const group = padGroups.current[index]
      if (group) showPad(group, sim.padUp(index))
    })
    state.shown += delta
    if (state.shown > 0.05 && !now.watching && now.phase === "running") {
      state.shown = 0
      onLive(holdsFromTicks(now.keys))
    }
  })

  const track: Track = (at, rotation, ball) => {
    sim.car(0, 1, at, rotation)
    sim.ball(1, ball, turn)
    return { settings: CAMERA, ballCam: clock.current.ballCam }
  }

  return (
    <>
      <Ramps />
      {pads.map((pad, index) => (
        <PadMarker key={index} ref={(group) => void (padGroups.current[index] = group)} at={[pad.pos.x, pad.pos.z]} big={pad.big} />
      ))}
      <SimCar sim={sim} index={0} body="octane" team={0} steer={() => 0} alpha={() => 1} />
      {ghost && <Ghost poses={ghost} attempt={attempt} />}
      {real && <Ghost poses={real} attempt={attempt} team={1} />}
      <group ref={ballRoot}>
        <group scale={ballScale}>
          <primitive object={ballScene} />
        </group>
      </group>
      <Follow track={track} />
    </>
  )
}

/** The recipe's car, see-through, where it was at this tick of the run. */
function Ghost({ poses, attempt, team = 0 }: { poses: Pose[]; attempt: React.RefObject<Attempt | undefined>; team?: 0 | 1 }) {
  const { model } = useCarModel("octane", team)
  const root = useRef<Group>(null)
  useMemo(
    () =>
      model.traverse((part) => {
        const mesh = part as Mesh
        if (!mesh.isMesh) return
        // The model's materials are its own copies (`useCarModel`), so they can change here.
        const material = mesh.material as MeshStandardMaterial
        material.transparent = true
        material.opacity = 0.28
        material.depthWrite = false
        mesh.castShadow = false
      }),
    [model],
  )
  useFrame(() => {
    const group = root.current
    const now = attempt.current
    if (!group || !now) return
    const pose = now.phase === "ready" ? undefined : poses[Math.min(now.tick, poses.length - 1)]
    group.visible = Boolean(pose)
    if (pose) {
      group.position.copy(pose.pos)
      group.quaternion.copy(pose.quat)
    }
  })
  return (
    <group ref={root}>
      <primitive object={model} />
    </group>
  )
}

/** A sound: its pitch and loudness. */
interface Cue {
  pitch: number
  loud: number
}

/** Each key's tone: the jump highest, forward and back (the cancel) in the middle, the air roll and the sides lower. */
const TONES: Record<Key, number> = { jump: 1568, forward: 1175, back: 1175, rollLeft: 784, rollRight: 784, left: 587, right: 587, boost: 1175, powerslide: 587 }

/**
 * What the audio plays on each tick: a beep on every moment, in the tone of the key it presses (or, softer,
 * lets go of), and two quiet ticks 200 and 100 ms ahead of every jump, to count it in.
 */
function cuesOf(moments: Moment[]): Map<number, Cue> {
  const cues = new Map<number, Cue>()
  for (const moment of moments) {
    if (moment.tick <= 0) continue
    const pressed = moment.changes.find((change) => change.down) ?? moment.changes[0]
    cues.set(moment.tick, { pitch: TONES[pressed.key], loud: pressed.down ? 0.25 : 0.1 })
  }
  for (const moment of moments) {
    if (!moment.changes.some((change) => change.key === "jump" && change.down)) continue
    for (const ahead of [24, 12]) if (moment.tick - ahead > 0 && !cues.has(moment.tick - ahead)) cues.set(moment.tick - ahead, { pitch: 440, loud: 0.08 })
  }
  return cues
}

/** Short beeps, each at a moment of `performance.now()`'s clock; `hush` drops the ones still to come. */
function useBeep() {
  const context = useRef<AudioContext>(undefined)
  const coming = useRef(new Set<OscillatorNode>())
  return useMemo(() => {
    const beep = ({ pitch, loud }: Cue, at = performance.now()) => {
      try {
        context.current ??= new AudioContext()
        const audio = context.current
        const start = audio.currentTime + Math.max(0, (at - performance.now()) / 1000)
        const oscillator = audio.createOscillator()
        const gain = audio.createGain()
        oscillator.frequency.value = pitch
        gain.gain.setValueAtTime(loud, start)
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.06)
        oscillator.connect(gain).connect(audio.destination)
        oscillator.start(start)
        oscillator.stop(start + 0.07)
        coming.current.add(oscillator)
        oscillator.onended = () => coming.current.delete(oscillator)
      } catch {
        // No sound.
      }
    }
    beep.hush = () => {
      for (const oscillator of coming.current) {
        try {
          oscillator.stop()
        } catch {
          // Already over.
        }
      }
      coming.current.clear()
    }
    return beep
  }, [])
}
