/**
 * The player's controls from a gamepad or the keyboard and mouse, by the
 * bindings (`bindings.ts`: the game's defaults unless changed), read once a
 * tick. One-shot presses (ball cam, try again) are counted, not held.
 */
import { keyName, loadBindings, padName, type Bindings, type KeyAction } from "./bindings"
import { IDLE, type Controls } from "./sim"

/** The mouse's side buttons (`Mouse3`, back, and `Mouse4`, forward), which some bind air roll to. */
const SIDE_BUTTONS = [3, 4]

/** A key or button going down or up, when the browser saw it (`performance.now()`'s clock). */
interface KeyEvent {
  code: string
  down: boolean
  at: number
}

/** How long key events are kept, in ms: enough to read the keys back as of any tick in the last frames. */
const KEEP = 10000

export class Input {
  private keys = new Set<string>()
  /** The latest key events, oldest first, to tell what was held between frames (`heldKeysAt`). */
  private log: KeyEvent[] = []
  private padWas = new Set<number>()
  private catching?: { kind: "pad" | "keys"; done: (code: number | string | undefined) => void; frame?: number }
  bindings: Bindings = loadBindings()
  /** Presses waiting to be taken. */
  ballCam = 0
  reset = 0
  /** Which device moved last, for the help line. */
  device: "pad" | "keys" = "keys"
  /** The connected controller's name, as the browser has it. */
  padName?: string

  private pressed(code: string, event: Event) {
    if (this.catching?.kind === "keys") {
      event.preventDefault()
      const done = this.catching.done
      this.catching = undefined
      done(code === "Escape" ? undefined : code)
      return
    }
    this.device = "keys"
    if (!this.keys.has(code)) this.note(code, true, event.timeStamp)
    this.keys.add(code)
    const { keys } = this.bindings
    if (code === keys.ballCam) this.ballCam++
    if (code === keys.reset) this.reset++
    if (Object.values(keys).includes(code) && code !== "Mouse0" && code !== "Mouse2") event.preventDefault()
  }
  private down = (event: KeyboardEvent) => {
    if (event.repeat || event.target instanceof HTMLInputElement) return
    this.pressed(event.code, event)
  }
  private up = (event: KeyboardEvent) => this.lift(event.code, event.timeStamp)
  /** A click on the page's own buttons and panels (marked `data-ui`) isn't a jump or a boost. */
  private press = (event: MouseEvent) => {
    if (SIDE_BUTTONS.includes(event.button)) event.preventDefault()
    if (!this.catching && (event.target as Element).closest?.("[data-ui]")) return
    this.pressed(`Mouse${event.button}`, event)
  }
  private release = (event: MouseEvent) => {
    // The side buttons go back and forward in the browser's history on their release, leaving the page.
    if (SIDE_BUTTONS.includes(event.button)) event.preventDefault()
    this.lift(`Mouse${event.button}`, event.timeStamp)
  }
  private menu = (event: Event) => event.preventDefault()
  private blur = () => {
    for (const code of [...this.keys]) this.lift(code, performance.now())
  }

  private lift(code: string, at: number) {
    if (this.keys.delete(code)) this.note(code, false, at)
  }

  private note(code: string, down: boolean, at: number) {
    this.log.push({ code, down, at })
    while (this.log.length && this.log[0].at < at - KEEP) this.log.shift()
  }

  constructor(private target: HTMLElement) {
    window.addEventListener("keydown", this.down)
    window.addEventListener("keyup", this.up)
    window.addEventListener("blur", this.blur)
    target.addEventListener("mousedown", this.press)
    window.addEventListener("mouseup", this.release)
    target.addEventListener("contextmenu", this.menu)
  }

  dispose() {
    this.cancel()
    window.removeEventListener("keydown", this.down)
    window.removeEventListener("keyup", this.up)
    window.removeEventListener("blur", this.blur)
    this.target.removeEventListener("mousedown", this.press)
    window.removeEventListener("mouseup", this.release)
    this.target.removeEventListener("contextmenu", this.menu)
  }

  /** Waits for the next key or click (`keys`, Escape gives up) or controller button (`pad`) to bind. */
  catch(kind: "pad" | "keys", done: (code: number | string | undefined) => void) {
    this.cancel()
    this.catching = { kind, done }
    if (kind !== "pad") return
    const held = new Set(this.padButtons())
    const poll = () => {
      if (!this.catching) return
      const now = this.padButtons()
      const fresh = now.find((button) => !held.has(button))
      for (const button of [...held]) if (!now.includes(button)) held.delete(button)
      if (fresh !== undefined) {
        this.catching = undefined
        this.padWas = new Set(now)
        done(fresh)
        return
      }
      this.catching.frame = requestAnimationFrame(poll)
    }
    this.catching.frame = requestAnimationFrame(poll)
  }

  cancel() {
    if (this.catching?.frame) cancelAnimationFrame(this.catching.frame)
    this.catching = undefined
  }

