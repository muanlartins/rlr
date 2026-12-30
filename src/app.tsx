import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { BoardPage, savedBoard } from "./board/board"
import { decode, fromReplay, kickoff, type Board } from "./board/model"
import { DEFAULT_LEVELS, type SoundLevels } from "./audio/sound"
import { Playback, usePlayback } from "./playback"
import { loadReplay } from "./replay/load"
import { BALL_CAM, type Car, type Replay } from "./replay/model"
import { gaps, momentAt } from "./replay/sample"
import type { View } from "./scene/cameras"
import { TEAMS } from "./scene/field"
import { Scene } from "./scene/scene"
import { Announcer } from "./ui/announcer"
import { ArrowIcon, BoardIcon, DirectorIcon, KeysIcon, ReplayIcon, CircleIcon, ClearIcon, FullScreenIcon, GamesIcon, OrbitIcon, OverheadIcon, PenIcon, StudioIcon, TacticIcon, SoundIcon, MuteIcon } from "./ui/icons"
import { Segment, ToolButton } from "./ui/toolbar"
import { SoundMixer } from "./ui/sound-levels"
import { BoostGauge } from "./ui/boost"
import { Scoreboard } from "./ui/scoreboard"
import { LibraryButtons, LibraryList, MatchPicker, PlayList, playName, playsOf, type Library } from "./studio/library"
import { recordingFor, type Live, type LiveMatch } from "./studio/lives"
import type { Play } from "./studio/plays"
import { StudioBar, StudioVideo, useLineUp, useSync, type Screen } from "./studio/studio"
import { toReplay } from "./studio/sync"
import { INKS, Sketch, type Stroke, type Tool } from "./ui/sketch"
import { clock, Timeline } from "./ui/timeline"
import { GamesPanel } from "./ui/games"
import { PONTE, renamed, renameInPlace } from "./ponte"
import { relayState, replayUrl, START, TELAO, telaoScale, type RelayReplay } from "./telao"

type State = { status: "empty" } | { status: "loading"; name: string } | { status: "error"; message: string } | { status: "ready"; replay: Replay }

/** Files that belong to Técnicas: a jogo-….rlr, or a replay with its keys. */
const forTechniques = (files: File[]) => files.some((file) => /\.(rlr|tsv|txt)$/i.test(file.name))

/** The sound mixer's volumes, remembered across visits. */
function loadSoundLevels(): SoundLevels {
  try {
    const stored = JSON.parse(localStorage.getItem("rlr:sound-levels") ?? "null") as Partial<Record<keyof SoundLevels, unknown>> | null
    const level = (value: unknown, fallback: number) => (typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback)
    return { master: level(stored?.master, DEFAULT_LEVELS.master), goal: level(stored?.goal, DEFAULT_LEVELS.goal) }
  } catch {
    return { ...DEFAULT_LEVELS }
  }
}

