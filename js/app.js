// The page: opens scores, connects the controls and the piano to the practice rules, and draws every frame.

import createModule from "../vendor/verovio/verovio-module.mjs";
import { VerovioToolkit } from "../vendor/verovio/verovio.mjs";
import { Keyboard } from "./keyboard.js";
import { connectMidi, midiAllowed } from "./midi.js";
import { isZip, readMxl } from "./mxl.js";
import { LEARN, Practice } from "./practice.js";
import { parseScore } from "./score.js";
import { Strip } from "./strip.js";

const MAX_FRAME = 0.1; // s; a longer gap between frames means that the page was not running
const CLICK = 4; // pixels that a pointer may move without dragging the strip
const LINE = 30; // pixels per line, for mouse wheels that count in lines
const FRICTION = 0.35; // s, time constant with which a thrown strip slows down
const TOP_SPEED = 5000; // pixels per second at which it can be thrown
const STILL = 30; // pixels per second below which it stops
const SETTLE = 0.2; // s at rest after which practice moves to where the strip was left

const $ = (id) => document.getElementById(id);
const settings = $("settings");
const toolkit = createModule().then((module) => new VerovioToolkit(module));
const down = new Map(); // pitch -> verdict on each key that is down: "right", "wrong" or "free"
const keyboard = new Keyboard($("keyboard"), onNote);
let strip;
let practice;
let browsing = null; // while the player looks for another place: {position, velocity, idle, grabbed}
let lastFrame = 0;
let shownStatus = "";
let wakeLock = null;

// ------------------------------------------------------------------------------ opening a score

async function open(file) {
  $("error").textContent = "";
  $("title").textContent = "Opening…";
  try {
    showMenu(false);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const score = parseScore(isZip(bytes) ? await readMxl(bytes) : decode(bytes));
    const name = file.name.replace(/(\.fingered)?\.\w+$/, "");
    strip ??= new Strip($("strip"), await toolkit);
    strip.zoom = view.zoom;
    practice = null;
    document.body.classList.add("ready");
    $("empty").hidden = true;
    $("practice").hidden = false; // before engraving, which measures what is drawn
    browsing = null;
    strip.load(score);
    const pitches = score.notes.map((n) => n.pitch);
    keyboard.setRange(Math.min(...pitches), Math.max(...pitches));
    practice = new Practice(score, readSettings(), {
      onMark: (notes, state) => strip.mark(notes.flatMap((n) => n.ids), state),
      onJump: () => strip.slide(),
    });
    $("title").textContent = score.title || name;
    drawMap();
  } catch (error) {
    console.error(error);
    document.body.classList.remove("ready");
    $("practice").hidden = true;
    $("headline").textContent = $("detail").textContent = "";
    $("empty").hidden = false;
    $("title").textContent = "Ensaia";
    $("error").textContent = `Could not open ${file.name}. ${error.message}`;
  }
}

/** Some programs save MusicXML as UTF-16, which starts with a byte order mark. */
function decode(bytes) {
  const mark = (bytes[0] << 8) | bytes[1];
  return new TextDecoder(mark === 0xfffe ? "utf-16le" : mark === 0xfeff ? "utf-16be" : "utf-8").decode(bytes);
}

// the file pickers of phones may not know these extensions, and would then refuse the scores
if (matchMedia("(pointer: coarse)").matches) $("file").removeAttribute("accept");
$("file").addEventListener("change", ({ target }) => {
  if (target.files[0]) open(target.files[0]);
  target.value = ""; // so that the same file can be opened again
  target.blur(); // so that the space bar starts the music instead of asking for another file
});
addEventListener("dragover", (e) => {
  e.preventDefault();
  document.body.classList.add("dropping");
});
addEventListener("dragleave", (e) => {
  if (!e.relatedTarget) document.body.classList.remove("dropping");
});
addEventListener("drop", (e) => {
  e.preventDefault();
  document.body.classList.remove("dropping");
  if (e.dataTransfer.files[0]) open(e.dataTransfer.files[0]);
});

// ------------------------------------------------------------------------------ settings

const VIEW_STORAGE_KEY = "ensaia.view";
const KEYBOARD_MODES = ["normal", "compact", "hidden"];
const ZOOM_MIN = 0.75;
const ZOOM_MAX = 1.5;
const ZOOM_STEP = 0.1;

function loadView() {
  try {
    const saved = JSON.parse(localStorage.getItem(VIEW_STORAGE_KEY) || "{}");
    return {
      keyboard: KEYBOARD_MODES.includes(saved.keyboard) ? saved.keyboard : "normal",
      chords: saved.chords !== false,
      fingers: saved.fingers !== false,
      zoom: typeof saved.zoom === "number" ? Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, saved.zoom)) : 1,
    };
  } catch {
    return { keyboard: "normal", chords: true, fingers: true, zoom: 1 };
  }
}

