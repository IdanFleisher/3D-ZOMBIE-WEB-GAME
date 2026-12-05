import * as THREE from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { clone as cloneSkeleton } from "three/addons/utils/SkeletonUtils.js";
import {
  FOREST_MAX_X,
  FOREST_MAX_Z,
  FOREST_MIN_X,
  FOREST_MIN_Z,
  zombieStarts,
} from "../core/constants.js";

const MODEL_ZOMBIE_COUNT = 6;
const MODEL_ZOMBIE_HEIGHT = 2.85;
const HITBOX_HEIGHT = 2.6;
const HITBOX_RADIUS = 0.5;
const SEVER_HEIGHT = 1.35;
const NET_DURATION = 6;
const NET_STRUGGLE_DURATION = 1.2;
const NET_STRUGGLE_SHAKE = 0.08;
const NET_WRAP_DURATION = 0.25;
const NET_BURST_DURATION = 0.3;
const NET_POSE_PADDING = 0.2;
const NET_BAND_OVERLAP = 1.6;
const NET_RINGS = 12;
const NET_SEGMENTS = 20;
const NET_MIN_RADIUS = 0.18;
const NET_TEXTURE_SPAN = 1.6;
const RELEASE_TURN_SPEED = 3.5;
const NOTICE_DISTANCE = 9;
// A zombie stepping out of a Funhouse mirror shows only as a reflection in
// the glass first, then climbs out.
const EMERGE_REFLECTION_TIME = 1;
const EMERGE_CLIMB_TIME = 1.3;
const EMERGE_GHOST_TINT = 0xa8d8ff;
const GRID_STOP_DISTANCE = 0.95;
const UP_AXIS = new THREE.Vector3(0, 1, 0);
const ZOMBIE_TRANSITIONS = {
  free: ["netted"],
  netted: ["netted", "free"],
  emerging: ["free"],
};

