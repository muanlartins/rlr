import type { MeshStandardMaterial, Texture } from "three"
import { BACK } from "./field"

/** How a surface is broken up: the size of its grain (m), how much it moves the colour and the roughness. */
export interface Detail {
  /** Metres per cell of the finest grain. */
  scale: number
  /** How far the grain moves the colour, as a fraction (0.15: ±7.5%). */
  amount: number
  /** How far it moves the roughness. */
  rough?: number
  /**
   * The floor's mown stripes catch the light by which way they were mown: each stripe brightens seen one way along the
   * pitch and darkens seen the other, as grass does. How strong, 0 for none.
   */
  sheen?: number
  /**
   * A tileable greyscale texture laid flat in world space (x, z), one tile every `every` metres, moving the colour by
   * `amount` like the grain: the turf's blades, so it reads fibre by fibre up close.
   */
  fibres?: { map: Texture; every: number; amount: number }
}

/** The floor's stripes, as many as the floor's paint has (`drawMarkings` in `pitch.tsx`). */
const STRIPES = 14

/**
 * Gives a material a grain that doesn't repeat, so a flat colour reads as a surface: value noise in world space
 * (metres), projected from the three axes by the surface's facing so it never stretches. Lit and shadowed as before;
 * only the colour and roughness move.
 */
export function detailed<T extends MeshStandardMaterial>(material: T, detail: Detail): T {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.detailScale = { value: 1 / detail.scale }
    shader.uniforms.detailAmount = { value: detail.amount }
    shader.uniforms.detailRough = { value: detail.rough ?? 0 }
    shader.uniforms.detailSheen = { value: detail.sheen ?? 0 }
    if (detail.fibres) {
      shader.uniforms.detailFibres = { value: detail.fibres.map }
      shader.uniforms.detailFibreScale = { value: 1 / detail.fibres.every }
      shader.uniforms.detailFibreAmount = { value: detail.fibres.amount }
    }
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vDetailWorld;\nvarying vec3 vDetailNormal;")
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vDetailWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vDetailNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vDetailWorld;
        varying vec3 vDetailNormal;
        uniform float detailScale, detailAmount, detailRough, detailSheen;
        ${detail.fibres ? "uniform sampler2D detailFibres; uniform float detailFibreScale, detailFibreAmount;" : ""}
        // Without sin(): its precision gives out at the stadium's size, and the grain turned to blocks.
        float detailHash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
        float detailNoise(vec3 p) {
          vec3 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(detailHash(i), detailHash(i + vec3(1, 0, 0)), f.x), mix(detailHash(i + vec3(0, 1, 0)), detailHash(i + vec3(1, 1, 0)), f.x), f.y),
            mix(mix(detailHash(i + vec3(0, 0, 1)), detailHash(i + vec3(1, 0, 1)), f.x), mix(detailHash(i + vec3(0, 1, 1)), detailHash(i + vec3(1, 1, 1)), f.x), f.y),
            f.z);
        }
        // Three octaves: the grain, a mottling four times its size and a cloud sixteen times. Each fades out as its cells
        // shrink towards a pixel, or it aliases into blocks under a highlight (the stadium's roof, seen from above).
        float detailOctave(vec3 p, float pixel) { return (detailNoise(p) - 0.5) * (1.0 - smoothstep(0.2, 0.6, pixel)); }
        float detailGrain(vec3 p) {
          float pixel = length(fwidth(p));
          return 0.5 + 0.45 * detailOctave(p, pixel) + 0.35 * detailOctave(p * 0.25, pixel * 0.25) + 0.4 * detailOctave(p * 0.0625, pixel * 0.0625);
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float detailN = detailGrain(vDetailWorld * detailScale);
        diffuseColor.rgb *= 1.0 + detailAmount * (detailN - 0.5) * 2.0;
        ${detail.fibres ? "diffuseColor.rgb *= 1.0 + detailFibreAmount * (texture2D(detailFibres, vDetailWorld.xz * detailFibreScale).r - 0.5) * 2.0;" : ""}
        if (detailSheen > 0.0) {
          float stripe = floor((vDetailWorld.z + ${BACK.toFixed(3)}) / ${((2 * BACK) / STRIPES).toFixed(4)});
          float mown = mod(stripe, 2.0) < 1.0 ? 1.0 : -1.0;
          vec3 toEye = normalize(cameraPosition - vDetailWorld);
          diffuseColor.rgb *= 1.0 + detailSheen * mown * toEye.z;
        }`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + detailRough * (detailN - 0.5) * 2.0, 0.04, 1.0);`,
      )
  }
  // One program for every detailed material; their numbers are uniforms.
  material.customProgramCacheKey = () => `rlr-detail-${(detail.sheen ?? 0) > 0}-${!!detail.fibres}`
  return material
}