const view = loadView();

function saveView() {
  try {
    localStorage.setItem(VIEW_STORAGE_KEY, JSON.stringify(view));
  } catch {
    // storage disabled
  }
}

function applyView({ recompute = false } = {}) {
  document.body.classList.toggle("hide-harm", !view.chords);
  document.body.classList.toggle("hide-fing", !view.fingers);
  document.body.classList.toggle("keyboard-compact", view.keyboard === "compact");
  document.body.classList.toggle("keyboard-hidden", view.keyboard === "hidden");
  settings.elements.chords.checked = view.chords;
  settings.elements.fingers.checked = view.fingers;
  $("zoom-value").textContent = `${Math.round(view.zoom * 100)}%`;
  const kbBtn = $("keyboard-toggle");
  kbBtn.classList.toggle("state-compact", view.keyboard === "compact");
  kbBtn.classList.toggle("state-hidden", view.keyboard === "hidden");
  kbBtn.setAttribute("aria-label", `Keyboard size: ${view.keyboard}`);
  kbBtn.title = `Keyboard: ${view.keyboard} (click to cycle)`;
  if (strip) {
    strip.zoom = view.zoom;
    if (recompute) strip.recomputeBounds();
    else strip.resize();
  }
  keyboard.layOut();
}

applyView();

function readSettings() {
  const { mode, hands, speed, sectionSize, allowedErrors } = Object.fromEntries(new FormData(settings));
  return { mode, hands, speed: speed / 100, sectionSize: Number(sectionSize), allowedErrors: Number(allowedErrors) };
}

settings.addEventListener("input", (e) => {
  if (e.target.name === "chords" || e.target.name === "fingers") {
    view.chords = settings.elements.chords.checked;
    view.fingers = settings.elements.fingers.checked;
    saveView();
    applyView({ recompute: true });
    return;
  }
  if (!practice) return;
  practice.configure(readSettings());
  drawMap();
});
settings.addEventListener("submit", (e) => e.preventDefault());

$("keyboard-toggle").addEventListener("click", () => {
  const next = (KEYBOARD_MODES.indexOf(view.keyboard) + 1) % KEYBOARD_MODES.length;
  view.keyboard = KEYBOARD_MODES[next];
  saveView();
  applyView();
});

function setZoom(next) {
  view.zoom = Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next)) * 100) / 100;
  saveView();
  applyView();
}

$("zoom-out").addEventListener("click", () => setZoom(view.zoom - ZOOM_STEP));
$("zoom-in").addEventListener("click", () => setZoom(view.zoom + ZOOM_STEP));
$("zoom-reset").addEventListener("click", () => setZoom(1));

// ------------------------------------------------------------------------------ small screens

/** On a phone, the controls stay in a panel that the menu button opens. */
function showMenu(open) {
  document.body.classList.toggle("menu-open", open);
  $("menu").setAttribute("aria-expanded", open);
}

$("menu").addEventListener("click", () => showMenu(!document.body.classList.contains("menu-open")));

$("fullscreen").hidden = !document.fullscreenEnabled;
$("fullscreen").addEventListener("click", () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else fillScreen();
});

async function fillScreen() {
  try {
    await document.documentElement.requestFullscreen();
    await screen.orientation.lock("landscape");
  } catch {
    // the browser does not let pages fill or turn the screen
  }
}

// On a phone on its side, the bars of the browser take a quarter of the height. The first start removes them; whoever
// brings them back keeps them.
const SHORT_TOUCH_SCREEN = matchMedia("(pointer: coarse) and (max-height: 500px)");
let filledOnce = false;

function fillShortScreen() {
  if (filledOnce || !SHORT_TOUCH_SCREEN.matches || !document.fullscreenEnabled) return;
  filledOnce = true;
  if (!document.fullscreenElement) fillScreen();
}

// ------------------------------------------------------------------------------ playing and moving

function toggle() {
  if (!practice) return;
  settle();
  if (practice.playing) practice.pause();
  else {
    fillShortScreen();
    practice.play();
  }
}

function moveBy(sections) {
  if (!practice) return;
  const index = practice.sectionAt(place()) + sections;
  goToSection(Math.min(practice.sections.length - 1, Math.max(0, index)));
}

function goToSection(index) {
  jump(() => practice.goToSection(index));
}

