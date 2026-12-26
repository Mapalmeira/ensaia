// The piano keyboard at the bottom of the page: shows the keys held on the piano and those to press.

const FIRST_KEY = 21; // A0, the lowest key of a piano
const LAST_KEY = 108; // C8
const MIN_KEY_WIDTH = 18; // pixels of a white key; narrower screens show only the range of the piece
const BLACK_WIDTH = 0.58; // of a white key
const NAMES = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "G♯", "A", "B♭", "B"];
const SIGNS = { right: "✓", wrong: "×" }; // so that the verdict does not depend on colour alone
const isBlack = (pitch) => [1, 3, 6, 8, 10].includes(pitch % 12);

export class Keyboard {
  /** onNote(pitch, isDown) is called when a key is pressed with the mouse or a finger. */
  constructor(element, onNote) {
    this.element = element;
    this.keys = new Map();
    this.shown = new Map(); // pitch -> the classes and the finger or sign now on the key
    this.range = [FIRST_KEY, LAST_KEY];
    this.held = new Map(); // pointer -> pitch
    element.addEventListener("pointerdown", (e) => {
      const pitch = Number(e.target.closest("[data-pitch]")?.dataset.pitch);
      if (!pitch) return;
      element.setPointerCapture(e.pointerId);
      this.held.set(e.pointerId, pitch);
      onNote(pitch, true);
    });
    const release = (e) => {
      if (!this.held.has(e.pointerId)) return;
      onNote(this.held.get(e.pointerId), false);
      this.held.delete(e.pointerId);
    };
    element.addEventListener("pointerup", release);
    element.addEventListener("pointercancel", release);
    this.layOut();
  }

  setRange(low, high) {
    this.range = [low, high];
    this.layOut();
  }

  /** Draws all 88 keys when they fit, or else whole octaves around the range of the piece. */
  layOut() {
    const all = this.element.clientWidth / 52 >= MIN_KEY_WIDTH;
    const first = all ? FIRST_KEY : Math.max(FIRST_KEY, this.range[0] - (this.range[0] % 12));
    const last = all ? LAST_KEY : Math.min(LAST_KEY, this.range[1] + 11 - (this.range[1] % 12));
    if (first === this.first && last === this.last) return;
    [this.first, this.last] = [first, last];
    this.keys.clear();
    this.shown.clear();
    const pitches = Array.from({ length: last - first + 1 }, (_, i) => first + i);
    const width = 100 / pitches.filter((p) => !isBlack(p)).length;
    let whites = 0;
    this.element.replaceChildren(...pitches.map((pitch) => {
      const key = document.createElement("div");
      const black = isBlack(pitch);
      key.className = black ? "key black" : "key white";
      key.dataset.pitch = pitch;
      key.style.left = `${(whites - (black ? BLACK_WIDTH / 2 : 0)) * width}%`;
      key.style.width = `${(black ? BLACK_WIDTH : 1) * width}%`;
      if (!black) whites++;
      if (pitch % 12 === 0) key.dataset.name = `${NAMES[0]}${pitch / 12 - 1}`;
      const finger = document.createElement("span");
      key.append(finger);
      this.keys.set(pitch, key);
      return key;
    }));
  }

  /** targets: [{pitch, hand, finger, held}], the keys to press or keep down. down: Map from pitch to its verdict. */
  show(targets, down) {
    const wanted = new Map();
    for (const { pitch, hand, finger, held } of targets) {
      if (wanted.has(pitch) && held) continue; // a key to strike matters more than one to keep down
      wanted.set(pitch, { classes: `${held ? "keep" : "press"} hand-${hand}`, finger });
    }
    for (const [pitch, verdict] of down) {
      wanted.set(pitch, { classes: `${wanted.get(pitch)?.classes ?? ""} down ${verdict}`, finger: SIGNS[verdict] ?? wanted.get(pitch)?.finger ?? "" });
    }
    for (const [pitch, key] of this.keys) {
      const { classes = "", finger = "" } = wanted.get(pitch) ?? {};
      const look = `${classes}|${finger}`;
      if ((this.shown.get(pitch) ?? "|") === look) continue;
      this.shown.set(pitch, look);
      key.className = `key ${isBlack(pitch) ? "black" : "white"} ${classes}`;
      key.firstChild.textContent = finger;
    }
  }
}