/** The home, the replays and the board; `onTechniques` opens Técnicas with files dropped or picked here, `onRotation` Girar no ar, `onShots` Chute forte. */
export function App({ onTechniques, onRotation, onShots }: { onTechniques: (files: File[]) => void; onRotation: () => void; onShots: () => void }) {
  const [state, setState] = useState<State>({ status: "empty" })
  // A link to a board (#board=…) opens it.
  const [board, setBoard] = useState<Board | undefined>(() => decode(location.hash.match(/^#board=(.+)$/)?.[1] ?? ""))
  /** Where the replay was when the board was opened from it, to go back to. */
  const [resume, setResume] = useState<number>()
  /** The stream's recording, for the studio; it stays while replays change. */
  const [vod, setVod] = useState<File>()
  /** Luan's lives folder, once opened, and the match from it that's playing. */
  const [library, setLibrary] = useState<Library>()
  const [current, setCurrent] = useState<{ live: Live; match: LiveMatch }>()
  /** Recording shorts: the day's plays, best first, and the one on screen. */
  const [short, setShort] = useState<{ live: Live; plays: Play[]; play: Play }>()
  const [finding, setFinding] = useState<string>()
  /** A file is being dragged over the home. */
  const [dragging, setDragging] = useState(false)
  /** The telão: the event's game on screen (for its teams' names), and where the first replay starts (`&t=`). */
  const [game, setGame] = useState<RelayReplay>()
  const [telaoStart, setTelaoStart] = useState(START)

  const open = useCallback(async (bytes: Promise<ArrayBuffer>, name: string) => {
    setState({ status: "loading", name })
    try {
      setState({ status: "ready", replay: renamed(await loadReplay(await bytes, name)) })
    } catch (error) {
      setState({ status: "error", message: String(error) })
    }
  }, [])

  /** A match from the lives folder: its replay, the day's recording that holds it, and the studio open. */
  const openMatch = useCallback(
    (live: Live, match: LiveMatch) => {
      setCurrent({ live, match })
      try {
        localStorage.setItem("rlr:studio", "open")
      } catch {
        // The studio button still opens it.
      }
      const recording = recordingFor(live, match)
      if (recording) {
        void recording.file().then(
          // The same recording keeps playing where it is, without loading again.
          (file) => setVod((shown) => (shown && shown.name === file.name && shown.size === file.size && shown.lastModified === file.lastModified ? shown : file)),
          () => undefined,
        )
      }
      void open(match.replay.file().then((file) => file.arrayBuffer()), match.replay.name)
    },
    [open],
  )

  /** A play for a short: its match opens (unless it's the one already open), lined up on the play. */
  const openPlay = (live: Live, plays: Play[], play: Play) => {
    setShort({ live, plays, play })
    const match = live.matches.find((each) => each.number === play.number)
    const open = state.status === "ready" && current?.live.date === live.date && current.match.number === play.number
    if (match && !open) openMatch(live, match)
  }
  const shorts = (live: Live) => {
    setFinding(`Procurando as jogadas de ${live.date}…`)
    playsOf(live).then(
      (plays) => {
        setFinding(plays.length ? undefined : `Nenhuma jogada sua na sessão publicada de ${live.date}.`)
        if (plays.length) openPlay(live, plays, plays[0])
      },
      (error) => setFinding(`Não deu para ler a sessão (${error})`),
    )
  }

  // The Sala de Análise hands over the replays it's given.
  useEffect(() => {
    if (PONTE) window.__rlrOpen = (bytes, name) => void open(Promise.resolve(bytes), name)
  }, [open])
  useEffect(() => {
    if (PONTE) window.__rlrError = state.status === "error" ? state.message : ""
  }, [state])

  // ?replay=<url> opens a replay straight away.
  useEffect(() => {
    const url = new URLSearchParams(location.search).get("replay")
    if (url) void open(fetch(url).then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(`${response.status} em ${url}`)))), url.split("/").pop()!)
  }, [open])

  // On the telão, the game the address opened is looked up in the event's list, for its teams' names.
  useEffect(() => {
    if (!TELAO) return
    const id = (new URLSearchParams(location.search).get("replay") ?? "").match(/([\w-]+)\.replay$/)?.[1]
    if (id) relayState().then((state) => setGame(state.replays.find((each) => each.id === id)), () => undefined)
  }, [])

  /** The telão's pick from its list of games: opened in place, and the address says so (a reload stays on it). */
  const openGame = useCallback(
    (picked: RelayReplay) => {
      setGame(picked)
      setTelaoStart(undefined)
      const query = new URLSearchParams(location.search)
      query.set("replay", replayUrl(picked.id))
      query.delete("t")
      history.replaceState(null, "", `${location.pathname}?${query}`)
      const url = replayUrl(picked.id)
      void open(fetch(url).then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(`${response.status} em ${url}`)))), `${picked.id}.replay`)
    },
    [open],
  )

  useEffect(() => {
    const onDrop = (event: DragEvent) => {
      event.preventDefault()
      setDragging(false)
      const files = [...(event.dataTransfer?.files ?? [])]
      const file = files[0]
      if (forTechniques(files)) onTechniques(files)
      else if (file && isVideo(file)) setVod(file)
      else if (file) {
        setCurrent(undefined)
        void open(file.arrayBuffer(), file.name)
      }
    }
    const onDragOver = (event: DragEvent) => {
      event.preventDefault()
      if (event.dataTransfer?.types.includes("Files")) setDragging(true)
    }
    // Leaving the window, not just one element for another.
    const onDragLeave = (event: DragEvent) => event.relatedTarget === null && setDragging(false)
    window.addEventListener("drop", onDrop)
    window.addEventListener("dragover", onDragOver)
    window.addEventListener("dragleave", onDragLeave)
    return () => {
      window.removeEventListener("drop", onDrop)
      window.removeEventListener("dragover", onDragOver)
      window.removeEventListener("dragleave", onDragLeave)
    }
  }, [open, onTechniques])

  if (board) {
    const close = () => {
      history.replaceState(null, "", `${location.pathname}${location.search}`)
      setBoard(undefined)
    }
    return <BoardPage initial={board} back={state.status === "ready" ? "Replay" : "Início"} onClose={close} />
  }
  if (state.status === "ready") {
    const openBoard = (time: number) => {
      setResume(time)
      setBoard(fromReplay(state.replay, time))
    }
    const picker = current && <MatchPicker live={current.live} match={current.match} onOpen={openMatch} onList={() => setState({ status: "empty" })} />
    const shortProps = short && {
      play: short.play,
      list: (
        <PlayList
          live={short.live}
          plays={short.plays}
          play={short.play}
          onPlay={(play) => openPlay(short.live, short.plays, play)}
          onLeave={() => (setShort(undefined), setState({ status: "empty" }))}
        />
      ),
    }
    const telao = TELAO ? { game, onGame: openGame } : undefined
    return (
      <Player
        key={state.replay.name}
        replay={state.replay}
        at={resume ?? (TELAO ? telaoStart : undefined)}
        onBoard={openBoard}
        vod={vod}
        onVod={setVod}
        picker={short ? undefined : picker}
        short={shortProps}
        telao={telao}
      />
    )
  }
  if (TELAO) return <TelaoWaiting state={state} onGame={openGame} />
  const pickReplay = (files: File[]) => {
    if (forTechniques(files)) return onTechniques(files)
    if (!files[0]) return
    setCurrent(undefined)
    void open(files[0].arrayBuffer(), files[0].name)
  }
  const loading = state.status === "loading"
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center bg-[#050a1a] px-6 py-16 text-[#f4f5f7]">
      <header className="text-center">
        <h1 className="text-4xl font-medium tracking-tight">
          R<span className="text-[#85a7ff]">L</span>R
        </h1>
        <p className="mt-2 text-white/55">Rocket League: o que o jogo não te mostra.</p>
      </header>

      {library ? (
        <div className="mt-10 w-full">
          <LibraryList
            library={library}
            current={current && { date: current.live.date, number: current.match.number }}
            onOpen={(live, match) => (setShort(undefined), openMatch(live, match))}
            onShorts={shorts}
            onClose={() => setLibrary(undefined)}
          />
          {finding && <p className="mt-3 text-center text-[13px] text-white/60">{finding}</p>}
        </div>
      ) : (
        <>
          <div className="mt-10 grid w-full max-w-4xl gap-4 md:grid-cols-3">
            <Door
              icon={<ReplayIcon />}
              title="Replays"
              text="A partida em 3D, de qualquer câmera: pause, desenhe por cima e jogue o lance de novo."
              note={loading ? `Lendo ${(state as { name: string }).name}…` : state.status === "error" ? state.message : undefined}
            >
              <label className={`inline-flex cursor-pointer items-center rounded-full bg-[#f4f5f7] px-4 py-1.5 text-[13px] font-medium text-[#002fa7] ${loading ? "pointer-events-none opacity-50" : ""}`}>
                Escolher um replay
                <input type="file" accept=".replay,.rlr" className="hidden" onChange={(event) => pickReplay([...(event.target.files ?? [])])} />
              </label>
              <LibraryButtons onLibrary={setLibrary} quiet />
            </Door>
            <Door icon={<BoardIcon />} title="Prancheta" text="Monte a jogada: carros, bola e setas no campo, com um link pra mandar pra alguém.">
              <button onClick={() => setBoard(savedBoard() ?? kickoff(2))} className={DOOR_BUTTON}>
                Abrir a prancheta
              </button>
            </Door>
            <Door icon={<KeysIcon />} title="Técnicas" text="No teclado, tecla por tecla: o speedflip (e os seus de verdade, do replay) como virar o voo até a bola, com e sem air roll, e onde bater pro chute mais forte.">
              <button onClick={() => onTechniques([])} className={DOOR_BUTTON}>
                Speedflip
              </button>
              <button onClick={onRotation} className={DOOR_BUTTON}>
                Girar no ar
              </button>
              <button onClick={onShots} className={DOOR_BUTTON}>
                Chute forte
              </button>
            </Door>
          </div>
          <p className="mt-6 text-[13px] text-white/40">Ou solte um .replay ou um jogo-….rlr em qualquer lugar da página.</p>
        </>
      )}

      {dragging && (
        <div className="pointer-events-none fixed inset-3 grid place-items-center rounded-3xl border-2 border-dashed border-[#85a7ff]/70 bg-[#002fa7]/25 backdrop-blur-sm">
          <p className="text-lg font-medium">Solte pra abrir</p>
        </div>
      )}
      <footer className="absolute inset-x-0 bottom-6 text-center text-[12px] text-white/40">
        Criado por{" "}
        <a href={HOME} className="text-white/70 underline decoration-white/25 underline-offset-4 hover:text-[#85a7ff]">
          muanlartins
        </a>
      </footer>
    </main>
  )
}

