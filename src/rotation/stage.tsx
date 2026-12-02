/**
 * What Girar no ar's views share: the clock everything watched runs on, its
 * transport, a lane of keys along time, and the car (with its flame) placed
 * from the game's axes.
 */
import { useFrame, useThree } from "@react-three/fiber"
import { useEffect, useMemo, useRef, useState } from "react"
import { AdditiveBlending, type Group, type Mesh, type MeshStandardMaterial, Matrix4, type PerspectiveCamera, Quaternion, Vector3 } from "three"
import type { Bindings } from "../physics/bindings"
import { useCarModel } from "../scene/car"
import type { Key } from "../techniques/keys"
import type { Turn } from "./air"
import type { Way } from "./flight"
import { Cap, Choices, Option } from "../ui/choices"

export const seconds = (ticks: number) => `${(ticks / 120).toFixed(2).replace(".", ",")} s`
export const ms = (ticks: number) => Math.round((ticks * 1000) / 120)

/** Where watching is, in ticks, shared by every car on the page and the controls under it. */
export interface Clock {
  tick: number
  playing: boolean
  end: number
}

/** A pause at the end before playing again from the top, in ticks. */
export const HOLD = 90

const SPEEDS = [1, 0.5, 0.25]

/** Moves the clock while it plays, looping after a pause at the end. */
export function Ticker({ clock, speed }: { clock: React.RefObject<Clock>; speed: number }) {
  useFrame((_, delta) => {
    const c = clock.current
    if (!c.playing) return
    c.tick += Math.min(delta, 0.1) * 120 * speed
    if (c.tick >= c.end + HOLD) c.tick = 0
  })
  return null
}

/** Play, pause, a tick back or ahead, a slider along the whole flight, and the speed. */
export function Transport({
  clock,
  playing,
  setPlaying,
  speed,
  onSpeed,
}: {
  clock: React.RefObject<Clock>
  playing: boolean
  setPlaying: (playing: boolean) => void
  speed: number
  onSpeed: (speed: number) => void
}) {
  const slider = useRef<HTMLInputElement>(null)
  const time = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let frame = 0
    const loop = () => {
      frame = requestAnimationFrame(loop)
      const c = clock.current
      const tick = Math.min(Math.floor(c.tick), c.end)
      if (slider.current) {
        slider.current.max = String(c.end)
        slider.current.value = String(tick)
      }
      if (time.current) time.current.textContent = `${seconds(tick)} / ${seconds(c.end)}`
    }
    frame = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(frame)
  }, [clock])
  const by = (ticks: number) => {
    const c = clock.current
    c.tick = Math.max(0, Math.min(c.end, Math.floor(c.tick) + ticks))
    setPlaying(false)
  }
  const button = "flex h-8 w-8 items-center justify-center rounded-lg text-white/75 hover:bg-white/10 hover:text-white"
  return (
    <div className="mt-2.5 flex items-center gap-1 border-t border-white/10 pt-2.5">
      <button className={button} onClick={() => ((clock.current.tick = 0), setPlaying(false))} title="Voltar pro começo (Home)" aria-label="Voltar pro começo">
        <Icon d="M3 2h1.6v10H3zM12 2v10L5.5 7z" />
      </button>
      <button className={button} onClick={() => by(-1)} title="Um tick pra trás (←; com Shift, 0,1 s)" aria-label="Um tick pra trás">
        <Icon d="M10 2.5v9L4 7z" />
      </button>
      <button
        className={`${button} w-10 bg-white/10 text-white`}
        onClick={() => {
          const c = clock.current
          if (!playing && c.tick >= c.end) c.tick = 0
          setPlaying(!playing)
        }}
        title="Tocar ou pausar (espaço)"
        aria-label={playing ? "Pausar" : "Tocar"}
      >
        {playing ? <Icon d="M3.5 2h2.6v10H3.5zM7.9 2h2.6v10H7.9z" /> : <Icon d="M3.5 1.8v10.4L12 7z" />}
      </button>
      <button className={button} onClick={() => by(1)} title="Um tick pra frente (→; com Shift, 0,1 s)" aria-label="Um tick pra frente">
        <Icon d="M4 2.5v9L10 7z" />
      </button>
      <input
        ref={slider}
        type="range"
        min={0}
        step={1}
        className="mx-2 h-1 flex-1 accent-white"
        onInput={(event) => {
          clock.current.tick = Number((event.target as HTMLInputElement).value)
          setPlaying(false)
        }}
        aria-label="Momento do voo"
      />
      <span ref={time} className="w-[96px] text-right tabular-nums text-white/60" />
      <Choices label="">
        {SPEEDS.map((s) => (
          <Option key={s} active={speed === s} onClick={() => onSpeed(s)}>
            {s * 100}%
          </Option>
        ))}
      </Choices>
    </div>
  )
}

