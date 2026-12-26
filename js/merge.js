// Merging the shapes of a measure.
//
// Verovio draws every note head, stem and staff line as an element of its own, some hundreds in each measure. Whenever
// anything on the page changes colour, the browser goes through all of them before it can paint the next frame, which
// takes longer than a frame lasts on a fast screen. Merged into a few long paths, they look the same and cost nearly
// nothing.

const SVG = "http://www.w3.org/2000/svg";
const NUMBER = /-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/gi;

/** The outline of a glyph of the music font, whose y axis points up, moved to its place in the engraving. */
export function placeGlyph(outline, { x, y, scaleX, scaleY }) {
  let across = false;
  return outline.replace(NUMBER, (number) => {
    across = !across;
    return across ? round(x + scaleX * number) : round(y - scaleY * number);
  });
}

/** The place given by a transform attribute, or null when it does more than move and scale. */
export function readPlace(transform) {
  const match = transform?.match(/^\s*translate\(([^,\s]+)[,\s]+([^)]+)\)\s*scale\(([^,\s]+)[,\s]+([^)]+)\)\s*$/);
  if (!match) return null;
  const [x, y, scaleX, scaleY] = match.slice(1).map(Number);
  return { x, y, scaleX, scaleY };
}

/** The outline of a polygon given by its points attribute. */
export function polygonOutline(points) {
  return `M${points.match(NUMBER).join(" ")}Z`;
}

const round = (value) => String(Math.round(value * 10) / 10);

/** Replaces the plain shapes inside a group by a few merged paths. outlineOf(id) gives the outline of a glyph. */
export function mergeShapes(group, outlineOf) {
  const glyphs = [];
  const polygons = [];
  const lines = new Map(); // stroke width -> outlines
  const moved = (element) => element.parentNode.closest("[transform]") !== group.closest("[transform]");
  const take = (element, outline, outlines) => {
    if (!outline || moved(element)) return;
    outlines.push(outline);
    element.remove();
  };

  for (const use of group.querySelectorAll("use")) {
    const place = readPlace(use.getAttribute("transform"));
    const outline = outlineOf((use.getAttribute("href") ?? use.getAttribute("xlink:href")).slice(1));
    // only coordinates in pairs can be moved this simply
    if (place && outline && /^[MLQCTSZ\d\s,.e-]*$/.test(outline)) take(use, placeGlyph(outline, place), glyphs);
  }
  for (const polygon of group.querySelectorAll("polygon")) take(polygon, polygonOutline(polygon.getAttribute("points")), polygons);
  for (const path of group.querySelectorAll(":is(.staff, .stem, .ledgerLines, .barLine) > path")) {
    const width = path.getAttribute("stroke-width");
    if (!width || path.hasAttribute("stroke-dasharray")) continue;
    if (!lines.has(width)) lines.set(width, []);
    take(path, path.getAttribute("d"), lines.get(width));
  }
  for (const empty of [...group.querySelectorAll("g")].reverse()) if (!empty.childElementCount) empty.remove();

  const add = (outlines, attributes = {}) => {
    if (!outlines.length) return;
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", outlines.join(""));
    for (const [name, value] of Object.entries(attributes)) path.setAttribute(name, value);
    group.prepend(path);
  };
  // apart, because where shapes drawn in opposite directions overlap in one path, there would be a hole
  add(glyphs);
  add(polygons);
  for (const [width, outlines] of lines) add(outlines, { "stroke-width": width });
}