const DOOR_BUTTON = "inline-flex items-center rounded-full border border-white/25 px-4 py-1.5 text-[13px] font-medium text-[#f4f5f7] hover:bg-white/10"

/** One of the home's ways in: what it's for, in a line, and how to open it. */
function Door({ icon, title, text, note, children }: { icon: ReactNode; title: string; text: string; note?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col rounded-2xl border border-white/10 bg-[#0b1430]/70 p-5 text-left">
      <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#002fa7]/60 text-[#85a7ff] [&_svg]:h-[18px] [&_svg]:w-[18px]">{icon}</span>
      <h2 className="mt-4 text-lg font-medium">{title}</h2>
      <p className="mt-1 flex-1 text-[13px] leading-relaxed text-white/60">{text}</p>
      {note && <p className="mt-2 text-[12px] text-[#ff9b9e]">{note}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">{children}</div>
    </section>
  )
}

const isVideo = (file: File) => file.type.startsWith("video/") || /\.(mp4|mkv|mov|webm)$/i.test(file.name)

/** The author's site, in the language of the domain RLR is served from (English elsewhere). */
const HOME = location.hostname.endsWith(".com.br") ? "https://muanlartins.com.br" : "https://muanlartins.com"

const CAMS = { theirs: "Como jogou", on: "Ball cam", off: "Câmera normal" } as const

/**
 * Plays a replay; `at` starts it somewhere other than the beginning, and `onBoard` sets the moment out on the board.
 * With the stream's recording (`vod`) it's the studio: both in step, swapping which one fills the screen.
 */
/**
 * A short's picture, in the screen's own pixels: the top of a 1080×1920 short, over Luan's camera. OBS's "Shorts"
 * profile captures the screen from its top left corner, with the browser full screen, so the page puts it there.
 */
const STAGE = [1080, 1056]

function Player({
  replay,
  at,
  onBoard,
  vod,
  onVod,
  picker,
  short,
  telao,
}: {
  replay: Replay
  at?: number
  onBoard: (time: number) => void
  vod?: File
  onVod: (file: File) => void
  picker?: ReactNode
  /** Recording shorts: the play to line up and loop, and the day's list of them. */
  short?: { play: Play; list: ReactNode }
  /** On the live's video wall: the event's game on screen and how to open another from its list. */
  telao?: { game?: RelayReplay; onGame: (game: RelayReplay) => void }
}) {
  const playback = useMemo(() => {
    const playback = new Playback(replay.times[0], replay.times[replay.times.length - 1], gaps(replay.times))
    if (at !== undefined) playback.seek(at)
    return playback
  }, [replay, at])
  const tags = useRef<(HTMLElement | null)[]>([])
  const [view, setView] = useState<View>({ kind: "director" })
  const [ballCam, setBallCam] = useState<keyof typeof CAMS>("theirs")
  const [tool, setTool] = useState<Tool>()
  const [ink, setInk] = useState(INKS[1])
  const [strokes, setStrokes] = useState<Stroke[]>([])
  const [screen, setScreen] = useState<Screen>(short ? "vod" : "3d")
  const [range, setRange] = useState<[number, number]>()
  const [loop, setLoop] = useState(false)
  const [volume, setVolume] = useState(0.25)
  // Game sounds (S), remembered across visits; on by default, browsers start them on the first gesture.
  const [sound, setSound] = useState(() => {
    try {
      return localStorage.getItem("rlr:sound") !== "off"
    } catch {
      return true
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem("rlr:sound", sound ? "on" : "off")
    } catch {
      // Remembered for this visit only.
    }
  }, [sound])
  const [soundLevels, setSoundLevels] = useState<SoundLevels>(loadSoundLevels)
  useEffect(() => {
    try {
      localStorage.setItem("rlr:sound-levels", JSON.stringify(soundLevels))
    } catch {
      // Remembered for this visit only.
    }
  }, [soundLevels])
  // The cars' real hitboxes (H), remembered across visits.
  const [hitbox, setHitbox] = useState(() => {
    try {
      return localStorage.getItem("rlr:hitbox") === "on"
    } catch {
      return false
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem("rlr:hitbox", hitbox ? "on" : "off")
    } catch {
      // Remembered for this visit only.
    }
  }, [hitbox])
  const [studio, setStudio] = useState(() => {
    try {
      return localStorage.getItem("rlr:studio") === "open"
    } catch {
      return false
    }
  })
  const openStudio = (open: boolean) => {
    setStudio(open)
    try {
      localStorage.setItem("rlr:studio", open ? "open" : "closed")
    } catch {
      // Remembered for this visit only.
    }
  }
  const studioOn = !telao && (studio || Boolean(short))
  /** The telão's list of games, open. */
  const [games, setGames] = useState(false)
  const zoom = telao ? telaoScale() : 1
  // Zoomed boxes are sized in px: Chrome no longer scales a percentage width back up by the zoom (they came out 1/zoom wide).
  const width = useWindowWidth()
  /** How much of the picture's bottom the controls cover (px), so the following cameras frame the play above them. */
  const [covered, setCovered] = useState(0)
  const controlsBox = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = controlsBox.current
    if (!box) return
    const observer = new ResizeObserver(() => setCovered(box.getBoundingClientRect().height))
    observer.observe(box)
    return () => observer.disconnect()
  }, [])
  const lookup = useSync(replay, studioOn && Boolean(vod))
  const { sync, nudge, setNudge } = useLineUp(replay, lookup, vod)
  const shown: Screen = studioOn && vod ? screen : "3d"

  // A short's play, once the studio knows the match: its stretch, looping, paused at its start.
  const play = short?.play
  const lined = useRef<Play>(undefined)
  useEffect(() => {
    if (!play || lookup?.status !== "found" || !sync.session || sync.index === undefined || !sync.recording) return
    const match = sync.session.matches[sync.index]
    if (match.id !== play.match || lined.current === play) return
    lined.current = play
    const base = (Date.parse(match.start) - Date.parse(sync.recording)) / 1000
    const from = toReplay(sync, base + play.from).time
    const to = toReplay(sync, base + play.to).time
    setRange([from, Math.max(to, from + 1)])
    setLoop(true)
    playback.set({ playing: false })
    playback.seek(from)
  }, [play, lookup, sync, playback])

  const fullScreen = useFullScreen()
  const controlsWanted = useControlsWanted(2500)
  const [overControls, setOverControls] = useState(false)
  useEffect(() => {
    if (!short) return
    const before = document.title
    document.title = "RLR · Shorts"
    return () => void (document.title = before)
  }, [short])
  const dpr = window.devicePixelRatio || 1
  const swap = () => setScreen((current) => (current === "3d" ? "vod" : "3d"))
  const ticks = useMemo(() => sync.events.filter((event) => event.by === "me").map((event) => ({ time: event.time, label: event.name ?? event.type })), [sync])

  // Drawings belong to the paused moment: playing on wipes them.
  useEffect(
    () =>
      playback.subscribe(() => {
        if (playback.playing) setStrokes((current) => (current.length ? [] : current))
      }),
    [playback],
  )

  const [, setRenames] = useState(0)
  useEffect(() => {
    if (!PONTE) return
    const rename = (names: string[]) => {
      renameInPlace(replay, names)
      setRenames((times) => times + 1)
    }
    const ponte = { replay, playback, setView, setTool, setInk, clear: () => setStrokes([]), rename }
    window.__rlr = ponte
    return () => {
      if (window.__rlr === ponte) window.__rlr = undefined
    }
  }, [replay, playback])

  const follow = useCallback((car: number) => setView({ kind: "player", car, ballCam }), [ballCam])

  // Once the studio knows the match, it sees it from Luan's car, as the recording does.
  const matched = lookup?.status === "found"
  useEffect(() => {
    const own = replay.cars.findIndex((car) => /muanlartins/i.test(car.name))
    if (matched && own >= 0) setView((current) => (current.kind === "free" || current.kind === "director" ? { kind: "player", car: own, ballCam: "theirs" } : current))
  }, [matched, replay])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement && event.target.type !== "range") return
      const step = (frames: number) => {
        const { frame } = momentAt(replay.times, playback.time)
        playback.set({ playing: false })
        playback.seek(replay.times[Math.max(0, Math.min(replay.times.length - 1, frame + frames))])
      }
      const keys: Record<string, () => void> = {
        " ": () => playback.set({ playing: !playback.playing }),
        ArrowLeft: () => (event.shiftKey ? playback.seek(playback.time - 5) : step(-1)),
        ArrowRight: () => (event.shiftKey ? playback.seek(playback.time + 5) : step(1)),
        "0": () => setView({ kind: "free" }),
        "7": () => setView({ kind: "director" }),
        "9": () => setView({ kind: "overhead" }),
        "8": () => setView({ kind: "tactic" }),
        p: () => setTool((current) => (current === "pen" ? undefined : "pen")),
        a: () => setTool((current) => (current === "arrow" ? undefined : "arrow")),
        c: () => setTool((current) => (current === "circle" ? undefined : "circle")),
        x: () => setStrokes([]),
        h: () => setHitbox((on) => !on),
        s: () => setSound((on) => !on),
        Escape: () => setTool(undefined),
      }
      replay.cars.forEach((_, index) => (keys[String(index + 1)] = () => follow(index)))
      const action = keys[event.key]
      if (!action) return
      event.preventDefault()
      action()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [replay, playback, follow, view])

  useEffect(() => setView((current) => (current.kind === "player" ? { ...current, ballCam } : current)), [ballCam])

  const gauge = (
    <>
      {shown === "3d" && view.kind === "player" && (
        <div className="pointer-events-none! flex justify-end pr-2">
          <Gauge car={replay.cars[view.car]} replay={replay} playback={playback} />
        </div>
      )}
    </>
  )
  const picture = (
    <>
      <Scene replay={replay} playback={playback} view={view} tags={tags} covered={covered} hitbox={hitbox} sound={sound} soundLevels={soundLevels} />
      {replay.cars.map((car, index) => (
        <span
          key={car.id}
          ref={(tag) => void (tags.current[index] = tag)}
          className={`pointer-events-none invisible absolute left-0 top-0 whitespace-nowrap rounded-full px-2 py-0.5 font-medium text-white shadow ${telao || PONTE ? "text-[18px]" : "text-[11px]"}`}
          style={{ background: `${TEAMS[car.team].color}cc` }}
        >
          {car.name}
        </span>
      ))}
      {studioOn && vod && <StudioVideo key={`${vod.name}:${vod.lastModified}:${vod.size}`} vod={vod} sync={sync} nudge={nudge} playback={playback} screen={shown} onSwap={swap} volume={volume} short={Boolean(short)} />}
      {shown === "3d" && <Announcer replay={replay} playback={playback} />}
      <Sketch tool={tool} color={ink} strokes={strokes} onChange={setStrokes} />

      {shown === "3d" && !PONTE && (
        <div className="pointer-events-none absolute left-0 top-0 p-4" style={{ zoom, width: width / zoom }}>
          <Scoreboard
            replay={replay}
            playback={playback}
            followed={view.kind === "player" ? view.car : undefined}
            onFollow={follow}
            teams={telao?.game?.azul && telao.game.laranja ? [telao.game.azul, telao.game.laranja] : undefined}
          />
        </div>
      )}
      {telao && games && (
        // Zoom scales a percentage height twice, so the room left between the scoreboard and the controls is in px.
        <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-center" style={{ paddingTop: 104 * zoom }}>
          <div className="flex flex-col" style={{ zoom, maxHeight: innerHeight / zoom - 104 - 150 }}>
            <GamesPanel current={telao.game?.id} onOpen={(game) => (setGames(false), telao.onGame(game))} onClose={() => setGames(false)} />
          </div>
        </div>
      )}

    </>
  )
  const bar = (
    <>
      {studioOn && (
        <StudioBar
          replay={replay}
          playback={playback}
          vod={vod}
          onVod={onVod}
          lookup={lookup}
          sync={sync}
          nudge={nudge}
          onNudge={setNudge}
          screen={shown}
          onSwap={swap}
          range={range}
          onRange={setRange}
          loop={loop}
          onLoop={setLoop}
          onClose={() => openStudio(false)}
          volume={volume}
          onVolume={setVolume}
          short={short && { chapter: playName(short.play) }}
        />
      )}
    </>
  )
  const tools = { pen: { icon: <PenIcon />, name: "Caneta", key: "P" }, arrow: { icon: <ArrowIcon />, name: "Seta", key: "A" }, circle: { icon: <CircleIcon />, name: "Círculo", key: "C" } } as const
  // Under the timeline: how to look (the players themselves are up top), what to draw, and what to do with the moment.
  const controls = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[12px]">
      {picker}
      <Segment>
        <ToolButton active={view.kind === "director"} onClick={() => setView({ kind: "director" })} hint="Diretor: como o espectador do jogo, atrás de quem vai jogar a bola, cortando entre os jogadores (7)">
          <DirectorIcon />
          Diretor
        </ToolButton>
        <ToolButton active={view.kind === "free"} onClick={() => setView({ kind: "free" })} hint="Câmera livre: arraste para girar, role para dar zoom (0)">
          <OrbitIcon />
          Livre
        </ToolButton>
        <ToolButton active={view.kind === "overhead"} onClick={() => setView({ kind: "overhead" })} hint="De cima (9)">
          <OverheadIcon />
          De cima
        </ToolButton>
        <ToolButton active={view.kind === "tactic"} onClick={() => setView({ kind: "tactic" })} hint="Tática: o campo inteiro de cima, com o rastro de cada carro e da bola (8)">
          <TacticIcon />
          Tática
        </ToolButton>
      </Segment>
      <Segment>
        <ToolButton active={hitbox} onClick={() => setHitbox(!hitbox)} hint="Hitbox: a caixa de verdade de cada carro, a que toca a bola; acende no toque (H)">
          Hitbox
        </ToolButton>
      </Segment>
      <Segment>
        <ToolButton active={sound} onClick={() => setSound(!sound)} hint="Som do jogo: boost, batidas, gols, demolições e torcida (S)">
          {sound ? <SoundIcon /> : <MuteIcon />}
          Som
        </ToolButton>
        <SoundMixer levels={soundLevels} onChange={setSoundLevels} />
      </Segment>
      {view.kind === "player" && (
        <Segment>
          {(Object.keys(CAMS) as (keyof typeof CAMS)[]).map((mode) => (
            <ToolButton key={mode} active={ballCam === mode} onClick={() => setBallCam(mode)} hint={CAMS[mode]}>
              {CAMS[mode]}
              {mode === "theirs" && <TheirCam car={replay.cars[view.car]} replay={replay} playback={playback} />}
            </ToolButton>
          ))}
        </Segment>
      )}
      <span className="h-5 w-px bg-white/10" />
      <Segment>
        {(Object.keys(tools) as (keyof typeof tools)[]).map((name) => (
          <ToolButton key={name} active={tool === name} onClick={() => setTool(tool === name ? undefined : name)} hint={`${tools[name].name} (${tools[name].key})`}>
            {tools[name].icon}
          </ToolButton>
        ))}
        <span className="flex items-center gap-1.5 px-2">
          {INKS.map((color) => (
            <button
              key={color}
              onClick={() => setInk(color)}
              className="h-3.5 w-3.5 rounded-full ring-offset-2 ring-offset-[#0b1430] transition-shadow"
              style={{ background: color, boxShadow: color === ink ? `0 0 0 2px #0b1430, 0 0 0 3.5px ${color}` : undefined }}
              aria-label={`Cor ${color}`}
            />
          ))}
        </span>
        <ToolButton onClick={() => setStrokes([])} hint="Apagar o desenho (X)">
          <ClearIcon />
        </ToolButton>
      </Segment>
      {telao ? (
        <div className="ml-auto flex items-center gap-1">
          <ToolButton active={games} onClick={() => setGames(!games)} hint="Os jogos do RLCS que já chegaram">
            <GamesIcon />
            Jogos
          </ToolButton>
        </div>
      ) : (
      <div className="ml-auto flex items-center gap-1">
        <ToolButton
          onClick={() => {
            playback.set({ playing: false })
            onBoard(playback.time)
          }}
          hint="Abrir este momento na prancheta tática"
        >
          <BoardIcon />
          Prancheta
        </ToolButton>
        {!studio && (
          <ToolButton onClick={() => openStudio(true)} hint="O estúdio: a gravação da live junto com o replay">
            <StudioIcon />
            Estúdio
          </ToolButton>
        )}
        {studioOn && !short && !fullScreen && (
          <ToolButton onClick={() => void document.documentElement.requestFullscreen()} hint="Tela cheia">
            <FullScreenIcon />
          </ToolButton>
        )}
      </div>
      )}
    </div>
  )

  if (PONTE) return <main className="relative h-screen w-screen overflow-hidden bg-[#050a1a] text-[#f4f5f7]">{picture}</main>

  if (short) {
    return (
      <main className="relative h-screen w-screen overflow-hidden bg-[#050a1a] text-[#f4f5f7]">
        <div className="absolute left-0 top-0 overflow-hidden" style={{ width: STAGE[0] / dpr, height: STAGE[1] / dpr }}>
          {picture}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 p-4">{gauge}</div>
        </div>
        <aside className="absolute bottom-0 right-0 top-0 flex flex-col gap-3 overflow-hidden p-5" style={{ left: STAGE[0] / dpr }}>
          {!fullScreen && (
            <button onClick={() => void document.documentElement.requestFullscreen()} className="rounded-lg bg-[#f4f5f7] px-3 py-2 text-[13px] font-medium text-[#002fa7]">
              Tela cheia: o OBS grava a imagem a partir do canto superior esquerdo da tela
            </button>
          )}
          {short.list}
          <div className="space-y-2 [&>*]:pointer-events-auto">
            {bar}
            <Timeline replay={replay} playback={playback} range={range} ticks={ticks}>
              {controls}
            </Timeline>
          </div>
        </aside>
      </main>
    )
  }

  // A commented video is the whole screen, recorded as it is (OBS leaves the cursor out): in full screen the controls
  // step aside unless the mouse is near them (the keys still work).
  const clean = studioOn && fullScreen && !controlsWanted && !overControls
  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#050a1a] text-[#f4f5f7]">
      {picture}
      <div
        onPointerEnter={() => setOverControls(true)}
        onPointerLeave={() => setOverControls(false)}
        className={`pointer-events-none absolute bottom-0 left-0 space-y-2 p-4 transition-opacity duration-300 [&>*]:pointer-events-auto ${clean ? "opacity-0" : ""}`}
        ref={controlsBox}
        style={{ zoom, width: width / zoom }}
      >
        {gauge}
        {bar}
        {telao && !games && <GoalChips replay={replay} playback={playback} />}
        <Timeline replay={replay} playback={playback} range={range} ticks={ticks}>
          {controls}
        </Timeline>
      </div>
    </main>
  )
}

