// Phase 7 level progression: section checkpoints, out-of-bounds respawn and the END
// point.
//
// Checkpoints are ordered along the route; entering a checkpoint's trigger box makes
// it the respawn point if it is further along than the current one (never backward).
// Out of bounds: below OOB_Y while not over one of the route's ground zones (streets,
// gaps between roofs, under the railway), or below the global kill height. Respawn
// (also Backspace) puts the player back on the current checkpoint, facing along the
// route, with the camera behind.

const OOB_Y = 2.0;

const inBox = (b, p) => p.x >= b[0] && p.x <= b[3] && p.y >= b[1] && p.y <= b[4] && p.z >= b[2] && p.z <= b[5];
const inRect = (r, p) => p.x >= r[0] && p.x <= r[2] && p.z >= r[1] && p.z <= r[3];

export class LevelProgress {
  constructor(route, { player, cameraRig, onEvent = () => {} }) {
    this.route = route;
    this.player = player;
    this.cameraRig = cameraRig;
    this.onEvent = onEvent;
    this.index = 0;
    this.finished = false;
    this.time = 0;
    this.respawns = 0;
    this.visited = new Set([route.checkpoints[0].id]);
    this._apply(0);
    // The player's own respawn (Backspace / kill height) goes to the checkpoint too.
    player.onRespawn = () => this._afterRespawn();
  }

  get checkpoint() {
    return this.route.checkpoints[this.index];
  }

  _apply(i) {
    const cp = this.route.checkpoints[i];
    this.player.spawnPoint = { pos: cp.pos, facing: cp.facing };
  }

  _afterRespawn() {
    this.respawns++;
    this.cameraRig.yaw = this.player.facing - Math.PI;
    this.cameraRig.pitch = 0.18;
    this.cameraRig.snapTo(this.player.position);
    this.onEvent({ type: 'respawn', checkpoint: this.checkpoint });
  }

  /** Teleport to checkpoint i (debug / tests; not counted as a respawn). */
  warp(i) {
    this.index = i;
    this._apply(i);
    this.player.respawn();
    this.respawns--;
  }

  /** Start a fresh run at checkpoint i (level select / restart): clears time, respawns, visits. */
  reset(i = 0) {
    this.index = i;
    this.finished = false;
    this.time = 0;
    this.visited = new Set([this.route.checkpoints[i].id]);
    this._apply(i);
    this.player.respawn();
    this.respawns = 0;
  }

  outOfBounds(p = this.player.position) {
    if (p.y >= OOB_Y) return false;
    return !this.route.zones.some((z) => inRect(z, p));
  }

  update(dt) {
    const p = this.player.position;
    if (!this.finished) this.time += dt;
    const cps = this.route.checkpoints;
    for (let i = this.index + 1; i < cps.length; i++) {
      if (!inBox(cps[i].box, p)) continue;
      const prevSection = this.checkpoint.section;
      this.index = i;
      this._apply(i);
      this.visited.add(cps[i].id);
      this.onEvent({ type: 'checkpoint', checkpoint: cps[i], newSection: cps[i].section !== prevSection });
      break;
    }
    if (this.outOfBounds(p)) {
      this.onEvent({ type: 'oob', checkpoint: this.checkpoint });
      this.player.respawn();
      return;
    }
    if (!this.finished && this.route.end && inBox(this.route.end.box, p)) {
      this.finished = true;
      this.onEvent({ type: 'end', time: this.time, respawns: this.respawns });
    }
  }
}