function Icon({ d }: { d: string }) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden>
      <path d={d} />
    </svg>
  )
}

export const KEY_ORDER: Key[] = ["boost", "forward", "back", "left", "right", "powerslide", "rollLeft", "rollRight"]

interface Hold {
  key: Key
  from: number
  to: number
}

function holdsOf(keys: Key[][]): Hold[] {
  const holds: Hold[] = []
  const open = new Map<Key, Hold>()
  keys.forEach((down, tick) => {
    const now = new Set(down)
    for (const [key, hold] of open) if (!now.has(key)) ((hold.to = tick), open.delete(key))
    for (const key of now) if (!open.has(key)) open.set(key, holds[holds.push({ key, from: tick, to: tick + 1 }) - 1])
  })
  for (const hold of open.values()) hold.to = keys.length
  return holds
}

/**
 * One way's keys along time, on the same scale as the others: a row per key it
 * uses, the moment it touches the ball, and the playhead.
 */
export function Lane({
  name,
  colour,
  run,
  live,
  span,
  bindings,
  clock,
  note,
}: {
  name: string
  colour: string
  run?: { keys: Key[][]; touch?: number }
  live?: React.RefObject<{ phase: string; keys: Key[][] }>
  span: number
  bindings: Bindings
  clock?: React.RefObject<Clock>
  note?: string
}) {
  const head = useRef<HTMLDivElement>(null)
  const [flying, setFlying] = useState<Key[][]>()
  useEffect(() => {
    let frame = 0
    let last = 0
    const loop = (time: number) => {
      frame = requestAnimationFrame(loop)
      if (head.current && clock) {
        const tick = Math.min(clock.current.tick, clock.current.end)
        head.current.style.left = `${Math.min(100, (tick / span) * 100)}%`
      }
      if (live && time - last > 60) {
        last = time
        setFlying(live.current.phase === "ready" ? undefined : [...live.current.keys])
      }
    }
    frame = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(frame)
  }, [clock, live, span])

  const keys = live ? (flying ?? []) : (run?.keys ?? [])
  const holds = holdsOf(keys)
  const rows = KEY_ORDER.filter((key) => holds.some((hold) => hold.key === key))
  const at = (tick: number) => `${Math.min(100, (tick / span) * 100)}%`
  const touch = live ? undefined : run?.touch

  return (
    <div className="grid grid-cols-[150px_1fr] items-center gap-3">
      <div>
        <p className="flex items-center gap-1.5 text-white/85">
          <span className="h-2 w-2 rounded-full" style={{ background: colour }} />
          {name}
        </p>
        <p className="mt-0.5 tabular-nums text-white/50">{note ?? (touch !== undefined ? `tocou em ${seconds(touch)}` : "")}</p>
      </div>
      <div className="relative min-h-[24px] rounded-lg bg-white/[0.04] py-0.5">
        {rows.map((key) => (
          <div key={key} className="relative h-[14px]">
            <span className="absolute -left-0.5 top-0 z-10 -translate-x-full pr-1 text-white/60">
              <Cap code={bindings.keys[key]} />
            </span>
            {holds
              .filter((hold) => hold.key === key)
              .map((hold, index) => (
                <span
                  key={index}
                  className="absolute top-[3px] h-2 rounded-sm opacity-80"
                  style={{ left: at(hold.from), width: `calc(${at(hold.to)} - ${at(hold.from)})`, background: colour }}
                />
              ))}
          </div>
        ))}
        {touch !== undefined && <span className="absolute inset-y-0 w-0.5 bg-white" style={{ left: at(touch) }} title={`Tocou: ${seconds(touch)}`} />}
        {clock && <div ref={head} className="pointer-events-none absolute inset-y-0 w-px bg-white/60" />}
        {[...Array(Math.floor(span / 12) + 1).keys()].map((n) => (
          <span key={n} className={`absolute bottom-0 w-px ${n % 10 ? "h-1 bg-white/15" : "h-2 bg-white/30"}`} style={{ left: at(n * 12) }} />
        ))}
      </div>
    </div>
  )
}