/**
 * Whether the controls are wanted: the pointer moved near the bottom of the screen in the last `ms`. Moving it
 * elsewhere (turning the 3D camera, drawing) doesn't bring them back.
 */
function useControlsWanted(ms: number) {
  const [wanted, setWanted] = useState(true)
  useEffect(() => {
    let timer = setTimeout(() => setWanted(false), ms)
    const moved = (event: PointerEvent) => {
      if (event.clientY < window.innerHeight * 0.7) return
      setWanted(true)
      clearTimeout(timer)
      timer = setTimeout(() => setWanted(false), ms)
    }
    window.addEventListener("pointermove", moved)
    return () => {
      clearTimeout(timer)
      window.removeEventListener("pointermove", moved)
    }
  }, [ms])
  return wanted
}

/** The window's width, following resizes. */
function useWindowWidth() {
  const [width, setWidth] = useState(() => window.innerWidth)
  useEffect(() => {
    const resize = () => setWidth(window.innerWidth)
    window.addEventListener("resize", resize)
    return () => window.removeEventListener("resize", resize)
  }, [])
  return width
}

/** Whether the page is full screen. */
function useFullScreen() {
  const [full, setFull] = useState(() => Boolean(document.fullscreenElement))
  useEffect(() => {
    const change = () => setFull(Boolean(document.fullscreenElement))
    document.addEventListener("fullscreenchange", change)
    return () => document.removeEventListener("fullscreenchange", change)
  }, [])
  return full
}

