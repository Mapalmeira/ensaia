// The movement of the strip: which place is under the playhead at each time.
//
// Engraved music is not evenly spaced. A bar line or an accidental takes room of its own, so a strip that met every
// note exactly on time would rush over each bar line. The strip instead takes the straightest way that passes within
// a small distance of every note, and where its speed has to change, it changes gradually.

const PRECISION = 1e-6;

/**
 * points: pairs [t, x], both increasing. slack: how far from the points the curve may pass before it is smoothed.
 * blend: the time that a change of speed takes. Outside the points the curve continues as a straight line.
 */
export function curve(points, slack, blend) {
  if (points.length < 2) throw new Error("A curve needs at least two points.");
  const line = polyline(straightest(points, slack));
  // the mean of the line over a moving window: its speed is the mean of the speeds in the window
  const at = (t) => (line.areaUntil(t + blend / 2) - line.areaUntil(t - blend / 2)) / blend;

  const inverse = (x) => {
    let [low, high] = [points[0][0], points.at(-1)[0]];
    for (let step = 1; at(low) > x; step *= 2) low -= step;
    for (let step = 1; at(high) < x; step *= 2) high += step;
    while (high - low > PRECISION) {
      const middle = (low + high) / 2;
      if (at(middle) < x) low = middle;
      else high = middle;
    }
    return (low + high) / 2;
  };

  return { at, inverse };
}

/**
 * The corners of the shortest line from the first point to the last that passes within the slack of the others, like a
 * string pulled tight between pegs. No other line in that corridor changes its speed less.
 */
export function straightest(points, slack) {
  const last = points.length - 1;
  const corners = [points[0]];
  let from = 0;
  while (from < last) {
    const [t0, x0] = corners.at(-1);
    let low = { slope: -Infinity };
    let high = { slope: Infinity };
    let corner = null;
    for (let i = from + 1; i <= last && !corner; i++) {
      const [t, x] = points[i];
      const room = i === last ? 0 : slack;
      const [bottom, top] = [x - room, x + room].map((edge) => ({ i, point: [t, edge], slope: (edge - x0) / (t - t0) }));
      if (bottom.slope > high.slope) corner = high;
      else if (top.slope < low.slope) corner = low;
      else {
        if (bottom.slope >= low.slope) low = bottom;
        if (top.slope <= high.slope) high = top;
      }
    }
    corner ??= { i: last, point: points[last] };
    corners.push(corner.point);
    from = corner.i;
  }
  return corners;
}

/** Straight lines between the points, with the area under them from the first point to any time. */
function polyline(points) {
  const slopes = points.slice(1).map(([t, x], i) => (x - points[i][1]) / (t - points[i][0]));
  const areaFrom = (i, t) => (t - points[i][0]) * (points[i][1] + (slopes[i] * (t - points[i][0])) / 2);
  const areas = [0];
  slopes.forEach((_, i) => areas.push(areas[i] + areaFrom(i, points[i + 1][0])));

  /** Index of the line for a time; the first and the last go on outside the points. */
  const lineAt = (t) => {
    let [low, high] = [0, slopes.length];
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (points[middle][0] <= t) low = middle;
      else high = middle;
    }
    return low;
  };

  return {
    areaUntil: (t) => {
      const i = lineAt(t);
      return areas[i] + areaFrom(i, t);
    },
  };
}
