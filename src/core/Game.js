import * as THREE from 'three';
import { CONFIG } from './config.js';
import { Input } from './Input.js';
import { AssetLoader } from '../assets/AssetLoader.js';
import { CollisionWorld } from '../world/CollisionWorld.js';
import { Level } from '../world/Level.js';
import { CharacterModel } from '../character/CharacterModel.js';
import { ProceduralAnimator } from '../character/ProceduralAnimator.js';
import { CharacterAnimator } from '../animation/CharacterAnimator.js';
import { loadAnimationLibrary, TRAVERSAL_POOLS } from '../animation/AnimationLibrary.js';
import { PoolRegistry } from '../parkour/ClipPool.js';
import { ParkourController } from '../parkour/ParkourController.js';
import { ObstacleProbe } from '../parkour/ObstacleProbe.js';
import { CoverController } from '../cover/CoverController.js';
import { WeaponController } from '../weapon/WeaponController.js';
import { WEAPON } from '../weapon/weaponConfig.js';
import animationFiles from 'virtual:animation-manifest';
import { PlayerController } from '../character/PlayerController.js';
import { ThirdPersonCamera } from '../camera/ThirdPersonCamera.js';
import { HUD } from '../ui/HUD.js';
import { LevelProgress } from '../world/LevelProgress.js';
import { createBossEncounter } from '../boss/BossEncounter.js';
import { GameFlow } from './GameFlow.js';

const SECTION_TITLES = { A: 'Urban Parkour District', B: 'Skate Park Arena', C: 'Multi-Story Boss Arena' };

const SUN_OFFSET = new THREE.Vector3(14, 26, 10);

export class Game {
  constructor(container) {
    this.container = container;
  }

  async init() {
    // ?flow=off: development mode without menus / cutscenes / music (straight into gameplay).
    this.flowEnabled = new URLSearchParams(window.location.search).get('flow') !== 'off';
    this._setupRenderer();
    this._setupScene();
    this.hud = new HUD(this.container);
    this.input = new Input(this.renderer.domElement);

    const aniso = this.renderer.capabilities.getMaxAnisotropy();
    this.collision = new CollisionWorld();
    // Phase 7 city by default; the Phases 1-6 test courses with ?level=sandbox.
    const layout = new URLSearchParams(window.location.search).get('level') === 'sandbox' ? 'sandbox' : 'city';
    this.level = new Level(this.scene, this.collision, aniso).build({ layout });
    if (this.level.route) {
      this._setupCityLook();
      const st = this.level.route.stats;
      console.info(`[Level] city: ${st.colliders} colliders, ${st.meshes} merged meshes, ${st.triangles} triangles, ${st.decals} decals, ${this.level.route.checkpoints.length} checkpoints, ${this.level.route.swingBars.length} swing bars`);
    }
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
    this.parkour = this._createParkour();
    this.cover = new CoverController({ collision: this.collision, probe: this.parkour?.probe ?? new ObstacleProbe(this.collision), config: CONFIG.player });
    // Cover clips (if loaded): back-to-wall sneaks and turns; otherwise fallback clips.
    this.cover.setAnimSet(this.animator.coverAnimSet?.() ?? null);
    this.weapon = await this._createWeapon(loader);
    this.player = new PlayerController({
      weapon: this.weapon,
      cover: this.cover,
      parkour: this.parkour,
      input: this.input,
      collision: this.collision,
      cameraRig: this.cameraRig,
      character: this.character,
      config: CONFIG.player,
      physics: CONFIG.physics,
    });
    if (this.weapon) {
      this.weapon.attach(this.player); // rest pose: before the first animation update
      this.cameraRig.setAim(0, WEAPON.aimCamera);
      console.info('[Weapon] UZI', JSON.stringify(this.weapon.model.info), this.weapon.mounted ? 'mounted in RightHand' : 'fallback mount (no hand bone)');
    }
    // Slide collision height follows the slide clip's real body height during the drop-in.
    this.player.setSlideProfile(this.animator.slideProfile?.() ?? null);
    this.cameraRig.yaw = 0;
    this.cameraRig.snapTo(this.player.position);
    if (this.level.route) {
      // Phase 7: swing bars, checkpoints / out-of-bounds respawn, END point.
      this.parkour?.setSwingBars(this.level.route.swingBars);
      if (this.parkour && !this.parkour.pools.has('swing')) this.hud.warn('Swing clip (Run And Swing.fbx) missing — swing bars disabled.');
      this.progress = new LevelProgress(this.level.route, { player: this.player, cameraRig: this.cameraRig, onEvent: (e) => this._onProgress(e) });
      this.player.respawn();
      this.progress.respawns = 0;
      this.hud.setLocation(SECTION_TITLES.A, this.progress.checkpoint.name);
      await this._createBoss(aniso);
    }

    this.hud.hideLoading();
    if (this.flowEnabled && this.level.route) {
      // Menus, level select, pause, settings, music, cutscenes, end-of-game summary.
      this.flow = new GameFlow(this, { sectionTitles: SECTION_TITLES });
      this.flow.showMainMenu();
    } else {
      this.hud.setPointerLocked(false);
      this.hud.el.start.addEventListener('click', () => this.input.requestPointerLock());
      this.renderer.domElement.addEventListener('click', () => {
        if (!this.input.pointerLocked) this.input.requestPointerLock();
      });
      document.addEventListener('pointerlockchange', () => this.hud.setPointerLocked(this.input.pointerLocked));
    }

    window.addEventListener('resize', () => this._resize());
    this.timer = new THREE.Timer();
    this.timer.connect(document); // pauses delta while the tab is hidden
    this.renderer.setAnimationLoop((t) => this._frame(t));
  }

