import { useFrame, useThree } from "@react-three/fiber"
import { useEffect, useMemo } from "react"
import { Vector3 } from "three"
import type { Playback } from "../playback"
import type { Replay } from "../replay/model"
import { DEFAULT_LEVELS, ReplaySound, type SoundLevels } from "./sound"

/**
 * Inside the scene: feeds the replay's game sounds with the playhead and the
 * camera's position every frame. `on` is the player's sound toggle and
 * `levels` its overall and goal volumes.
 */
export function Soundtrack({ replay, playback, on, levels = DEFAULT_LEVELS }: { replay: Replay; playback: Playback; on: boolean; levels?: SoundLevels }) {
  const sound = useMemo(() => new ReplaySound(), [])
  const camera = useThree((state) => state.camera)
  const right = useMemo(() => new Vector3(), [])
  useEffect(() => {
    sound.setLevels(levels)
  }, [sound, levels])
  useEffect(() => {
    sound.setEnabled(on)
  }, [sound, on])
  useEffect(() => () => sound.dispose(), [sound])
  useFrame(() => {
    right.setFromMatrixColumn(camera.matrixWorld, 0)
    sound.update(replay, playback, camera.position, right)
  })
  return null
}
