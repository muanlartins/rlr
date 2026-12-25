import { Box3, Group, Quaternion, Vector3, type Object3D } from "three"
import type { Track } from "../replay/model"

interface Wheel {
  steer: Group
  spin: Group
  radius: number
  front: boolean
}

/** GLTFLoader replaces spaces with underscores. Match the assembly, never its rim and tyre separately. */
export function mountWheels(model: Group): Wheel[] {
  const axles: Object3D[] = []
  const axleName = /-[_ ]([FB])[RL][_ ]\([^)]+\)$/
  model.traverse((node) => { if (axleName.test(node.name)) axles.push(node) })
  model.updateMatrixWorld(true)
  return axles.map((axle) => {
    // Work in the car's axes, outside the imported coordinate system. The GLB origin isn't always the hub.
    const box = new Box3().setFromObject(axle, true)
    const steer = new Group()
    const spin = new Group()
    model.add(steer)
    model.worldToLocal(box.getCenter(steer.position))
    steer.add(spin)
    spin.attach(axle)
    return { steer, spin, radius: (box.max.y - box.min.y) / 2, front: axleName.exec(axle.name)![1] === "F" }
  })
}

export function turnWheels(wheels: Wheel[], metres: number, steering: number) {
  for (const wheel of wheels) {
    wheel.spin.rotation.z = -metres / wheel.radius
    if (wheel.front) wheel.steer.rotation.y = -steering * 0.45
  }
}

const forward = new Vector3()
const rotation = new Quaternion()
const velocity = new Vector3()

export function forwardSpeed(orientation: Quaternion, speed: Vector3) {
  return forward.set(1, 0, 0).applyQuaternion(orientation).dot(speed)
}

/** Signed travel at each frame. A seek, a frame step and normal playback all show the same wheel phase. */
export function wheelTravel(car: Track, times: Float32Array) {
  const travel = new Float64Array(times.length)
  let previous = 0
  for (let i = 0; i < times.length; i++) {
    if (!car.present[i]) continue
    const speed = forwardSpeed(rotation.fromArray(car.quat, i * 4), velocity.fromArray(car.vel, i * 3))
    const dt = times[i] - times[i - 1]
    if (car.present[i - 1] && dt < 0.5) travel[i] = travel[i - 1] + (previous + speed) * dt / 2
    previous = speed
  }
  return travel
}

/** Short demonstrations store poses only. Project each step onto the car's nose. */
export function poseTravel(poses: { pos: Vector3; quat: Quaternion }[]) {
  const travel = new Float64Array(poses.length)
  for (let i = 1; i < poses.length; i++) {
    const step = velocity.subVectors(poses[i].pos, poses[i - 1].pos)
    travel[i] = travel[i - 1] + forwardSpeed(poses[i].quat, step)
  }
  return travel
}
