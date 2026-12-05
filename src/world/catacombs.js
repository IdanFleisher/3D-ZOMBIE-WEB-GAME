import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { createGridMap, createGridNavigator } from "./maze.js?v=catacombs";
import {
  boneTone,
  buildSkullMeshes,
  createBoneGeometry,
  createBoneWallMaterial,
  createRandom,
  createSkullVariants,
  placeWallSkulls,
} from "./catacombs-ossuary.js?v=ossuary";
import {
  createFloorTextures,
  createGlowTexture,
  createNicheTexture,
  createRockTexture,
  createStoneTextures,
} from "./catacombs-textures.js?v=ossuary";

// ---------- tuning ----------
export const CATACOMBS_TUNING = {
  // Flashlight and battery
  batteryLife: 90, // seconds of light from a full battery (drains only while on)
  startWithLightOn: false,
  // Optional flashlight tweaks (both off by default = the original beam):
  flashlightSoftRange: 0, // metres: above 0, surfaces nearer than this get a gentler beam (try 2)
  flashlightAimAtCrosshair: false, // true: the beam points at what the crosshair is on
  lowBatteryWarnings: [0.2, 0.08], // battery levels that set off the warning beeps
  batteryPickups: 6, // spare batteries lying in the tunnels
  batteryPickupCharge: 0.5, // share of a full battery each pickup adds
  candleRechargeRate: 0.02, // battery share per second while next to a lit candle
  candleRechargeRadius: 1.9, // metres from a lit candle that count as "next to"
  // How the dead find you
  detectRangeLight: 18, // metres a zombie senses you from with the flashlight on
  detectRangeDark: 5, // ... and with it off
  muzzleRevealTime: 1.2, // seconds a shot keeps you exposed
  muzzleRevealRange: 16, // metres a shot exposes you within
  loseDelay: 2, // seconds a zombie keeps coming after it stops sensing you
  searchTime: 8, // seconds it searches around the last place it sensed you
  searchRadius: 2, // cells around that place it searches
  wanderSpeed: 0.6, // speed multiplier while searching or wandering
  // Candles
  candleCount: 34,
  candleSpacing: 5, // minimum metres between candles
  candleLights: 4, // nearest lit candles that get a real light
  candleSnuffRadius: 1.6, // metres: a zombie this close snuffs a candle
  candleRelight: [18, 30], // seconds before a snuffed candle relights (min, max)
  // Layout and hint
  layoutSeed: null, // null = a new random layout every game; a number always gives that layout (so does ?seed=N)
  extraLoops: 14, // extra openings so the tunnels are not a perfect maze
  sidePockets: 12, // one-cell dead-end pockets off the tunnels
  hintDuration: 7, // seconds the first-visit hint stays up
  // The look of the ossuary chambers (all seeded from layoutSeed)
  ossuary: {
    variants: 10, // different skull shapes
    skullVariety: 1, // 0..1: how much skulls differ in size, tilt, turn and depth
    boneVariety: 1, // 0..1: how much bone ends differ in size, shape, depth, breaks
    colorVariety: 1, // 0..1: ivory to brown to grey, or all one tone at 0
    grime: 1, // 0 = clean bone, 1 = default, 2 = filthy (blotches, damp, crust)
    floorDarkening: 1, // 0..1: how much darker the bones get toward the floor
    boneRelief: 0.02, // metres of knob relief the flashlight picks out
    wallRelief: 0.3, // how much the bone walls bulge, as a share of the rock's
    skullBands: [2, 3], // skull bands per wall (min, max)
    crownChance: 0.5, // chance of a row of skulls topping a wall
    skullSpacing: [0.17, 0.3], // metres between skulls in a band
    skullGaps: 0.12, // chance a band slot is left empty
    straySkulls: 2, // up to this many lone skulls per wall section
    looseBones: 1, // bones in the floor piles: 0 = none, 1 = default, 2 = double
    looseSkulls: 1, // skulls in the floor piles, same scale
    skullDrawDistance: 26, // metres: a chamber's skulls are skipped beyond this (lost in the fog anyway)
  },
};

const CELL = 2.5;
const COLS = 25;
const ROWS = 21;
export const TUNNEL_HEIGHT = 2.75;
// Shared with the other worlds: the player starts at (5, 5) and the exit is
// at (55, 45), so both sit on cells of this 2.5m grid.
const START = { x: 2, z: 2 };
const EXIT_CELL = { x: 22, z: 18 };
// Chamber shapes (half sizes in cells). Where they go depends on the seed;
// FALLBACK_CHAMBERS is used if no spread-out placement is found.
const CHAMBER_SHAPES = [
  { halfX: 2, halfZ: 1 },
  { halfX: 1, halfZ: 1 },
  { halfX: 1, halfZ: 2 },
];
// A layout known to be good, used if a random one ever fails its checks.
const FALLBACK_SEED = 7;
const LAYOUT_RETRIES = 4;
const FALLBACK_CHAMBERS = [
  { x: 12, z: 4, halfX: 2, halfZ: 1 },
  { x: 4, z: 14, halfX: 1, halfZ: 1 },
  { x: 16, z: 12, halfX: 1, halfZ: 2 },
];
const ZOMBIE_STARTS = [[20, 2], [10, 18], [22, 10], [14, 8]];
const DIRECTIONS = [
  { dx: 1, dz: 0 },
  { dx: -1, dz: 0 },
  { dx: 0, dz: 1 },
  { dx: 0, dz: -1 },
];
const FLASHLIGHT = { color: 0xfff0d8, intensity: 70, distance: 30, angle: 0.44, penumbra: 0.5, decay: 1.1 };
const CANDLE_LIGHT = { color: 0xffa65e, intensity: 3.2, distance: 5.5, decay: 2 };
const MUZZLE_LIGHT = { color: 0xffc98a, intensity: 24, distance: 11, decay: 1.5, duration: 0.14 };
const CANDLE_LEDGE_Y = 1.22;
const STAIRS = {
  x0: EXIT_CELL.x * CELL + CELL / 2,
  z: EXIT_CELL.z * CELL,
  steps: 12,
  rise: 0.28,
  run: 0.42,
  end: 64,
  top: 6.4,
};

export const CATACOMBS_LOOK = {
  background: 0x000000,
  fog: 0x000000,
  fogDensity: 0.07,
  floor: 0x050403,
  ceiling: 0x050403,
  hemisphere: { sky: 0x39404f, ground: 0x0b0806, intensity: 0.07 },
  sun: { color: 0x000000, intensity: 0 },
};

