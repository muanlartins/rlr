/**
 * A technique on the keyboard and mouse: which keys are held on which ticks
 * (120 a second, the physics' clock), and what the game makes of them. The
 * keys are actions, not codes, so a recipe reads in whatever the player has
 * bound (`physics/bindings.ts`); `controlsAt` turns them into the game's
 * inputs exactly as `physics/input.ts` does for the real keyboard.
 */
import type { Controls } from "../physics/sim"

/** The keyboard's actions, as `Bindings["keys"]` names them. */
export type Key = "forward" | "back" | "left" | "right" | "jump" | "boost" | "powerslide" | "rollLeft" | "rollRight"

export const KEYS: Key[] = ["boost", "forward", "back", "left", "right", "jump", "rollLeft", "rollRight", "powerslide"]

/** A key held from tick `from` up to, not including, tick `to`. */
export interface Hold {
  key: Key
  from: number
  to: number
  /** The player's own (aiming at the ball after landing), shown but not timed. */
  free?: boolean
}

/** Which keys are down on `tick`. */
export function keysAt(holds: Hold[], tick: number): Set<Key> {
  const down = new Set<Key>()
  for (const hold of holds) if (tick >= hold.from && tick < hold.to) down.add(hold.key)
  return down
}

/** What the game makes of the keys that are down, as `Input.readKeys` does. */
export function controlsFor(down: Set<Key>, invertPitch = false): Controls {
  const axis = (minus: Key, plus: Key) => (down.has(plus) ? 1 : 0) - (down.has(minus) ? 1 : 0)
  const forward = axis("back", "forward")
  const turn = axis("left", "right")
  const freeRoll = down.has("powerslide")
  return {
    throttle: forward,
    steer: turn,
    pitch: -forward * (invertPitch ? -1 : 1),
    yaw: freeRoll ? 0 : turn,
    roll: freeRoll ? turn : axis("rollLeft", "rollRight"),
    jump: down.has("jump"),
    boost: down.has("boost"),
    handbrake: freeRoll,
  }
}

export const controlsAt = (holds: Hold[], tick: number) => controlsFor(keysAt(holds, tick))

/** The same holds with left and right swapped: the technique to the other side. */
export function mirror(holds: Hold[]): Hold[] {
  const other: Partial<Record<Key, Key>> = { left: "right", right: "left", rollLeft: "rollRight", rollRight: "rollLeft" }
  return holds.map((hold) => ({ ...hold, key: other[hold.key] ?? hold.key }))
}
