import { useTexture } from "@react-three/drei"
import { useMemo, type Ref } from "react"
import { AdditiveBlending, InstancedBufferGeometry, Mesh, NoColorSpace, PlaneGeometry, RepeatWrapping, ShaderMaterial } from "three"
import type { Body } from "../replay/model"

const CLOUD = `${import.meta.env.BASE_URL}models/boost_cloud.webp`

// Exhaust outlets measured from the game's boost meshes, in car-local axes relative to the centre of mass.
const outlets = {
  octane: [-0.466, 0.143, 0.089],
  fennec: [-0.551, 0.019, 0.052],
}

export type ExhaustMesh = Mesh<InstancedBufferGeometry, ShaderMaterial>

export function fire(mesh: ExhaustMesh | null, boosting: boolean, time: number, speed: number) {
  if (!mesh) return
  mesh.visible = boosting
  if (!boosting) return
  mesh.material.uniforms.clock.value = time
  mesh.material.uniforms.thrust.value = Math.min(1, speed / 23)
}

/**
 * Two plumes in one draw. Overlapping camera-facing slices keep a round core even looking straight
 * down the jets. The last few instances are embers. All movement samples game time, including on seek.
 */
export function Exhaust({ body, ref }: { body: Body; ref: Ref<ExhaustMesh> }) {
  const geometry = useMemo(() => {
    const quad = new PlaneGeometry()
    const geometry = new InstancedBufferGeometry()
    geometry.setIndex(quad.index)
    geometry.setAttribute("position", quad.attributes.position)
    geometry.instanceCount = 2 * 40
    return geometry
  }, [])
  const cloud = useTexture(CLOUD)
  useMemo(() => {
    cloud.wrapS = cloud.wrapT = RepeatWrapping
    cloud.colorSpace = NoColorSpace
    cloud.needsUpdate = true
  }, [cloud])
  const uniforms = useMemo(() => ({ clock: { value: 0 }, thrust: { value: 0 }, outlet: { value: outlets[body] }, cloud: { value: cloud } }), [body, cloud])
  return (
    <mesh ref={ref} geometry={geometry} frustumCulled={false} renderOrder={3}>
      <shaderMaterial
        uniforms={uniforms}
        vertexShader={vertex}
        fragmentShader={fragment}
        transparent
        depthWrite={false}
        blending={AdditiveBlending}
      />
    </mesh>
  )
}

const vertex = /* glsl */ `
  uniform float clock, thrust;
  uniform vec3 outlet;
  varying vec2 disc;
  varying vec3 heat;
  varying vec2 cloudUv;
  void main() {
    float id = float(gl_InstanceID);
    float side = mod(id, 2.0) * 2.0 - 1.0;
    float i = floor(id * 0.5);
    vec3 p = outlet * vec3(1.0, 1.0, side);
    float size;
    float streak = 0.0;
    float reach = 1.0 + 0.68 * thrust;
    if (i < 28.0) {
      float t = i / 28.0;
      float wave = 24.0 * t - 38.0 * clock + side;
      float flicker = sin(wave) + 0.45 * sin(1.6 * wave);
      p.x -= t * reach;
      p.yz += t * vec2(0.014 * flicker, 0.024 * sin(wave * 0.7));
      size = (0.21 + 0.13 * sin(3.14 * t) + 0.038 * flicker) * (1.0 - 0.67 * t);
      heat = mix(vec3(2.8, 1.55, 0.58), vec3(1.4, 0.19, 0.018), smoothstep(0.0, 0.5, t));
      heat *= (1.0 - t) * (1.0 + 0.18 * flicker);
    } else {
      float seed = fract(id * 0.618034);
      float t = fract(clock * (3.6 + seed * 2.0) + id * 0.323);
      p.x -= t * (reach + 0.6);
      p.yz += (0.04 + 0.22 * t) * vec2(sin(id * 4.7), cos(id * 7.3));
      heat = vec3(3.5, 1.28, 0.18) * (1.0 - t);
      size = 0.018 + 0.022 * seed;
      streak = (0.05 + thrust * 0.18) * (0.4 + seed);
    }
    disc = position.xy * 2.0;
    cloudUv = disc * 0.5 + vec2(clock * 0.9 + side * 0.31, clock * 1.3 + id * 0.17);
    vec4 view = modelViewMatrix * vec4(p, 1.0);
    // Stretch the sparks along the jet as seen from this camera.
    vec2 axis = modelViewMatrix[0].xy;
    if (streak > 0.0 && length(axis) > 0.001) {
      vec2 tangent = normalize(axis);
      view.xy += tangent * position.x * (size + streak * length(axis));
      view.xy += vec2(-tangent.y, tangent.x) * position.y * size;
    } else {
      view.xy += position.xy * size;
    }
    gl_Position = projectionMatrix * view;
  }
`

const fragment = /* glsl */ `
  uniform sampler2D cloud;
  varying vec2 disc;
  varying vec3 heat;
  varying vec2 cloudUv;
  void main() {
    float r = max(0.0, 1.0 - dot(disc, disc));
    float n = texture2D(cloud, cloudUv).r;
    gl_FragColor = vec4(heat * (0.78 + 0.42 * n), r * r * r * mix(0.62, 1.08, n) * 0.64);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

useTexture.preload(CLOUD)