export function createModelZombieSystem({
  state,
  scene,
  camera,
  renderer,
  addEffect,
  setEffectObjectOpacity,
  forestTreeColliders,
  findOpenForestSpot,
  isForestBlocked,
  cellToWorld,
  worldToCell,
  findPath,
  funhouseNavigation,
  catacombsNavigation,
  endGame,
  spawnZombieExplosion,
  spawnBloodPool,
  onZombieAlert,
}) {
  const tempVector = new THREE.Vector3();
  const desiredVector = new THREE.Vector3();
  const avoidanceVector = new THREE.Vector3();
  const movementVector = new THREE.Vector3();
  const tintColor = new THREE.Color();
  const facingEuler = new THREE.Euler();
  const hitboxGeometry = new THREE.CapsuleGeometry(
    HITBOX_RADIUS,
    HITBOX_HEIGHT - HITBOX_RADIUS * 2,
    4,
    12,
  );
  const hitboxMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const netTexture = createNetTexture();
  const facingQuaternion = new THREE.Quaternion();

  function loadModelZombies() {
    const loader = new FBXLoader();
    loader.load(
      "./assets/Zombie Walk.fbx",
      (model) => {
        prepareModelTemplate(model);
        const walkClip = model.animations[0] ?? null;
        if (walkClip) removeRootMotion(walkClip);

        for (let index = 0; index < MODEL_ZOMBIE_COUNT; index += 1) {
          const zombie = createModelZombie(model, walkClip, index);
          state.modelZombies.push(zombie);
        }

        state.modelZombies.forEach((zombie) => {
          zombie.severPair.upper.position.y = -1000;
          zombie.severPair.lower.position.y = -1000;
          zombie.severPair.upper.visible = true;
          zombie.severPair.lower.visible = true;
        });
        renderer.compile(scene, camera);
        state.modelZombies.forEach((zombie) => {
          zombie.severPair.upper.visible = false;
          zombie.severPair.lower.visible = false;
        });
        resetModelZombies();
      },
      undefined,
      (error) => {
        console.error("Could not load Mixamo zombie:", error);
      },
    );
  }

  function removeRootMotion(clip) {
    const hips = clip.tracks.find((track) => (
      track.name.endsWith("Hips.position")
    ));
    if (!hips) return;

    const { times, values } = hips;
    const keyCount = times.length;
    const duration = times[keyCount - 1] - times[0];
    const stride = values[keyCount * 3 - 1] - values[2];
    let totalX = 0;
    let totalZ = 0;
    for (let key = 0; key < keyCount; key += 1) {
      values[key * 3 + 2] -= stride * ((times[key] - times[0]) / duration);
      totalX += values[key * 3];
      totalZ += values[key * 3 + 2];
    }
    for (let key = 0; key < keyCount; key += 1) {
      values[key * 3] -= totalX / keyCount;
      values[key * 3 + 2] -= totalZ / keyCount;
    }
  }

  function prepareModelTemplate(model) {
    model.traverse((object) => {
      if (!object.isMesh) return;
      object.castShadow = true;
      object.receiveShadow = true;
      const materials = Array.isArray(object.material)
        ? object.material
        : [object.material];
      materials.filter(Boolean).forEach((material) => {
        material.roughness = material.roughness ?? 0.72;
        material.metalness = material.metalness ?? 0.02;
      });
    });

    const bounds = new THREE.Box3().setFromObject(model);
    const size = bounds.getSize(new THREE.Vector3());
    const scale = size.y > 0 ? MODEL_ZOMBIE_HEIGHT / size.y : 0.01;
    model.scale.setScalar(scale);
    model.updateMatrixWorld(true);

    const scaledBounds = new THREE.Box3().setFromObject(model);
    const center = scaledBounds.getCenter(new THREE.Vector3());
    model.position.set(-center.x, -scaledBounds.min.y, -center.z);
  }

  function createModelZombie(template, walkClip, index) {
    const instance = cloneSkeleton(template);
    const group = new THREE.Group();
    group.add(instance);
    group.visible = false;
    scene.add(group);

    const hitbox = new THREE.Mesh(hitboxGeometry, hitboxMaterial);
    hitbox.position.y = HITBOX_HEIGHT / 2;
    hitbox.visible = false;
    group.add(hitbox);

    const mixer = new THREE.AnimationMixer(instance);
    const walkAction = walkClip ? mixer.clipAction(walkClip) : null;
    walkAction?.play();

    const zombie = {
      group,
      model: instance,
      targetObject: hitbox,
      mixer,
      walkAction,
      cell: { x: 5, z: 3 },
      speed: 1.42 + index * 0.06,
      hurtFlash: 0,
      status: "free",
      netRemaining: 0,
      modelBasePosition: instance.position.clone(),
      bones: collectBones(instance),
      net: createZombieNet(group),
      turningAfterNet: false,
      noticedPlayer: false,
      lured: false,
      emergence: null,
      originalMaterials: [],
    };

    instance.traverse((object) => {
      if (!object.isMesh) return;
      if (Array.isArray(object.material)) {
        object.material = object.material.map((material) => material.clone());
      } else if (object.material) {
        object.material = object.material.clone();
      }
      const materials = Array.isArray(object.material)
        ? object.material
        : [object.material];
      zombie.originalMaterials.push(
        ...materials.filter(Boolean).map((material) => ({
          material,
          color: material.color?.clone(),
          emissive: material.emissive?.clone(),
        })),
      );
    });

    hitbox.userData.laserOwner = zombie;
    zombie.severPair = createPooledSeverPair(zombie);
    return zombie;
  }

  // Worlds with their own grid navigation (paths, spawns, goals).
  function gridNavigation() {
    if (state.theme === "funhouse") return funhouseNavigation;
    if (state.theme === "catacombs") return catacombsNavigation;
    return null;
  }

  function resetModelZombies() {
    const navigation = gridNavigation();
    state.modelZombies.forEach((zombie, index) => {
      releaseNet(zombie);
      zombie.noticedPlayer = false;
      if (index >= state.maxActiveZombies) {
        zombie.group.visible = false;
        return;
      }
      restoreZombieForm(zombie);
      const start = state.theme === "forest"
        ? findOpenForestSpot(42 + index * 3, 16 + index * 5, 1, index)
        : navigation
          ? navigation.getStartPosition(index)
          : cellToWorld(5 + index * 2, 3);
      zombie.group.position.set(start.x, 0, start.z);
      zombie.group.rotation.set(0, 0, 0);
      zombie.group.visible = true;
      zombie.cell = currentCell(zombie);
      zombie.hurtFlash = 0;
      zombie.walkAction?.reset().play();
      setModelZombieTint(zombie, null);
      navigation?.onSpawn?.(zombie);
    });
  }

  function currentCell(zombie) {
    return (gridNavigation()?.worldToCell ?? worldToCell)(zombie.group.position);
  }

  function respawnModelZombie(zombie) {
    restoreZombieForm(zombie);
    const navigation = gridNavigation();
    let mirror = null;
    if (navigation) {
      const spawn = navigation.chooseSpawn();
      zombie.group.position.set(spawn.x, 0, spawn.z);
      mirror = spawn.mirror ?? null;
    } else if (state.theme === "forest") {
      const side = Math.floor(Math.random() * 4);
      const padding = 2;
      const x = side === 0
        ? FOREST_MIN_X + padding
        : side === 1
          ? FOREST_MAX_X - padding
          : 4 + Math.random() * (FOREST_MAX_X - 8);
      const z = side === 2
        ? FOREST_MIN_Z + padding
        : side === 3
          ? FOREST_MAX_Z - padding
          : 4 + Math.random() * (FOREST_MAX_Z - 8);
      const spawn = findOpenForestSpot(x, z, 0.8, side);
      zombie.group.position.set(spawn.x, 0, spawn.z);
    } else {
      const start = zombieStarts[Math.floor(Math.random() * zombieStarts.length)];
      const position = cellToWorld(start.x, start.z);
      zombie.group.position.set(position.x, 0, position.z);
    }

    zombie.cell = currentCell(zombie);
    zombie.group.visible = true;
    zombie.hurtFlash = 0;
    zombie.noticedPlayer = false;
    releaseNet(zombie);
    zombie.walkAction?.reset().play();
    setModelZombieTint(zombie, null);
    navigation?.onSpawn?.(zombie);
    if (mirror) emergeFromMirror(zombie, mirror);
  }

  // Phase 1: a flattened, pale copy pressed against the glass, flickering
  // like a reflection; it cannot be hit. Phase 2: it climbs out of the wall.
  function emergeFromMirror(zombie, mirror) {
    zombie.status = "emerging";
    zombie.emergence = { age: 0, mirror, climbing: false };
    zombie.group.position.copy(mirror.face).addScaledVector(mirror.normal, 0.03);
    zombie.group.position.y = 0;
    faceDirection(zombie, mirror.normal);
    zombie.group.scale.set(1, 1, 0.05);
    zombie.targetObject.position.y = -100;
    zombie.cell = mirror.freeCell;
  }

  function updateEmergence(zombie, dt) {
    const emergence = zombie.emergence;
    const { mirror } = emergence;
    emergence.age += dt;
    zombie.walkAction?.setEffectiveTimeScale(0.6);
    zombie.mixer.update(dt);

    if (emergence.age < EMERGE_REFLECTION_TIME) {
      zombie.model.visible = Math.random() > 0.18;
      setModelZombieTint(zombie, EMERGE_GHOST_TINT);
      return;
    }
    if (!emergence.climbing) {
      emergence.climbing = true;
      zombie.group.scale.set(1, 1, 1);
      zombie.model.visible = true;
      zombie.targetObject.position.y = HITBOX_HEIGHT / 2;
      setModelZombieTint(zombie, null);
      onZombieAlert(zombie);
    }
    const progress = Math.min(1, (emergence.age - EMERGE_REFLECTION_TIME) / EMERGE_CLIMB_TIME);
    const eased = progress * progress * (3 - 2 * progress);
    zombie.group.position.lerpVectors(mirror.inside, mirror.exit, eased);
    zombie.group.position.y = 0;
    faceDirection(zombie, mirror.normal);
    zombie.group.rotateX(0.38 * (1 - eased));
    if (progress < 1) return;
    zombie.emergence = null;
    setZombieStatus(zombie, "free");
    zombie.cell = currentCell(zombie);
    zombie.turningAfterNet = true;
  }

  function restoreZombieForm(zombie) {
    zombie.emergence = null;
    if (zombie.status === "emerging") zombie.status = "free";
    zombie.group.scale.set(1, 1, 1);
    zombie.model.visible = true;
    zombie.targetObject.position.y = HITBOX_HEIGHT / 2;
    zombie.lured = false;
  }

  function faceDirection(zombie, direction) {
    zombie.group.rotation.set(0, Math.atan2(direction.x, direction.z), 0);
  }

  // Grid worlds (Funhouse, Catacombs): paths from the world's navigation,
  // smoothed across open ground. The world picks the goal: the player, or
  // somewhere else ("lured": the carousel, a search spot, a wander point).
  function moveGridZombie(zombie, dt, navigation) {
    const goal = navigation.getZombieGoal(zombie);
    zombie.lured = goal.lured;
    const waypoint = navigation.getNextWaypoint(zombie, goal.position);
    if (!waypoint) return false;
    const position = zombie.group.position;
    movementVector.set(waypoint.point.x - position.x, 0, waypoint.point.z - position.z);
    const remaining = movementVector.length();
    const stopDistance = waypoint.final ? (goal.lured ? 0.25 : GRID_STOP_DISTANCE) : 0.01;
    if (remaining < stopDistance) return false;
    const step = zombie.speed * (goal.speedScale ?? 1) * dt;
    movementVector.multiplyScalar(Math.min(remaining, step) / remaining);
    position.x += movementVector.x;
    position.z += movementVector.z;
    zombie.cell = navigation.worldToCell(position);
    if (goal.lured) faceDirection(zombie, movementVector);
    return true;
  }

  function setZombieStatus(zombie, nextStatus) {
    if (!ZOMBIE_TRANSITIONS[zombie.status].includes(nextStatus)) return false;
    zombie.status = nextStatus;
    return true;
  }

  function netZombie(zombie) {
    if (!zombie.group.visible || !setZombieStatus(zombie, "netted")) return false;
    zombie.netRemaining = NET_DURATION;
    zombie.turningAfterNet = false;
    fitNetToPose(zombie);
    setNetPhase(zombie.net, "wrapping");
    return true;
  }

  function releaseNet(zombie) {
    zombie.status = "free";
    zombie.netRemaining = 0;
    zombie.turningAfterNet = false;
    zombie.model.position.copy(zombie.modelBasePosition);
    setNetPhase(zombie.net, "hidden");
  }

  function createZombieNet(group) {
    const net = new THREE.Mesh(
      createNetGeometry(),
      new THREE.MeshBasicMaterial({
        map: netTexture,
        color: 0xffe9a0,
        transparent: true,
        alphaTest: 0.05,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    net.visible = false;
    net.userData.phase = "hidden";
    net.userData.age = 0;
    net.userData.rings = [];
    group.add(net);
    return net;
  }

  function createNetGeometry() {
    const ringSize = NET_SEGMENTS + 1;
    const apex = NET_RINGS * ringSize;
    const indices = [];
    for (let ring = 0; ring < NET_RINGS - 1; ring += 1) {
      for (let segment = 0; segment < NET_SEGMENTS; segment += 1) {
        const a = ring * ringSize + segment;
        const b = a + ringSize;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    for (let segment = 0; segment < NET_SEGMENTS; segment += 1) {
      const top = (NET_RINGS - 1) * ringSize + segment;
      indices.push(top, apex, top + 1);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(indices);
    geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array((apex + 1) * 3), 3),
    );
    geometry.setAttribute(
      "uv",
      new THREE.BufferAttribute(new Float32Array((apex + 1) * 2), 2),
    );
    return geometry;
  }

  // The pose is frozen while netted, so shape the net once around the bones:
  // one ellipse ring per height band, closed above the head.
  function fitNetToPose(zombie) {
    zombie.group.updateWorldMatrix(true, true);
    const points = zombie.bones.map((bone) => (
      zombie.group.worldToLocal(bone.getWorldPosition(new THREE.Vector3()))
    ));
    const top = Math.max(...points.map((point) => point.y)) + NET_POSE_PADDING * 0.5;
    const spacing = top / (NET_RINGS - 1);

    const rings = [];
    for (let index = 0; index < NET_RINGS; index += 1) {
      const y = index * spacing;
      const band = points.filter((point) => (
        Math.abs(point.y - y) <= spacing * NET_BAND_OVERLAP
      ));
      if (band.length === 0) {
        rings.push(null);
        continue;
      }
      const xs = band.map((point) => point.x);
      const zs = band.map((point) => point.z);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minZ = Math.min(...zs);
      const maxZ = Math.max(...zs);
      rings.push({
        y,
        cx: (minX + maxX) / 2,
        cz: (minZ + maxZ) / 2,
        rx: Math.max(NET_MIN_RADIUS, (maxX - minX) / 2 + NET_POSE_PADDING),
        rz: Math.max(NET_MIN_RADIUS, (maxZ - minZ) / 2 + NET_POSE_PADDING),
      });
    }
    rings.forEach((ring, index) => {
      if (ring) return;
      const nearest = rings.slice(index).find(Boolean)
        ?? rings.slice(0, index).reverse().find(Boolean);
      rings[index] = { ...nearest, y: index * spacing };
    });

    writeNetGeometry(zombie.net, rings, top);
    zombie.net.userData.rings = rings;
  }

  function writeNetGeometry(net, rings, top) {
    const positions = net.geometry.attributes.position;
    const uvs = net.geometry.attributes.uv;
    const averageRadius = rings.map((ring) => Math.sqrt((ring.rx ** 2 + ring.rz ** 2) / 2));
    const perimeter = 2 * Math.PI
      * (averageRadius.reduce((sum, radius) => sum + radius, 0) / rings.length);
    let profileLength = 0;

    rings.forEach((ring, index) => {
      if (index > 0) {
        profileLength += Math.hypot(
          ring.y - rings[index - 1].y,
          averageRadius[index] - averageRadius[index - 1],
        );
      }
      for (let segment = 0; segment <= NET_SEGMENTS; segment += 1) {
        const angle = (segment / NET_SEGMENTS) * Math.PI * 2;
        const vertex = index * (NET_SEGMENTS + 1) + segment;
        positions.setXYZ(
          vertex,
          ring.cx + Math.cos(angle) * ring.rx,
          ring.y,
          ring.cz + Math.sin(angle) * ring.rz,
        );
        uvs.setXY(
          vertex,
          ((segment / NET_SEGMENTS) * perimeter) / NET_TEXTURE_SPAN,
          profileLength / NET_TEXTURE_SPAN,
        );
      }
    });

    const crown = rings[rings.length - 1];
    const apex = NET_RINGS * (NET_SEGMENTS + 1);
    positions.setXYZ(apex, crown.cx, top + 0.12, crown.cz);
    uvs.setXY(apex, perimeter / NET_TEXTURE_SPAN / 2, (profileLength + averageRadius.at(-1)) / NET_TEXTURE_SPAN);
    positions.needsUpdate = true;
    uvs.needsUpdate = true;
    net.geometry.computeBoundingSphere();
  }

  function setNetPhase(net, phase) {
    net.userData.phase = phase;
    net.userData.age = 0;
    net.visible = phase !== "hidden";
  }

  function updateZombieNet(net, dt) {
    if (net.userData.phase === "hidden") return;
    net.userData.age += dt;
    if (net.userData.phase === "wrapping") {
      const progress = Math.min(1, net.userData.age / NET_WRAP_DURATION);
      const spread = THREE.MathUtils.lerp(1.5, 1, 1 - (1 - progress) ** 2);
      net.scale.set(spread, 1, spread);
      net.material.opacity = progress;
      if (progress === 1) setNetPhase(net, "held");
    } else if (net.userData.phase === "held") {
      net.scale.setScalar(1);
      net.material.opacity = 1;
    } else if (net.userData.phase === "bursting") {
      const progress = Math.min(1, net.userData.age / NET_BURST_DURATION);
      const spread = 1 + progress * 0.25;
      net.scale.set(spread, 1 + progress * 0.08, spread);
      net.material.opacity = 1 - progress;
      if (progress === 1) setNetPhase(net, "hidden");
    }
  }

  function turnTowardPlayer(zombie, dt) {
    if (!zombie.turningAfterNet) {
      zombie.group.lookAt(state.player.x, 0, state.player.z);
      return;
    }
    facingQuaternion.setFromAxisAngle(
      UP_AXIS,
      Math.atan2(
        state.player.x - zombie.group.position.x,
        state.player.z - zombie.group.position.z,
      ),
    );
    zombie.group.quaternion.rotateTowards(facingQuaternion, RELEASE_TURN_SPEED * dt);
    if (zombie.group.quaternion.angleTo(facingQuaternion) < 0.01) {
      zombie.turningAfterNet = false;
    }
  }

  function updateNetStatus(zombie, dt) {
    zombie.netRemaining = Math.max(0, zombie.netRemaining - dt);
    if (zombie.netRemaining === 0) {
      setZombieStatus(zombie, "free");
      zombie.model.position.copy(zombie.modelBasePosition);
      zombie.turningAfterNet = true;
      setNetPhase(zombie.net, "bursting");
      return;
    }

    const struggle = 1 - zombie.netRemaining / NET_STRUGGLE_DURATION;
    zombie.model.position.copy(zombie.modelBasePosition);
    if (struggle > 0) {
      zombie.model.position.x += Math.sin(state.time * 42)
        * NET_STRUGGLE_SHAKE
        * struggle;
    }
  }

  function updateModelZombies(dt) {
    const playerCell = worldToCell(state.player);
    const navigation = gridNavigation();

    state.modelZombies.forEach((zombie) => {
      if (!zombie.group.visible) return;
      if (zombie.status === "emerging") {
        updateEmergence(zombie, dt);
        return;
      }
      if (zombie.status === "netted") updateNetStatus(zombie, dt);
      updateZombieNet(zombie.net, dt);
      const netted = zombie.status === "netted";
      const bloodFrozen = state.theme === "forest"
        && state.bloodMoon.freezeRemaining > 0;
      const frozen = netted || bloodFrozen;
      let moving = false;

      if (state.theme === "forest") {
        desiredVector.set(
          state.player.x - zombie.group.position.x,
          0,
          state.player.z - zombie.group.position.z,
        );
        if (!frozen && desiredVector.lengthSq() > 0.04) {
          desiredVector.normalize();
          forestTreeColliders.forEach((tree) => {
            avoidanceVector.copy(zombie.group.position).sub(tree.position);
            avoidanceVector.y = 0;
            const distance = avoidanceVector.length();
            if (distance > 0.001 && distance < tree.radius + 1.25) {
              desiredVector.add(
                avoidanceVector
                  .normalize()
                  .multiplyScalar((tree.radius + 1.25 - distance) * 0.9),
              );
            }
          });
          desiredVector.normalize().multiplyScalar(
            zombie.speed * state.bloodMoon.zombieSpeedMultiplier * dt,
          );
          const nextX = THREE.MathUtils.clamp(
            zombie.group.position.x + desiredVector.x,
            FOREST_MIN_X + 0.8,
            FOREST_MAX_X - 0.8,
          );
          const nextZ = THREE.MathUtils.clamp(
            zombie.group.position.z + desiredVector.z,
            FOREST_MIN_Z + 0.8,
            FOREST_MAX_Z - 0.8,
          );
          if (!isForestBlocked(nextX, zombie.group.position.z, 0.7)) {
            zombie.group.position.x = nextX;
          }
          if (!isForestBlocked(zombie.group.position.x, nextZ, 0.7)) {
            zombie.group.position.z = nextZ;
          }
          moving = true;
        }
      } else if (navigation) {
        if (!frozen) moving = moveGridZombie(zombie, dt, navigation);
      } else if (!frozen) {
        const targetPath = findPath(zombie.cell, playerCell);
        if (targetPath.length > 1) {
          const next = cellToWorld(targetPath[1].x, targetPath[1].z);
          movementVector.set(
            next.x - zombie.group.position.x,
            0,
            next.z - zombie.group.position.z,
          );
          if (movementVector.length() < 0.18) {
            zombie.cell = targetPath[1];
          } else {
            movementVector.normalize().multiplyScalar(zombie.speed * dt);
            zombie.group.position.x += movementVector.x;
            zombie.group.position.z += movementVector.z;
            moving = true;
          }
        }
      }

      const timeScale = moving && !frozen ? 1 : 0.18;
      zombie.walkAction?.setEffectiveTimeScale(netted ? 0 : timeScale);
      zombie.mixer.update(dt);
      if (!netted && !zombie.lured) turnTowardPlayer(zombie, dt);

      const distance = tempVector
        .copy(zombie.group.position)
        .setY(1.35)
        .distanceTo(state.player);
      // In the Catacombs a zombie notices you when it senses you (light,
      // shots, or right beside it), and can lose you again.
      const hunting = navigation?.isHunting ? navigation.isHunting(zombie) : distance < NOTICE_DISTANCE;
      if (!frozen && !zombie.noticedPlayer && hunting) {
        zombie.noticedPlayer = true;
        onZombieAlert(zombie);
      } else if (navigation?.isHunting && !hunting) {
        zombie.noticedPlayer = false;
      }
      if (!frozen && distance < 1.35) {
        onZombieAlert(zombie);
        const damageMultiplier = state.theme === "forest"
          ? state.bloodMoon.zombieDamageMultiplier
          : 1;
        state.health = Math.max(0, state.health - 28 * damageMultiplier * dt);
        if (state.health <= 0) {
          endGame("Caught", {
            forest: "A zombie reached you in the woods.",
            funhouse: "A zombie caught you at the carnival.",
            catacombs: "The dead found you in the dark.",
          }[state.theme] ?? "A zombie reached you in the mirror maze.");
        }
      }

      if (bloodFrozen) {
        setModelZombieTint(zombie, 0x8ee8ff);
      } else if (zombie.hurtFlash > 0) {
        zombie.hurtFlash -= dt;
        setModelZombieTint(zombie, 0xff8383);
      } else {
        setModelZombieTint(zombie, null);
      }
    });
  }

  function setModelZombieTint(zombie, color) {
    if (color !== null) tintColor.setHex(color);
    zombie.originalMaterials.forEach((entry) => {
      if (entry.material.color && entry.color) {
        entry.material.color.copy(color === null ? entry.color : tintColor);
      }
      if (entry.material.emissive && entry.emissive) {
        entry.material.emissive.copy(entry.emissive);
        if (color !== null) entry.material.emissive.lerp(tintColor, 0.16);
      }
    });
  }

  function severModelZombie(hit, position, direction) {
    const owner = hit.targetObject.userData.laserOwner;
    owner.model.updateMatrixWorld(true);

    const cutWorldY = owner.group.position.y + SEVER_HEIGHT;
    const pair = owner.severPair;
    if (!pair) {
      spawnZombieExplosion(position);
      spawnBloodPool(position, 1.8);
      return;
    }

    const { upper, lower } = pair;
    syncModelZombiePose(pair.sourceBones, pair.upperBones);
    syncModelZombiePose(pair.sourceBones, pair.lowerBones);
    applySeverBoneMask(pair.upperBones, true);
    applySeverBoneMask(pair.lowerBones, false);
    pair.upperPlane.constant = -cutWorldY;
    pair.lowerPlane.constant = cutWorldY;
    pair.activeHalves = 2;
    upper.visible = true;
    lower.visible = true;
    setEffectObjectOpacity(upper, 1);
    setEffectObjectOpacity(lower, 1);

    const { y: yaw } = facingEuler.setFromQuaternion(
      owner.group.quaternion,
      "YXZ",
    );
    upper.position.copy(owner.group.position);
    upper.rotation.set(0, yaw, 0, "YXZ");
    lower.position.copy(owner.group.position);
    lower.rotation.set(0, yaw, 0, "YXZ");
    upper.userData.velocity = direction.clone().multiplyScalar(2.1).add(
      new THREE.Vector3(
        (Math.random() - 0.5) * 1.2,
        2.8 + Math.random() * 0.9,
        (Math.random() - 0.5) * 1.2,
      ),
    );
    upper.userData.spin = new THREE.Vector3(
      1.7 + Math.random() * 1.2,
      (Math.random() - 0.5) * 1.5,
      (Math.random() - 0.5) * 2.2,
    );
    lower.userData.fallDirection = Math.random() < 0.5 ? -1 : 1;

    addEffect({
      object: lower,
      age: 0,
      life: 1.8,
      type: "model-severed-lower",
      pooled: true,
    });
    addEffect({
      object: upper,
      age: 0,
      life: 1.45,
      type: "model-severed-upper",
      pooled: true,
    });

    spawnZombieExplosion(position);
    spawnBloodPool(position, 1.8);
  }

  function createPooledSeverPair(owner) {
    const upperPlane = new THREE.Plane(
      new THREE.Vector3(0, 1, 0),
      -SEVER_HEIGHT,
    );
    const lowerPlane = new THREE.Plane(
      new THREE.Vector3(0, -1, 0),
      SEVER_HEIGHT,
    );
    const upper = createPooledModelHalf(owner, upperPlane, true);
    const lower = createPooledModelHalf(owner, lowerPlane, false);
    const pair = {
      upper,
      lower,
      upperPlane,
      lowerPlane,
      sourceBones: collectBones(owner.model),
      upperBones: collectBones(upper.userData.model),
      lowerBones: collectBones(lower.userData.model),
      activeHalves: 0,
    };
    upper.userData.severPair = pair;
    lower.userData.severPair = pair;
    scene.add(lower, upper);
    return pair;
  }

  function createPooledModelHalf(owner, clippingPlane, upper) {
    const half = new THREE.Group();
    const model = cloneSkeleton(owner.model);
    model.traverse((object) => {
      if (!object.isMesh) return;
      if (Array.isArray(object.material)) {
        object.material = object.material.map((material) => (
          createClippedModelMaterial(material, clippingPlane)
        ));
      } else if (object.material) {
        object.material = createClippedModelMaterial(
          object.material,
          clippingPlane,
        );
      }
      object.castShadow = true;
    });
    half.add(model);

    const woundMaterial = new THREE.MeshStandardMaterial({
      color: 0x520008,
      emissive: 0x240002,
      emissiveIntensity: 0.35,
      metalness: 0.08,
      roughness: 0.18,
      side: THREE.DoubleSide,
    });
    const wound = new THREE.Mesh(
      new THREE.CylinderGeometry(0.4, 0.46, 0.055, 18),
      woundMaterial,
    );
    wound.position.y = SEVER_HEIGHT + (upper ? 0.025 : -0.025);
    wound.userData.disposeGeometry = true;
    half.add(wound);
    half.visible = false;
    half.userData.pooledEffect = true;
    half.userData.model = model;
    half.userData.effectMaterials = collectEffectMaterials(half);
    return half;
  }

  // FBXLoader gives each joint several same-named bones, so match clones by
  // traversal order rather than by name.
  function collectBones(root) {
    const bones = [];
    root.traverse((object) => {
      if (object.isBone) bones.push(object);
    });
    return bones;
  }

  function syncModelZombiePose(sourceBones, targetBones) {
    sourceBones.forEach((source, index) => {
      const target = targetBones[index];
      target.position.copy(source.position);
      target.quaternion.copy(source.quaternion);
      target.scale.copy(source.scale);
    });
  }

  function applySeverBoneMask(bones, upperHalf) {
    bones.forEach((bone) => {
      const normalizedName = bone.name.toLowerCase();
      const hideBone = upperHalf
        ? normalizedName.includes("upleg")
        : normalizedName.includes("spine");
      if (hideBone) bone.scale.setScalar(0.001);
    });
  }

  function createClippedModelMaterial(source, clippingPlane) {
    const material = source.clone();
    material.clippingPlanes = [clippingPlane];
    material.clipShadows = true;
    material.clipIntersection = false;
    material.side = THREE.DoubleSide;
    material.transparent = true;
    material.needsUpdate = true;
    return material;
  }

  function collectEffectMaterials(root) {
    const materials = [];
    root.traverse((object) => {
      if (!object.material) return;
      const entries = Array.isArray(object.material)
        ? object.material
        : [object.material];
      entries.forEach((material) => {
        if (!materials.includes(material)) materials.push(material);
      });
    });
    return materials;
  }

  return {
    loadModelZombies,
    resetModelZombies,
    respawnModelZombie,
    updateModelZombies,
    netZombie,
    severModelZombie,
  };
}

function createNetTexture() {
  const size = 256;
  const cells = 8;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  const step = size / cells;

  context.strokeStyle = "#ffffff";
  context.lineWidth = 5;
  context.lineCap = "round";
  for (let index = -cells; index <= cells * 2; index += 1) {
    context.beginPath();
    context.moveTo(index * step, 0);
    context.lineTo(index * step + size, size);
    context.moveTo(index * step, size);
    context.lineTo(index * step + size, 0);
    context.stroke();
  }

  context.fillStyle = "#ffffff";
  for (let row = 0; row <= cells; row += 1) {
    for (let column = 0; column <= cells; column += 1) {
      const x = column * step + (row % 2) * (step / 2);
      context.beginPath();
      context.arc(x % size, row * step, 6, 0, Math.PI * 2);
      context.fill();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
