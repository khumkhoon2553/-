// Keyboard/mouse state with named actions. Bindings for later phases are declared
// now so gameplay code only ever asks for actions, never raw keys.
export const ACTIONS = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  sprint: ['ShiftLeft', 'ShiftRight'],
  jump: ['Space'],
  crouch: ['KeyC'], // Phase 2: crouch, Shift+C slide (not implemented yet)
  interact: ['KeyF'], // Phase 3: cover (not implemented yet)
  fire: ['Mouse0'], // Phase 4: firearm (not implemented yet)
  reset: ['KeyR'], // debug: respawn
  debug: ['Backquote'], // debug: toggle animation overlay
};

const GAME_KEYS = new Set(Object.values(ACTIONS).flat().filter((c) => !c.startsWith('Mouse')));

export class Input {
  constructor(element) {
    this.element = element;
    this.down = new Set();
    this.pressed = new Set();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;
    this.pointerLocked = false;
    this._bind();
  }

  _bind() {
    window.addEventListener('keydown', (e) => {
      if (GAME_KEYS.has(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.down.add(e.code);
      this.pressed.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => this.down.clear());

    this.element.addEventListener('mousedown', (e) => {
      const code = `Mouse${e.button}`;
      this.down.add(code);
      this.pressed.add(code);
    });
    window.addEventListener('mouseup', (e) => this.down.delete(`Mouse${e.button}`));
    this.element.addEventListener('contextmenu', (e) => e.preventDefault());

    document.addEventListener('mousemove', (e) => {
      if (!this.pointerLocked) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });
    this.element.addEventListener(
      'wheel',
      (e) => {
        this.wheel += Math.sign(e.deltaY);
        e.preventDefault();
      },
      { passive: false },
    );
    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.element;
    });
  }

  requestPointerLock() {
    try {
      const p = this.element.requestPointerLock?.();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      /* browser refused (e.g. re-lock too soon after Esc) */
    }
  }

  isActionDown(action) {
    return ACTIONS[action].some((c) => this.down.has(c));
  }

  wasActionPressed(action) {
    return ACTIONS[action].some((c) => this.pressed.has(c));
  }

  consumeMouse() {
    const d = { x: this.mouseDX, y: this.mouseDY, wheel: this.wheel };
    this.mouseDX = this.mouseDY = this.wheel = 0;
    return d;
  }

  /** Call once at the end of every frame. */
  endFrame() {
    this.pressed.clear();
  }
}
