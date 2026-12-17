import { CityKit, CityRayTarget } from './CityKit.js';
import { buildSectionA } from './SectionA.js';
import { buildSectionB } from './SectionB.js';
import { buildSectionC } from './SectionC.js';
import { buildBackdrop } from './Backdrop.js';

/**
 * Phase 7 level: START -> A (urban parkour district) -> B (skate park arena) ->
 * C (multi-story boss structure) -> END, built into `level` (a Level instance).
 * Returns the route description used by LevelProgress and the parkour swing bars:
 *   spawn, checkpoints (ordered), zones (ground areas in bounds), swingBars, end, stats.
 */
export function buildCity(level, { aniso = 1 } = {}) {
  const kit = new CityKit(level, { aniso });
  const route = { checkpoints: [], zones: [], swingBars: [], end: null };
  buildSectionA(kit, route);
  buildSectionB(kit, route);
  buildSectionC(kit, route);
  buildBackdrop(kit);
  const meshes = kit.finalize();
  route.spawn = { pos: route.checkpoints[0].pos, facing: route.checkpoints[0].facing };
  route.stats = { ...kit.stats, meshes: meshes.length, colliders: level.collision.colliders.length };
  level.cameraBlockers.length = 0;
  level.cameraBlockers.push(new CityRayTarget(level.collision));
  level.sky = kit.tex.sky;
  return route;
}