export function createCatacombsSystem({
  state,
  scene,
  camera,
  interactionPrompt,
  showObjectiveMessage,
  showBattery,
  onFlashlightToggled,
  onLowBattery,
  onCandleSnuffed,
  layoutSeed: seedOverride = null, // from ?seed=N: fixes the layout
  showLayoutSeed = () => {}, // called with the seed when a game starts, null when leaving
}) {
  const T = CATACOMBS_TUNING;
  const root = new THREE.Group();
  root.name = "catacombs";
  root.visible = false;
  scene.add(root);

  // ---------- layout state ----------
  // Everything below depends on the layout seed and is rebuilt for each new
  // layout. The containers are refilled in place, so the grid map, the
  // navigation and the tests keep valid references across rebuilds.
  const grid = Array.from({ length: ROWS }, () => Array(COLS).fill("#"));
  const chambers = [];
  const openCells = [];
  const faces = [];
  const skullPlacements = [];
  let layoutVersion = 0;
  const map = createGridMap(grid, CELL);
  const gridNav = createGridNavigator(map, { cacheKey: "catacombsPath", getVersion: () => layoutVersion });
  let layoutSeed = null;
  let layoutPlayed = false;
  let newLayoutWanted = true;
  let random = mulberry32(0);
  // The ossuary's own random stream, so its variety never moves candles or
  // batteries.
  let ossuaryRandom = createRandom(0);
  let skullVariants = [];
  let skullMeshes = [];
  let solidsMesh = null;
  const materials = {};
  const layoutGroup = new THREE.Group();
  layoutGroup.name = "catacombs-layout";
  root.add(layoutGroup);

  const catacombsSolids = [];
  const candles = [];
  const candleLights = [];
  const batteries = [];
  const light = { on: false, battery: 1, flickerUntil: 0, flickerLevel: 1, charging: false, closeScale: 1, aimDistance: 0 };
  const warned = new Set();
  const direction = new THREE.Vector3();
  const right = new THREE.Vector3();
  const tempMatrix = new THREE.Matrix4();
  const tempQuaternion = new THREE.Quaternion();
  const tempScale = new THREE.Vector3();
  const tempPosition = new THREE.Vector3();
  const tempColor = new THREE.Color();
  const aimPoint = new THREE.Vector3();
  const lampDirection = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);
  const LED_OFFSET = new THREE.Vector3(0, 0.06, 0);
  const NICHE_DARK = new THREE.Color(0.05, 0.035, 0.025);
  const NICHE_LIT = new THREE.Color(1, 0.72, 0.45);

  let flashlight;
  let flashBounce;
  let muzzleLight;
  let stairLight;
  let candleVisuals;
  let batteryVisuals;
  let gate;
  let revealUntil = 0;
  let muzzleTime = 0;
  let gateOpen = 0;
  let hintShown = false;
  let hintUntil = 0;
  let promptShown = false;
  let hudKey = "";
  let distanceField = null;
  let fieldCell = null;

  // ---------- layout ----------

  function isOpen(x, z) {
    return z >= 0 && z < ROWS && x >= 0 && x < COLS && grid[z][x] !== "#";
  }

  // Every rock face that borders an open cell. dir points from the open cell
  // into the rock.
  function collectCells() {
    openCells.length = 0;
    faces.length = 0;
    for (let z = 0; z < ROWS; z += 1) {
      for (let x = 0; x < COLS; x += 1) {
        if (!isOpen(x, z)) continue;
        openCells.push({ x, z });
        DIRECTIONS.forEach((dir) => {
          if (isOpen(x + dir.dx, z + dir.dz)) return;
          faces.push({ x, z, dir, room: grid[z][x] === "r" });
        });
      }
    }
  }

  function facePoint(face) {
    return {
      x: face.x * CELL + face.dir.dx * CELL / 2,
      z: face.z * CELL + face.dir.dz * CELL / 2,
    };
  }

  function isExitCell(x, z) {
    return x === EXIT_CELL.x && z === EXIT_CELL.z;
  }

  // ---------- build ----------

  // The parts every layout shares. The layout itself is built when the
  // Catacombs are first shown, and again for each new game (buildLayout).
  function buildCatacombs() {
    createMaterials();
    buildFloorAndCeiling();
    buildExit();
    buildLights();
    root.updateMatrixWorld(true);
  }

  function createMaterials() {
    const stone = createStoneTextures(2.5);
    materials.stone = new THREE.MeshStandardMaterial({
      map: stone.map,
      bumpMap: stone.bump,
      bumpScale: 1.6,
      roughness: 0.93,
    });
    materials.bone = createBoneWallMaterial(0, T.ossuary);
    materials.niche = new THREE.MeshBasicMaterial({ map: createNicheTexture(), vertexColors: true, alphaTest: 0.5 });
    materials.wax = new THREE.MeshStandardMaterial({ color: 0xe6dac0, emissive: 0x1c0e04, roughness: 0.55 });
    materials.flame = new THREE.MeshBasicMaterial({ color: 0xffd08a });
    materials.halo = new THREE.PointsMaterial({
      size: 0.8,
      map: createGlowTexture(),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.piles = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
    materials.battery = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.3 });
    materials.led = new THREE.MeshBasicMaterial({ color: 0x5cff8a });
  }

  function chooseSeed() {
    const fixed = Number.isFinite(seedOverride) ? seedOverride : T.layoutSeed;
    if (Number.isFinite(fixed)) return Math.abs(Math.floor(fixed)) >>> 0;
    return 1 + Math.floor(Math.random() * 2147483646);
  }

  // Generates the tunnels for `seed` and builds everything that depends on
  // them: walls, raycast solids, candles, ossuary skulls, bone piles and
  // batteries. A given seed always gives the same result.
  // Builds `seed`, checks the result, and if it fails (or throws) tries a few
  // derived seeds, then the known-good FALLBACK_SEED, so a game never starts
  // on a broken layout. Every step is bounded, so this always returns.
  function buildLayout(seed) {
    const tries = [seed];
    for (let i = 1; i <= LAYOUT_RETRIES; i += 1) tries.push((Math.imul(seed ^ 0x9e3779b9, i * 2 + 1) >>> 0) % 2147483647);
    tries.push(FALLBACK_SEED);
    for (const candidate of tries) {
      let problem;
      try {
        buildLayoutOnce(candidate);
        problem = layoutProblem();
      } catch (error) {
        problem = String(error?.message ?? error);
      }
      if (!problem) {
        if (candidate !== seed) console.warn(`Catacombs seed ${seed} failed its checks; using ${candidate}`);
        return candidate;
      }
      console.warn(`Catacombs seed ${candidate} rejected: ${problem}`);
    }
    return layoutSeed;
  }

  // The rules every layout must meet; returns the first one broken, or null.
  function layoutProblem() {
    if (!isOpen(START.x, START.z) || !isOpen(EXIT_CELL.x, EXIT_CELL.z)) return "start or exit is rock";
    const sides = DIRECTIONS.filter((dir) => isOpen(EXIT_CELL.x + dir.dx, EXIT_CELL.z + dir.dz));
    if (sides.length !== 1 || sides[0].dx !== -1) return "exit is not a west-facing dead end";
    const seen = new Set([`${START.x},${START.z}`]);
    const queue = [START];
    for (let head = 0; head < queue.length; head += 1) {
      DIRECTIONS.forEach((dir) => {
        const x = queue[head].x + dir.dx;
        const z = queue[head].z + dir.dz;
        if (!isOpen(x, z) || seen.has(`${x},${z}`)) return;
        seen.add(`${x},${z}`);
        queue.push({ x, z });
      });
    }
    if (seen.size !== openCells.length) return "some tunnels are unreachable";
    if (chambers.length !== 3 || chambers.some((c) => grid[c.z][c.x] !== "r")) return "chambers missing";
    if (candles.length !== T.candleCount) return `only ${candles.length} candles`;
    if (batteries.length !== T.batteryPickups) return `only ${batteries.length} batteries`;
    return null;
  }

  function buildLayoutOnce(seed) {
    clearLayout();
    layoutSeed = seed;
    random = mulberry32(seed);
    ossuaryRandom = createRandom(Math.imul(seed, 2654435761) ^ 0x05a1a7);
    generateLayout(random, grid, chambers);
    collectCells();
    skullVariants = createSkullVariants(ossuaryRandom, T.ossuary.variants, T.ossuary);
    materials.bone.userData.uniforms.boneSeed.value = (seed % 1000) + 0.37;
    buildWalls();
    buildSolids();
    buildCandles();
    buildWallSkulls();
    buildBonePiles();
    skullMeshes = buildSkullMeshes(layoutGroup, skullVariants, skullPlacements);
    buildBatteries();
    layoutVersion += 1;
    distanceField = null;
    fieldCell = null;
    layoutGroup.updateMatrixWorld(true);
  }

  function clearLayout() {
    layoutGroup.children.slice().forEach((child) => {
      layoutGroup.remove(child);
      child.geometry?.dispose();
      child.dispose?.();
    });
    skullVariants.forEach(({ geometry, material }) => {
      geometry.dispose();
      material.dispose();
    });
    skullVariants = [];
    skullMeshes = [];
    skullPlacements.length = 0;
    candles.length = 0;
    batteries.length = 0;
    candleVisuals = null;
    batteryVisuals = null;
  }

  // Rock faces bulge and dip with noise, so the corridors do not read as grid
  // boxes. Displacement is a function of world position, so faces that
  // continue a flat wall line up; at corners, and where bone wall meets rock,
  // it fades to zero. Bone walls bulge less than raw rock.
  const FACE_U = 6;
  const FACE_V = 6;

  function faceFrame(face) {
    const { x, z, dir } = face;
    const side = { x: -dir.dz, z: dir.dx };
    const continues = (nx, nz) => (
      isOpen(nx, nz) && !isOpen(nx + dir.dx, nz + dir.dz) && (grid[nz][nx] === "r") === face.room
    );
    return {
      side,
      cx: x * CELL + dir.dx * CELL / 2,
      cz: z * CELL + dir.dz * CELL / 2,
      leftFlat: continues(x - side.x, z - side.z),
      rightFlat: continues(x + side.x, z + side.z),
      amplitude: face.room ? T.ossuary.wallRelief : 1,
    };
  }

  function vertexDisplacement(frame, i, y) {
    const s = i / FACE_U - 0.5;
    let envelope = 1;
    if ((i === 0 && !frame.leftFlat) || (i === FACE_U && !frame.rightFlat)) envelope = 0;
    else if ((i === 1 && !frame.leftFlat) || (i === FACE_U - 1 && !frame.rightFlat)) envelope = 0.5;
    const px = frame.cx + frame.side.x * s * CELL;
    const pz = frame.cz + frame.side.z * s * CELL;
    return rockDisplacement(px, y, pz) * envelope * frame.amplitude;
  }

  function createFaceGeometry(face) {
    const { dir } = face;
    const frame = faceFrame(face);
    const { side, cx, cz } = frame;
    const positions = [];
    const uvs = [];
    const indices = [];
    for (let j = 0; j <= FACE_V; j += 1) {
      const y = (j / FACE_V) * TUNNEL_HEIGHT;
      for (let i = 0; i <= FACE_U; i += 1) {
        const s = i / FACE_U - 0.5;
        const px = cx + side.x * s * CELL;
        const pz = cz + side.z * s * CELL;
        const d = vertexDisplacement(frame, i, y);
        positions.push(px + dir.dx * d, y, pz + dir.dz * d);
        uvs.push(px * side.x + pz * side.z, y);
      }
    }
    for (let j = 0; j < FACE_V; j += 1) {
      for (let i = 0; i < FACE_U; i += 1) {
        const a = j * (FACE_U + 1) + i;
        const b = a + 1;
        const c = a + FACE_U + 1;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    return geometry;
  }

  // The point on a face's rock surface `along` metres from its centre and
  // `y` up, matching the displaced mesh.
  function surfacePoint(face, along, y) {
    const frame = faceFrame(face);
    const fi = THREE.MathUtils.clamp((along / CELL + 0.5) * FACE_U, 0, FACE_U - 1e-6);
    const fj = THREE.MathUtils.clamp((y / TUNNEL_HEIGHT) * FACE_V, 0, FACE_V - 1e-6);
    const i = Math.floor(fi);
    const j = Math.floor(fj);
    const tx = fi - i;
    const ty = fj - j;
    const y0 = (j / FACE_V) * TUNNEL_HEIGHT;
    const y1 = ((j + 1) / FACE_V) * TUNNEL_HEIGHT;
    const d = THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(vertexDisplacement(frame, i, y0), vertexDisplacement(frame, i + 1, y0), tx),
      THREE.MathUtils.lerp(vertexDisplacement(frame, i, y1), vertexDisplacement(frame, i + 1, y1), tx),
      ty,
    );
    return new THREE.Vector3(
      frame.cx + frame.side.x * along + face.dir.dx * d,
      y,
      frame.cz + frame.side.z * along + face.dir.dz * d,
    );
  }

  function buildWalls() {
    const groups = { stone: [], bone: [] };
    faces.forEach((face) => {
      // The exit cell's east face is the iron gate.
      if (isExitCell(face.x, face.z) && face.dir.dx === 1) return;
      groups[face.room ? "bone" : "stone"].push(createFaceGeometry(face));
    });
    [[groups.stone, materials.stone, "catacombs-walls"], [groups.bone, materials.bone, "catacombs-ossuary"]]
      .forEach(([list, material, name]) => {
        if (!list.length) return;
        const merged = mergeVertices(mergeGeometries(list), 1e-3);
        merged.computeVertexNormals();
        list.forEach((geometry) => geometry.dispose());
        const mesh = new THREE.Mesh(merged, material);
        mesh.name = name;
        layoutGroup.add(mesh);
      });
  }

  function buildFloorAndCeiling() {
    const minX = -CELL / 2;
    const maxX = STAIRS.x0;
    const minZ = -CELL / 2;
    const maxZ = (ROWS - 1) * CELL + CELL / 2;
    const floorTextures = createFloorTextures(4.5);
    const floor = new THREE.Mesh(
      meterPlane(minX, maxX, minZ, maxZ, 0, true),
      new THREE.MeshStandardMaterial({
        map: floorTextures.map,
        bumpMap: floorTextures.bump,
        bumpScale: 1.4,
        roughness: 0.88,
      }),
    );
    floor.name = "catacombs-floor";
    root.add(floor);

    const rock = createRockTexture(3);
    const ceiling = new THREE.Mesh(
      meterPlane(minX, maxX, minZ, maxZ, TUNNEL_HEIGHT, false),
      new THREE.MeshStandardMaterial({ map: rock, bumpMap: rock, bumpScale: 1.2, roughness: 0.95 }),
    );
    ceiling.name = "catacombs-ceiling";
    root.add(ceiling);
    catacombsSolids.push(ceiling);
  }

  // Invisible boxes for weapon raycasts: one per rock cell that borders a
  // tunnel. (Raycasts ignore visibility.)
  function buildSolids() {
    const boxes = [];
    for (let z = 0; z < ROWS; z += 1) {
      for (let x = 0; x < COLS; x += 1) {
        if (isOpen(x, z)) continue;
        if (!DIRECTIONS.some((dir) => isOpen(x + dir.dx, z + dir.dz))) continue;
        const box = new THREE.BoxGeometry(CELL, TUNNEL_HEIGHT, CELL);
        box.translate(x * CELL, TUNNEL_HEIGHT / 2, z * CELL);
        boxes.push(box);
      }
    }
    const geometry = mergeGeometries(boxes);
    boxes.forEach((box) => box.dispose());
    // One persistent mesh, so the weapons' wall list never goes stale.
    if (!solidsMesh) {
      solidsMesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
      solidsMesh.visible = false;
      solidsMesh.name = "catacombs-solids";
      root.add(solidsMesh);
      catacombsSolids.push(solidsMesh);
    } else {
      solidsMesh.geometry.dispose();
      solidsMesh.geometry = geometry;
    }
  }

  function chooseCandleSites() {
    const candidates = faces.filter((face) => !isExitCell(face.x, face.z));
    shuffle(candidates, random);
    // One candle always burns beside the start, so the first view is not black.
    const startFace = candidates.find((face) => face.x === START.x && face.z === START.z && face.dir.dx === -1)
      ?? candidates.find((face) => face.x === START.x && face.z === START.z);
    const sites = startFace ? [startFace] : [];
    for (const face of candidates) {
      if (sites.length >= T.candleCount) break;
      const point = facePoint(face);
      const spaced = sites.every((site) => {
        const other = facePoint(site);
        return Math.hypot(point.x - other.x, point.z - other.z) >= T.candleSpacing;
      });
      if (spaced) sites.push(face);
    }
    return sites;
  }

  function buildCandles() {
    const sites = chooseCandleSites();
    const ledges = [];
    const niches = [];
    const wax = [];
    sites.forEach((face, index) => {
      const point = facePoint(face);
      const inward = { x: -face.dir.dx, z: -face.dir.dz };
      const yaw = Math.atan2(inward.x, inward.z);
      const ledge = new THREE.BoxGeometry(0.46, 0.06, 0.26);
      ledge.rotateY(yaw);
      ledge.translate(point.x + inward.x * 0.1, CANDLE_LEDGE_Y - 0.03, point.z + inward.z * 0.1);
      ledges.push(ledge);
      const niche = new THREE.PlaneGeometry(0.54, 0.8);
      niche.rotateY(yaw);
      niche.translate(point.x + inward.x * 0.095, CANDLE_LEDGE_Y + 0.4, point.z + inward.z * 0.095);
      niches.push(niche);

      const height = 0.12 + random() * 0.12;
      const base = new THREE.Vector3(point.x + inward.x * 0.16, CANDLE_LEDGE_Y, point.z + inward.z * 0.16);
      wax.push({ position: base, height, radius: 1 });
      // A shorter, burnt-out stub beside about half of them.
      if (random() < 0.5) {
        const offset = (random() < 0.5 ? -1 : 1) * 0.12;
        wax.push({
          position: base.clone().add(new THREE.Vector3(-inward.z * offset, 0, inward.x * offset)),
          height: 0.05 + random() * 0.06,
          radius: 0.85,
        });
      }
      const flame = base.clone().setY(CANDLE_LEDGE_Y + height + 0.012);
      candles.push({
        index,
        face,
        position: flame,
        lightPosition: flame.clone().add(new THREE.Vector3(inward.x * 0.35, 0.1, inward.z * 0.35)),
        lit: true,
        glow: 1,
        flicker: 1,
        relightAt: 0,
        phase: random() * 20,
        distance: 0,
      });
    });

    const ledgeMesh = new THREE.Mesh(mergeGeometries(ledges), materials.stone);
    ledgeMesh.name = "candle-ledges";
    layoutGroup.add(ledgeMesh);

    const nicheGeometry = mergeGeometries(niches);
    const nicheColors = new Float32Array(nicheGeometry.attributes.position.count * 3);
    nicheGeometry.setAttribute("color", new THREE.BufferAttribute(nicheColors, 3));
    const nicheMesh = new THREE.Mesh(nicheGeometry, materials.niche);
    nicheMesh.name = "candle-niches";
    layoutGroup.add(nicheMesh);

    const waxGeometry = new THREE.CylinderGeometry(0.034, 0.04, 1, 8);
    waxGeometry.translate(0, 0.5, 0);
    const waxMesh = new THREE.InstancedMesh(waxGeometry, materials.wax, wax.length);
    wax.forEach((stick, index) => {
      tempMatrix.compose(stick.position, tempQuaternion.identity(), tempScale.set(stick.radius, stick.height, stick.radius));
      waxMesh.setMatrixAt(index, tempMatrix);
    });
    waxMesh.name = "candle-wax";
    layoutGroup.add(waxMesh);

    const flameGeometry = new THREE.SphereGeometry(0.02, 8, 6);
    flameGeometry.scale(1, 2.4, 1);
    flameGeometry.translate(0, 0.045, 0);
    const flameMesh = new THREE.InstancedMesh(flameGeometry, materials.flame, candles.length);
    flameMesh.name = "candle-flames";
    layoutGroup.add(flameMesh);

    const haloPositions = new Float32Array(candles.length * 3);
    candles.forEach((candle, index) => candle.position.toArray(haloPositions, index * 3));
    const haloGeometry = new THREE.BufferGeometry();
    haloGeometry.setAttribute("position", new THREE.BufferAttribute(haloPositions, 3));
    haloGeometry.translate(0, 0.05, 0);
    haloGeometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(candles.length * 3), 3));
    const halos = new THREE.Points(haloGeometry, materials.halo);
    halos.name = "candle-halos";
    layoutGroup.add(halos);
    candleVisuals = { nicheColors, nicheGeometry, flameMesh, halos };
  }

  function chamberOf(face) {
    const nearest = chambers.reduce((best, chamber) => (
      Math.hypot(chamber.x - face.x, chamber.z - face.z) < Math.hypot(best.x - face.x, best.z - face.z) ? chamber : best
    ));
    return nearest.name;
  }

  // Skull bands along each chamber wall. Faces on one straight wall share a
  // line, so bands run on across them.
  function buildWallSkulls() {
    const lines = new Map();
    faces.filter((face) => face.room).forEach((face) => {
      const { dir } = face;
      const plane = dir.dx !== 0 ? face.x * CELL + dir.dx * CELL / 2 : face.z * CELL + dir.dz * CELL / 2;
      const key = `${dir.dx},${dir.dz}@${plane}`;
      const frame = faceFrame(face);
      const centre = frame.cx * frame.side.x + frame.cz * frame.side.z;
      if (!lines.has(key)) lines.set(key, { key, faces: [] });
      lines.get(key).faces.push({
        face,
        start: centre - CELL / 2,
        end: centre + CELL / 2,
        inward: new THREE.Vector3(-dir.dx, 0, -dir.dz),
        leftCorner: !frame.leftFlat,
        rightCorner: !frame.rightFlat,
        group: chamberOf(face),
      });
    });
    const niches = new Set(candles.map((candle) => candle.face));
    skullPlacements.push(...placeWallSkulls({
      lines: [...lines.values()],
      seed: layoutSeed,
      look: { ...T.ossuary, variants: skullVariants.length },
      surfacePoint,
      // Keep clear of candle niches.
      avoid: (face, along, y) => niches.has(face) && Math.abs(along) < 0.42 && y > 0.95 && y < 1.8,
    }));
  }

  // Bones and skulls heaped against the walls of the chambers and dead ends.
  // The main random stream is drawn exactly as before (pile spots, counts),
  // so batteries keep their places; extra variety comes from ossuaryRandom.
  function buildBonePiles() {
    const look = T.ossuary;
    const parts = [];
    const boneColor = new THREE.Color();
    const addPart = (geometry, color) => {
      const count = geometry.attributes.position.count;
      const colors = new Float32Array(count * 3);
      for (let i = 0; i < count; i += 1) color.toArray(colors, i * 3);
      geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      parts.push(geometry);
    };
    const addBone = (cx, cz, layer, length, tilt, yaw, ox, oz) => {
      const bone = createBoneGeometry(ossuaryRandom, length);
      bone.rotateZ(Math.PI / 2 + (tilt - 0.5) * 0.4);
      bone.rotateY(yaw * Math.PI);
      bone.translate(cx + (ox - 0.5) * 0.5, 0.03 + layer * 0.025, cz + (oz - 0.5) * 0.5);
      addPart(bone, boneTone(ossuaryRandom, 0.2, look, boneColor).multiplyScalar(0.42 + ossuaryRandom() * 0.3));
    };
    const deadEnds = new Set(openCells
      .filter(({ x, z }) => DIRECTIONS.filter((dir) => isOpen(x + dir.dx, z + dir.dz)).length === 1)
      .map(({ x, z }) => `${x},${z}`));
    const sites = faces.filter((face) => (
      (face.room || deadEnds.has(`${face.x},${face.z}`))
      && !isExitCell(face.x, face.z)
      && !(face.x === START.x && face.z === START.z)
    ));
    shuffle(sites, random);
    const euler = new THREE.Euler();
    sites.slice(0, 26).forEach((face) => {
      const point = facePoint(face);
      const inward = { x: -face.dir.dx, z: -face.dir.dz };
      const along = (random() - 0.5) * 1.4;
      const cx = point.x + inward.x * 0.38 - inward.z * along;
      const cz = point.z + inward.z * 0.38 + inward.x * along;
      const bones = 4 + Math.floor(random() * 5);
      for (let i = 0; i < bones; i += 1) {
        const draws = [random(), random(), random(), random(), random(), random(), random()];
        if (i < bones * Math.min(look.looseBones, 1)) addBone(cx, cz, i, 0.28 + draws[0] * 0.2, draws[1], draws[2], draws[3], draws[4]);
      }
      const extra = Math.round(bones * Math.max(0, look.looseBones - 1));
      for (let i = 0; i < extra; i += 1) {
        addBone(cx, cz, bones + i, 0.28 + ossuaryRandom() * 0.2, ossuaryRandom(), ossuaryRandom(), ossuaryRandom(), ossuaryRandom());
      }
      const skulls = Math.floor(random() * 3);
      const skullCount = Math.round(skulls * look.looseSkulls);
      for (let i = 0; i < Math.max(skulls, skullCount); i += 1) {
        const draws = i < skulls ? [random(), random(), random(), random()] : [ossuaryRandom(), ossuaryRandom(), ossuaryRandom(), ossuaryRandom()];
        if (i >= skullCount) continue;
        // Lying on the floor: some face up, some rolled on their side.
        euler.set(
          -0.25 + (ossuaryRandom() - 0.5) * 0.8,
          draws[0] * Math.PI * 2,
          ossuaryRandom() < 0.35 ? (ossuaryRandom() < 0.5 ? -1.2 : 1.2) : (ossuaryRandom() - 0.5) * 0.5,
          "YXZ",
        );
        const scale = 0.9 + ossuaryRandom() * 0.25;
        skullPlacements.push({
          variant: Math.floor(ossuaryRandom() * skullVariants.length),
          position: new THREE.Vector3(cx + (draws[1] - 0.5) * 0.4, 0.07 * scale + i * 0.06, cz + (draws[2] - 0.5) * 0.4),
          quaternion: new THREE.Quaternion().setFromEuler(euler),
          scale,
          color: boneTone(ossuaryRandom, 0.1, look),
          group: "piles",
        });
      }
    });
    if (!parts.length) return;
    const mesh = new THREE.Mesh(mergeGeometries(parts), materials.piles);
    parts.forEach((part) => part.dispose());
    mesh.name = "bone-piles";
    layoutGroup.add(mesh);
  }

  function chooseBatterySites() {
    const sides = (cell) => DIRECTIONS.filter((dir) => isOpen(cell.x + dir.dx, cell.z + dir.dz)).length;
    const far = (cell) => Math.abs(cell.x - START.x) + Math.abs(cell.z - START.z) > 4;
    const fine = (cell) => grid[cell.z][cell.x] === "." && !isExitCell(cell.x, cell.z) && far(cell);
    const deadEnds = openCells.filter((cell) => fine(cell) && sides(cell) === 1);
    const others = openCells.filter((cell) => fine(cell) && sides(cell) > 1);
    shuffle(deadEnds, random);
    shuffle(others, random);
    const chosen = [];
    for (const cell of [...deadEnds, ...others]) {
      if (chosen.length >= T.batteryPickups) break;
      if (chosen.every((other) => Math.abs(other.x - cell.x) + Math.abs(other.z - cell.z) >= 5)) chosen.push(cell);
    }
    return chosen;
  }

  function buildBatteries() {
    const colored = (geometry, hex) => {
      const color = new THREE.Color(hex);
      const colors = new Float32Array(geometry.attributes.position.count * 3);
      for (let i = 0; i < geometry.attributes.position.count; i += 1) color.toArray(colors, i * 3);
      geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      return geometry;
    };
    const body = colored(new THREE.CylinderGeometry(0.055, 0.055, 0.2, 12), 0x2d4a2c);
    const band = colored(new THREE.CylinderGeometry(0.057, 0.057, 0.05, 12), 0xc9a640);
    const cap = colored(new THREE.CylinderGeometry(0.02, 0.02, 0.03, 8), 0xd8c48a);
    cap.translate(0, 0.115, 0);
    const geometry = mergeGeometries([body, band, cap]);
    geometry.rotateZ(Math.PI / 2);
    const sites = chooseBatterySites();
    const bodies = new THREE.InstancedMesh(geometry, materials.battery, sites.length);
    bodies.name = "battery-pickups";
    const leds = new THREE.InstancedMesh(new THREE.SphereGeometry(0.014, 6, 4), materials.led, sites.length);
    leds.name = "battery-leds";
    sites.forEach((cell) => {
      const position = new THREE.Vector3(
        cell.x * CELL + (random() - 0.5) * 0.8,
        0.056,
        cell.z * CELL + (random() - 0.5) * 0.8,
      );
      batteries.push({ cell, position, yaw: random() * Math.PI, taken: false, phase: random() * 3 });
    });
    layoutGroup.add(bodies, leds);
    batteryVisuals = { bodies, leds };
  }

  function quad(points, uvs) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(points.flatMap((p) => [p.x, p.y, p.z]), 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs.flat(), 2));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.computeVertexNormals();
    return geometry;
  }

  // The way out: an iron portcullis at the end of the exit cell, and a stone
  // stair climbing toward a pale light.
  function buildExit() {
    const stoneMaterial = materials.stone;
    const { x0, z, steps, rise, run, end, top } = STAIRS;
    const zA = z - CELL / 2;
    const zB = z + CELL / 2;
    const climb = steps * rise;
    const stepGeometries = [];
    for (let i = 0; i < steps; i += 1) {
      const height = rise * (i + 1);
      const step = new THREE.BoxGeometry(run, height, CELL);
      step.translate(x0 + run * (i + 0.5), height / 2, z);
      stepGeometries.push(step);
    }
    const landingStart = x0 + run * steps;
    const landing = new THREE.BoxGeometry(end - landingStart, climb, CELL);
    landing.translate((landingStart + end) / 2, climb / 2, z);
    stepGeometries.push(landing);
    root.add(new THREE.Mesh(mergeGeometries(stepGeometries), stoneMaterial));

    const V = (x, y, zz) => new THREE.Vector3(x, y, zz);
    const sideA = quad([V(x0, 0, zA), V(end, 0, zA), V(end, top, zA), V(x0, top, zA)], [[x0, 0], [end, 0], [end, top], [x0, top]]);
    const sideB = quad([V(end, 0, zB), V(x0, 0, zB), V(x0, top, zB), V(end, top, zB)], [[-end, 0], [-x0, 0], [-x0, top], [-end, top]]);
    root.add(new THREE.Mesh(mergeGeometries([sideA, sideB]), stoneMaterial));
    const roof = quad(
      [V(x0, TUNNEL_HEIGHT, zA), V(end, top, zA), V(end, top, zB), V(x0, TUNNEL_HEIGHT, zB)],
      [[x0, zA], [end, zA], [end, zB], [x0, zB]],
    );
    root.add(new THREE.Mesh(roof, new THREE.MeshStandardMaterial({ color: 0x2a231c, roughness: 0.95 })));

    // Pale night air at the top of the stair.
    const sky = new THREE.Mesh(
      quad([V(end, climb, zA), V(end, climb, zB), V(end, top, zB), V(end, top, zA)], [[0, 0], [1, 0], [1, 1], [0, 1]]),
      new THREE.MeshBasicMaterial({ color: 0x0b0f16 }),
    );
    sky.name = "exit-sky";
    root.add(sky);

    // The portcullis: iron bars, crossbars and spikes, sliding up into the rock.
    const bars = [];
    const barCount = 9;
    for (let i = 0; i < barCount; i += 1) {
      const bz = zA + 0.2 + (i / (barCount - 1)) * (CELL - 0.4);
      const bar = new THREE.CylinderGeometry(0.028, 0.028, TUNNEL_HEIGHT - 0.06, 8);
      bar.translate(0, TUNNEL_HEIGHT / 2 + 0.03, bz);
      bars.push(bar);
      const spike = new THREE.ConeGeometry(0.045, 0.14, 8);
      spike.rotateX(Math.PI);
      spike.translate(0, 0.07, bz);
      bars.push(spike);
    }
    [0.45, 1.5, 2.45].forEach((y) => {
      const cross = new THREE.BoxGeometry(0.07, 0.07, CELL - 0.3);
      cross.translate(0, y, z);
      bars.push(cross);
    });
    const ironMaterial = new THREE.MeshStandardMaterial({ color: 0x3a302a, metalness: 0.85, roughness: 0.5 });
    const portcullis = new THREE.Mesh(mergeGeometries(bars), ironMaterial);
    portcullis.position.x = x0;
    portcullis.name = "exit-gate";
    root.add(portcullis);
    const posts = [zA + 0.1, zB - 0.1].map((pz) => {
      const post = new THREE.BoxGeometry(0.26, TUNNEL_HEIGHT, 0.2);
      post.translate(x0 - 0.05, TUNNEL_HEIGHT / 2, pz);
      return post;
    });
    root.add(new THREE.Mesh(mergeGeometries(posts), ironMaterial));
    gate = { portcullis, sky };
  }

  function buildLights() {
    flashlight = new THREE.SpotLight(
      FLASHLIGHT.color,
      0,
      FLASHLIGHT.distance,
      FLASHLIGHT.angle,
      FLASHLIGHT.penumbra,
      FLASHLIGHT.decay,
    );
    flashlight.name = "flashlight";
    root.add(flashlight, flashlight.target);
    // A little spill around the lamp, so the walls beside you show too.
    flashBounce = new THREE.PointLight(FLASHLIGHT.color, 0, 4.5, 2);
    root.add(flashBounce);
    muzzleLight = new THREE.PointLight(MUZZLE_LIGHT.color, 0, MUZZLE_LIGHT.distance, MUZZLE_LIGHT.decay);
    muzzleLight.name = "muzzle-flash";
    root.add(muzzleLight);
    for (let i = 0; i < T.candleLights; i += 1) {
      const candleLight = new THREE.PointLight(CANDLE_LIGHT.color, 0, CANDLE_LIGHT.distance, CANDLE_LIGHT.decay);
      candleLight.name = "candle-light";
      root.add(candleLight);
      candleLights.push(candleLight);
    }
    stairLight = new THREE.PointLight(0xa9c2ff, 0, 11, 1.4);
    stairLight.position.set(STAIRS.end - 1.2, STAIRS.steps * STAIRS.rise + 1.8, STAIRS.z);
    root.add(stairLight);
  }

  // ---------- flashlight and battery ----------

  function isLightOn() {
    return light.on && light.battery > 0;
  }

  function toggleFlashlight() {
    if (!state.running || state.paused || state.theme !== "catacombs") return false;
    hidePrompt();
    if (!light.on && light.battery <= 0) {
      onFlashlightToggled(false);
      showObjectiveMessage("The battery is dead");
      return false;
    }
    light.on = !light.on;
    onFlashlightToggled(light.on);
    return true;
  }

  function updateBattery(dt) {
    if (isLightOn()) light.battery = Math.max(0, light.battery - dt / T.batteryLife);
    const near = nearestLitCandle(state.player);
    light.charging = Boolean(near && near.distance < T.candleRechargeRadius) && light.battery < 1;
    if (light.charging) light.battery = Math.min(1, light.battery + T.candleRechargeRate * dt);

    T.lowBatteryWarnings.forEach((level) => {
      if (light.battery > level + 0.05) warned.delete(level);
      else if (light.battery <= level && isLightOn() && !warned.has(level)) {
        warned.add(level);
        onLowBattery();
      }
    });
    if (light.on && light.battery <= 0) {
      light.on = false;
      onFlashlightToggled(false);
      showObjectiveMessage("The flashlight died");
    }
  }

  // Distance from `origin` along `dir` to the first rock, floor or ceiling,
  // up to `max` metres (a cheap march through the grid).
  function surfaceDistance(origin, dir, max) {
    for (let t = 0.05; t < max; t += 0.05) {
      const x = origin.x + dir.x * t;
      const y = origin.y + dir.y * t;
      const z = origin.z + dir.z * t;
      if (y <= 0 || y >= TUNNEL_HEIGHT || map.isSolid(Math.round(x / CELL), Math.round(z / CELL))) return t;
    }
    return max;
  }

  function updateFlashlight(dt = 1) {
    // Below 10% the lamp browns out and stutters.
    let level = 1;
    if (light.battery < 0.1) {
      if (state.time >= light.flickerUntil) {
        light.flickerUntil = state.time + 0.05 + Math.random() * 0.35;
        light.flickerLevel = Math.random() < 0.25 ? 0.05 + Math.random() * 0.25 : 0.75 + Math.random() * 0.25;
      }
      level = light.flickerLevel * (0.5 + light.battery * 5);
    }
    const on = isLightOn();
    camera.getWorldDirection(direction);
    right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    if (state.cameraMode === "third") {
      // Held by the player, pointing where the camera looks.
      tempPosition.copy(state.player).addScaledVector(right, 0.28);
      tempPosition.y -= 0.2;
      tempPosition.x += direction.x * 0.3;
      tempPosition.z += direction.z * 0.3;
    } else {
      tempPosition.copy(camera.position).addScaledVector(right, 0.18).addScaledVector(UP, -0.2);
    }
    // By default the beam shines straight ahead from the lamp. Optionally it
    // aims at whatever the crosshair is on (so up close it lands where you
    // look, not below it), and/or eases down on surfaces nearer than the
    // soft range so they stay about as bright as at that range.
    const range = T.flashlightSoftRange;
    const aimAtCrosshair = T.flashlightAimAtCrosshair;
    let distance = Infinity;
    lampDirection.copy(direction);
    if (aimAtCrosshair) {
      const aim = surfaceDistance(camera.position, direction, 12);
      aimPoint.copy(camera.position).addScaledVector(direction, aim);
      lampDirection.copy(aimPoint).sub(tempPosition);
      const length = Math.max(lampDirection.length(), 0.05);
      lampDirection.divideScalar(length);
      if (aim < 12) distance = length;
    } else if (range > 0) {
      const hit = surfaceDistance(tempPosition, direction, range + 0.5);
      if (hit < range + 0.5) distance = hit;
    }
    light.aimDistance = distance;
    const target = range > 0 && distance < range
      ? (Math.max(distance, 0.15) / range) ** (FLASHLIGHT.decay * 0.95)
      : 1;
    light.closeScale += (target - light.closeScale) * Math.min(1, dt * 12);
    flashlight.intensity = on ? FLASHLIGHT.intensity * level * light.closeScale : 0;
    flashBounce.intensity = on ? 1.4 * level * light.closeScale : 0;
    flashlight.position.copy(tempPosition);
    flashlight.target.position.copy(tempPosition).addScaledVector(lampDirection, 10);
    flashBounce.position.copy(tempPosition)
      .addScaledVector(lampDirection, Number.isFinite(distance) ? Math.min(0.7, distance * 0.5) : 0.7);
  }

  // Firing lights the tunnel for a moment and gives your position away.
  function revealPlayer(weapon) {
    if (state.theme !== "catacombs" || weapon === "knife") return;
    revealUntil = state.time + T.muzzleRevealTime;
    muzzleTime = MUZZLE_LIGHT.duration;
    camera.getWorldDirection(direction);
    muzzleLight.position.copy(camera.position).addScaledVector(direction, 0.9);
  }

  function updateMuzzle(dt) {
    muzzleTime = Math.max(0, muzzleTime - dt);
    muzzleLight.intensity = MUZZLE_LIGHT.intensity * (muzzleTime / MUZZLE_LIGHT.duration) ** 1.5;
  }

  function updateHud() {
    const percent = Math.ceil(light.battery * 100);
    const key = `${percent}|${isLightOn()}|${light.charging}`;
    if (key === hudKey) return;
    hudKey = key;
    showBattery({ level: light.battery, on: isLightOn(), charging: light.charging });
  }

  // ---------- candles ----------

  function nearestLitCandle(position) {
    let best = null;
    candles.forEach((candle) => {
      if (!candle.lit) return;
      const distance = Math.hypot(candle.position.x - position.x, candle.position.z - position.z);
      if (!best || distance < best.distance) best = { candle, distance };
    });
    return best;
  }

  function snuffCandle(candle) {
    candle.lit = false;
    const [min, max] = T.candleRelight;
    candle.relightAt = state.time + min + Math.random() * (max - min);
    onCandleSnuffed(candle.position);
  }

  function zombieNear(position, radius) {
    return state.modelZombies.some((zombie) => (
      zombie.group.visible
      && Math.hypot(zombie.group.position.x - position.x, zombie.group.position.z - position.z) < radius
    ));
  }

  // A zombie brushing past puts the flame out; it relights later, once
  // nothing is standing over it.
  function updateCandleStates(dt) {
    candles.forEach((candle) => {
      if (candle.lit && zombieNear(candle.position, T.candleSnuffRadius)) snuffCandle(candle);
      if (!candle.lit && state.time >= candle.relightAt) {
        if (zombieNear(candle.position, T.candleSnuffRadius * 1.5)) candle.relightAt = state.time + 3;
        else candle.lit = true;
      }
      candle.glow = candle.lit ? Math.min(1, candle.glow + dt * 1.2) : Math.max(0, candle.glow - dt * 7);
    });
  }

  function updateCandleVisuals(time) {
    const { nicheColors, nicheGeometry, flameMesh, halos } = candleVisuals;
    const haloColors = halos.geometry.attributes.color;
    candles.forEach((candle, index) => {
      const sputter = candle.glow < 1 && candle.lit ? 0.6 + Math.random() * 0.4 : 1;
      candle.flicker = (0.84 + Math.sin(time * 9.3 + candle.phase) * 0.1 + Math.sin(time * 23.7 + candle.phase * 2) * 0.06) * sputter;
      const brightness = candle.glow * candle.flicker;
      const size = brightness > 0.02 ? 0.75 + brightness * 0.35 : 0;
      tempMatrix.compose(
        candle.position,
        tempQuaternion.setFromAxisAngle(UP, Math.sin(time * 5 + candle.phase) * 0.2),
        tempScale.set(size, size * (0.9 + Math.sin(time * 17 + candle.phase) * 0.12), size),
      );
      flameMesh.setMatrixAt(index, tempMatrix);
      tempColor.setRGB(1, 0.62, 0.3).multiplyScalar(brightness * 0.55);
      tempColor.toArray(haloColors.array, index * 3);
      tempColor.copy(NICHE_DARK).lerp(NICHE_LIT, brightness);
      for (let corner = 0; corner < 4; corner += 1) tempColor.toArray(nicheColors, (index * 4 + corner) * 3);
    });
    flameMesh.instanceMatrix.needsUpdate = true;
    haloColors.needsUpdate = true;
    nicheGeometry.attributes.color.needsUpdate = true;
  }

  // Only the nearest lit candles get real lights. Each fades out as it nears
  // the cutoff, so lights hand over between candles without popping.
  function updateCandleLights() {
    const viewer = camera.position;
    const ranked = candles.filter((candle) => candle.glow > 0.01);
    ranked.forEach((candle) => {
      candle.distance = Math.hypot(candle.position.x - viewer.x, candle.position.z - viewer.z);
    });
    ranked.sort((a, b) => a.distance - b.distance);
    const cutoff = ranked[candleLights.length]?.distance ?? Infinity;
    candleLights.forEach((candleLight, index) => {
      const candle = ranked[index];
      if (!candle) {
        candleLight.intensity = 0;
        return;
      }
      const fade = Number.isFinite(cutoff) ? THREE.MathUtils.clamp((cutoff - candle.distance) / 2, 0, 1) : 1;
      candleLight.position.copy(candle.lightPosition);
      candleLight.intensity = CANDLE_LIGHT.intensity * candle.glow * candle.flicker * fade;
    });
  }

  // Skulls in chambers the fog has swallowed are not drawn at all.
  function updateSkullVisibility() {
    const { x, z } = camera.position;
    skullMeshes.forEach((mesh) => {
      const chamber = chambers.find((candidate) => candidate.name === mesh.userData.group);
      if (!chamber) return;
      const minX = (chamber.x - chamber.halfX) * CELL - CELL / 2;
      const maxX = (chamber.x + chamber.halfX) * CELL + CELL / 2;
      const minZ = (chamber.z - chamber.halfZ) * CELL - CELL / 2;
      const maxZ = (chamber.z + chamber.halfZ) * CELL + CELL / 2;
      const dx = Math.max(minX - x, 0, x - maxX);
      const dz = Math.max(minZ - z, 0, z - maxZ);
      mesh.visible = Math.hypot(dx, dz) < T.ossuary.skullDrawDistance;
    });
  }

  // ---------- batteries and exit ----------

  function updateBatteries(time) {
    const { bodies, leds } = batteryVisuals;
    batteries.forEach((battery, index) => {
      if (!battery.taken && Math.hypot(battery.position.x - state.player.x, battery.position.z - state.player.z) < 1.1) {
        battery.taken = true;
        light.battery = Math.min(1, light.battery + T.batteryPickupCharge);
        showObjectiveMessage(`Battery +${Math.round(T.batteryPickupCharge * 100)}%`);
      }
      const shown = battery.taken ? 0 : 1;
      tempMatrix.compose(
        battery.position,
        tempQuaternion.setFromAxisAngle(UP, battery.yaw),
        tempScale.setScalar(shown),
      );
      bodies.setMatrixAt(index, tempMatrix);
      // A tiny charge light that blinks, just enough to spot in the dark.
      const blink = Math.sin(time * 3 + battery.phase) > 0.6 ? 1 : 0;
      tempPosition.copy(battery.position).add(LED_OFFSET);
      tempMatrix.compose(tempPosition, tempQuaternion.identity(), tempScale.setScalar(shown * blink));
      leds.setMatrixAt(index, tempMatrix);
    });
    bodies.instanceMatrix.needsUpdate = true;
    leds.instanceMatrix.needsUpdate = true;
  }

  function updateGate(dt) {
    const target = state.exitUnlocked ? 1 : 0;
    gateOpen = THREE.MathUtils.lerp(gateOpen, target, 1 - Math.exp(-dt * 1.6));
    if (Math.abs(gateOpen - target) < 0.002) gateOpen = target;
    gate.portcullis.position.y = gateOpen * (TUNNEL_HEIGHT - 0.3);
    stairLight.intensity = 1.2 + gateOpen * 14;
    gate.sky.material.color.setRGB(0.04 + gateOpen * 0.5, 0.06 + gateOpen * 0.58, 0.09 + gateOpen * 0.75);
  }

  // ---------- prompt ----------

  function showPrompt(text) {
    interactionPrompt.textContent = text;
    interactionPrompt.classList.add("visible");
    promptShown = true;
  }

  function hidePrompt() {
    if (!promptShown) return;
    interactionPrompt.classList.remove("visible");
    promptShown = false;
  }

  function updateHint() {
    if (!hintShown) {
      hintShown = true;
      hintUntil = state.time + T.hintDuration;
      showPrompt("F: flashlight. Light draws the dead.");
    }
    if (promptShown && state.time >= hintUntil) hidePrompt();
  }

  // ---------- zombies ----------

  // Grid steps from the player's cell to every open cell; walls never move,
  // so it is rebuilt only when the player changes cell.
  function getDistanceField() {
    const cell = map.worldToCell(state.player);
    if (distanceField && fieldCell && fieldCell.x === cell.x && fieldCell.z === cell.z) return distanceField;
    const start = gridNav.nearestOpenCell(cell);
    distanceField = new Int16Array(COLS * ROWS).fill(-1);
    distanceField[start.z * COLS + start.x] = 0;
    const queue = [start];
    for (let head = 0; head < queue.length; head += 1) {
      const current = queue[head];
      const steps = distanceField[current.z * COLS + current.x];
      DIRECTIONS.forEach((dir) => {
        const x = current.x + dir.dx;
        const z = current.z + dir.dz;
        if (!isOpen(x, z) || distanceField[z * COLS + x] !== -1) return;
        distanceField[z * COLS + x] = steps + 1;
        queue.push({ x, z });
      });
    }
    fieldCell = cell;
    return distanceField;
  }

  function getDetectRange() {
    let range = isLightOn() ? T.detectRangeLight : T.detectRangeDark;
    if (state.time < revealUntil) range = Math.max(range, T.muzzleRevealRange);
    return range;
  }

  // A zombie senses the player when they are within range, measured in a
  // straight line if it can see them, or along the tunnels if it cannot.
  function canSense(zombie) {
    const position = zombie.group.position;
    const range = getDetectRange();
    const straight = Math.hypot(state.player.x - position.x, state.player.z - position.z);
    if (straight >= range) return false;
    const cell = map.worldToCell(position);
    const steps = getDistanceField()[cell.z * COLS + cell.x];
    if (steps >= 0 && steps * CELL < range) return true;
    return gridNav.isLineClear(position, state.player, 0.05);
  }

  function senseOf(zombie) {
    return zombie.catacombsSense ?? (zombie.catacombsSense = {
      mode: "wander",
      target: null,
      lastSeen: new THREE.Vector3(),
      lastSeenAt: -Infinity,
      searchUntil: null,
    });
  }

  function randomOpenPoint(near = null, radius = 0) {
    const pool = near
      ? openCells.filter((cell) => Math.abs(cell.x - near.x) <= radius && Math.abs(cell.z - near.z) <= radius)
      : openCells;
    const cell = (pool.length ? pool : openCells)[Math.floor(Math.random() * (pool.length || openCells.length))];
    return map.cellToWorld(cell.x, cell.z);
  }

  function arrived(zombie, point) {
    return Math.hypot(zombie.group.position.x - point.x, zombie.group.position.z - point.z) < 0.8;
  }

  function updateSense(zombie, sense) {
    if (canSense(zombie)) {
      sense.mode = "chase";
      sense.lastSeen.set(state.player.x, 0, state.player.z);
      sense.lastSeenAt = state.time;
      return;
    }
    if (sense.mode === "chase" && state.time - sense.lastSeenAt > T.loseDelay) {
      sense.mode = "search";
      sense.target = sense.lastSeen.clone();
      sense.searchUntil = null;
    }
    if (sense.mode === "search" && arrived(zombie, sense.target)) {
      if (sense.searchUntil === null) sense.searchUntil = state.time + T.searchTime;
      if (state.time >= sense.searchUntil) {
        sense.mode = "wander";
        sense.target = null;
      } else {
        sense.target = randomOpenPoint(map.worldToCell(sense.lastSeen), T.searchRadius);
      }
    }
    if (sense.mode === "wander" && (!sense.target || arrived(zombie, sense.target))) {
      sense.target = randomOpenPoint();
    }
  }

  function getZombieGoal(zombie) {
    const sense = senseOf(zombie);
    updateSense(zombie, sense);
    const goal = zombie.catacombsGoal ?? (zombie.catacombsGoal = { position: new THREE.Vector3() });
    const chasing = sense.mode === "chase";
    if (chasing) goal.position.set(state.player.x, 0, state.player.z);
    else goal.position.copy(sense.target);
    // "lured" = heading somewhere other than the player: face the path.
    goal.lured = !chasing;
    goal.speedScale = chasing ? 1 : T.wanderSpeed;
    return goal;
  }

  function getNextWaypoint(zombie, goal) {
    const waypoint = gridNav.getNextWaypoint(zombie, goal);
    // An unreachable target (should not happen): pick another next frame.
    if (!waypoint && zombie.catacombsSense && zombie.catacombsSense.mode !== "chase") {
      zombie.catacombsSense.target = randomOpenPoint();
    }
    return waypoint;
  }

  function isHunting(zombie) {
    return zombie.catacombsSense?.mode === "chase";
  }

  function onSpawn(zombie) {
    zombie.catacombsSense = null;
    zombie.catacombsPath = null;
  }

  function getStartPosition(index) {
    const [x, z] = ZOMBIE_STARTS[index % ZOMBIE_STARTS.length];
    return { x: x * CELL, z: z * CELL };
  }

  // Reinforcements come out of the dark well away from the player.
  function chooseSpawn() {
    const field = getDistanceField();
    const far = openCells.filter((cell) => {
      const steps = field[cell.z * COLS + cell.x];
      return steps >= 10
        && Math.hypot(cell.x * CELL - state.player.x, cell.z * CELL - state.player.z) > 18;
    });
    const pool = far.length ? far : openCells;
    const cell = pool[Math.floor(Math.random() * pool.length)];
    return { x: cell.x * CELL, z: cell.z * CELL, mirror: null };
  }

  // ---------- frame ----------

  function updateCatacombs(dt, time) {
    if (state.theme !== "catacombs" || !candleVisuals) return;
    // The first frame of a game on this layout: say which seed it is.
    if (!layoutPlayed) {
      layoutPlayed = true;
      console.log(`Catacombs layout seed: ${layoutSeed}`);
      showLayoutSeed(layoutSeed);
    }
    updateBattery(dt);
    updateFlashlight(dt);
    updateMuzzle(dt);
    updateCandleStates(dt);
    updateCandleVisuals(time);
    updateCandleLights();
    updateBatteries(time);
    updateGate(dt);
    updateSkullVisibility();
    updateHint();
    updateHud();
  }

  // newLayout: a new game is starting. A layout that has been played is
  // replaced (by a new random seed, or the fixed one); a layout that was only
  // seen from the menu is kept. Building waits until the Catacombs are shown.
  function resetCatacombs({ newLayout = false } = {}) {
    if (newLayout && layoutPlayed) newLayoutWanted = true;
    if (state.theme === "catacombs" && (newLayoutWanted || layoutSeed === null) && flashlight) {
      const seed = chooseSeed();
      newLayoutWanted = false;
      layoutPlayed = false;
      if (seed !== layoutSeed) buildLayout(seed);
    }
    light.on = T.startWithLightOn;
    light.battery = 1;
    light.charging = false;
    light.flickerUntil = 0;
    warned.clear();
    revealUntil = 0;
    muzzleTime = 0;
    gateOpen = 0;
    distanceField = null;
    fieldCell = null;
    hudKey = "";
    candles.forEach((candle) => {
      candle.lit = true;
      candle.glow = 1;
      candle.relightAt = 0;
    });
    batteries.forEach((battery) => {
      battery.taken = false;
    });
    state.modelZombies.forEach(onSpawn);
    hidePrompt();
    if (!flashlight || !candleVisuals) return;
    muzzleLight.intensity = 0;
    updateFlashlight();
    updateCandleVisuals(0);
    updateCandleLights();
    updateBatteries(0);
    updateGate(0);
    updateSkullVisibility();
    if (root.visible) updateHud();
  }

  function setCatacombsVisibility(visible) {
    root.visible = visible;
    hudKey = "";
    if (!visible) showLayoutSeed(null);
    if (visible) {
      updateHud();
    } else {
      hidePrompt();
      showBattery(null);
    }
  }

  function isCatacombsBlocked(x, z, radius) {
    return map.collides(x, z, radius);
  }

  function getCatacombsKeyPositions() {
    return chambers.map((chamber) => {
      const position = new THREE.Vector3(chamber.x * CELL, 0, chamber.z * CELL);
      position.site = chamber.name;
      return position;
    });
  }

  const navigation = {
    worldToCell: map.worldToCell,
    getStartPosition,
    chooseSpawn,
    getZombieGoal,
    getNextWaypoint,
    isHunting,
    onSpawn,
  };

  return {
    catacombsSolids,
    ceilingHeight: TUNNEL_HEIGHT,
    navigation,
    buildCatacombs,
    setCatacombsVisibility,
    resetCatacombs,
    updateCatacombs,
    toggleFlashlight,
    revealPlayer,
    isCatacombsBlocked,
    getCatacombsKeyPositions,
    // For tests and tuning.
    debug: {
      grid,
      map,
      CELL,
      START,
      EXIT_CELL,
      CHAMBERS: chambers,
      faces,
      openCells,
      skullPlacements,
      getLayoutSeed: () => layoutSeed,
      buildLayout,
      chooseSeed,
      candles,
      batteries,
      light,
      candleLights,
      getFlashlight: () => flashlight,
      getMuzzleLight: () => muzzleLight,
      getGateOpen: () => gateOpen,
      isLightOn,
      getDetectRange,
      canSense,
      senseOf,
      isLineClear: gridNav.isLineClear,
      getDistanceField,
      snuffCandle,
    },
  };
}

