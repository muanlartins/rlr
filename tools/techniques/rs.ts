/**
 * The page's own RocketSim build (`src/physics/rocketsim.wasm`) in Node, on
 * the page's walls, so a technique found here plays the same on the page.
 * Game units throughout (uu, Z up), straight on the wasm.
 */
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { arenaMeshes } from "../../src/physics/arena-mesh"
import type { Controls } from "../../src/physics/sim"
import type { RocketSimModule } from "../../src/physics/rocketsim.mjs"

/** Ticks the car rests on its spot before a run (the page's `Attempt` does the same). */
export const SETTLE = 30

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))

/** One car's state as the wasm reads it back. */
export interface Car {
  pos: [number, number, number]
  forward: [number, number, number]
  right: [number, number, number]
  up: [number, number, number]
  vel: [number, number, number]
  spin: [number, number, number]
  boost: number
  onGround: boolean
}

export class Rs {
  private out = 0
  private input = 0
  private length = 0
  private constructor(private wasm: RocketSimModule) {}

  static async create(): Promise<Rs> {
    const { default: createModule } = await import(here("../../src/physics/rocketsim.mjs"))
    // The build knows only the web's ways to fetch its wasm, so it's handed over instantiated.
    const binary = readFileSync(here("../../src/physics/rocketsim.wasm"))
    const wasm: RocketSimModule = await createModule({
      instantiateWasm: (imports: WebAssembly.Imports, done: (instance: WebAssembly.Instance) => void) => {
        WebAssembly.instantiate(binary, imports).then((result) => done(result.instance))
        return {}
      },
    })
    for (const mesh of arenaMeshes()) {
      const vertices = wasm._malloc(mesh.vertices.byteLength)
      const indices = wasm._malloc(mesh.indices.byteLength)
      wasm.HEAPF32.set(mesh.vertices, vertices / 4)
      wasm.HEAP32.set(mesh.indices, indices / 4)
      wasm._rs_mesh(vertices, mesh.vertices.length / 3, indices, mesh.indices.length / 3)
      wasm._free(vertices)
      wasm._free(indices)
    }
    wasm._rs_init()
    wasm._rs_add_car(0)
    const rs = new Rs(wasm)
    rs.length = 18 + 20 + wasm._rs_pad_count()
    rs.out = wasm._malloc(rs.length * 4)
    rs.input = wasm._malloc(32 * 4)
    return rs
  }

  /**
   * The kickoff's ball and pads, with a brand new car still at `x, y` facing `yaw` with `boost`. New, because
   * setting a car's state leaves its wheels' suspension as it was, and that moves takeoff by a tick; it rests
   * on its spot for `SETTLE` ticks and is put back, so it starts sitting on its wheels as at a real kickoff.
   */
  kickoff(x: number, y: number, yaw: number, boost: number) {
    this.wasm._rs_renew_car(0)
    this.wasm._rs_kickoff(0)
    const c = Math.cos(yaw)
    const s = Math.sin(yaw)
    // The game's left-handed axes: a car facing +x has its right towards +y.
    const state = [x, y, 17, c, s, 0, -s, c, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, boost, 0, 0, 0, 0, 0]
    this.wasm.HEAPF32.set(state, this.input / 4)
    this.wasm._rs_set_car(0, this.input)
    this.wasm._rs_controls(0, 0, 0, 0, 0, 0, 0, 0, 0)
    this.wasm._rs_step(SETTLE)
    this.wasm.HEAPF32.set(state, this.input / 4)
    this.wasm._rs_set_car(0, this.input)
  }

  /** Puts the ball at `x, y, z`, still: as in the game it stays there until touched. */
  ball(x: number, y: number, z: number) {
    this.wasm.HEAPF32.set([x, y, z, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0], this.input / 4)
    this.wasm._rs_set_ball(this.input)
  }

  controls(c: Controls) {
    this.wasm._rs_controls(0, c.throttle, c.steer, c.pitch, c.yaw, c.roll, +c.jump, +c.boost, +c.handbrake)
  }

  step() {
    this.wasm._rs_step(1)
  }

  touched() {
    return this.wasm._rs_car_touched(0)
  }

  tick() {
    return this.wasm._rs_tick()
  }

  car(): Car {
    this.wasm._rs_state(this.out)
    const f = this.wasm.HEAPF32.subarray(this.out / 4 + 18, this.out / 4 + 38)
    const v = (i: number): [number, number, number] => [f[i], f[i + 1], f[i + 2]]
    return { pos: v(0), forward: v(3), right: v(6), up: v(9), vel: v(12), spin: v(15), boost: f[18], onGround: (f[19] & 1) > 0 }
  }

  ballState() {
    this.wasm._rs_state(this.out)
    const f = this.wasm.HEAPF32.subarray(this.out / 4, this.out / 4 + 18)
    return { pos: [f[0], f[1], f[2]], vel: [f[12], f[13], f[14]] }
  }
}