/** The game's uu (Z up) as the scene's metres (Y up). */
export const scene = (v: number[], to = new Vector3()) => to.set(v[0] / 100, v[2] / 100, v[1] / 100)

const basis = new Matrix4()
const fwd = new Vector3()
const upward = new Vector3()
const rightward = new Vector3()

/** A car's axes in the game (Z up) as a scene rotation (Y up), the car's own X ahead, Y up, Z right. */
export function quaternionOf(s: { forward: number[]; up: number[]; right: number[] }, out: Quaternion) {
  const axis = (v: number[], to: Vector3) => to.set(v[0], v[2], v[1])
  return out.setFromRotationMatrix(basis.makeBasis(axis(s.forward, fwd), axis(s.up, upward), axis(s.right, rightward)))
}

/**
 * Lifts what the camera sees to the part of the screen above the panel: the
 * picture is drawn as if the screen went `below` of its height further down.
 */
export function useLift(below: number, fov: number) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera
  const { width, height } = useThree((state) => state.size)
  useEffect(() => {
    camera.fov = fov
    camera.setViewOffset(width, height, 0, height * below, width, height)
    camera.updateProjectionMatrix()
  }, [camera, width, height, below, fov])
}

/** A car painted `body`. */
export function CarModel({ body }: { body: string }) {
  const { model } = useCarModel("octane", 0)
  useMemo(
    () =>
      model.traverse((part) => {
        const mesh = part as Mesh
        if (!mesh.isMesh) return
        const material = mesh.material as MeshStandardMaterial
        if (/Body/.test(material.name)) material.color.set(body)
      }),
    [model, body],
  )
  return <primitive object={model} />
}

/** The boost's flame out of the back of the car, as the replays' cars have it. */
export function Flame({ ref }: { ref: React.Ref<Group> }) {
  return (
    <group ref={ref} position={[0.1388 - 0.59, 0.22, 0]} rotation-z={Math.PI / 2}>
      <mesh position-y={0.28}>
        <coneGeometry args={[0.11, 0.56, 16, 1, true]} />
        <meshBasicMaterial color="#ff7a1a" transparent opacity={0.55} blending={AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh position-y={0.16}>
        <coneGeometry args={[0.06, 0.32, 12, 1, true]} />
        <meshBasicMaterial color="#fff1b8" transparent opacity={0.9} blending={AdditiveBlending} depthWrite={false} />
      </mesh>
    </group>
  )
}

/** The keys a tick's turn takes on the keyboard, for a way of turning: free air roll is its key with left or right. */
export function keysOf(turn: Turn, way: Way, invertPitch: boolean): Key[] {
  const keys: Key[] = []
  const up = invertPitch ? "forward" : "back"
  const down = invertPitch ? "back" : "forward"
  if (turn.pitch > 0) keys.push(up)
  if (turn.pitch < 0) keys.push(down)
  if (way === "free" && turn.roll) keys.push("powerslide", turn.roll > 0 ? "right" : "left")
  else {
    if (turn.yaw > 0) keys.push("right")
    if (turn.yaw < 0) keys.push("left")
    if (turn.roll > 0) keys.push("rollRight")
    if (turn.roll < 0) keys.push("rollLeft")
  }
  return keys
}
