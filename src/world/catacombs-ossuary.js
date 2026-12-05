import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// The ossuary walls of the Catacombs, all generated in code and seeded:
// - bone ends: a shader on the chamber walls packs knobby long-bone ends into
//   rough, wavy layers. It is computed per pixel, so it never repeats, and it
//   works out each knob's slope, so the flashlight catches real relief.
// - skulls: real 3D skulls in several shape variants (jaw or none, teeth or
//   none, cracked, different sockets), set into wavy bands, each one sized,
//   tilted, turned, sunk and stained differently.
// - loose bones for the piles on the floor.

const SKULL_RADIUS = 0.1;
// sRGB palette of old bone: ivory, yellowed, tan, brown, grey, dark.
const BONE_TONES = ["#a8936c", "#957a4e", "#7d6340", "#5e4830", "#706a5d", "#463826"];

export function createRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

const between = (random, [min, max]) => min + random() * (max - min);

// Smooth 3D value noise, for lumpy, mottled skulls.
function noise3(x, y, z, salt) {
  const hash = (i, j, k) => {
    let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(k, 1274126177) + Math.imul(salt, 2246822519);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const fade = (v) => v * v * (3 - 2 * v);
  const u = fade(x - xi);
  const v = fade(y - yi);
  const w = fade(z - zi);
  const lerp = (a, b, f) => a + (b - a) * f;
  const plane = (k) => lerp(
    lerp(hash(xi, yi, zi + k), hash(xi + 1, yi, zi + k), u),
    lerp(hash(xi, yi + 1, zi + k), hash(xi + 1, yi + 1, zi + k), u),
    v,
  );
  return lerp(plane(0), plane(1), w);
}
const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// A stained bone colour: two palette tones mixed, darker toward the floor,
// with random grime. `variety` 0 gives every bone the same tone.
export function boneTone(random, y, look, target = new THREE.Color()) {
  const pick = () => BONE_TONES[Math.floor(random() * (BONE_TONES.length - 1))];
  const base = new THREE.Color(BONE_TONES[1]);
  target.set(pick()).lerp(new THREE.Color(pick()), random());
  target.lerp(base, 1 - look.colorVariety);
  const floor = 1 - 0.5 * look.floorDarkening * (1 - smoothstep(0, 1.4, y));
  const grime = 1 - random() * 0.35 * look.grime;
  return target.multiplyScalar(floor * grime);
}

// ---------- skull shapes ----------

// One skull variant, facing +z, about 18cm across. The geometry carries the
// shape (cranium, brow, cheekbones, dished sockets, jaw or none, cracks);
// the variant's shader draws the sockets, nose and teeth crisply on top.
function createSkullGeometry(random) {
  const geometry = new THREE.SphereGeometry(1, 28, 20);
  const position = geometry.attributes.position;
  const colors = new Float32Array(position.count * 3);
  const base = new Float32Array(position.count * 3);
  const shape = {
    width: 0.8 + random() * 0.08,
    height: 0.98 + random() * 0.1,
    depth: 1.02 + random() * 0.12,
    socketX: 0.41 + random() * 0.05,
    socketY: 0.1 + random() * 0.08,
    socketW: 0.21 + random() * 0.05,
    socketH: 0.19 + random() * 0.06,
    socketTilt: 0.1 + random() * 0.3, // outer corners droop
    socketPower: 2 + random() * 1.6, // 2 = oval, higher = squarer
    noseW: 0.07 + random() * 0.03,
    brow: 0.05 + random() * 0.05,
    cheek: 0.05 + random() * 0.05,
    jaw: random() < 0.45,
    teeth: random() < 0.7 ? 0.4 + random() * 0.6 : 0, // share of teeth left
    damage: random() < 0.4 ? {
      x: (random() - 0.5) * 1.2,
      y: 0.35 + random() * 0.5,
      z: -0.3 + random() * 0.8,
      radius: 0.2 + random() * 0.2,
      depth: 0.12 + random() * 0.18,
    } : null,
  };
  const gauss = (v, w) => Math.exp(-(v * v) / (w * w));
  const salt = Math.floor(random() * 100000);
  const vertex = new THREE.Vector3();
  for (let index = 0; index < position.count; index += 1) {
    vertex.fromBufferAttribute(position, index);
    const { x, y, z } = vertex;
    vertex.toArray(base, index * 3);
    const front = smoothstep(0.1, 0.8, z);
    let X = x * shape.width;
    let Y = y * shape.height;
    let Z = z * shape.depth;
    // Cranium high and to the back; the face narrower and flatter below.
    Y += 0.08 * smoothstep(-0.2, 0.6, y) * (1 - front * 0.5);
    const low = smoothstep(0.0, -0.9, y);
    X *= 1 - 0.34 * low;
    Z -= 0.1 * low * front;
    // Temples dip in behind the eyes.
    X *= 1 - 0.09 * gauss(y - 0.1, 0.25) * gauss(z - 0.45, 0.3);
    // Flat face plane.
    const plane = 0.7 * shape.depth;
    if (Z > plane && y < 0.4) Z = plane + (Z - plane) * 0.3;
    // Brow ridge above the sockets, cheekbones beside the nose.
    Z += shape.brow * gauss(y - shape.socketY - shape.socketH - 0.04, 0.07) * front * (1 - 0.5 * Math.abs(x));
    [-1, 1].forEach((side) => {
      X += side * shape.cheek * gauss(x - side * 0.55, 0.2) * gauss(y + 0.12, 0.13) * front;
      // Sockets dish in; their dark comes from the shader.
      const dx = (x - side * shape.socketX) / (shape.socketW * 1.25);
      const dy = (y - shape.socketY) / (shape.socketH * 1.25);
      Z -= 0.3 * front * Math.max(0, 1 - (dx * dx + dy * dy));
    });
    Z -= 0.18 * front * gauss(x, shape.noseW * 1.4) * gauss(y + 0.2, 0.12);
    if (shape.jaw) {
      // A lower jaw: the face carries on down to a chin.
      const chin = front * smoothstep(-0.55, -0.95, y);
      Y -= 0.16 * chin;
      Z += 0.04 * chin;
    } else if (y < -0.6) {
      Y = THREE.MathUtils.lerp(Y, -0.64 * shape.height, 0.7);
    }
    let dark = 0;
    if (shape.damage) {
      const { damage } = shape;
      const distance = Math.hypot(x - damage.x, y - damage.y, z - damage.z);
      const hole = 1 - smoothstep(damage.radius * 0.6, damage.radius, distance);
      X *= 1 - damage.depth * hole;
      Y *= 1 - damage.depth * hole;
      Z *= 1 - damage.depth * hole;
      dark = hole * 0.85;
    }
    // Lumpy, uneven bone rather than a smooth shell.
    const lump = 1 + 0.035 * (noise3(x * 3, y * 3, z * 3, salt) - 0.5) + 0.015 * (noise3(x * 9, y * 9, z * 9, salt + 1) - 0.5);
    position.setXYZ(index, X * lump, Y * lump, Z * lump);
    // Stains: mottled, darker underneath and in the eye dishes.
    const mottle = 0.62 + 0.45 * noise3(x * 2.2 + 5, y * 2.2, z * 2.2, salt + 2);
    const under = 0.7 + 0.3 * smoothstep(-1, 0.4, y);
    const shade = (1 - dark) * mottle * under * (0.9 + random() * 0.12);
    colors[index * 3] = shade;
    colors[index * 3 + 1] = shade * 0.97;
    colors[index * 3 + 2] = shade * 0.92;
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute("skullBase", new THREE.BufferAttribute(base, 3));
  geometry.scale(SKULL_RADIUS, SKULL_RADIUS, SKULL_RADIUS);
  geometry.computeVertexNormals();
  return { geometry, shape };
}

// The dark openings, drawn per pixel from the undeformed sphere position so
// their edges stay sharp (two sockets, the nasal cavity, the teeth row), then
// the dirt: each skull (seeded by where it sits) gets its own stains, tint,
// hairline cracks, flaking weathered patches, and grime packed into the
// sockets, nose and jaw.
const SKULL_PARS_GLSL = /* glsl */ `
varying vec3 vSkullBase;
varying float vSkullSeed;
uniform vec4 skullSocket;
uniform vec2 skullSocketShape;
uniform vec2 skullFace;
uniform float skullGrime;
float skullRough = 0.68;

float skullHash3( vec3 p ) {
  p = fract( p * 0.3183099 + 0.1 );
  p *= 17.0;
  return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
}

float skullNoise( vec3 x ) {
  vec3 i = floor( x );
  vec3 f = fract( x );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix(
    mix(
      mix( skullHash3( i ), skullHash3( i + vec3( 1.0, 0.0, 0.0 ) ), f.x ),
      mix( skullHash3( i + vec3( 0.0, 1.0, 0.0 ) ), skullHash3( i + vec3( 1.0, 1.0, 0.0 ) ), f.x ),
      f.y
    ),
    mix(
      mix( skullHash3( i + vec3( 0.0, 0.0, 1.0 ) ), skullHash3( i + vec3( 1.0, 0.0, 1.0 ) ), f.x ),
      mix( skullHash3( i + vec3( 0.0, 1.0, 1.0 ) ), skullHash3( i + vec3( 1.0, 1.0, 1.0 ) ), f.x ),
      f.y
    ),
    f.z
  );
}
`;

const SKULL_FACE_GLSL = /* glsl */ `
{
  vec3 b = vSkullBase;
  float seed = vSkullSeed;
  float front = smoothstep( 0.1, 0.8, b.z );
  float holes = 0.0;
  float hollows = 0.0;
  for ( int k = 0; k < 2; k ++ ) {
    float side = k == 0 ? - 1.0 : 1.0;
    vec2 d = vec2( b.x - side * skullSocket.x, b.y - skullSocket.y );
    float c = cos( skullSocketShape.x * side );
    float s = sin( skullSocketShape.x * side );
    vec2 r = vec2( d.x * c - d.y * s, d.x * s + d.y * c ) / skullSocket.zw;
    float e = pow( abs( r.x ), skullSocketShape.y ) + pow( abs( r.y ), skullSocketShape.y );
    holes = max( holes, 1.0 - smoothstep( 0.7, 1.0, e ) );
    // A soft shadow ring just outside each socket, and grime beyond it.
    holes = max( holes, 0.35 * ( 1.0 - smoothstep( 1.0, 1.8, e ) ) );
    hollows = max( hollows, 1.0 - smoothstep( 1.0, 3.2, e ) );
  }
  float ny = b.y + 0.2;
  float noseHalf = skullFace.x * ( 0.45 + max( 0.0, - ny ) * 6.0 );
  float noseX = abs( b.x ) / max( noseHalf, 0.01 );
  float noseY = abs( ny ) / 0.13;
  float nose = ( 1.0 - smoothstep( 0.75, 1.0, noseX ) ) * ( 1.0 - smoothstep( 0.75, 1.0, noseY ) );
  holes = max( holes, nose );
  hollows = max( hollows, ( 1.0 - smoothstep( 1.0, 2.6, noseX ) ) * ( 1.0 - smoothstep( 1.0, 2.2, noseY ) ) );
  float row = 1.0 - smoothstep( 0.6, 1.0, abs( b.y + 0.5 ) / 0.07 );
  row *= 1.0 - smoothstep( 0.32, 0.42, abs( b.x ) );
  float tooth = fract( b.x * 13.0 + 0.5 );
  float gaps = 1.0 - smoothstep( 0.12, 0.2, min( tooth, 1.0 - tooth ) );
  float lost = step( skullFace.y, fract( sin( floor( b.x * 13.0 + 0.5 ) * 91.7 ) * 437.5 ) );
  holes = max( holes, row * max( gaps * 0.85, lost * 0.9 ) );
  // Teeth, jaw and the underside of the face hold the most dirt.
  hollows = max( hollows, 1.0 - smoothstep( - 0.75, - 0.3, b.y ) );
  hollows *= front;

  float stain = skullNoise( b * 2.6 + seed * 31.0 );
  float blot = skullNoise( b * 6.5 + seed * 17.0 );
  float grain = skullNoise( b * 42.0 + seed * 5.0 );
  // Hairline cracks where a noise field crosses its midline, only in places.
  float crackField = skullNoise( b * 4.5 + seed * 9.0 );
  float crack = 1.0 - smoothstep( 0.0, 0.022, abs( crackField - 0.5 ) );
  crack *= smoothstep( 0.5, 0.7, skullNoise( b * 1.8 + 3.0 + seed * 11.0 ) );
  // Flaking, weathered patches on about two skulls in three: pale and pitted.
  float weather = smoothstep( 0.64, 0.82, skullNoise( b * 4.2 + seed * 23.0 ) ) * step( 0.33, fract( seed * 7.13 ) );
  float pits = step( 0.7, skullNoise( b * 60.0 + seed * 3.0 ) ) * weather;

  // Each skull its own tone: yellowed, grey-green, brown, or bleached.
  float pickTone = fract( seed * 13.1 );
  vec3 tint = pickTone < 0.3 ? vec3( 1.0, 0.9, 0.72 )
    : pickTone < 0.55 ? vec3( 0.86, 0.9, 0.82 )
    : pickTone < 0.8 ? vec3( 0.88, 0.74, 0.58 )
    : vec3( 1.08, 1.04, 0.96 );
  vec3 color = diffuseColor.rgb * tint;
  float dirt = clamp( 0.15 + stain * 0.5 + hollows * 0.75 + ( 1.0 - smoothstep( - 0.95, 0.25, b.y ) ) * 0.3, 0.0, 1.0 );
  dirt *= clamp( skullGrime * mix( 0.55, 1.25, fract( seed * 3.7 ) ), 0.0, 1.6 );
  vec3 grime = fract( seed * 5.3 ) < 0.6 ? vec3( 0.36, 0.27, 0.17 ) : vec3( 0.32, 0.32, 0.26 );
  color *= mix( vec3( 1.0 ), grime, clamp( dirt, 0.0, 1.0 ) * 0.85 );
  color = mix( color, color * 1.25 + vec3( 0.03 ), weather * 0.5 * ( 0.6 + 0.6 * grain ) );
  color *= 1.0 - pits * 0.55;
  color *= 1.0 - crack * 0.7 * min( skullGrime, 1.5 );
  color *= ( 0.76 + 0.32 * blot ) * ( 0.84 + 0.22 * grain );
  diffuseColor.rgb = color * ( 1.0 - 0.93 * holes * front );
  skullRough = clamp( 0.6 + 0.28 * weather + 0.12 * dirt, 0.0, 1.0 );
}
`;

function createSkullMaterial(shape, look) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68 });
  const uniforms = {
    skullSocket: { value: new THREE.Vector4(shape.socketX, shape.socketY, shape.socketW, shape.socketH) },
    skullSocketShape: { value: new THREE.Vector2(shape.socketTilt, shape.socketPower) },
    skullFace: { value: new THREE.Vector2(shape.noseW, shape.teeth) },
    skullGrime: { value: look.grime },
  };
  material.customProgramCacheKey = () => "ossuary-skull";
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 skullBase;\nvarying vec3 vSkullBase;\nvarying float vSkullSeed;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
vSkullBase = skullBase;
#ifdef USE_INSTANCING
  vSkullSeed = fract( sin( dot( instanceMatrix[ 3 ].xyz, vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 );
#else
  vSkullSeed = 0.5;
#endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${SKULL_PARS_GLSL}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${SKULL_FACE_GLSL}`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = skullRough;");
  };
  return material;
}