  /**
   * Final boss (city only). The boss model and its baked clips load with the level; the
   * very heavy gun model streams in the background (?bossgun=off skips it).
   */
  async _createBoss(aniso) {
    const gunOff = new URLSearchParams(window.location.search).get('bossgun') === 'off';
    this.hud.setLoadingText('Boss…');
    try {
      this.bossEncounter = await createBossEncounter({
        scene: this.scene,
        collision: this.collision,
        weapon: this.weapon,
        player: this.player,
        progress: this.progress,
        cameraRig: this.cameraRig,
        hud: this.hud,
        input: this.input,
        loader: new AssetLoader({ onProgress: (f) => this.hud.setLoadingProgress(f, 'Boss…') }),
        loadGun: gunOff ? () => Promise.reject(new Error('disabled by ?bossgun=off')) : (url) => new AssetLoader().loadGLTF(url),
        aniso,
        animBaseUrl: CONFIG.animation.baseUrl,
        animFiles: animationFiles,
        managed: this.flowEnabled, // the UI flow presents defeat / victory / retry
      });
      const b = this.bossEncounter.boss;
      console.info(`[Boss] loaded: ${b.model.rig.bones.size} bones, clips ${Object.keys(this.bossEncounter.clips).join(', ')}, health ${b.hp}`);
    } catch (err) {
      console.error('[Boss] failed to load:', err);
      this.hud.warn(`Boss failed to load (${err.message}).`);
    }
  }

  /** Phase 6 weapon (optional: the game runs without it if the model fails to load). */
  async _createWeapon(loader) {
    const w = new WeaponController({ scene: this.scene, input: this.input, camera: this.camera, cameraRig: this.cameraRig, character: this.character, collision: this.collision });
    try {
      this.hud.setLoadingText('Weapon…');
      await w.load(loader);
      return w;
    } catch (err) {
      console.error('[Weapon] UZI failed to load:', err);
      this.hud.warn(`Weapon model failed to load (${err.message}). Weapon disabled.`);
      return null;
    }
  }

  /** Traversal system: needs the clip-based animator and its traversal pools. */
  _createParkour() {
    if (!this.clips) return null;
    const pools = new PoolRegistry(this.clips, TRAVERSAL_POOLS);
    const summary = pools.summary();
    console.info('[Parkour] clip pools:', Object.entries(summary).map(([k, v]) => `${k}=${v.length ? v.join(',') : '(none)'}`).join('  '));
    const missing = ['runningVault', 'mantle', 'wallClimb'].filter((k) => !pools.has(k));
    if (missing.length) this.hud.warn(`Parkour clips missing: ${missing.join(', ')} — those actions are disabled.`);
    return new ParkourController({ collision: this.collision, pools, config: CONFIG.player });
  }

  /** Clip-based animator; the procedural layer is only a fallback if clips can't be used. */
  async _createAnimator() {
    const rig = this.character.rig;
    if (!rig?.isHumanoid) return new ProceduralAnimator(this.character, CONFIG.player);
    this.hud.setLoadingText('Animations…');
    const { clips, errors } = await loadAnimationLibrary(CONFIG.animation.baseUrl, rig, {
      onProgress: (f) => this.hud.setLoadingProgress(f, 'Animations…'),
      files: animationFiles,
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
          (c.cover && c.loop
            ? ` sideways ${c.lateralSpeed.toFixed(2)} m/s, hold frame ${c.holdTime.toFixed(2)}s`
            : c.loop && !c.pool ? ` speed ${c.naturalSpeed.toFixed(2)} m/s, stride ${c.stride.toFixed(2)} m` : '') +
          (c.turn && c.meta ? ` [cover turn, root shift ${c.meta.shiftX.toFixed(2)} m]` : '') +
          (c.pool ? ` [pool ${c.pool}]` : ''),
      );
    }
    this.clips = clips;
    const animator = new CharacterAnimator(this.character, clips, CONFIG.player);
    for (const h of ['low', 'high']) {
      if (!animator.coverSets[h]) console.info(`[Animation] no ${h} cover sneak clips — ${h} cover uses the fallback clips`);
    }
    return animator;
  }

