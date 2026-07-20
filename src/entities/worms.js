import * as THREE from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { clone as cloneSkeleton } from "three/addons/utils/SkeletonUtils.js";

const WORM_STARTS = [
  [12, 17, 0.95, 0],
  [32, 34, 1.15, 1.8],
  [49, 12, 0.85, 3.4],
];
const WORM_UPDATE_INTERVAL = 1 / 30;
const WORM_MAX_STEP = 1 / 15;
const WORM_TARGET_REFRESH_INTERVAL = 0.28;
const WORM_MAX_MOVE_SPEED = 0.62;

export function createWormSystem({
  state,
  scene,
  renderer,
  forestObjects,
  findOpenForestSpot,
}) {
  const worms = [];
  const tempVector = new THREE.Vector3();
  const textureLoader = new THREE.TextureLoader();
  let wormUpdateAccumulator = 0;
  const wormTexture = textureLoader.load("./assets/worm_texture.png");
  wormTexture.colorSpace = THREE.SRGBColorSpace;
  wormTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();

  function buildWorms() {
    state.wormAsset.loading = true;
    state.wormAsset.loaded = false;
    state.wormAsset.failed = false;

    const fbxLoader = new FBXLoader();
    fbxLoader.load(
      "./assets/worm_recent_version.fbx",
      (source) => {
        prepareWormTemplate(source);
        const animationClip = selectWormAnimationClip(source.animations);
        WORM_STARTS.forEach(([x, z, scale, phase]) => {
          createAmbientWorm(source, animationClip, x, z, scale, phase);
        });
        state.wormAsset.loading = false;
        state.wormAsset.loaded = true;
      },
      undefined,
      (error) => {
        state.wormAsset.loading = false;
        state.wormAsset.failed = true;
        console.error("Could not load ambient worm:", error);
      },
    );
  }

  function prepareWormTemplate(source) {
    const helperObjects = [];
    source.traverse((object) => {
      const helperName = /control|ctrl|curve|circle|nurbs|helper|bounding/i.test(object.name);
      if (
        object.isLine
        || object.isLineSegments
        || object.isSkeletonHelper
        || object.isCamera
        || object.isLight
        || (helperName && !object.isBone)
      ) {
        helperObjects.push(object);
        return;
      }
      if (!object.isMesh) return;
      if (Array.isArray(object.material)) {
        object.material = object.material.map(createWormMaterial);
      } else {
        object.material = createWormMaterial(object.material);
      }
      object.castShadow = true;
      object.receiveShadow = true;
      object.frustumCulled = false;
    });
    helperObjects.forEach((object) => object.parent?.remove(object));

    source.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(source);
    const size = bounds.getSize(new THREE.Vector3());
    const longestAxis = Math.max(size.x, size.y, size.z);
    source.scale.setScalar(longestAxis > 0 ? 3.4 / longestAxis : 0.01);
    source.updateMatrixWorld(true);

    const scaledBounds = new THREE.Box3().setFromObject(source);
    const center = scaledBounds.getCenter(new THREE.Vector3());
    source.position.x -= center.x;
    source.position.y -= scaledBounds.min.y;
    source.position.z -= center.z;
    source.updateMatrixWorld(true);
  }

  function createWormMaterial(sourceMaterial) {
    return new THREE.MeshPhysicalMaterial({
      name: sourceMaterial?.name ? `${sourceMaterial.name}-wet` : "worm-wet",
      color: 0xffffff,
      vertexColors: sourceMaterial?.vertexColors ?? false,
      map: wormTexture,
      normalMap: sourceMaterial?.normalMap ?? null,
      normalScale: sourceMaterial?.normalScale?.clone() ?? new THREE.Vector2(1, 1),
      roughnessMap: sourceMaterial?.roughnessMap ?? null,
      metalnessMap: sourceMaterial?.metalnessMap ?? null,
      aoMap: sourceMaterial?.aoMap ?? null,
      emissive: sourceMaterial?.emissive?.clone() ?? new THREE.Color(0x071a04),
      emissiveMap: sourceMaterial?.emissiveMap ?? null,
      emissiveIntensity: Math.max(0.08, sourceMaterial?.emissiveIntensity ?? 0),
      roughness: 0.15,
      metalness: 0.08,
      clearcoat: 0.8,
      clearcoatRoughness: 0.08,
      transparent: sourceMaterial?.transparent ?? false,
      opacity: sourceMaterial?.opacity ?? 1,
      alphaMap: sourceMaterial?.alphaMap ?? null,
      alphaTest: sourceMaterial?.alphaTest ?? 0,
      side: THREE.DoubleSide,
    });
  }

  function selectWormAnimationClip(animations = []) {
    if (animations.length === 0) return null;
    const preferred = animations.find((clip) => /crawl|walk|slither|idle|move/i.test(clip.name));
    return preferred ?? [...animations].sort((a, b) => b.tracks.length - a.tracks.length)[0];
  }

  function createAmbientWorm(template, animationClip, x, z, scale, phase) {
    const model = cloneSkeleton(template);
    model.scale.multiplyScalar(scale);
    model.traverse((object) => {
      if (!object.isMesh) return;
      object.geometry = object.geometry.clone();
      if (Array.isArray(object.material)) {
        object.material = object.material.map(createWormMaterial);
      } else {
        object.material = createWormMaterial(object.material);
      }
    });
    model.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(model);
    const center = bounds.getCenter(new THREE.Vector3());
    model.position.x -= center.x;
    model.position.y -= bounds.min.y;
    model.position.z -= center.z;
    model.updateMatrixWorld(true);

    const group = new THREE.Group();
    const spot = findOpenForestSpot(x, z, 0.9, phase);
    group.position.set(spot.x, 0.03, spot.z);
    group.add(model);
    group.visible = state.theme === "forest";
    scene.add(group);
    forestObjects.push(group);

    const spineBones = findLongestWormBoneChain(model).map((bone) => ({
      bone,
      baseQuaternion: bone.quaternion.clone(),
    }));
    const hasUsableSkin = modelHasUsableWormSkin(model);
    const mixer = animationClip && hasUsableSkin ? new THREE.AnimationMixer(model) : null;
    const action = mixer?.clipAction(animationClip) ?? null;
    const meshDeformers = hasUsableSkin ? [] : createWormMeshDeformers(model);
    const animationOffset = animationClip?.duration
      ? phase % animationClip.duration
      : 0;
    if (action) {
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.time = animationOffset;
      action.play();
    }
    worms.push({
      group,
      model,
      mixer,
      action,
      animationOffset,
      hasBakedAnimation: Boolean(action),
      meshDeformers,
      deformationFrame: 0,
      spineBones,
      home: new THREE.Vector3(spot.x, 0.03, spot.z),
      target: new THREE.Vector3(spot.x, 0.03, spot.z),
      targetTimer: Math.random() * WORM_TARGET_REFRESH_INTERVAL,
      previousPosition: group.position.clone(),
      baseModelX: model.position.x,
      baseModelY: model.position.y,
      baseModelZ: model.position.z,
      baseModelRotationX: model.rotation.x,
      phase,
      speed: 0.16 + scale * 0.05,
      slitherSpeed: 4.8 + scale * 0.35,
      slitherAmplitude: 0.13,
      radiusX: 5.5 + scale * 2,
      radiusZ: 3.4 + scale,
    });
  }

  function modelHasUsableWormSkin(model) {
    let usableSkin = false;
    model.traverse((object) => {
      if (object.isSkinnedMesh && object.skeleton?.bones?.length > 1) usableSkin = true;
    });
    return usableSkin;
  }

  function createWormMeshDeformers(model) {
    const deformers = [];
    model.traverse((object) => {
      if (!object.isMesh || !object.geometry?.attributes?.position) return;
      const geometry = object.geometry;
      geometry.computeBoundingBox();
      const bounds = geometry.boundingBox;
      const size = bounds.getSize(new THREE.Vector3());
      const dimensions = [size.x, size.y, size.z];
      const longitudinalAxis = dimensions.indexOf(Math.max(...dimensions));
      const sideAxis = longitudinalAxis === 0 ? 2 : 0;
      const liftAxis = longitudinalAxis === 1 ? 2 : 1;
      const position = geometry.attributes.position;

      position.setUsage(THREE.DynamicDrawUsage);
      deformers.push({
        geometry,
        position,
        basePositions: position.array.slice(),
        longitudinalAxis,
        sideAxis,
        liftAxis,
        min: bounds.min.getComponent(longitudinalAxis),
        length: Math.max(0.0001, dimensions[longitudinalAxis]),
        amplitude: dimensions[longitudinalAxis] * 0.055,
      });
    });
    return deformers;
  }

  function updateWormMeshDeformation(worm) {
    worm.meshDeformers.forEach((deformer) => {
      const {
        geometry,
        position,
        basePositions,
        longitudinalAxis,
        sideAxis,
        liftAxis,
        min,
        length,
        amplitude,
      } = deformer;
      const current = position.array;

      for (let vertex = 0; vertex < position.count; vertex += 1) {
        const offset = vertex * 3;
        current[offset] = basePositions[offset];
        current[offset + 1] = basePositions[offset + 1];
        current[offset + 2] = basePositions[offset + 2];

        const along = THREE.MathUtils.clamp(
          (basePositions[offset + longitudinalAxis] - min) / length,
          0,
          1,
        );
        const envelope = 0.28 + Math.sin(along * Math.PI) * 0.72;
        const wavePhase =
          state.time * worm.slitherSpeed - along * Math.PI * 3.4 + worm.phase;
        current[offset + sideAxis] += Math.sin(wavePhase) * amplitude * envelope;
        current[offset + liftAxis] +=
          Math.max(0, Math.sin(wavePhase * 1.35 + 0.7)) * amplitude * 0.16 * envelope;
      }

      position.needsUpdate = true;
      if (worm.deformationFrame % 4 === 0) geometry.computeVertexNormals();
    });
    worm.deformationFrame += 1;
  }

  function resetWormMeshDeformation(worm) {
    worm.meshDeformers.forEach(({ geometry, position, basePositions }) => {
      position.array.set(basePositions);
      position.needsUpdate = true;
      geometry.computeVertexNormals();
    });
    worm.deformationFrame = 0;
  }

  function findLongestWormBoneChain(root) {
    const bones = [];
    root.traverse((object) => {
      if (object.isBone && !/control|ctrl|ik|helper/i.test(object.name)) bones.push(object);
    });
    if (bones.length === 0) return [];

    const boneSet = new Set(bones);
    const roots = bones.filter((bone) => {
      let parent = bone.parent;
      while (parent && !parent.isBone) parent = parent.parent;
      return !boneSet.has(parent);
    });

    function longestFrom(bone) {
      const childBones = [];
      bone.traverse((child) => {
        if (child !== bone && child.isBone && boneSet.has(child)) {
          let parent = child.parent;
          while (parent && parent !== bone && !parent.isBone) parent = parent.parent;
          if (parent === bone) childBones.push(child);
        }
      });
      if (childBones.length === 0) return [bone];
      const longestChild = childBones
        .map(longestFrom)
        .sort((a, b) => b.length - a.length)[0];
      return [bone, ...longestChild];
    }

    return roots
      .map(longestFrom)
      .sort((a, b) => b.length - a.length)[0] ?? bones;
  }

  function resetWorms() {
    wormUpdateAccumulator = 0;
    worms.forEach((worm) => {
      worm.group.position.copy(worm.home);
      worm.group.rotation.set(0, 0, 0);
      worm.group.visible = state.theme === "forest";
      worm.target.copy(worm.home);
      worm.targetTimer = Math.random() * WORM_TARGET_REFRESH_INTERVAL;
      worm.previousPosition.copy(worm.home);
      worm.model.position.x = worm.baseModelX;
      worm.model.position.y = worm.baseModelY;
      worm.model.position.z = worm.baseModelZ;
      worm.model.rotation.x = worm.baseModelRotationX;
      if (worm.action) {
        worm.action.reset();
        worm.action.time = worm.animationOffset;
        worm.action.play();
      }
      worm.spineBones.forEach(({ bone, baseQuaternion }) => {
        bone.quaternion.copy(baseQuaternion);
      });
      resetWormMeshDeformation(worm);
    });
  }

  function updateWorms(dt) {
    if (state.theme !== "forest") {
      wormUpdateAccumulator = 0;
      return;
    }

    wormUpdateAccumulator += dt;
    if (wormUpdateAccumulator < WORM_UPDATE_INTERVAL) return;
    const step = Math.min(wormUpdateAccumulator, WORM_MAX_STEP);
    wormUpdateAccumulator = 0;

    worms.forEach((worm) => {
      if (!worm.group.visible) return;
      worm.targetTimer -= step;
      if (worm.targetTimer <= 0) {
        const angle = state.time * worm.speed + worm.phase;
        const desiredX = worm.home.x + Math.cos(angle) * worm.radiusX;
        const desiredZ = worm.home.z + Math.sin(angle * 0.8) * worm.radiusZ;
        const safe = findOpenForestSpot(desiredX, desiredZ, 0.72, angle);
        worm.target.set(safe.x, worm.home.y, safe.z);
        worm.targetTimer = WORM_TARGET_REFRESH_INTERVAL;
      }

      worm.previousPosition.copy(worm.group.position);
      const nextX = THREE.MathUtils.damp(worm.group.position.x, worm.target.x, 3.4, step);
      const nextZ = THREE.MathUtils.damp(worm.group.position.z, worm.target.z, 3.4, step);
      const moveX = nextX - worm.group.position.x;
      const moveZ = nextZ - worm.group.position.z;
      const moveDistance = Math.hypot(moveX, moveZ);
      const maxMoveDistance = WORM_MAX_MOVE_SPEED * step;
      if (moveDistance > maxMoveDistance && moveDistance > 0.0001) {
        const scale = maxMoveDistance / moveDistance;
        worm.group.position.x += moveX * scale;
        worm.group.position.z += moveZ * scale;
      } else {
        worm.group.position.x = nextX;
        worm.group.position.z = nextZ;
      }
      worm.group.position.y = worm.home.y;

      const travel = tempVector.copy(worm.group.position).sub(worm.previousPosition);
      travel.y = 0;
      if (travel.lengthSq() > 0.000001) {
        const targetYaw = Math.atan2(travel.x, travel.z);
        worm.group.rotation.y = THREE.MathUtils.lerp(
          worm.group.rotation.y,
          targetYaw,
          1 - Math.exp(-step * 7),
        );
      }

      if (worm.hasBakedAnimation) {
        worm.mixer.update(step);
      } else {
        worm.spineBones.forEach(({ bone, baseQuaternion }, boneIndex) => {
          const wave = Math.sin(
            state.time * worm.slitherSpeed - boneIndex * 0.72 + worm.phase,
          );
          const secondaryWave = Math.sin(
            state.time * worm.slitherSpeed * 0.72 - boneIndex * 0.54 + worm.phase,
          );
          bone.quaternion.copy(baseQuaternion);
          bone.rotateY(wave * worm.slitherAmplitude);
          bone.rotateZ(secondaryWave * worm.slitherAmplitude * 0.34);
        });
        updateWormMeshDeformation(worm);
      }

      worm.model.position.y =
        worm.baseModelY
        + Math.max(0, Math.sin(state.time * worm.slitherSpeed + worm.phase)) * 0.025;
      worm.model.position.x = worm.baseModelX;
      worm.model.position.z = worm.baseModelZ;
      worm.model.rotation.x =
        worm.baseModelRotationX + Math.sin(state.time * 2.1 + worm.phase) * 0.018;
    });
  }

  return {
    worms,
    buildWorms,
    resetWorms,
    updateWorms,
  };
}
