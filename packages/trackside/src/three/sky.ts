import * as THREE from 'three';
import type { VenueStyle } from '../style';

/** Unit vector towards the sun (three.js axes: Y up). */
export function sunDirection(style: VenueStyle) {
  const el = THREE.MathUtils.degToRad(style.sunElevationDeg);
  const az = THREE.MathUtils.degToRad(style.sunAzimuthDeg);
  return new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
}

/**
 * Gradient sky dome with a sun disc and glow (day, golden hour) or stars (night). It follows
 * the camera, ignores fog and never writes depth, so it costs one cheap full-screen pass.
 */
export function buildSky(style: VenueStyle) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTop: { value: new THREE.Color(style.skyTop) },
      uHorizon: { value: new THREE.Color(style.skyHorizon) },
      uSunDir: { value: sunDirection(style) },
      uSun: { value: new THREE.Color(style.sunDisc) },
      uStars: { value: style.stars ? 1 : 0 },
      uDisc: { value: style.night ? 0 : 1 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z = gl_Position.w; // always at the far plane
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop, uHorizon, uSunDir, uSun;
      uniform float uStars, uDisc;
      varying vec3 vDir;
      float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uTop, pow(h, 0.55));
        float s = max(dot(d, uSunDir), 0.0);
        col += uDisc * (uSun * pow(s, 900.0) * 3.0 + uSun * pow(s, 12.0) * 0.35);
        if (uStars > 0.5 && d.y > 0.05) {
          vec3 cell = floor(d * 260.0);
          float star = step(0.9965, hash(cell));
          col += vec3(star) * smoothstep(0.05, 0.4, d.y) * 0.9;
        }
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 16), mat);
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  return sky;
}
