import { useTexture } from "@react-three/drei"
import { useMemo } from "react"
import { BackSide, ShaderMaterial, Vector3 } from "three"

/**
 * The night over the stadium: near black overhead, opening into a Klein-blue glow at the horizon, with a thin band
 * of light along it, so what rises above the stands has something to stand against.
 */
export function Sky() {
  const material = useMemo(
    () =>
      new ShaderMaterial({
        side: BackSide,
        depthWrite: false,
        fog: false,
        vertexShader: `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: `
          varying vec3 vDir;
          void main() {
            float up = clamp(vDir.y, -0.2, 1.0);
            vec3 top = vec3(0.004, 0.008, 0.03);
            vec3 horizon = vec3(0.02, 0.07, 0.32);
            vec3 colour = mix(horizon, top, pow(smoothstep(-0.05, 0.55, up), 0.8));
            colour += vec3(0.1, 0.17, 0.5) * exp(-abs(up - 0.02) * 40.0) * 0.6;
            gl_FragColor = vec4(colour, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    [],
  )
  return (
    <mesh material={material} renderOrder={-1} frustumCulled={false}>
      <sphereGeometry args={[900, 32, 16]} />
    </mesh>
  )
}

/**
 * The daytime sky over Champions Field: blue overhead, pale at the horizon, with
 * cumulus built from the game's own cloud noise (`NoiseClouds`), lit from the sun.
 */
export function SkyDay({ sun = [40, 80, 20] }: { sun?: [number, number, number] }) {
  const clouds = useTexture(`${import.meta.env.BASE_URL}models/noise_clouds.webp`)
  const material = useMemo(() => {
    clouds.wrapS = clouds.wrapT = 1000
    return new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { uClouds: { value: clouds }, uSun: { value: new Vector3(...sun).normalize() } },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D uClouds;
        uniform vec3 uSun;
        varying vec3 vDir;
        float fbm(vec2 p) {
          float v = 0.0, a = 0.55;
          for (int i = 0; i < 5; i++) { v += a * texture2D(uClouds, p).r; p = p * 2.03 + vec2(0.17, 0.31); a *= 0.5; }
          return v;
        }
        void main() {
          vec3 d = normalize(vDir);
          float up = clamp(d.y, -0.08, 1.0);
          vec3 zenith = vec3(0.015, 0.12, 0.62);
          vec3 horizon = vec3(0.34, 0.62, 1.02);
          vec3 col = mix(horizon, zenith, pow(max(up, 0.0), 0.55));
          // Clouds: project the view direction onto a dome plane and sample the game's cloud noise.
          vec2 cuv = d.xz / (d.y + 0.22) * 0.16 + vec2(0.31, 0.57);
          float n = fbm(cuv);
          float cover = smoothstep(0.73, 0.92, n + 0.03 * smoothstep(0.0, 0.25, up));
          float shade = smoothstep(0.5, 0.78, fbm(cuv + vec2(0.03, 0.04)));
          vec3 cloudCol = mix(vec3(0.55, 0.66, 0.86), vec3(1.35, 1.33, 1.30), shade);
          float horizonFade = smoothstep(-0.02, 0.10, d.y);
          col = mix(col, cloudCol, cover * 0.92 * horizonFade);
          float sunDot = max(dot(d, normalize(uSun)), 0.0);
          col += vec3(1.6, 1.35, 0.95) * pow(sunDot, 400.0) * 1.4;
          col += vec3(0.25, 0.22, 0.16) * pow(sunDot, 6.0) * 0.35;
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
  }, [clouds, sun])
  return (
    <mesh material={material} renderOrder={-10} frustumCulled={false}>
      <sphereGeometry args={[1400, 48, 24]} />
    </mesh>
  )
}
