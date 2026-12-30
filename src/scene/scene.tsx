import { useFrame } from "@react-three/fiber"
import { Suspense, type RefObject } from "react"
import { Quaternion } from "three"
import { DEFAULT_LEVELS, type SoundLevels } from "../audio/sound"
import { Soundtrack } from "../audio/soundtrack"
import type { Playback } from "../playback"
import { PONTE } from "../ponte"
import type { Replay } from "../replay/model"
import { momentAt, poseAt } from "../replay/sample"
import { Arena } from "./arena"
import { Ball } from "./ball"
import { Cameras, type View } from "./cameras"
import { plan, shotAt } from "./director"
import { Car } from "./car"
import { CarTrails, Demos, GoalExplosions, Sparks } from "./effects"
import { NameTags } from "./name-tags"
import { Pads } from "./pads"
import { Impacts } from "./touches"
import { Trails } from "./trails"

const ignored = new Quaternion()

/** The 3D view of a replay at the playhead. `tags` are the players' name tags, drawn over it. */
export function Scene({
  replay,
  playback,
  view,
  tags,
  covered = 0,
  hitbox = false,
  sound = true,
  soundLevels = DEFAULT_LEVELS,
}: {
  replay: Replay
  playback: Playback
  view: View
  tags: RefObject<(HTMLElement | null)[]>
  /** How much of the picture's bottom the controls cover (px). */
  covered?: number
  /** Draw each car's real hitbox. */
  hitbox?: boolean
  /** Play the game's sounds with the replay. */
  sound?: boolean
  /** Overall and goal volumes (0–1). */
  soundLevels?: SoundLevels
}) {
  return (
    <Arena arena={/^cs_day_p$/i.test(replay.map) ? "champions-day" : "drawn"} replay={replay} playback={playback}>
      <Clock playback={playback} />
      <Soundtrack replay={replay} playback={playback} on={sound} levels={soundLevels} />
      <Suspense fallback={null}>
        <Pads replay={replay} playback={playback} />
        <Ball replay={replay} playback={playback} />
        {replay.cars.map((car, index) => (
          <Car key={car.id} car={car} index={index} replay={replay} playback={playback} hitbox={hitbox} />
        ))}
        <CarTrails replay={replay} playback={playback} />
        <Impacts replay={replay} playback={playback} />
        <Demos replay={replay} playback={playback} />
        <GoalExplosions replay={replay} playback={playback} />
        <Sparks replay={replay} playback={playback} />
      </Suspense>
      {view.kind === "tactic" && <Trails replay={replay} playback={playback} />}
      <Cameras view={view} replay={replay} playback={playback} covered={covered} />
      <NameTags
        tags={tags}
        // Like the game, no name over the car you're driving.
        place={(index, point) =>
          !(view.kind === "player" && view.car === index) &&
          !(view.kind === "director" && shotAt(plan(replay), playback.time)?.car === index) &&
          poseAt(replay.cars[index], replay.times, momentAt(replay.times, playback.time), point, ignored)}
      />
    </Arena>
  )
}

/** Moves the playhead with real time, before anything reads it this frame. */
function Clock({ playback }: { playback: Playback }) {
  useFrame(({ camera }, delta) => {
    playback.advance(Math.min(delta, 0.1))
    if (PONTE) window.__rlrCamera = camera
  }, -1)
  return null
}
