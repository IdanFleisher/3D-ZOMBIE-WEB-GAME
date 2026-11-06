import * as THREE from "three";

export const CELL = 5;
export const WALL_HEIGHT = 3.4;
export const PLAYER_RADIUS = 0.55;
export const PLAYER_SPEED = 7.2;
export const TURN_SENSITIVITY = 0.002;
export const LASER_RANGE = 16;
export const NET_CAPACITY = 3;

export const WEAPON_CONFIG = {
  laser: {
    label: "Laser",
    cooldown: 260,
    color: 0xff3048,
    opacity: 0.86,
    range: LASER_RANGE,
    radiusScale: 1,
    beamRadius: 0.035,
  },
  plasma: {
    label: "Plasma",
    cooldown: 120,
    color: 0x28ffd4,
    opacity: 0.82,
    range: 12,
    radiusScale: 0.72,
    beamRadius: 0.028,
  },
  knife: {
    label: "Knife",
    cooldown: 420,
    color: 0xc81020,
    opacity: 0.9,
    range: 2.35,
    radiusScale: 1.45,
    usesAmmo: false,
    melee: true,
  },
  rpg: {
    label: "RPG",
    cooldown: 900,
    color: 0xff8a35,
    opacity: 0.92,
    range: 90,
    radiusScale: 1,
    beamRadius: 0,
    projectile: true,
    ammoKey: "rpgAmmo",
  },
  net: {
    label: "Net",
    cooldown: 0,
    color: 0xffd84a,
    opacity: 0.9,
    range: 30,
    radiusScale: 1,
    beamRadius: 0,
    projectile: true,
    ammoKey: "netAmmo",
  },
};

export const FOREST_MIN_X = 0;
export const FOREST_MAX_X = 60;
export const FOREST_MIN_Z = 0;
export const FOREST_MAX_Z = 50;
export const FOREST_BACKGROUND_COLOR = new THREE.Color(0x4a2468);
export const FOREST_FOG_COLOR = new THREE.Color(0x3f255f);
export const BLOOD_MOON_BACKGROUND_COLOR = new THREE.Color(0x220006);
export const BLOOD_MOON_FOG_COLOR = new THREE.Color(0x5c0710);

export const PLASMA_GUN_VIEW_POSITION = new THREE.Vector3(0.46, -0.38, -0.82);
export const PLASMA_GUN_VIEW_ROTATION = new THREE.Euler(-0.08, -0.16, -0.03);
export const PLASMA_GUN_INSPECT_POSITION = new THREE.Vector3(0, -0.04, -1.42);
export const PLASMA_GUN_INSPECT_ROTATION = new THREE.Euler(-0.04, Math.PI / 2, 0);
export const PLASMA_GUN_VIEW_QUATERNION = new THREE.Quaternion().setFromEuler(
  PLASMA_GUN_VIEW_ROTATION,
);
export const PLASMA_GUN_INSPECT_QUATERNION = new THREE.Quaternion().setFromEuler(
  PLASMA_GUN_INSPECT_ROTATION,
);

export const KNIFE_VIEW_POSITION = new THREE.Vector3(0.58, -0.38, -1.05);
export const KNIFE_VIEW_ROTATION = new THREE.Euler(-0.08, -0.12, -0.34);
export const KNIFE_INSPECT_POSITION = new THREE.Vector3(0, -0.04, -1.3);
export const KNIFE_INSPECT_ROTATION = new THREE.Euler(0, 0, -0.18);
export const KNIFE_VIEW_QUATERNION = new THREE.Quaternion().setFromEuler(KNIFE_VIEW_ROTATION);
export const KNIFE_INSPECT_QUATERNION = new THREE.Quaternion().setFromEuler(
  KNIFE_INSPECT_ROTATION,
);
export const INSPECTION_SPIN_AXIS = new THREE.Vector3(0, 1, 0);

export const MAZE = [
  "#############",
  "#S..#...#...#",
  "#.#.#.#.#.#.#",
  "#.#...#...#.#",
  "#.#####.###.#",
  "#.....#.....#",
  "###.#.#####.#",
  "#...#...#...#",
  "#.#####.#.#.#",
  "#.....#...#E#",
  "#############",
];

export const mirrorCells = new Set([
  "1,6",
  "3,4",
  "4,1",
  "4,7",
  "5,4",
  "6,3",
  "6,5",
  "6,9",
  "7,6",
]);
export const zombieStarts = [
  { x: 10, z: 1 },
  { x: 3, z: 5 },
  { x: 7, z: 7 },
];