  /** Phase 7 look: comic sky, lavender fog, brighter hemisphere light. */
  _setupCityLook() {
    const scene = this.scene;
    scene.background = this.level.sky;
    scene.fog = new THREE.Fog(0xd4d2f6, 70, 320);
    this.hemi.color.set(0xd6e6ff);
    this.hemi.groundColor.set(0x8f84b0);
    this.hemi.intensity = 1.35;
    this.sun.color.set(0xfff0dc);
    this.sun.intensity = 2.5;
    const s = this.sun.shadow.camera;
    s.left = s.bottom = -32;
    s.right = s.top = 32;
    s.updateProjectionMatrix();
    this.camera.far = 700;
    this.camera.updateProjectionMatrix();
  }

  _onProgress(e) {
    const cp = e.checkpoint;
    if (e.type === 'checkpoint') {
      if (e.newSection) {
        const z = { A: 1, B: 2, C: 3 }[cp.section];
        this.hud.banner(`ZONE ${z - 1} CLEAR`, `Zone ${z} · ${SECTION_TITLES[cp.section]}`);
        this.onZone?.(z);
      }
      else this.hud.toast(`Checkpoint · ${cp.name}`);
      this.hud.setLocation(SECTION_TITLES[cp.section], cp.name);
      console.info(`[Level] checkpoint ${cp.id} (${cp.name})`);
    } else if (e.type === 'respawn') {
      this.hud.setLocation(SECTION_TITLES[cp.section], cp.name);
    } else if (e.type === 'oob') {
      this.hud.toast('Out of bounds — back to the checkpoint');
      console.info(`[Level] out of bounds -> ${cp.id}`);
    } else if (e.type === 'end') {
      const m = Math.floor(e.time / 60);
      const s = Math.floor(e.time % 60).toString().padStart(2, '0');
      this.hud.banner('END', `Route complete · ${m}:${s} · ${e.respawns} respawn(s)`, 6);
      console.info(`[Level] END reached in ${e.time.toFixed(1)} s, ${e.respawns} respawn(s)`);
    }
  }

  /** Bottom-centre hint: cover prompt first, else a swing bar ahead. */
  _prompt() {
    if (this.player.coverPrompt) return this.player.coverPrompt;
    if (!this.parkour?.swingBars.length) return null;
    const v = this.player.velocity;
    const hs = Math.hypot(v.x, v.z);
    const dir = hs > 0.5 ? { x: v.x / hs, z: v.z / hs } : { x: -Math.sin(this.cameraRig.yaw), z: -Math.cos(this.cameraRig.yaw) };
    return this.parkour.swingHint(dir) ? 'Swing bar ahead — run at it and hold SPACE' : null;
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

    this.hemi = new THREE.HemisphereLight(0xe4f0ff, 0x5b5650, 1.2);
    scene.add(this.hemi);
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
    const realDt = this.timer.getDelta();
    const dt = Math.min(realDt, CONFIG.physics.maxDt);
    const f = this.flow ? this.flow.frame(dt, realDt) : { step: true, render: true };
    if (f.step) this._step(dt, realDt);
    f.after?.();
    if (f.render) this.renderer.render(this.scene, this.camera);
    this.input.endFrame();
  }

  /** One gameplay step (all systems, same order as before the UI flow existed). */
  _step(dt, realDt) {
    this.cameraRig.updateRotation();
    this.weapon?.preUpdate(dt);
    this.player.update(dt);
    this.progress?.update(dt); // checkpoints, out-of-bounds respawn, END
    this.bossEncounter?.update(dt); // boss AI / attacks / hitboxes (before the weapon raycasts)
    this.animator.update(dt, this.player.getAnimationState());
    this.weapon?.preCamera(dt);
    this.cameraRig.updatePosition(dt, this.player.position, this.player.sprintRatio);
    this.weapon?.update(dt); // aim point, holding pose (after the mixer), firing, effects

    // Keep the shadow frustum centered on the player.
    this.sun.position.copy(this.player.position).add(SUN_OFFSET);
    this.sun.target.position.copy(this.player.position);

    this.hud.update(dt, this.player, CONFIG.player.sprintSpeed);
    this.hud.setPrompt(this._prompt());
    this.hud.tick(realDt); // UI timers in real time (not the clamped sim step)
    this.hud.updateWeapon(this.weapon?.hudInfo() ?? null);
    if (this.input.wasActionPressed('debug')) this.hud.toggleDebug();
    this.hud.updateAnimDebug(this.animator.getDebugInfo?.() ?? null, this.player.state, this.player, this.parkour?.debugInfo(), this.cover?.debugInfo(), this.weapon?.debugInfo());
  }
}
