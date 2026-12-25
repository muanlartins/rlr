import { useMemo } from "react"
import { BackSide, ShaderMaterial } from "three"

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
