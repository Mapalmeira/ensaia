// The endless strip of music: Verovio engraves the score as one line, which slides under a fixed playhead.
//
// The line can be tens of thousands of pixels long and has thousands of shapes. The browser moves it cheaply only when it
// can reuse what it has already painted, so the strip moves by scrolling, over an opaque background, and each measure
// has an <svg> of its own, of which only those near the window are displayed. The playhead is a sticky
// element inside the strip, because a layer above it would cost as much as the strip itself. A note that changes colour
// gets a coloured copy over it, in a small <svg> of its own, because any change inside a measure paints all of it again.

import { curve } from "./curve.js";
import { mergeShapes } from "./merge.js";

const SVG = "http://www.w3.org/2000/svg";
const PLAYHEAD = 0.3; // position of the playhead, as a share of the width
const HALF_NOTEHEAD = 113; // in the units of the engraving
const SLACK = HALF_NOTEHEAD; // how far the playhead may be from a note on time, so that the strip moves steadily
const BLEND = 2; // quarter notes that a change of the speed of the strip takes
const MARGIN = 4; // widths of the window left empty before the music, for the count-in
const CROSS = 200; // half the size of the cross over a missed note, in the units of the engraving
const FILL = 0.98; // share of the height of the strip that the music may take
const SHORT = 350; // pixels of height below which the size of the notes matters more than showing every extreme
const RARE = 0.05; // share of the measures that may then be cut off above, and below
const MAX_SCALE = 1.45; // screen pixels per pixel of the engraving
const MIN_MEASURES = 1.3; // that a narrow screen must show
const GLIDE = 0.09; // s, time constant with which a jump settles
const NEAR = [0.4, 1]; // widths of the window, before and after the playhead, displayed
const NOTE_ROOM = 3 * HALF_NOTEHEAD; // left of the middle of a note where a section starts or ends within a measure
const TINT_ROOM = 60; // around the coloured copy of a note, in the units of the engraving
const FINGER_GAP = 40; // between a fingering and a stem, in the units of the engraving
const HARM_SCALE = 0.78; // chord symbol size relative to Verovio's default
const HARM_GAP = 140; // clearance above local measure content, in engraving units
const HARM_STAFF_GAP = 260; // minimum clearance above the top line of staff 1
const ENGRAVING = {
  breaks: "none",
  header: "none",
  footer: "none",
  adjustPageHeight: true,
  adjustPageWidth: true,
  svgViewBox: true,
  scale: 100,
  pageMarginTop: 0,
  pageMarginBottom: 0,
  pageMarginLeft: 0,
  pageMarginRight: 0,
  // unlike in print, room in proportion to the duration, so that the strip moves steadily
  spacingLinear: 0.065,
  spacingNonLinear: 1,
  mnumInterval: 1,
};