/** Changes the place of the practice, which goes on from there if it was not paused. */
function jump(move) {
  const { playing } = practice;
  browsing = null;
  strip.slide();
  move();
  if (playing) practice.play();
}

$("toggle").addEventListener("click", toggle);
$("previous").addEventListener("click", () => moveBy(-1));
$("next").addEventListener("click", () => moveBy(1));
addEventListener("keydown", (e) => {
  // a focused button keeps the space bar, and a field keeps the arrows too
  if (e.target.closest(e.key === " " ? "input, select, button" : "input, select") || e.ctrlKey || e.metaKey || e.altKey) return;
  const action = { " ": toggle, ArrowLeft: () => moveBy(-1), ArrowRight: () => moveBy(1) }[e.key];
  if (!action) return;
  e.preventDefault();
  action();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) practice?.pause();
});

const stripElement = $("strip");
stripElement.addEventListener("pointerdown", (e) => {
  if (!practice || e.button) return;
  showMenu(false);
  stripElement.setPointerCapture(e.pointerId);
  const from = place();
  let last = { x: e.clientX, time: e.timeStamp };
  let velocity = 0;
  let moved = false;
  if (browsing) Object.assign(browsing, { velocity: 0, grabbed: true });
  const move = (event) => {
    if (!moved && Math.abs(event.clientX - e.clientX) < CLICK) return;
    moved = true;
    stripElement.classList.add("dragging");
    const seconds = Math.max(1, event.timeStamp - last.time) / 1000;
    velocity = (velocity + (event.clientX - last.x) / seconds) / 2;
    velocity = Math.max(-TOP_SPEED, Math.min(TOP_SPEED, velocity));
    last = { x: event.clientX, time: event.timeStamp };
    browsing = { position: strip.dragged(from, event.clientX - e.clientX), velocity: 0, idle: 0, grabbed: true };
  };
  const end = (event) => {
    stripElement.removeEventListener("pointermove", move);
    stripElement.classList.remove("dragging");
    const held = event.timeStamp - last.time > MAX_FRAME * 1000; // it was stopped before it was released
    if (browsing) Object.assign(browsing, { velocity: held ? 0 : velocity, idle: 0, grabbed: false });
  };
  stripElement.addEventListener("pointermove", move);
  stripElement.addEventListener("lostpointercapture", end, { once: true });
});

stripElement.addEventListener("wheel", (e) => {
  if (!practice) return;
  e.preventDefault();
  const pixels = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * (e.deltaMode ? LINE : 1);
  browsing = { position: strip.dragged(place(), -pixels), velocity: 0, idle: 0, grabbed: false };
}, { passive: false });

/** The position under the playhead. */
function place() {
  return browsing?.position ?? Math.max(0, practice.position);
}

/** Lets a thrown strip slow down and, once it has rested, practises from there. */
function browse(seconds) {
  if (browsing.grabbed) return;
  if (Math.abs(browsing.velocity) > STILL) {
    browsing.position = strip.dragged(browsing.position, browsing.velocity * seconds);
    browsing.velocity *= Math.exp(-seconds / FRICTION);
    return;
  }
  browsing.idle += seconds;
  if (browsing.idle > SETTLE) settle();
}

function settle() {
  if (!browsing) return;
  const { position } = browsing;
  jump(() => practice.goTo(position));
}

// ------------------------------------------------------------------------------ piano

function onNote(pitch, isDown) {
  if (isDown) {
    if (practice?.playing && !browsing?.grabbed) settle(); // during a pause, the piano does not move the page
    down.set(pitch, practice?.press(pitch) ?? "free");
  } else {
    down.delete(pitch);
    practice?.release(pitch);
  }
}

async function connect() {
  try {
    await connectMidi({ onNote, onInputs: showPiano });
    $("connect").hidden = true;
  } catch (error) {
    showPiano([], error.message);
  }
}

function showPiano(names, problem = "No piano found. Connect it by USB and turn it on.") {
  if (!names.length) for (const pitch of [...down.keys()]) onNote(pitch, false);
  $("piano").hidden = false;
  $("piano").classList.toggle("missing", !names.length);
  $("piano").textContent = names.length ? `Listening to ${names.join(", ")}` : problem;
}

$("connect").addEventListener("click", connect);
midiAllowed().then((allowed) => allowed && connect());

// ------------------------------------------------------------------------------ drawing

function drawMap() {
  $("map").replaceChildren(...practice.sections.map((section, i) => {
    const { start, end } = section;
    const button = document.createElement("button");
    button.type = "button";
    button.style.flexGrow = end - start;
    button.title = barsOf(section);
    button.addEventListener("click", () => {
      goToSection(i);
      button.blur(); // so that the space bar pauses instead of pressing the button again
    });
    return button;
  }));
  shownStatus = "";
}