export function createSkullVariants(random, count, look) {
  return Array.from({ length: Math.max(1, count) }, () => {
    const { geometry, shape } = createSkullGeometry(random);
    return { geometry, material: createSkullMaterial(shape, look) };
  });
}

// Draws every placed skull: one InstancedMesh per variant and group (one
// group per chamber, so a chamber out of view is culled as a whole).
export function buildSkullMeshes(root, variants, placements) {
  const groups = new Map();
  placements.forEach((placement) => {
    const key = `${placement.group}|${placement.variant}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(placement);
  });
  const matrix = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  const meshes = [];
  groups.forEach((list, key) => {
    const { geometry, material } = variants[Number(key.split("|")[1])];
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    list.forEach((placement, index) => {
      matrix.compose(placement.position, placement.quaternion, scale.setScalar(placement.scale));
      mesh.setMatrixAt(index, matrix);
      mesh.setColorAt(index, placement.color);
    });
    mesh.name = "ossuary-skulls";
    mesh.userData.group = list[0].group;
    mesh.computeBoundingSphere();
    root.add(mesh);
    meshes.push(mesh);
  });
  return meshes;
}

// ---------- skull bands ----------

// lines: walls of the chambers, each { key, faces: [{ face, start, end,
//   inward, leftCorner, rightCorner, group }] } with start/end measured
//   along the wall. surfacePoint(face, along, y) gives the rock surface.
// avoid(face, along, y) is true where a skull must not go (candle niches).
export function placeWallSkulls({ lines, seed, look, surfacePoint, avoid }) {
  const placements = [];
  const euler = new THREE.Euler(0, 0, 0, "YXZ");
  lines.forEach((line) => {
    const random = createRandom(hashString(line.key) ^ seed);
    const bands = [];
    const count = Math.round(between(random, look.skullBands));
    const layouts = { 1: [1.1], 2: [0.55, 1.5], 3: [0.42, 1.12, 1.88], 4: [0.38, 0.95, 1.55, 2.12] };
    (layouts[count] ?? layouts[3]).forEach((base) => bands.push({
      base: base + (random() - 0.5) * 0.16,
      amp: 0.05 + random() * 0.1,
      freq: 0.7 + random() * 1.6,
      phase: random() * 6.28,
    }));
    if (random() < look.crownChance) bands.push({ base: 2.5, amp: 0.02, freq: 1.3, phase: random() * 6.28 });

    const start = Math.min(...line.faces.map((entry) => entry.start));
    const end = Math.max(...line.faces.map((entry) => entry.end));
    const place = (along, y, random) => {
      const entry = line.faces.find((candidate) => along >= candidate.start && along < candidate.end);
      // Draw the skull's own random numbers first, so skipped slots never
      // shift the ones after them.
      const roll = Array.from({ length: 9 }, () => random());
      if (!entry) return;
      const local = along - (entry.start + entry.end) / 2;
      if (entry.leftCorner && along - entry.start < 0.17) return;
      if (entry.rightCorner && entry.end - along < 0.17) return;
      if (avoid(entry.face, local, y)) return;
      const v = look.skullVariety;
      const scale = 1 + (roll[0] - 0.5) * 0.32 * v;
      const sink = (roll[1] - 0.45) * 0.1 * v;
      const position = surfacePoint(entry.face, local, y)
        .addScaledVector(entry.inward, 0.035 * scale + sink);
      euler.set(
        (roll[2] - 0.5) * 0.5 * v,
        Math.atan2(entry.inward.x, entry.inward.z) + (roll[3] - 0.5) * 0.8 * v,
        (roll[4] - 0.5) * 0.6 * v,
      );
      const toneRandom = createRandom(Math.floor(roll[5] * 4294967296));
      placements.push({
        variant: Math.floor(roll[6] * look.variants),
        position,
        quaternion: new THREE.Quaternion().setFromEuler(euler),
        scale,
        color: boneTone(toneRandom, y, look),
        group: entry.group,
      });
    };

    bands.forEach((band) => {
      let along = start + random() * 0.1;
      // Bounded even if skullSpacing is set to 0.
      for (let slots = 0; along < end && slots < 2000; slots += 1) {
        const spacing = Math.max(0.05, between(random, look.skullSpacing));
        const y = band.base + Math.sin(along * band.freq + band.phase) * band.amp + (random() - 0.5) * 0.08;
        if (random() >= look.skullGaps) place(along, y, random);
        else Array.from({ length: 9 }, () => random());
        along += spacing;
      }
    });
    // A few skulls set alone among the bones, off the bands.
    line.faces.forEach((entry) => {
      const strays = Math.floor(random() * (look.straySkulls + 1));
      for (let i = 0; i < strays; i += 1) {
        const along = entry.start + 0.2 + random() * (entry.end - entry.start - 0.4);
        const y = 0.3 + random() * 2.1;
        const clear = bands.every((band) => Math.abs(y - band.base) > 0.2);
        if (clear) place(along, y, random);
        else Array.from({ length: 9 }, () => random());
      }
    });
  });
  return placements;
}

// ---------- loose bones ----------

// A long bone: a slightly bowed, tapering shaft with a knobbed head at one
// end and a two-lobed knuckle at the other.
export function createBoneGeometry(random, length) {
  const thickness = 0.018 + random() * 0.01;
  const shaft = new THREE.CylinderGeometry(thickness * 0.85, thickness, length, 7, 3);
  const position = shaft.attributes.position;
  const bow = (random() - 0.5) * 0.04;
  for (let i = 0; i < position.count; i += 1) {
    const y = position.getY(i) / length;
    position.setX(i, position.getX(i) + bow * (1 - 4 * y * y));
  }
  // Ends flare into lumpy knuckles rather than balls; some are snapped off.
  const end = (y, lobes) => Array.from({ length: lobes }, (_, index) => {
    const knob = new THREE.SphereGeometry(thickness * (1.15 + random() * 0.35), 7, 5);
    knob.scale(1, 0.75 + random() * 0.3, 0.8 + random() * 0.3);
    const spread = lobes === 1 ? 0 : (index - (lobes - 1) / 2) * thickness * 1.3;
    knob.translate(spread + (random() - 0.5) * thickness * 0.4, y, (random() - 0.5) * thickness * 0.6);
    return knob;
  });
  const parts = [shaft, ...end(length / 2, random() < 0.5 ? 1 : 2)];
  if (random() < 0.8) parts.push(...end(-length / 2, 2));
  const bone = mergeGeometries(parts);
  bone.computeVertexNormals();
  return bone;
}

// ---------- the bone-end wall shader ----------

export function createBoneWallMaterial(seed, look) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.8 });
  const uniforms = {
    boneSeed: { value: (seed % 1000) + 0.37 },
    boneVariety: { value: look.boneVariety },
    boneColorVariety: { value: look.colorVariety },
    boneGrime: { value: look.grime },
    boneFloorDark: { value: look.floorDarkening },
    boneRelief: { value: look.boneRelief },
  };
  material.userData.uniforms = uniforms;
  material.customProgramCacheKey = () => "ossuary-bone-wall";
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vBoneUv;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvBoneUv = uv;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${BONE_FIELD_GLSL}`)
      .replace("#include <map_fragment>", "#include <map_fragment>\nboneField( vBoneUv );\ndiffuseColor.rgb = boneColor;")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = boneRough;")
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${BONE_NORMAL_GLSL}`);
  };
  return material;
}

// uv = (metres along the wall, metres above the floor).
const BONE_FIELD_GLSL = /* glsl */ `
varying vec2 vBoneUv;
uniform float boneSeed;
uniform float boneVariety;
uniform float boneColorVariety;
uniform float boneGrime;
uniform float boneFloorDark;
uniform float boneRelief;

vec3 boneColor;
vec2 boneGrad;
float boneRough;

float boneHash( vec2 p ) {
  p = fract( p * vec2( 123.34, 456.21 ) + boneSeed * 0.731 );
  p += dot( p, p + 45.32 );
  return fract( p.x * p.y );
}

float boneNoise( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  vec2 u = f * f * ( 3.0 - 2.0 * f );
  return mix(
    mix( boneHash( i ), boneHash( i + vec2( 1.0, 0.0 ) ), u.x ),
    mix( boneHash( i + vec2( 0.0, 1.0 ) ), boneHash( i + vec2( 1.0, 1.0 ) ), u.x ),
    u.y
  );
}

float boneFbm( vec2 p ) {
  float value = 0.0;
  float amplitude = 0.5;
  for ( int k = 0; k < 4; k ++ ) {
    value += amplitude * boneNoise( p );
    p = p * 2.03 + 7.1;
    amplitude *= 0.5;
  }
  return value;
}

const float BONE_W = 0.054; // spacing of bone ends along a layer, metres
const float BONE_H = 0.047; // height of a layer, metres

vec3 bonePalette( float t ) {
  vec3 ivory = vec3( 0.44, 0.36, 0.23 );
  vec3 yellowed = vec3( 0.36, 0.26, 0.13 );
  vec3 brown = vec3( 0.2, 0.13, 0.07 );
  vec3 grey = vec3( 0.29, 0.27, 0.23 );
  vec3 c = t < 0.4 ? mix( ivory, yellowed, t / 0.4 )
    : t < 0.72 ? mix( yellowed, brown, ( t - 0.4 ) / 0.32 )
    : mix( grey, ivory, ( t - 0.72 ) / 0.28 );
  return mix( vec3( 0.37, 0.29, 0.16 ), c, boneColorVariety );
}

void boneField( vec2 p ) {
  // How much wall one pixel covers: fade the bone ends to their average
  // where they would shimmer (far away).
  float footprint = length( fwidth( p ) );
  float fade = smoothstep( 0.016, 0.036, footprint );

  // Layers rise and fall gently along the wall instead of running straight.
  float wave = sin( p.x * 0.9 + boneSeed ) * 0.45
    + ( boneNoise( vec2( p.x * 0.7, boneSeed * 3.1 ) ) - 0.5 ) * 1.6;
  float qy = p.y / BONE_H + wave;
  float rowBase = floor( qy );

  float bestD = 1e9;
  vec2 bestDiff = vec2( 0.0 );
  vec2 bestCell = vec2( 0.0 );
  float bestR = 1.0;
  for ( int j = - 1; j <= 1; j ++ ) {
    float row = rowBase + float( j );
    // Each layer is packed a little looser or tighter, and slid sideways.
    float stretch = 1.0 + ( boneHash( vec2( row, 9.1 ) ) - 0.5 ) * 0.35 * boneVariety;
    float qx = p.x / ( BONE_W * stretch ) + boneHash( vec2( row, 3.7 ) ) * 17.0;
    float colBase = floor( qx );
    for ( int i = - 1; i <= 1; i ++ ) {
      vec2 cell = vec2( colBase + float( i ), row );
      vec2 jitter = vec2( boneHash( cell ), boneHash( cell + 17.7 ) ) - 0.5;
      vec2 seedQ = cell + 0.5 + jitter * vec2( 0.55, 0.22 ) * boneVariety;
      vec2 diff = vec2( ( qx - seedQ.x ) * BONE_W * stretch, ( qy - seedQ.y ) * BONE_H );
      float size = boneHash( cell + 11.3 );
      float radius = BONE_W * 0.62 * mix( 0.95, mix( 0.72, 1.12, size ), boneVariety );
      float angle = atan( diff.y, diff.x );
      // Knobby, lobed ends rather than circles.
      float lobes = 1.0 + boneVariety * (
        0.16 * cos( 2.0 * angle + size * 6.283 )
        + 0.08 * cos( 3.0 * angle + boneHash( cell + 3.3 ) * 6.283 )
      );
      float d = length( diff ) / ( radius * lobes );
      if ( d < bestD ) {
        bestD = d;
        bestDiff = diff;
        bestCell = cell;
        bestR = radius * lobes;
      }
    }
  }

  float id = boneHash( bestCell + 5.5 );
  float missing = step( id, 0.012 + 0.04 * boneVariety ); // fallen out: a dark hole
  float broken = step( 0.06, id ) * step( id, 0.06 + 0.09 * boneVariety ); // snapped flat
  float inside = ( 1.0 - smoothstep( 0.86, 1.0, bestD ) ) * ( 1.0 - missing );
  float dome = sqrt( max( 1.0 - bestD * bestD, 0.0 ) );
  // A chipped notch out of some rims.
  float chipAngle = boneHash( bestCell + 8.8 ) * 6.283;
  float chip = step( boneHash( bestCell + 9.9 ), 0.25 * boneVariety )
    * smoothstep( 0.75, 0.95, cos( atan( bestDiff.y, bestDiff.x ) - chipAngle ) )
    * smoothstep( 0.45, 0.8, bestD );
  inside *= 1.0 - chip;
  // A thin shadow line between layers.
  float seam = abs( fract( qy ) - 0.5 ) * 2.0;
  inside *= 1.0 - 0.6 * smoothstep( 0.82, 1.0, seam ) * step( 0.3, bestD );

  float len = max( length( bestDiff ), 1e-5 );
  float slope = - bestD / max( dome, 0.2 );
  vec2 grad = slope * ( bestDiff / len ) / bestR;
  if ( broken > 0.5 && dome > 0.5 ) grad = vec2( 0.0 );
  // Some ends sit proud, some sunk back: tilt the whole knob a touch.
  grad += ( vec2( boneHash( bestCell + 21.0 ), boneHash( bestCell + 22.0 ) ) - 0.5 ) * 6.0 * boneVariety;
  boneGrad = grad * inside * ( 1.0 - fade );

  vec3 bone = bonePalette( boneHash( bestCell + 2.2 ) );
  // Whole layers run a little lighter or darker: rough strata.
  bone *= 0.82 + 0.3 * boneHash( vec2( bestCell.y, 41.0 ) );
  bone *= mix( 0.45, 1.0, smoothstep( 0.0, 0.85, dome ) ); // rims fall into shadow
  bone *= 0.78 + 0.22 * boneNoise( p * 300.0 ); // porous grain
  if ( broken > 0.5 ) {
    // A snapped shaft: paler break with the dark marrow hollow showing.
    bone = mix( bone, vec3( 0.46, 0.39, 0.27 ), 0.35 );
    bone *= mix( 0.25, 1.0, smoothstep( 0.22, 0.42, bestD ) );
  }
  vec3 gap = vec3( 0.018, 0.013, 0.009 );
  vec3 near = mix( gap, bone, inside );
  // Seen from afar: the average bone colour, with soft horizontal strata.
  vec3 far = bonePalette( 0.45 ) * 0.36 * ( 0.55 + 0.7 * boneNoise( vec2( p.x * 18.0, qy * 0.9 ) ) );
  vec3 c = mix( near, far, fade );

  // Grime: broad blotches, damp streaks from above, dark toward the floor,
  // and pale mineral crust.
  float blotch = boneFbm( p * 1.6 + boneSeed );
  c *= mix( 1.0, mix( 0.45, 1.15, blotch ), clamp( boneGrime, 0.0, 2.0 ) * 0.55 );
  float streak = boneNoise( vec2( p.x * 4.0 + boneNoise( p * 2.0 ) * 1.5, p.y * 0.4 + boneSeed ) );
  c *= 1.0 - min( boneGrime, 2.0 ) * 0.22 * smoothstep( 0.6, 0.9, streak ) * smoothstep( 1.0, 2.6, p.y );
  c *= mix( 1.0 - 0.6 * boneFloorDark, 1.0, smoothstep( 0.0, 1.4, p.y ) );
  float mineral = smoothstep( 0.66, 0.86, boneFbm( p * 3.3 + 41.0 ) );
  c = mix( c, vec3( 0.38, 0.37, 0.33 ), mineral * 0.3 * min( boneGrime, 2.0 ) );

  boneColor = c;
  boneRough = mix( 1.0, 0.66 + 0.22 * boneNoise( p * 90.0 ), inside * ( 1.0 - fade ) );
}
`;

// Tilt the surface normal by the bone ends' slope (tangent frame from screen
// derivatives, so the geometry needs no tangents).
const BONE_NORMAL_GLSL = /* glsl */ `
{
  vec3 dp1 = dFdx( - vViewPosition );
  vec3 dp2 = dFdy( - vViewPosition );
  vec2 duv1 = dFdx( vBoneUv );
  vec2 duv2 = dFdy( vBoneUv );
  vec3 dp2perp = cross( dp2, normal );
  vec3 dp1perp = cross( normal, dp1 );
  vec3 boneT = dp2perp * duv1.x + dp1perp * duv2.x;
  vec3 boneB = dp2perp * duv1.y + dp1perp * duv2.y;
  float invmax = inversesqrt( max( max( dot( boneT, boneT ), dot( boneB, boneB ) ), 1e-12 ) );
  normal = normalize( normal - boneRelief * ( boneGrad.x * boneT * invmax + boneGrad.y * boneB * invmax ) );
}
`;