// ---------- layout generation ----------

// Tunnels carved by a randomized depth-first walk over every other cell,
// then opened up with extra loops, one-cell side pockets and three ossuary
// chambers. The exit cell is a dead end reached only from the west.
function generateLayout(random, grid, chambers) {
  const T = CATACOMBS_TUNING;
  grid.forEach((row) => row.fill("#"));
  chambers.length = 0;
  chambers.push(...pickChambers(random));
  const isExit = (x, z) => x === EXIT_CELL.x && z === EXIT_CELL.z;
  const isNode = (x, z) => (
    x >= 2 && x <= COLS - 3 && z >= 2 && z <= ROWS - 3 && x % 2 === 0 && z % 2 === 0 && !isExit(x, z)
  );
  const open = (x, z) => z >= 0 && z < ROWS && x >= 0 && x < COLS && grid[z][x] !== "#";
  const carve = (x, z) => {
    if (grid[z][x] === "#") grid[z][x] = ".";
  };
  const key = (x, z) => `${x},${z}`;

  const visited = new Set([key(START.x, START.z)]);
  const stack = [START];
  carve(START.x, START.z);
  // Each step pushes a new node or pops one, so this ends; the cap is a guard.
  for (let steps = 0; stack.length && steps < COLS * ROWS * 4; steps += 1) {
    const current = stack[stack.length - 1];
    const options = DIRECTIONS
      .map((dir) => ({ x: current.x + dir.dx * 2, z: current.z + dir.dz * 2, dir }))
      .filter((next) => isNode(next.x, next.z) && !visited.has(key(next.x, next.z)));
    if (!options.length) {
      stack.pop();
      continue;
    }
    const next = options[Math.floor(random() * options.length)];
    carve(current.x + next.dir.dx, current.z + next.dir.dz);
    carve(next.x, next.z);
    visited.add(key(next.x, next.z));
    stack.push(next);
  }

  for (let loops = 0, attempts = 0; loops < T.extraLoops && attempts < 500; attempts += 1) {
    const x = 2 + 2 * Math.floor(random() * ((COLS - 3) / 2));
    const z = 2 + 2 * Math.floor(random() * ((ROWS - 3) / 2));
    const dir = DIRECTIONS[Math.floor(random() * 4)];
    if (!isNode(x, z) || !isNode(x + dir.dx * 2, z + dir.dz * 2)) continue;
    if (grid[z + dir.dz][x + dir.dx] !== "#") continue;
    carve(x + dir.dx, z + dir.dz);
    loops += 1;
  }

  carve(EXIT_CELL.x - 1, EXIT_CELL.z);
  carve(EXIT_CELL.x, EXIT_CELL.z);
  // The player starts facing +z: give them a tunnel to look down.
  carve(START.x, START.z + 1);

  chambers.forEach((chamber) => {
    for (let z = chamber.z - chamber.halfZ; z <= chamber.z + chamber.halfZ; z += 1) {
      for (let x = chamber.x - chamber.halfX; x <= chamber.x + chamber.halfX; x += 1) grid[z][x] = "r";
    }
  });

  const makesBlock = (x, z) => [[-1, -1], [0, -1], [-1, 0], [0, 0]].some(([ox, oz]) => (
    [[0, 0], [1, 0], [0, 1], [1, 1]].every(([dx, dz]) => {
      const cx = x + ox + dx;
      const cz = z + oz + dz;
      return (cx === x && cz === z) || open(cx, cz);
    })
  ));
  for (let pockets = 0, attempts = 0; pockets < T.sidePockets && attempts < 800; attempts += 1) {
    const x = 1 + Math.floor(random() * (COLS - 2));
    const z = 1 + Math.floor(random() * (ROWS - 2));
    if (grid[z][x] !== "#") continue;
    if (Math.abs(x - EXIT_CELL.x) <= 1 && Math.abs(z - EXIT_CELL.z) <= 1) continue;
    if (x >= COLS - 2 && z >= EXIT_CELL.z - 1) continue;
    const neighbours = DIRECTIONS.filter((dir) => open(x + dir.dx, z + dir.dz)).length;
    if (neighbours !== 1 || makesBlock(x, z)) continue;
    grid[z][x] = ".";
    pockets += 1;
  }
}