/** The printed numbers of the bars of a section, such as "Bars 7–8, 5–6" where a repeat goes back. */
function barsOf({ measures }) {
  const runs = [];
  for (const m of measures) {
    if (runs.at(-1)?.at(-1).source === m.source - 1) runs.at(-1).push(m);
    else runs.push([m]);
  }
  const names = runs.map((r) => (r.length > 1 ? `${r[0].number}–${r.at(-1).number}` : r[0].number));
  return `${measures.length > 1 ? "Bars" : "Bar"} ${names.join(", ")}`;
}

/** What to tell the player: a headline and what to do. */
function describe() {
  const { phase, playing, rest, errors, allowed, finished, countdown } = practice;
  const training = practice.options.mode === "train";
  if (browsing) return [training ? barsOf(practice.sectionNear(browsing.position)) : "", ""];
  if (!practice.steps.length) return ["This hand has no notes", "Choose the other one"];
  if (finished) return ["End of the piece", "Press start to go again"];
  if (!training) return ["", ""];
  const bars = barsOf(practice.section);
  if (rest && phase === LEARN) return [bars, "Every note found. Now in time"];
  if (rest) return [bars, "Too many errors. Once more from the start"];
  if (!playing) return [bars, "Press start. First find the notes, then play in time"];
  if (phase === LEARN) return [bars, "Find the highlighted keys. The music waits"];
  return [bars, countdown !== null ? "Get ready to play in time" : `In time. Errors: ${errors} of ${allowed} allowed`];
}

function drawStatus() {
  const { mode, speed } = practice.options;
  const [headline, detail] = describe();
  const { start, end } = practice.section;
  const bounds = mode === "train" && !browsing ? [start, end] : [0, 0]; // none while looking for another place
  const active = mode === "train" && !browsing ? practice.sectionIndex : practice.sectionAt(place());
  const pace = `${Math.round(speed * 100)}%  ♩ = ${Math.round(practice.tempo * speed)}`;
  const status = JSON.stringify([headline, detail, active, bounds, [...practice.passed], practice.playing, mode, pace]);
  if (status === shownStatus) return;
  shownStatus = status;
  $("headline").textContent = headline;
  $("detail").textContent = detail;
  $("speed-value").textContent = pace;
  const { min, max, value, style } = settings.elements.speed;
  style.setProperty("--fill", `${((value - min) / (max - min)) * 100}%`);
  $("toggle").setAttribute("aria-label", practice.playing ? "Pause" : "Start");
  document.body.classList.toggle("playing", practice.playing);
  for (const label of document.querySelectorAll(".training")) label.hidden = mode !== "train";
  [...$("map").children].forEach((button, i) => {
    const passed = practice.passed.has(i);
    button.className = `${i === active ? "current" : ""} ${passed ? "passed" : ""}`;
    button.toggleAttribute("aria-current", i === active);
    button.setAttribute("aria-label", passed ? `${button.title}, done` : button.title);
  });
  // screen readers hear about changes of section and phase, but not about every error
  const news = `${headline} ${detail.replace(/ Errors:.*/, "")}`.trim();
  if ($("announcement").textContent !== news) $("announcement").textContent = news;
  strip.setSection(...bounds);
  keepAwake(practice.playing);
}

/** The screen would otherwise turn off, since playing the piano does not count as using the computer. */
async function keepAwake(awake) {
  try {
    if (awake && !wakeLock) wakeLock = await navigator.wakeLock?.request("screen");
    else if (!awake && wakeLock) await wakeLock.release();
    if (!awake || wakeLock?.released) wakeLock = null;
  } catch {
    wakeLock = null; // refused, for example to save battery
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  const seconds = Math.min(MAX_FRAME, (now - lastFrame) / 1000);
  lastFrame = now;
  if (practice) {
    if (browsing) browse(seconds);
    else practice.tick(seconds);
    const targets = browsing ? [] : practice.targets();
    drawStatus();
    strip.setCurrent(targets);
    const countingIn = !browsing && practice.countdown !== null;
    strip.draw(browsing?.position ?? practice.position, seconds, countingIn ? practice.startAt : null);
    keyboard.show(targets, down);
    $("count").textContent = countingIn ? practice.countdown : "";
  } else {
    keyboard.show([], down);
  }
}

const observer = new ResizeObserver(() => {
  strip?.resize();
  keyboard.layOut();
});
observer.observe(document.body);
observer.observe(stripElement);
requestAnimationFrame(frame);
