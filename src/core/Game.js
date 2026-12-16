import * as THREE from 'three';
import { CONFIG } from './config.js';
import { Input } from './Input.js';
import { AssetLoader } from '../assets/AssetLoader.js';
import { CollisionWorld } from '../world/CollisionWorld.js';
import { Level } from '../world/Level.js';
import { CharacterModel } from '../character/CharacterModel.js';
import { ProceduralAnimator } from '../character/ProceduralAnimator.js';
import { CharacterAnimator } from '../animation/CharacterAnimator.js';
import { loadAnimationLibrary } from '../animation/AnimationLibrary.js';
import { PlayerController } from '../character/PlayerController.js';
import { ThirdPersonCamera } from '../camera/ThirdPersonCamera.js';
import { HUD } from '../ui/HUD.js';

const SUN_OFFSET = new THREE.Vector3(14, 26, 10);

export class Game {
  constructor(container) {
    this.container = container;
  }

  async init() {
    this._setupRenderer();
    this._setupScene();
    this.hud = new HUD(this.container);
    this.input = new Input(this.renderer.domElement);

    const aniso = this.renderer.capabilities.getMaxAnisotropy();
    this.collision = new CollisionWorld();
    this.level = new Level(this.scene, this.collision, aniso).build();
    this.cameraRig = new ThirdPersonCamera(this.camera, this.input, this.level.cameraBlockers, CONFIG.camera);

    this.character = new CharacterModel();
    this.scene.add(this.character.root);
    const loader = new AssetLoader({ onProgress: (f) => this.hud.setLoadingProgress(f) });
    try {
      await this.character.load(loader, CONFIG.character.url, CONFIG.character.targetHeight, aniso);
      const rig = this.character.rig;
      if (!rig.isHumanoid) {
        console.warn('[Character] Rig missing bones:', rig.missingBones);
        this.hud.warn('Character rig incomplete — procedural animation disabled. See console.');
      }
      console.info(
        `[Character] loaded: ${rig.bones.size} bones, ${rig.skinnedMeshes.length} skinned mesh(es), ` +
          `${this.character.animations.length} clip(s), source height ${this.character.sourceHeight.toFixed(3)}`,
      );
    } catch (err) {
      console.error('[Character] load failed, using fallback mannequin:', err);
      this.character.useFallback();
      this.hud.warn(`Character model failed to load (${err.message}). Using fallback mannequin.`);
    }

    this.animator = await this._createAnimator();
    this.player = new PlayerController({
      input: this.input,
      collision: this.collision,
      cameraRig: this.cameraRig,
      character: this.character,
      config: CONFIG.player,
      physics: CONFIG.physics,
    });
    // Slide collision height follows the slide clip's real body height during the drop-in.
    this.player.setSlideProfile(this.animator.slideProfile?.() ?? null);
    this.cameraRig.yaw = 0;
    this.cameraRig.snapTo(this.player.position);

    this.hud.hideLoading();
    this.hud.setPointerLocked(false);
    this.hud.onStartClick(() => this.input.requestPointerLock());
    this.renderer.domElement.addEventListener('click', () => {
      if (!this.input.pointerLocked) this.input.requestPointerLock();
    });
    document.addEventListener('pointerlockchange', () => this.hud.setPointerLocked(this.input.pointerLocked));

    window.addEventListener('resize', () => this._resize());
    this.timer = new THREE.Timer();
    this.timer.connect(document); // pauses delta while the tab is hidden
    this.renderer.setAnimationLoop((t) => this._frame(t));
  }

  /** Clip-based animator; the procedural layer is only a fallback if clips can't be used. */
  async _createAnimator() {
    const rig = this.character.rig;
    if (!rig?.isHumanoid) return new ProceduralAnimator(this.character, CONFIG.player);
    this.hud.setLoadingText('Animations…');
    const { clips, errors } = await loadAnimationLibrary(CONFIG.animation.baseUrl, rig, {
      onProgress: (f) => this.hud.setLoadingProgress(f, 'Animations…'),
    });
    for (const e of errors) console.error(`[Animation] ${e.file} (${e.key}): ${e.message}`);
    const missingCore = CONFIG.animation.required.filter((k) => !clips[k]);
    if (missingCore.length) {
      this.hud.warn(`Animation clips missing/failed: ${missingCore.join(', ')} — using procedural fallback. See console.`);
      return new ProceduralAnimator(this.character, CONFIG.player);
    }
    if (errors.length) this.hud.warn(`Optional clips failed: ${errors.map((e) => e.file).join(', ')}`);
    for (const [k, c] of Object.entries(clips)) {
      console.info(
        `[Animation] ${k}: ${c.file} [${c.start.toFixed(2)}–${c.end.toFixed(2)}s]` +
          (c.loop ? ` speed ${c.naturalSpeed.toFixed(2)} m/s, stride ${c.stride.toFixed(2)} m` : ''),
      );
    }
    return new CharacterAnimator(this.character, clips, CONFIG.player);
  }

  _setupRenderer() {
    const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.setSize(window.innerWidth, window.innerHeight);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap; // PCFSoft was removed in r186
    this.container.appendChild(r.domElement);
    this.renderer = r;
  }

  _setupScene() {
    const scene = new THREE.Scene();
    const sky = new THREE.Color(0xbfd3e6);
    scene.background = sky;
    scene.fog = new THREE.Fog(sky, 45, 150);

    scene.add(new THREE.HemisphereLight(0xe4f0ff, 0x5b5650, 1.2));
    const sun = new THREE.DirectionalLight(0xfff1de, 2.6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const s = sun.shadow.camera;
    s.left = s.bottom = -28;
    s.right = s.top = 28;
    s.near = 1;
    s.far = 90;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    scene.add(sun, sun.target);
    this.sun = sun;

    this.camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, window.innerWidth / window.innerHeight, 0.05, 400);
    this.scene = scene;
  }

  _resize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  _frame(timestamp) {
    this.timer.update(timestamp);
    const dt = Math.min(this.timer.getDelta(), CONFIG.physics.maxDt);
    this.cameraRig.updateRotation();
    this.player.update(dt);
    this.animator.update(dt, this.player.getAnimationState());
    this.cameraRig.updatePosition(dt, this.player.position, this.player.sprintRatio);

    // Keep the shadow frustum centered on the player.
    this.sun.position.copy(this.player.position).add(SUN_OFFSET);
    this.sun.target.position.copy(this.player.position);

    this.hud.update(dt, this.player, CONFIG.player.sprintSpeed);
    if (this.input.wasActionPressed('debug')) this.hud.toggleDebug();
    this.hud.updateAnimDebug(this.animator.getDebugInfo?.() ?? null, this.player.state, this.player);
    this.renderer.render(this.scene, this.camera);
    this.input.endFrame();
  }
}