// Three ossuary chambers on the node lattice, clear of the start and the
// exit, with at least two cells between any two of them.
function pickChambers(random) {
  const box = (c) => ({ minX: c.x - c.halfX, maxX: c.x + c.halfX, minZ: c.z - c.halfZ, maxZ: c.z + c.halfZ });
  const gapToCell = (b, cell) => Math.max(b.minX - cell.x, 0, cell.x - b.maxX, b.minZ - cell.z, 0, cell.z - b.maxZ);
  const gapBetween = (a, b) => Math.max(a.minX - b.maxX, b.minX - a.maxX, a.minZ - b.maxZ, b.minZ - a.maxZ);
  const chosen = [];
  for (const shape of shuffle(CHAMBER_SHAPES.map((s) => ({ ...s })), random)) {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const candidate = {
        x: 2 + 2 * Math.floor(random() * ((COLS - 3) / 2)),
        z: 2 + 2 * Math.floor(random() * ((ROWS - 3) / 2)),
        ...shape,
      };
      const b = box(candidate);
      if (b.minX < 2 || b.maxX > COLS - 3 || b.minZ < 2 || b.maxZ > ROWS - 3) continue;
      if (gapToCell(b, START) < 3 || gapToCell(b, EXIT_CELL) < 3) continue;
      if (chosen.some((other) => gapBetween(b, box(other)) < 3)) continue;
      chosen.push(candidate);
      break;
    }
  }
  const list = chosen.length === CHAMBER_SHAPES.length ? chosen : FALLBACK_CHAMBERS;
  return list.map((chamber, index) => ({ ...chamber, name: `chamber-${index + 1}` }));
}