/** Which camera the followed player had on at the playhead. */
function TheirCam({ car, replay, playback }: { car: Car; replay: Replay; playback: Playback }) {
  usePlayback(playback)
  const { frame } = momentAt(replay.times, playback.time)
  return <span className="ml-1.5 opacity-60">{car.flags[frame] & BALL_CAM ? "ball cam" : "câmera normal"}</span>
}

/** The followed player's boost, as the game shows it, with their speed. */
function Gauge({ car, replay, playback }: { car: Car; replay: Replay; playback: Playback }) {
  usePlayback(playback)
  const { frame } = momentAt(replay.times, playback.time)
  const speed = Math.hypot(car.vel[frame * 3], car.vel[frame * 3 + 1], car.vel[frame * 3 + 2]) * 3.6
  return <BoostGauge boost={car.boost[frame]} color={TEAMS[car.team].color} speed={car.present[frame] ? speed : undefined} />
}

/**
 * The telão's goals, one chip each (the score after it, who scored; the timeline's marks place them): a click goes
 * to 6 s before it and plays, the way into every analysis of a goal. The one coming up or just scored is lit.
 */
function GoalChips({ replay, playback }: { replay: Replay; playback: Playback }) {
  usePlayback(playback)
  if (!replay.goals.length) return null
  const shown = replay.goals.filter((goal) => goal.time - 6 <= playback.time && playback.time <= goal.reset).at(-1)
  return (
    <div className="pointer-events-none! flex flex-wrap gap-1.5">
      {replay.goals.map((goal) => (
        <button
          key={goal.time}
          onClick={() => {
            playback.seek(goal.time - 6)
            playback.set({ playing: true })
          }}
          className={`pointer-events-auto flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[12px] backdrop-blur transition-colors ${
            goal === shown ? "border-white bg-[#f4f5f7] text-[#002fa7]" : "border-white/15 bg-[#0b1430]/85 text-white hover:bg-[#0b1430]"
          }`}
          title={`Ver o gol de ${goal.scorer ?? TEAMS[goal.team].name} (${clock(replay, goal.time)})`}
        >
          <span className="h-2 w-2 rounded-full" style={{ background: TEAMS[goal.team].color }} />
          <span className="font-mono tabular-nums">{goal.score.join("–")}</span>
          <span className="max-w-28 truncate">{goal.scorer ?? TEAMS[goal.team].name}</span>
        </button>
      ))}
    </div>
  )
}

/** The telão before a game is open: loading it, what went wrong, or the list of games to pick from. */
function TelaoWaiting({ state, onGame }: { state: State; onGame: (game: RelayReplay) => void }) {
  const zoom = telaoScale()
  return (
    <main className="relative grid h-screen w-screen place-items-center overflow-hidden bg-[#050a1a] text-[#f4f5f7]">
      <div className="flex flex-col items-center gap-4 py-6" style={{ zoom, maxHeight: innerHeight / zoom }}>
        {state.status === "loading" && <p className="text-[15px] text-white/70">Abrindo o replay…</p>}
        {state.status === "error" && <p className="max-w-md text-center text-[13px] text-[#ff9b9e]">Não deu para abrir o replay ({state.message}).</p>}
        {state.status !== "loading" && <GamesPanel onOpen={onGame} />}
      </div>
    </main>
  )
}