const translation = (element) => {
  const [, x, y] = element.getAttribute("transform").match(/translate\(\s*([-\d.]+)[ ,]+([-\d.]+)/);
  return [Number(x), Number(y)];
};
const svgElement = (name, attributes = {}) => {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
};

export class Strip {
  /** The element must contain .signature and .track, with the .reel and .rail of index.html. */
  constructor(element, toolkit) {
    this.element = element;
    this.toolkit = toolkit;
    this.track = element.querySelector(".track");
    this.reel = element.querySelector(".reel");
    this.signature = element.querySelector(".signature");
    this.approach = element.querySelector(".approach");
    this.entry = element.querySelector(".entry");
    this.rail = element.querySelector(".rail"); // as long as the strip, so that the playhead can stick everywhere
    this.shades = [...element.querySelectorAll(".shade")];
    this.glide = 0;
    this.bounds = [0, 0];
    this.zoom = 1;
  }

  engrave(xml) {
    this.toolkit.setOptions(ENGRAVING);
    if (!this.toolkit.loadData(xml)) throw new Error("Verovio could not engrave this score.");
    const holder = document.createElement("div");
    holder.innerHTML = this.toolkit.renderToSVG(1);
    return holder.firstElementChild;
  }

  load(score) {
    this.score = score;
    this.current = null;
    const drawing = this.engrave(score.xml);
    this.mountMeasures(drawing);
    this.elements = new Map([...this.reel.querySelectorAll("g.note")].map((note) => [note.id, note]));
    this.setAnchors(score);

    for (const measure of this.measures) {
      liftFingerings(measure.svg);
      lowerHarmonies(measure.svg);
      this.measureBounds(measure);
    }
    this.prepareTints();

    const outlineOf = (id) => drawing.getElementById(id)?.getAttribute("d");
    for (const { svg } of this.measures) mergeShapes(svg.firstChild, outlineOf);
    this.signatures = signatureStates(score);
    // Engraving a signature panel while the music plays would hold up the strip.
    const uniqueSignatures = new Map(this.signatures.map((state) => [state.key, state]));
    this.panels = new Map([...uniqueSignatures].map(([key, state]) => [key, this.buildPanel(state)]));
    this.signatureKey = null;
    this.resize();
  }

  /** Mounts each measure as its own SVG so the browser can measure and show them independently. */
  mountMeasures(drawing) {
    const canvas = drawing.querySelector(".definition-scale");
    const [, , width, height] = canvas.getAttribute("viewBox").split(/\s+/).map(Number);
    this.unit = drawing.viewBox.baseVal.width / width; // engraving units to pixels
    this.height = height;
    const margin = canvas.querySelector(".page-margin");
    const [marginX, marginY] = translation(margin);
    this.marginX = marginX;
    this.marginY = marginY;
    this.margins = margin.getAttribute("transform");
    const system = margin.querySelector(".system");
    const measures = [...system.querySelectorAll(":scope > .measure")];

    this.staffTops = [...measures[0].querySelectorAll(":scope > .staff")].map((s) => staffLine(s).y + marginY);
    this.measures = measures.map((measure) => {
      const { x, end } = staffLine(measure.querySelector(".staff"));
      const svg = svgElement("svg", { viewBox: `${x + marginX} 0 ${end - x} ${height}`, class: "measure-box" });
      const group = svgElement("g", { class: "page-margin", transform: this.margins });
      group.append(measure);
      svg.append(group);
      const tints = document.createElement("div");
      return { svg, tints, x: x + marginX, end: end + marginX };
    });
    // the brace and the line that joins the staves belong to no measure
    this.measures[0].svg.firstChild.prepend(...system.childNodes);
    // the glyphs and styles of the drawing serve all measures; the styles refer to its id
    this.reel.id = drawing.id;
    drawing.removeAttribute("id");
    canvas.remove();
    drawing.classList.add("glyphs");
    this.reel.replaceChildren(drawing, ...this.shades, ...this.measures.flatMap((m) => [m.svg, m.tints]), this.approach, this.entry);
  }

  /** Saves note shapes and bounds for the coloured copies drawn during practice. */
  prepareTints() {
    this.tints = new Map();
    this.boxes = new Map();
    for (const { svg, tints } of this.measures) {
      for (const note of svg.querySelectorAll("g.note")) {
        const { x, y, width, height } = note.getBBox();
        this.boxes.set(note.id, {
          tints,
          x: x + this.marginX - TINT_ROOM,
          y: y + this.marginY - TINT_ROOM,
          width: width + 2 * TINT_ROOM,
          height: height + 2 * TINT_ROOM,
        });
      }
    }
    for (const [id, note] of this.elements) this.elements.set(id, note.cloneNode(true));
  }

  /** Finds which place of the strip is under the playhead at each time. */
  setAnchors(score) {
    const places = new Map();
    const keep = (time, x) => {
      const key = Math.round(time * 1e4) / 1e4;
      places.set(key, Math.min(places.get(key) ?? Infinity, x));
    };
    for (const note of score.notes) {
      if (note.grace) continue;
      const head = this.elements.get(note.ids[0])?.querySelector(".notehead [transform], .notehead[transform]");
      if (head) keep(note.onset, translation(head)[0] + this.marginX + HALF_NOTEHEAD);
    }
    score.measures.forEach(({ start }, i) => {
      if (this.measures[i] && !places.has(Math.round(start * 1e4) / 1e4)) keep(start, this.measures[i].x + 2 * HALF_NOTEHEAD);
    });
    keep(score.end, this.measures.at(-1).end);
    const anchors = [];
    for (const [time, x] of [...places].sort((a, b) => a[0] - b[0])) {
      if (!anchors.length || x > anchors.at(-1)[1]) anchors.push([time, x]);
    }
    this.path = curve(anchors, SLACK, BLEND);
  }

  setZoom(zoom) {
    this.zoom = zoom;
    this.resize();
  }

  /** Re-measures each bar's bounding box after visibility toggles (e.g. hiding chords or fingerings). */
  recomputeBounds() {
    if (!this.score) return;
    for (const measure of this.measures) this.measureBounds(measure);
    this.resize();
  }

  measureBounds(measure) {
    const { svg, x, end } = measure;
    const display = svg.style.display;
    svg.style.display = ""; // even the measures outside the viewport need bounds
    const box = svg.firstChild.getBBox();
    svg.style.display = display;
    measure.left = Math.min(x, box.x + this.marginX);
    measure.right = Math.max(end, box.x + this.marginX + box.width);
    measure.top = box.y + this.marginY;
    measure.bottom = measure.top + box.height;
  }

  resize() {
    if (!this.score) return;
    const { clientWidth, clientHeight } = this.element;
    const cut = clientHeight < SHORT ? RARE : 0;
    const top = quantile(this.measures.map((m) => m.top), cut);
    const bottom = quantile(this.measures.map((m) => m.bottom), 1 - cut);
    const measureWidth = ((this.measures.at(-1).end - this.measures[0].x) / this.measures.length) * this.unit;
    const fit = Math.min(
      (clientHeight * FILL) / ((bottom - top) * this.unit),
      clientWidth / (MIN_MEASURES * measureWidth),
      MAX_SCALE,
    );
    this.scale = this.unit * Math.min(fit * this.zoom, MAX_SCALE * 1.4);
    this.playhead = clientWidth * PLAYHEAD;
    this.margin = clientWidth * MARGIN;
    this.reel.style.left = `${this.margin}px`;
    const length = this.measures.at(-1).end * this.scale + clientWidth;
    this.reel.style.width = `${length}px`;
    this.rail.style.width = `${this.margin + length}px`;
    this.element.style.setProperty("--playhead", `${this.playhead}px`);
    this.top = clientHeight / 2 - ((top + bottom) / 2) * this.scale;
    for (const { svg, x, end } of this.measures) {
      svg.style.left = `${x * this.scale}px`;
      svg.style.top = `${this.top}px`;
      svg.style.width = `${(end - x) * this.scale}px`;
      svg.style.height = `${this.height * this.scale}px`;
    }
    for (const panel of this.panels.values()) this.placePanel(panel);
    for (const id of this.tints.keys()) this.placeTint(id);
    this.setSection(...this.bounds);
    this.range = null;
  }

  // ------------------------------------------------------------------------------ time and place

  /** Place on the strip, in screen pixels, of a time in quarter notes. */
  xAt(time) {
    return this.path.at(time) * this.scale;
  }

  timeAt(x) {
    return this.path.inverse(x / this.scale);
  }

  /** The time under the playhead after dragging the strip by some pixels. */
  dragged(time, pixels) {
    return Math.min(this.score.end, Math.max(0, this.timeAt(this.xAt(time) - pixels)));
  }

  /** Makes the next change of position a quick slide instead of a cut. */
  slide() {
    if (this.score && this.shown !== undefined) this.sliding = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  /** Shows a position. entry: the time at which the music starts after a count-in, or null when there is none. */
  draw(time, seconds, entry = null) {
    const target = this.xAt(time);
    if (this.sliding) {
      this.glide = this.shown - target;
      this.sliding = false;
    }
    this.glide *= Math.exp(-seconds / GLIDE);
    const x = target + (Math.abs(this.glide) < 0.5 ? 0 : this.glide);
    this.shown = x;
    this.track.scrollLeft = this.margin + x - this.playhead;
    this.displayNear(x);
    if (this.approach.hidden !== (entry === null)) this.approach.hidden = this.entry.hidden = entry === null;
    if (entry !== null) {
      const goal = this.xAt(entry);
      this.approach.style.transform = `translateX(${x}px) scaleX(${Math.max(0, goal - x)})`; // it is one pixel wide
      this.entry.style.transform = `translateX(${goal}px)`;
    }
    this.showSignature(time, x);
  }

  displayNear(x) {
    const { clientWidth } = this.element;
    const [from, to] = [(x - NEAR[0] * clientWidth) / this.scale, (x + NEAR[1] * clientWidth) / this.scale];
    const first = Math.max(0, this.measures.findIndex((m) => m.right >= from));
    const beyond = this.measures.findIndex((m) => m.left > to);
    const last = beyond < 0 ? this.measures.length : beyond;
    if (this.range?.[0] === first && this.range[1] === last) return;
    this.range = [first, last];
    this.measures.forEach(({ svg, tints }, i) => {
      svg.style.display = tints.style.display = i >= first && i < last ? "" : "none";
    });
  }

  // ------------------------------------------------------------------------------ marks

  /** Sets the state ("hit", "miss" or null) of notes given by the ids of their elements. */
  mark(ids, state) {
    for (const id of ids) {
      this.colour(id, { hit: state === "hit", miss: state === "miss" });
      const copy = this.tints.get(id)?.copy;
      copy?.querySelector(".cross")?.remove();
      if (state === "miss") copy?.append(crossOver(copy)); // so that the state does not depend on colour alone
    }
  }

  /** Switches classes of a note, which give its coloured copy its colour. Without any, there is no copy. */
  colour(id, classes) {
    if (!this.elements.has(id)) return;
    if (!this.tints.has(id)) {
      if (!Object.values(classes).some(Boolean)) return;
      this.addTint(id);
    }
    const { svg, copy } = this.tints.get(id);
    for (const [name, on] of Object.entries(classes)) copy.classList.toggle(name, on);
    if (copy.classList.length > 1) return; // besides the "note" of the engraving
    svg.remove();
    this.tints.delete(id);
  }

  addTint(id) {
    const { tints, x, y, width, height } = this.boxes.get(id);
    const svg = svgElement("svg", { viewBox: `${x} ${y} ${width} ${height}`, class: "tint" });
    const group = svgElement("g", { class: "page-margin", transform: this.margins });
    const copy = this.elements.get(id).cloneNode(true);
    copy.removeAttribute("id");
    group.append(copy);
    svg.append(group);
    this.tints.set(id, { svg, copy });
    this.placeTint(id);
    tints.append(svg);
  }

  placeTint(id) {
    const { x, y, width, height } = this.boxes.get(id);
    const { style } = this.tints.get(id).svg;
    style.left = `${x * this.scale}px`;
    style.top = `${this.top + y * this.scale}px`;
    style.width = `${width * this.scale}px`;
    style.height = `${height * this.scale}px`;
  }

  /** Shows which notes are to be played now. targets: notes with ids and hand. */
  setCurrent(targets) {
    const wanted = new Map(targets.filter((t) => !t.held).flatMap((t) => t.ids.map((id) => [id, t.hand])));
    const current = this.current ?? new Set();
    for (const id of current) if (!wanted.has(id)) this.colour(id, { now: false, "hand-R": false, "hand-L": false });
    for (const [id, hand] of wanted) if (!current.has(id)) this.colour(id, { now: true, [`hand-${hand}`]: true });
    this.current = new Set(wanted.keys());
  }

  /** Shades everything outside the section being practised. */
  setSection(start, end) {
    this.bounds = [start, end];
    const whole = start === end;
    this.shades.forEach((s) => (s.hidden = whole));
    if (whole || !this.score) return;
    const edge = (time, side) => {
      const i = this.score.measures.findIndex((m) => Math.abs((side ? m.start + m.length : m.start) - time) < 1e-4);
      if (i < 0) return this.xAt(time) - NOTE_ROOM * this.scale;
      return (side ? this.measures[i].end : this.measures[i].x) * this.scale;
    };
    const [left, right] = [edge(start, 0), edge(end, 1)];
    const reach = 3 * this.element.clientWidth;
    this.shades[0].style.left = `${left - reach}px`;
    this.shades[0].style.width = `${reach}px`;
    this.shades[1].style.left = `${right}px`;
    this.shades[1].style.width = `${reach}px`;
  }

  // ------------------------------------------------------------------------------ clefs at the left edge

  /** Keeps the clefs and key in view once those at the start of the strip have scrolled away. */
  showSignature(time, x) {
    const visible = this.playhead - x + this.measures[0].x * this.scale < -10;
    this.signature.classList.toggle("visible", visible);
    if (!visible) return;
    const state = this.signatures.findLast((s) => s.at <= time + 1e-4) ?? this.signatures[0];
    if (this.signatureKey === state.key && this.signature.firstChild) return;
    this.signatureKey = state.key;
    this.signature.replaceChildren(this.panels.get(state.key).svg);
  }

  buildPanel(state) {
    const drawing = this.engrave(signatureScore(state));
    const canvas = drawing.querySelector(".definition-scale");
    this.signature.replaceChildren(drawing);
    let right = 0;
    const [, marginY] = translation(canvas.querySelector(".page-margin"));
    [...canvas.querySelectorAll(".staff")].forEach((staff, i) => {
      for (const sign of staff.querySelectorAll(".clef, .keySig")) {
        const box = sign.getBBox();
        if (box.width) right = Math.max(right, box.x + box.width);
      }
      staff.setAttribute("transform", `translate(0, ${this.staffTops[i] - staffLine(staff).y - marginY})`);
    });
    for (const other of canvas.querySelectorAll(".barLine, .rest, .mRest, .grpSym, .mNum")) other.remove();
    for (const other of [...canvas.querySelector(".system").children]) if (!other.matches(".measure")) other.remove();
    const width = right + 2 * HALF_NOTEHEAD;
    canvas.setAttribute("viewBox", `0 0 ${width} ${this.height}`);
    drawing.setAttribute("viewBox", `0 0 ${width} ${this.height}`);
    drawing.setAttribute("overflow", "hidden");
    return { svg: drawing, width };
  }

  placePanel({ svg, width }) {
    svg.style.width = `${width * this.scale}px`;
    svg.style.height = `${this.height * this.scale}px`;
    svg.style.top = `${this.top}px`;
  }
}

/** The value below which lies a share of the values. */
function quantile(values, share) {
  return [...values].sort((a, b) => a - b)[Math.round((values.length - 1) * share)];
}

/** A cross over the head of a note. */
function crossOver(note) {
  const [x, y] = translation(note.querySelector(".notehead [transform], .notehead[transform]"));
  const [left, right] = [x + HALF_NOTEHEAD - CROSS, x + HALF_NOTEHEAD + CROSS];
  return svgElement("path", {
    class: "cross",
    d: `M${left} ${y - CROSS}L${right} ${y + CROSS}M${left} ${y + CROSS}L${right} ${y - CROSS}`,
    "stroke-width": CROSS / 4,
  });
}

/** The top line of a staff: where it starts and ends, and its height. */
function staffLine(staff) {
  const path = staff.querySelector(":scope > path");
  const [x, y, end] = path.getAttribute("d").match(/-?[\d.]+/g).map(Number);
  return { x, y, end };
}

/** The clefs and key in force from each point where one of them changes. */
function signatureStates(score) {
  const times = [...new Set([0, ...score.clefs.map((c) => c.at), ...score.keys.map((k) => k.at)])].sort((a, b) => a - b);
  return times.map((at) => {
    const fifths = score.keys.findLast((k) => k.at <= at)?.fifths ?? 0;
    const clefs = Array.from({ length: score.staves }, (_, staff) =>
      score.clefs.findLast((c) => c.staff === staff && c.at <= at) ?? { sign: staff ? "F" : "G", line: staff ? 4 : 2, octave: 0 });
    return { at, fifths, clefs, key: JSON.stringify([fifths, clefs.map((c) => [c.sign, c.line, c.octave])]) };
  });
}

/** A score of one empty measure with the given clefs and key. */
function signatureScore({ fifths, clefs }) {
  const clef = (c, i) => `<clef number="${i + 1}"><sign>${c.sign}</sign>${c.line ? `<line>${c.line}</line>` : ""}${
    c.octave ? `<clef-octave-change>${c.octave}</clef-octave-change>` : ""}</clef>`;
  const rest = (_, i) => `${i ? "<backup><duration>4</duration></backup>" : ""
  }<note><rest measure="yes"/><duration>4</duration><voice>${i + 1}</voice><staff>${i + 1}</staff></note>`;
  return `<score-partwise version="4.0"><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1">
    <measure number="1"><attributes><divisions>1</divisions><key><fifths>${fifths}</fifths></key>
    <staves>${clefs.length}</staves>${clefs.map(clef).join("")}</attributes>${clefs.map(rest).join("")}</measure></part></score-partwise>`;
}

/** Verovio lets fingerings fall on stems. Moves each stack of them, and any tempo mark in its way, clear of the stems. */
function liftFingerings(svg) {
  const box = (element) => {
    const { x, y, width, height } = element.getBBox();
    return { element, left: x, right: x + width, top: y, bottom: y + height };
  };
  const meet = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  const fingers = [...svg.querySelectorAll(".fing")].map(box).sort((a, b) => a.top - b.top);
  const stems = [...svg.querySelectorAll(".stem, .flag")].map(box).filter((s) => s.bottom > s.top);
  const marks = [...svg.querySelectorAll(".tempo, .dir, .dynam")].map(box);
  const stacks = [];
  for (const f of fingers) {
    const size = f.bottom - f.top;
    const stack = stacks.find((s) => Math.abs(s.left + s.right - f.left - f.right) < size && f.top - s.bottom < size / 2);
    if (stack) {
      stack.elements.push(f.element);
      stack.bottom = f.bottom;
    } else {
      stacks.push({ ...f, elements: [f.element] });
    }
  }
  for (const stack of stacks) {
    const hit = stems.filter((s) => meet(s, stack));
    if (!hit.length) continue;
    const [top, bottom] = [Math.min(...hit.map((s) => s.top)), Math.max(...hit.map((s) => s.bottom))];
    const above = stack.top + stack.bottom < top + bottom;
    const shift = above ? top - FINGER_GAP - stack.bottom : bottom + FINGER_GAP - stack.top;
    stack.top += shift;
    stack.bottom += shift;
    for (const element of stack.elements) element.setAttribute("transform", `translate(0, ${shift})`);
    for (const mark of marks.filter((m) => meet(m, stack))) {
      const move = above ? stack.top - FINGER_GAP - mark.bottom : stack.bottom + FINGER_GAP - mark.top;
      mark.element.setAttribute("transform", `translate(0, ${move})`);
    }
  }
}

/** Verovio places all chord symbols in a single-system strip at one global height, clearing the tallest note
 *  anywhere in the piece. Shrinks them proportionally and lowers each measure's chord symbols to sit just above
 *  that measure's local content, freeing vertical space for the music. */
function lowerHarmonies(svg) {
  const harms = [...svg.querySelectorAll(".harm")];
  if (!harms.length) return;
  for (const harm of harms) {
    for (const span of harm.querySelectorAll("tspan[font-size]")) {
      const size = parseFloat(span.getAttribute("font-size"));
      if (size > 0) span.setAttribute("font-size", `${Math.round(size * HARM_SCALE)}px`);
    }
  }
  const staff = svg.querySelector(".staff");
  const measure = svg.querySelector(".measure");
  if (!staff || !measure) return;
  let ceiling = staffLine(staff).y - HARM_STAFF_GAP;
  for (const el of measure.children) {
    if (el.classList.contains("harm")) continue;
    const box = el.getBBox();
    if (!box.width || !box.height) continue;
    const dy = el.getAttribute("transform")?.includes("translate") ? translation(el)[1] : 0;
    ceiling = Math.min(ceiling, box.y + dy - HARM_GAP);
  }
  for (const harm of harms) {
    const prev = harm.style.display;
    harm.style.display = "inline";
    const box = harm.getBBox();
    harm.style.display = prev;
    if (!box.height) continue;
    const shift = ceiling - (box.y + box.height);
    if (Math.abs(shift) > 1) harm.setAttribute("transform", `translate(0, ${shift})`);
  }
}