// A floor or ceiling plane with UVs in metres.
function meterPlane(minX, maxX, minZ, maxZ, y, facingUp) {
  const geometry = new THREE.PlaneGeometry(maxX - minX, maxZ - minZ);
  geometry.rotateX(facingUp ? -Math.PI / 2 : Math.PI / 2);
  geometry.translate((minX + maxX) / 2, y, (minZ + maxZ) / 2);
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i += 1) uv.setXY(i, position.getX(i), position.getZ(i));
  return geometry;
}

// Smooth value noise for the rock faces: -0.1 (bulging into the tunnel)
// to +0.36 (receding into the rock), in metres.
function rockDisplacement(x, y, z) {
  const n = 0.7 * valueNoise(x * 0.9, y * 1.1, z * 0.9) + 0.3 * valueNoise(x * 2.6 + 17, y * 2.6, z * 2.6 + 5);
  return -0.1 + n * 0.46;
}

function valueNoise(x, y, z) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const fade = (t) => t * t * (3 - 2 * t);
  const u = fade(x - xi);
  const v = fade(y - yi);
  const w = fade(z - zi);
  const lerp = (a, b, t) => a + (b - a) * t;
  const corner = (dx, dy, dz) => hash3(xi + dx, yi + dy, zi + dz);
  return lerp(
    lerp(lerp(corner(0, 0, 0), corner(1, 0, 0), u), lerp(corner(0, 1, 0), corner(1, 1, 0), u), v),
    lerp(lerp(corner(0, 0, 1), corner(1, 0, 1), u), lerp(corner(0, 1, 1), corner(1, 1, 1), u), v),
    w,
  );
}

function hash3(x, y, z) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(items, random) {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}
