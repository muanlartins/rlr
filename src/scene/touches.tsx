import { useFrame } from "@react-three/fiber"
import { useMemo, useRef } from "react"
import {
  AdditiveBlending,
  BoxGeometry,
  DoubleSide,
  EdgesGeometry,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  RingGeometry,
  SphereGeometry,
  Vector3,
  type Group,
} from "three"
import type { Playback } from "../playback"
import { HITBOX, type Contact } from "../replay/contact"
import type { Replay } from "../replay/model"
import { glow } from "./look"

/** How long (s) a touch's impact shows: a ring opening from the contact and a flash on it. */
const IMPACT = 0.4
/** At most this many impacts at once (a pinch, a dribble's pushes). */
const POOL = 4

const facing = new Quaternion()
const ringAxis = new Vector3(0, 0, 1)
const normal = new Vector3()

/** The contacts touching `time`'s window, newest last: binary search on the sorted list. */
function recent(contacts: Contact[], time: number, window: number) {
  let low = 0
  let high = contacts.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (contacts[middle].time <= time) low = middle + 1
    else high = middle
  }
  const found: Contact[] = []
  for (let i = low - 1; i >= 0 && time - contacts[i].time < window; i--) found.unshift(contacts[i])
  return found
}

/**
 * Where each touch happened, drawn on the moment (Luan, 2026-12-25: a touch didn't read as one): a ring opening flat
 * against the car's surface and a flash at the point, gone in 0.4 s. Read from the playhead, so it shows the same
 * paused, stepped or scrubbed.
 */
export function Impacts({ replay, playback }: { replay: Replay; playback: Playback }) {
  const group = useRef<Group>(null)
  const parts = useMemo(
    () =>
      Array.from({ length: POOL }, () => {
        const ring = new Mesh(
          new RingGeometry(0.82, 1, 48),
          new MeshBasicMaterial({ color: glow("#dfe8ff", 1.6), transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide }),
        )
        const flash = new Mesh(
          new SphereGeometry(1, 16, 12),
          new MeshBasicMaterial({ color: glow("#ffffff", 2.2), transparent: true, blending: AdditiveBlending, depthWrite: false }),
        )
        return { ring, flash }
      }),
    [],
  )

  useFrame(() => {
    const shown = recent(replay.contacts ?? [], playback.time, IMPACT).slice(-POOL)
    parts.forEach(({ ring, flash }, i) => {
      const contact = shown[i]
      ring.visible = flash.visible = !!contact
      if (!contact) return
      const age = (playback.time - contact.time) / IMPACT
      const out = 1 - Math.pow(1 - age, 3)
      normal.fromArray(contact.normal)
      facing.setFromUnitVectors(ringAxis, normal)
      ring.position.fromArray(contact.point).addScaledVector(normal, 0.02)
      ring.quaternion.copy(facing)
      ring.scale.setScalar(0.2 + 0.75 * out)
      ;(ring.material as MeshBasicMaterial).opacity = 0.75 * (1 - age)
      flash.position.fromArray(contact.point)
      flash.scale.setScalar(0.06 + 0.14 * (1 - age))
      ;(flash.material as MeshBasicMaterial).opacity = Math.max(0, 1 - age * 2.2)
    })
  })

  return (
    <group ref={group}>
      {parts.map(({ ring, flash }, i) => (
        <group key={i}>
          <primitive object={ring} />
          <primitive object={flash} />
        </group>
      ))}
    </group>
  )
}

/** How long (s) a car's hitbox stays lit after it touches the ball. */
const LIT = 0.3

/**
 * The car's real hitbox (RocketSim's Octane, `HITBOX`), as a box of light around the model, to see what the ball
 * meets: it's wider than the model and floats above the floor. Brighter for a moment when the car touches the ball.
 * Goes inside the car's group, in its axes.
 */
export function Hitbox({ replay, playback, car }: { replay: Replay; playback: Playback; car: number }) {
  const { edges, fill } = useMemo(() => {
    const box = new BoxGeometry(...HITBOX.size)
    const edges = new LineSegments(new EdgesGeometry(box), new LineBasicMaterial({ color: glow("#85a7ff", 2), transparent: true }))
    const fill = new Mesh(box, new MeshBasicMaterial({ color: "#85a7ff", transparent: true, opacity: 0.08, depthWrite: false }))
    for (const part of [edges, fill]) part.position.set(...HITBOX.offset)
    return { edges, fill }
  }, [])

  useFrame(() => {
    const touched = recent(replay.contacts ?? [], playback.time, LIT).some((contact) => contact.car === car)
    ;(edges.material as LineBasicMaterial).color.copy(touched ? glow("#ffffff", 4) : glow("#85a7ff", 2))
    ;(fill.material as MeshBasicMaterial).opacity = touched ? 0.22 : 0.08
  })

  return (
    <>
      <primitive object={edges} />
      <primitive object={fill} />
    </>
  )
}
