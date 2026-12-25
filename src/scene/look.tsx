import { Bloom, EffectComposer, N8AO, ToneMapping, Vignette } from "@react-three/postprocessing"
import { ToneMappingMode } from "postprocessing"
import { Color, HalfFloatType } from "three"

/**
 * `?leve` turns the look below off, for a weaker machine or a heavy recording: the picture is then drawn straight to
 * the screen as before, with the renderer's own tone mapping.
 */
export const plain = new URLSearchParams(location.search).has("leve")

/**
 * A colour brighter than white, for what should shine (the ramps' edge, the goals' frames, the stadium's lights):
 * the picture is drawn in HDR, and only what goes past 1 blooms. In the plain look it's the colour itself.
 */
export const glow = (hex: string, strength: number) => new Color(hex).multiplyScalar(plain ? 1 : strength)

/**
 * The picture's finish, drawn after the scene in HDR: contact shadows in the corners and under the cars (N8AO),
 * light bleeding off whatever shines past white (bloom), the tone mapping that brings it back to the screen (ACES, the
 * renderer's own before this pass, so the colours stay as they were: Khronos neutral showed the boost pads' true
 * orange, read as the orange team's), and a faint vignette.
 */
export function Look() {
  if (plain) return null
  return (
    <EffectComposer multisampling={4} frameBufferType={HalfFloatType}>
      <N8AO aoRadius={2.5} distanceFalloff={1} intensity={2.2} quality="medium" halfRes color="#00051a" />
      <Bloom mipmapBlur luminanceThreshold={1} luminanceSmoothing={0.25} intensity={0.85} radius={0.72} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Vignette offset={0.32} darkness={0.42} />
    </EffectComposer>
  )
}
