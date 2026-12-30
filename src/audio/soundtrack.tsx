import { useFrame, useThree } from "@react-three/fiber"
import { useEffect, useMemo } from "react"
import type { Playback } from "../playback"
import type { Replay } from "../replay/model"
import { ReplaySound } from "./sound"

/**
 * Inside the scene: feeds the replay's game sounds with the playhead and the
 * camera's position every frame. `on` is the player's sound toggle.
 */
export function Soundtrack({ replay, playback, on }: { replay: Replay; playback: Playback; on: boolean }) {
  const sound = useMemo(() => new ReplaySound(), [])
  const camera = useThree((state) => state.camera)
  useEffect(() => {
    sound.setEnabled(on)
  }, [sound, on])
  useEffect(() => () => sound.dispose(), [sound])
  useFrame(() => sound.update(replay, playback, camera.position))
  return null
}
