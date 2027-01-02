// Tracks manual movement along the score until practice can resume at the new position.

const DRAG_THRESHOLD = 4; // pixels
const RELEASE_DELAY = 100; // ms without moving before a release stops the strip
const FRICTION = 0.35; // s, time constant for slowing down
const MAX_SPEED = 5000; // pixels per second
const STOP_SPEED = 30; // pixels per second
const SETTLE_DELAY = 0.2; // s at rest before practice can resume

export class StripNavigation {
  #preview = null;
  #drag = null;

  /** moveByPixels(position, pixels) maps a horizontal drag to a score position. */
  constructor(moveByPixels) {
    this.moveByPixels = moveByPixels;
  }

  get position() {
    return this.#preview?.position ?? null;
  }

  get grabbed() {
    return this.#preview?.grabbed ?? false;
  }

  clear() {
    this.#preview = null;
  }

  startDrag(position, x, time) {
    this.#drag = { position, origin: x, x, time, velocity: 0, moved: false };
    if (this.#preview) Object.assign(this.#preview, { velocity: 0, grabbed: true });
  }

  moveDrag(x, time) {
    const drag = this.#drag;
    if (!drag || (!drag.moved && Math.abs(x - drag.origin) < DRAG_THRESHOLD)) return false;

    const seconds = Math.max(1, time - drag.time) / 1000;
    const velocity = (drag.velocity + (x - drag.x) / seconds) / 2;
    Object.assign(drag, { x, time, velocity: Math.max(-MAX_SPEED, Math.min(MAX_SPEED, velocity)), moved: true });
    this.#preview = { position: this.moveByPixels(drag.position, x - drag.origin), velocity: 0, idle: 0, grabbed: true };
    return true;
  }

  endDrag(time) {
    const drag = this.#drag;
    this.#drag = null;
    if (!drag || !this.#preview) return;

    const velocity = time - drag.time > RELEASE_DELAY ? 0 : drag.velocity;
    Object.assign(this.#preview, { velocity, idle: 0, grabbed: false });
  }

  scroll(position, pixels) {
    this.#preview = { position: this.moveByPixels(position, -pixels), velocity: 0, idle: 0, grabbed: false };
  }

  /** Advances manual motion. Returns true once the strip has rested long enough to resume. */
  advance(seconds) {
    const preview = this.#preview;
    if (!preview || preview.grabbed) return false;
    if (Math.abs(preview.velocity) > STOP_SPEED) {
      preview.position = this.moveByPixels(preview.position, preview.velocity * seconds);
      preview.velocity *= Math.exp(-seconds / FRICTION);
      return false;
    }
    preview.idle += seconds;
    return preview.idle > SETTLE_DELAY;
  }
}