  /** The bound names, for the help line. */
  name(kind: "pad", action: keyof Bindings["pad"]): string
  name(kind: "keys", action: keyof Bindings["keys"]): string
  name(kind: "pad" | "keys", action: string) {
    return kind === "pad" ? padName(this.bindings.pad[action as keyof Bindings["pad"]]) : keyName(this.bindings.keys[action as keyof Bindings["keys"]])
  }

  /** The keyboard's actions held right now, by the bindings (for timing a technique key by key). */
  heldKeys(): Set<KeyAction> {
    return this.actions(this.keys)
  }

  /**
   * The keyboard's actions held at `time` (`performance.now()`'s clock), from the events since: a frame comes
   * every 7–17 ms and a tick every 8, so the keys as of each tick are read back rather than once a frame,
   * and a press and release between two frames isn't lost.
   */
  heldKeysAt(time: number): Set<KeyAction> {
    const keys = new Set(this.keys)
    for (let i = this.log.length - 1; i >= 0 && this.log[i].at > time; i--) {
      const event = this.log[i]
      if (event.down) keys.delete(event.code)
      else keys.add(event.code)
    }
    return this.actions(keys)
  }

  /** When the first of these actions went down after `time`, if one did. */
  firstPressAfter(time: number, actions: readonly string[]): number | undefined {
    const codes = new Set(actions.map((action) => this.bindings.keys[action as KeyAction]))
    return this.log.find((event) => event.down && event.at > time && codes.has(event.code))?.at
  }

  /**
   * When these actions were first all up at or after `time` (`time` itself if none was down then), if they
   * have been: a fresh start for timing something, not keys still held from before.
   */
  allUpSince(time: number, actions: readonly string[]): number | undefined {
    const wanted = new Set(actions)
    const any = (at: number) => [...this.heldKeysAt(at)].some((action) => wanted.has(action))
    if (!any(time)) return time
    return this.log.find((event) => event.at > time && !event.down && !any(event.at))?.at
  }

  private actions(keys: Set<string>): Set<KeyAction> {
    const held = new Set<KeyAction>()
    if (this.catching) return held
    for (const [action, code] of Object.entries(this.bindings.keys)) if (keys.has(code)) held.add(action as KeyAction)
    return held
  }

  read(): Controls {
    if (this.catching) return IDLE
    const pad = this.pad()
    this.padName = pad?.id.replace(/\s*\(.*$/, "")
    const fromPad = pad ? this.readPad(pad) : undefined
    return fromPad ?? this.readKeys()
  }

  private pad() {
    return navigator.getGamepads?.().find((each) => each?.connected && each.mapping === "standard") ?? undefined
  }

  private padButtons() {
    const pad = this.pad()
    return pad ? pad.buttons.flatMap((button, index) => (button.pressed ? [index] : [])) : []
  }

  private readPad(pad: Gamepad): Controls | undefined {
    const { pad: bound, deadzone, invertPitch } = this.bindings
    const held = (button: number) => pad.buttons[button]?.pressed ?? false
    const value = (button: number) => pad.buttons[button]?.value ?? 0
    const stick = (raw: number) => (Math.abs(raw) < deadzone ? 0 : (raw - Math.sign(raw) * deadzone) / (1 - deadzone))
    for (const [button, count] of [[bound.ballCam, "ballCam"], [bound.reset, "reset"]] as const) {
      if (held(button) && !this.padWas.has(button)) this[count]++
    }
    this.padWas = new Set(this.padButtons())
    const x = stick(pad.axes[0] ?? 0)
    const y = stick(pad.axes[1] ?? 0) * (invertPitch ? -1 : 1)
    const throttle = value(bound.throttle) - value(bound.reverse)
    const active = x !== 0 || y !== 0 || throttle !== 0 || this.padWas.size > 0
    if (active) this.device = "pad"
    if (this.device !== "pad") return undefined
    const freeRoll = held(bound.powerslide)
    const rollButtons = (held(bound.rollRight) ? 1 : 0) - (held(bound.rollLeft) ? 1 : 0)
    return {
      throttle,
      steer: x,
      pitch: y,
      yaw: freeRoll ? 0 : x,
      roll: freeRoll ? x : rollButtons,
      jump: held(bound.jump),
      boost: held(bound.boost),
      handbrake: freeRoll,
    }
  }

  private readKeys(): Controls {
    if (!this.keys.size) return IDLE
    const { keys: bound, invertPitch } = this.bindings
    const key = (code: string) => this.keys.has(code)
    const axis = (minus: boolean, plus: boolean) => (plus ? 1 : 0) - (minus ? 1 : 0)
    const forward = axis(key(bound.back), key(bound.forward))
    const turn = axis(key(bound.left), key(bound.right))
    const freeRoll = key(bound.powerslide)
    return {
      throttle: forward,
      steer: turn,
      // Forward leans the nose down in the air, as in the game.
      pitch: -forward * (invertPitch ? -1 : 1),
      yaw: freeRoll ? 0 : turn,
      roll: freeRoll ? turn : axis(key(bound.rollLeft), key(bound.rollRight)),
      jump: key(bound.jump),
      boost: key(bound.boost),
      handbrake: freeRoll,
    }
  }
}
