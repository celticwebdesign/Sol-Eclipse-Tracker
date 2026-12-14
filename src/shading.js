// Shader patches for MeshStandardMaterial:
//  - shadowCone: darkens the surface inside a shadow cast by another body (true umbra/penumbra
//    geometry, done per pixel). With `red`, the umbra is coppery, like a totally eclipsed Moon lit
//    by sunlight bent through Earth's atmosphere.
//  - nightLights: shows an emissive map (city lights) only on the night side.
import * as THREE from 'three';

export function patchMaterial(material, { shadow = false, red = false, night = false, dayOnly = false, uniforms = null } = {}) {
  const u = uniforms || {
    uO: { value: new THREE.Vector3() }, // caster centre (world)
    uD: { value: new THREE.Vector3(1, 0, 0) }, // shadow direction (world, unit)
    uR0: { value: 1 }, // caster radius
    uRs: { value: 696 }, // Sun radius
    uDist: { value: 150000 }, // Sun → caster distance
    uOn: { value: 0 },
    uSunW: { value: new THREE.Vector3(1, 0, 0) }, // direction to the Sun (world)
  };
  material.userData.shadeUniforms = u;
  // Each variant needs its own compiled program (Three.js caches by onBeforeCompile's source text).
  material.customProgramCacheKey = () => `shade:${shadow}:${red}:${night}:${dayOnly}`;
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNormal;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNormal = normalize(mat3(modelMatrix) * objectNormal);');
    let frag = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vWPos;
varying vec3 vWNormal;
uniform vec3 uO; uniform vec3 uD; uniform float uR0; uniform float uRs; uniform float uDist; uniform float uOn;
uniform vec3 uSunW;`);
    if (night) {
      frag = frag.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
float dayness = dot(normalize(vWNormal), normalize(uSunW));
totalEmissiveRadiance *= 1.0 - smoothstep(-0.12, 0.06, dayness);`);
    }
    if (dayOnly) {
      // Fade out on the night side (daytime imagery over the night-lights globe).
      frag = frag.replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
diffuseColor.a *= smoothstep(-0.08, 0.06, dot(normalize(vWNormal), normalize(uSunW)));`);
    }
    if (shadow) {
      frag = frag.replace('#include <opaque_fragment>', `
if (uOn > 0.5) {
  vec3 rel = vWPos - uO;
  float s = dot(rel, uD);
  if (s > 0.0) {
    float r = length(rel - s * uD);
    float rU = uR0 - (uRs - uR0) * s / uDist;
    float rP = uR0 + (uRs + uR0) * s / uDist;
    float inP = 1.0 - smoothstep(abs(rU), rP, r);   // 0 outside the penumbra, 1 at the umbra edge
    float inU = rU > 0.0 ? 1.0 - smoothstep(rU * 0.985, rU * 1.015, r) : 0.0;
    ${red
      ? `outgoingLight *= 1.0 - 0.55 * inP * (1.0 - inU);
    outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.75, 0.24, 0.09) * 0.95, inU);`
      : `outgoingLight *= 1.0 - 0.92 * inP;
    outgoingLight *= 1.0 - 0.97 * inU;`}
  }
}
#include <opaque_fragment>`);
    }
    sh.fragmentShader = frag;
  };
  return u;
}

/** Up to 8 shadow casters on one surface (moon shadows on a planet). Sunlight direction is shared. */
export const MAX_CASTERS = 8;
export function patchMulti(material) {
  const u = {
    uCO: { value: Array.from({ length: MAX_CASTERS }, () => new THREE.Vector3()) },
    uCR: { value: new Array(MAX_CASTERS).fill(0) },
    uCDist: { value: new Array(MAX_CASTERS).fill(1) },
    uCN: { value: 0 },
    uCD: { value: new THREE.Vector3(1, 0, 0) },
    uCRs: { value: 1 },
  };
  material.customProgramCacheKey = () => 'shade:multi';
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWPos;
uniform vec3 uCO[${MAX_CASTERS}]; uniform float uCR[${MAX_CASTERS}]; uniform float uCDist[${MAX_CASTERS}];
uniform int uCN; uniform vec3 uCD; uniform float uCRs;`)
      .replace('#include <opaque_fragment>', `
for (int i = 0; i < ${MAX_CASTERS}; i++) {
  if (i >= uCN) break;
  vec3 rel = vWPos - uCO[i];
  float s = dot(rel, uCD);
  if (s <= 0.0) continue;
  float r = length(rel - s * uCD);
  float rU = uCR[i] - (uCRs - uCR[i]) * s / uCDist[i];
  float rP = uCR[i] + (uCRs + uCR[i]) * s / uCDist[i];
  float inP = 1.0 - smoothstep(abs(rU), rP, r);
  float inU = rU > 0.0 ? 1.0 - smoothstep(rU * 0.97, rU * 1.03, r) : 0.0;
  outgoingLight *= (1.0 - 0.9 * inP) * (1.0 - 0.97 * inU);
}
#include <opaque_fragment>`);
  };
  return u;
}
