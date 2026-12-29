import type { Point } from "../domain/types";
import type { GraphEdge, GraphNode } from "./project";

export type RoutedEdge = GraphEdge & {
  x: number;
  y: number;
  d: string;
  anchor: Point;
  start: Point;
  startAngle: number;
  end: Point;
  endAngle: number;
};

type Pt = { x: number; y: number };
type Side = "left" | "right" | "top" | "bottom";
type Orientation = "horizontal" | "vertical";
type Rect = { minX: number; minY: number; maxX: number; maxY: number };
type Segment = { a: Pt; b: Pt; horizontal: boolean };
type PreviousRoute = { segments: Segment[]; bounds: Rect };
type Obstacle = { id: string; rect: Rect };
type Cubic = { p0: Pt; c1: Pt; c2: Pt; p1: Pt };

const CORNER_RADIUS = 12;
const NEAR_STRAIGHT_SPREAD = CORNER_RADIUS * 2; // 24 world px
const NEAR_STRAIGHT_ANGLE = (10 * Math.PI) / 180; // 10 degrees
const OBSTACLE_MARGIN = 8;
const OBSTACLE_PENALTY = 10000;
const CROSSING_PENALTY = 12;
const COLLINEAR_PENALTY = 20;
const BEND_PENALTY = 6;
const LENGTH_WEIGHT = 0.01;
const CANDIDATE_PREFERENCE = 0.01;
const SIDE_MIN_GAP = 32;
const PORT_INSET_SIDE = 10;
const PORT_INSET_EDGE = 24;
const PORT_SPACING_SIDE = 12;
const PORT_SPACING_EDGE = 18;
const STUB_MIN = 8;
const STUB_MAX = 24;
const LANE_FALLBACK = 36;
const OBSTACLE_CLEARANCE = OBSTACLE_MARGIN + 4;
const MAX_OBSTACLE_LANES = 6;
const LABEL_HALF_WIDTH = 72;
const LABEL_HALF_HEIGHT = 16;
const LABEL_MARGIN = 8;
const LABEL_T_VALUES = [0.5, 0.35, 0.65];
const LABEL_OFFSETS = [0, 24, -24, 48, -48, 72, -72, 96, -96];
const SELF_LOOP_BASE = 34;
const SELF_LOOP_STEP = 22;
const SELF_LOOP_DEPTH_STEPS = [0, 36, 72];
const SELF_LOOP_SPREAD_BASE = 20;
const SELF_LOOP_SPREAD_STEP = 6;
const SELF_LOOP_INSET = 10;
const INFERRED_SIDES = ["left", "right", "top", "bottom"] as const;
const INFERRED_BOW_FACTORS = [0.08, 0.14, 0.20, 0.28] as const;
const INFERRED_SIGNS = [1, -1] as const;
const CURVE_SAMPLES = 16;
const CURVE_ANCHOR_SAMPLES = 12;
const CURVE_LABEL_T_VALUES = [0.5, 0.35, 0.65] as const;
const INFERRED_PORT_GAP = 8;
const INFERRED_PORT_MIN_GAP = 4;
const INFERRED_PORT_STEP = 2;
const INFERRED_PORT_SPACING = 12;
const INFERRED_LOOP_SPREAD = 12;
const INFERRED_LOOP_HANDLE = 64;
const INFERRED_LOOP_SIDES: readonly Side[] = ["top", "right", "bottom", "left"];

function validNode(n: GraphNode): boolean {
  return (
    Number.isFinite(n.x) &&
    Number.isFinite(n.y) &&
    Number.isFinite(n.w) &&
    Number.isFinite(n.h) &&
    n.w >= 0 &&
    n.h > 0
  );
}

function finite(p: Pt): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y);
}

function num(n: number): number {
  return Math.round(n * 100) / 100;
}

function sameNum(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-6;
}

function samePoint(a: Pt, b: Pt): boolean {
  return sameNum(a.x, b.x) && sameNum(a.y, b.y);
}

function nodeRect(node: GraphNode, margin = 0): Rect {
  return {
    minX: node.x - node.w / 2 - margin,
    maxX: node.x + node.w / 2 + margin,
    minY: node.y - node.h / 2 - margin,
    maxY: node.y + node.h / 2 + margin,
  };
}

function boundsOf(points: Pt[]): Rect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

function boundsOverlap(a: Rect, b: Rect): boolean {
  return !(
    a.maxX < b.minX ||
    a.minX > b.maxX ||
    a.maxY < b.minY ||
    a.minY > b.maxY
  );
}

function segmentHitsRect(a: Pt, b: Pt, r: Rect): boolean {
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  return !(
    maxX < r.minX ||
    minX > r.maxX ||
    maxY < r.minY ||
    minY > r.maxY
  );
}

function simplify(points: Pt[]): Pt[] {
  const deduped: Pt[] = [];
  for (const p of points) {
    if (
      deduped.length === 0 ||
      !samePoint(deduped[deduped.length - 1], p)
    ) {
      deduped.push(p);
    }
  }
  const result: Pt[] = [];
  for (const p of deduped) {
    while (result.length >= 2) {
      const a = result[result.length - 2];
      const b = result[result.length - 1];
      const vertical = sameNum(a.x, b.x) && sameNum(b.x, p.x);
      const horizontal = sameNum(a.y, b.y) && sameNum(b.y, p.y);
      if (vertical || horizontal) result.pop();
      else break;
    }
    result.push(p);
  }
  return result;
}

function polylineLength(poly: Pt[]): number {
  let total = 0;
  for (let i = 1; i < poly.length; i += 1) {
    total += Math.hypot(poly[i].x - poly[i - 1].x, poly[i].y - poly[i - 1].y);
  }
  return total;
}

function pointAlong(poly: Pt[], distance: number): Pt {
  if (poly.length === 0) return { x: 0, y: 0 };
  if (poly.length === 1) return { ...poly[0] };
  let remaining = Math.max(0, distance);
  for (let i = 1; i < poly.length; i += 1) {
    const a = poly[i - 1];
    const b = poly[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len <= 1e-9) continue;
    if (remaining <= len) {
      const t = remaining / len;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    remaining -= len;
  }
  return { ...poly[poly.length - 1] };
}

function angleOf(a: Pt, b: Pt): number {
  return Math.atan2(b.y - a.y, b.x - a.x);
}

function roundedPath(points: Pt[], radius = CORNER_RADIUS): string {
  if (points.length < 2) return "";
  let d = `M${num(points[0].x)} ${num(points[0].y)}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const prev = points[i - 1];
    const corner = points[i];
    const next = points[i + 1];
    const lenIn = Math.hypot(prev.x - corner.x, prev.y - corner.y);
    const lenOut = Math.hypot(next.x - corner.x, next.y - corner.y);
    const r = Math.min(radius, lenIn / 2, lenOut / 2);
    if (r < 0.01 || lenIn < 1e-9 || lenOut < 1e-9) {
      d += ` L${num(corner.x)} ${num(corner.y)}`;
      continue;
    }
    const inX = corner.x + ((prev.x - corner.x) / lenIn) * r;
    const inY = corner.y + ((prev.y - corner.y) / lenIn) * r;
    const outX = corner.x + ((next.x - corner.x) / lenOut) * r;
    const outY = corner.y + ((next.y - corner.y) / lenOut) * r;
    d += ` L${num(inX)} ${num(inY)} Q${num(corner.x)} ${num(corner.y)} ${num(outX)} ${num(outY)}`;
  }
  const last = points[points.length - 1];
  d += ` L${num(last.x)} ${num(last.y)}`;
  return d;
}

function nearStraightCubic(poly: Pt[]): Cubic | null {
  if (poly.length < 3) return null;
  const S = poly[0];
  const T = poly[poly.length - 1];
  const horizontal = sameNum(poly[0].y, poly[1].y);
  const major = horizontal ? T.x - S.x : T.y - S.y;
  if (Math.abs(major) < 1e-6) return null;

  let lo = Infinity;
  let hi = -Infinity;
  for (const p of poly) {
    const v = horizontal ? p.y : p.x;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const spread = hi - lo;
  if (spread < 0.01) return null;
  if (spread > NEAR_STRAIGHT_SPREAD) return null;
  if (Math.atan2(spread, Math.abs(major)) > NEAR_STRAIGHT_ANGLE) return null;

  for (let i = 1; i < poly.length; i += 1) {
    const step = horizontal
      ? poly[i].x - poly[i - 1].x
      : poly[i].y - poly[i - 1].y;
    if (step * major < -1e-6) return null;
  }

  if (horizontal) {
    return {
      p0: { ...S },
      c1: { x: S.x + major / 3, y: S.y },
      c2: { x: T.x - major / 3, y: T.y },
      p1: { ...T },
    };
  }
  return {
    p0: { ...S },
    c1: { x: S.x, y: S.y + major / 3 },
    c2: { x: T.x, y: T.y - major / 3 },
    p1: { ...T },
  };
}

type Placement = {
  edge: GraphEdge;
  index: number;
  selfLoop: boolean;
  orientation?: Orientation;
  startSide?: Side;
  endSide?: Side;
  start?: Pt;
  end?: Pt;
};

type PortEntry = {
  placement: Placement;
  role: "start" | "end";
  other: number;
};

function chooseOrientation(a: GraphNode, b: GraphNode): Orientation {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const gapX = Math.abs(dx) - (a.w + b.w) / 2;
  const gapY = Math.abs(dy) - (a.h + b.h) / 2;
  if (sameNum(dx, 0) && sameNum(dy, 0)) return "vertical";
  if (gapX >= SIDE_MIN_GAP && Math.abs(dx) >= Math.abs(dy)) {
    return "horizontal";
  }
  if (gapY >= SIDE_MIN_GAP) return "vertical";
  if (gapX === gapY) {
    return Math.abs(dx) >= Math.abs(dy) ? "horizontal" : "vertical";
  }
  return gapX > gapY ? "horizontal" : "vertical";
}

function assignPorts(node: GraphNode, side: Side, entries: PortEntry[]): void {
  const sorted = [...entries].sort(
    (p, q) =>
      p.other - q.other ||
      p.placement.index - q.placement.index ||
      (p.role === q.role ? 0 : p.role === "start" ? -1 : 1),
  );
  const verticalSide = side === "left" || side === "right";
  const length = verticalSide ? node.h : node.w;
  const inset = verticalSide ? PORT_INSET_SIDE : PORT_INSET_EDGE;
  const spacingMax = verticalSide ? PORT_SPACING_SIDE : PORT_SPACING_EDGE;
  const usable = Math.max(0, length - 2 * inset);
  const n = sorted.length;
  const step = n > 1 ? Math.min(spacingMax, usable / (n - 1)) : 0;
  sorted.forEach((entry, i) => {
    const offset = (i - (n - 1) / 2) * step;
    const coord = verticalSide ? node.y + offset : node.x + offset;
    const point: Pt =
      side === "left"
        ? { x: node.x - node.w / 2, y: coord }
        : side === "right"
          ? { x: node.x + node.w / 2, y: coord }
          : side === "top"
            ? { x: coord, y: node.y - node.h / 2 }
            : { x: coord, y: node.y + node.h / 2 };
    if (entry.role === "start") entry.placement.start = point;
    else entry.placement.end = point;
  });
}

function addLane(lanes: number[], value: number): boolean {
  if (lanes.some((lane) => Math.abs(lane - value) < 0.5)) return false;
  lanes.push(value);
  return true;
}

function collectLanes(
  base: number[],
  fixedStart: number,
  fixedEnd: number,
  obstacles: { min: number; max: number }[],
): number[] {
  const lanes: number[] = [];
  for (const value of base) addLane(lanes, value);
  const mid = (fixedStart + fixedEnd) / 2;
  const extra: { value: number; distance: number }[] = [];
  for (const obstacle of obstacles) {
    const lo = obstacle.min - OBSTACLE_CLEARANCE;
    const hi = obstacle.max + OBSTACLE_CLEARANCE;
    extra.push({ value: lo, distance: Math.abs(lo - mid) });
    extra.push({ value: hi, distance: Math.abs(hi - mid) });
  }
  extra.sort((a, b) => a.distance - b.distance || a.value - b.value);
  let added = 0;
  for (const item of extra) {
    if (added >= MAX_OBSTACLE_LANES) break;
    if (addLane(lanes, item.value)) added += 1;
  }
  return lanes;
}

function horizontalCandidates(
  placement: Placement,
  allNodes: GraphNode[],
): Pt[][] {
  const S = placement.start!;
  const T = placement.end!;
  const sx = placement.startSide === "right" ? 1 : -1;
  const span = Math.abs(T.x - S.x);
  const stub = Math.max(STUB_MIN, Math.min(STUB_MAX, span / 4));
  let xA = S.x + sx * stub;
  let xB = T.x - sx * stub;
  if ((xB - xA) * sx < 0) {
    const mid = (S.x + T.x) / 2;
    xA = mid;
    xB = mid;
  }
  const base = [
    (S.y + T.y) / 2,
    S.y + (T.y - S.y) * 0.35,
    S.y + (T.y - S.y) * 0.65,
    Math.min(S.y, T.y) - LANE_FALLBACK,
    Math.max(S.y, T.y) + LANE_FALLBACK,
  ];
  const corridorMin = Math.min(xA, xB) - OBSTACLE_MARGIN;
  const corridorMax = Math.max(xA, xB) + OBSTACLE_MARGIN;
  const obstacles = allNodes
    .filter(
      (node) =>
        node.id !== placement.edge.a &&
        node.id !== placement.edge.b &&
        !(
          node.x + node.w / 2 < corridorMin ||
          node.x - node.w / 2 > corridorMax
        ),
    )
    .map((node) => ({
      min: node.y - node.h / 2,
      max: node.y + node.h / 2,
    }));
  return collectLanes(base, S.y, T.y, obstacles).map((lane) => [
    S,
    { x: xA, y: S.y },
    { x: xA, y: lane },
    { x: xB, y: lane },
    { x: xB, y: T.y },
    T,
  ]);
}

function verticalCandidates(
  placement: Placement,
  allNodes: GraphNode[],
): Pt[][] {
  const S = placement.start!;
  const T = placement.end!;
  const sy = placement.startSide === "bottom" ? 1 : -1;
  const span = Math.abs(T.y - S.y);
  const stub = Math.max(STUB_MIN, Math.min(STUB_MAX, span / 4));
  let yA = S.y + sy * stub;
  let yB = T.y - sy * stub;
  if ((yB - yA) * sy < 0) {
    const mid = (S.y + T.y) / 2;
    yA = mid;
    yB = mid;
  }
  const base = [
    (S.x + T.x) / 2,
    S.x + (T.x - S.x) * 0.35,
    S.x + (T.x - S.x) * 0.65,
    Math.min(S.x, T.x) - LANE_FALLBACK,
    Math.max(S.x, T.x) + LANE_FALLBACK,
  ];
  const corridorMin = Math.min(yA, yB) - OBSTACLE_MARGIN;
  const corridorMax = Math.max(yA, yB) + OBSTACLE_MARGIN;
  const obstacles = allNodes
    .filter(
      (node) =>
        node.id !== placement.edge.a &&
        node.id !== placement.edge.b &&
        !(
          node.y + node.h / 2 < corridorMin ||
          node.y - node.h / 2 > corridorMax
        ),
    )
    .map((node) => ({
      min: node.x - node.w / 2,
      max: node.x + node.w / 2,
    }));
  return collectLanes(base, S.x, T.x, obstacles).map((lane) => [
    S,
    { x: S.x, y: yA },
    { x: lane, y: yA },
    { x: lane, y: yB },
    { x: T.x, y: yB },
    T,
  ]);
}

function selfLoopCandidates(node: GraphNode, index: number): Pt[][] {
  const maxSpread = Math.max(
    6,
    Math.min(node.w, node.h) / 2 - SELF_LOOP_INSET,
  );
  const spread = Math.min(
    SELF_LOOP_SPREAD_BASE + SELF_LOOP_SPREAD_STEP * index,
    maxSpread,
  );
  const baseDepth = SELF_LOOP_BASE + SELF_LOOP_STEP * index;
  const left = node.x - node.w / 2;
  const right = node.x + node.w / 2;
  const top = node.y - node.h / 2;
  const bottom = node.y + node.h / 2;
  const candidates: Pt[][] = [];
  for (const side of ["top", "right", "bottom", "left"] as const) {
    for (const step of SELF_LOOP_DEPTH_STEPS) {
      const depth = baseDepth + step;
      if (side === "top") {
        candidates.push([
          { x: node.x - spread, y: top },
          { x: node.x - spread, y: top - depth },
          { x: node.x + spread, y: top - depth },
          { x: node.x + spread, y: top },
        ]);
      } else if (side === "right") {
        candidates.push([
          { x: right, y: node.y - spread },
          { x: right + depth, y: node.y - spread },
          { x: right + depth, y: node.y + spread },
          { x: right, y: node.y + spread },
        ]);
      } else if (side === "bottom") {
        candidates.push([
          { x: node.x + spread, y: bottom },
          { x: node.x + spread, y: bottom + depth },
          { x: node.x - spread, y: bottom + depth },
          { x: node.x - spread, y: bottom },
        ]);
      } else {
        candidates.push([
          { x: left, y: node.y + spread },
          { x: left - depth, y: node.y + spread },
          { x: left - depth, y: node.y - spread },
          { x: left, y: node.y - spread },
        ]);
      }
    }
  }
  return candidates;
}

function segmentsOf(poly: Pt[]): Segment[] {
  const segments: Segment[] = [];
  for (let i = 1; i < poly.length; i += 1) {
    segments.push({
      a: poly[i - 1],
      b: poly[i],
      horizontal: sameNum(poly[i - 1].y, poly[i].y),
    });
  }
  return segments;
}

function properCrossing(s: Segment, t: Segment): boolean {
  if (s.horizontal === t.horizontal) return false;
  const h = s.horizontal ? s : t;
  const v = s.horizontal ? t : s;
  const x = v.a.x;
  const y = h.a.y;
  const hMin = Math.min(h.a.x, h.b.x);
  const hMax = Math.max(h.a.x, h.b.x);
  const vMin = Math.min(v.a.y, v.b.y);
  const vMax = Math.max(v.a.y, v.b.y);
  return hMin < x && x < hMax && vMin < y && y < vMax;
}

function collinearOverlap(s: Segment, t: Segment): boolean {
  if (s.horizontal !== t.horizontal) return false;
  if (s.horizontal) {
    if (!sameNum(s.a.y, t.a.y)) return false;
    const aMin = Math.min(s.a.x, s.b.x);
    const aMax = Math.max(s.a.x, s.b.x);
    const bMin = Math.min(t.a.x, t.b.x);
    const bMax = Math.max(t.a.x, t.b.x);
    return Math.min(aMax, bMax) - Math.max(aMin, bMin) > 1e-6;
  }
  if (!sameNum(s.a.x, t.a.x)) return false;
  const aMin = Math.min(s.a.y, s.b.y);
  const aMax = Math.max(s.a.y, s.b.y);
  const bMin = Math.min(t.a.y, t.b.y);
  const bMax = Math.max(t.a.y, t.b.y);
  return Math.min(aMax, bMax) - Math.max(aMin, bMin) > 1e-6;
}

function scorePolyline(
  poly: Pt[],
  polyBounds: Rect,
  ownIds: readonly string[],
  obstacles: readonly Obstacle[],
  previous: readonly PreviousRoute[],
  candidateIndex: number,
  limit: number,
): number {
  let score = candidateIndex * CANDIDATE_PREFERENCE;
  const segments = segmentsOf(poly);
  const hit = new Set<string>();
  for (const segment of segments) {
    for (const obstacle of obstacles) {
      if (hit.has(obstacle.id) || ownIds.includes(obstacle.id)) continue;
      if (segmentHitsRect(segment.a, segment.b, obstacle.rect)) {
        hit.add(obstacle.id);
        score += OBSTACLE_PENALTY;
        if (score >= limit) return score;
      }
    }
  }
  if (score >= limit) return score;
  let crossings = 0;
  let overlaps = 0;
  for (const previousRoute of previous) {
    if (!boundsOverlap(polyBounds, previousRoute.bounds)) continue;
    for (const segment of segments) {
      for (const other of previousRoute.segments) {
        if (properCrossing(segment, other)) crossings += 1;
        else if (collinearOverlap(segment, other)) overlaps += 1;
      }
    }
  }
  score += crossings * CROSSING_PENALTY + overlaps * COLLINEAR_PENALTY;
  score += Math.max(0, poly.length - 2) * BEND_PENALTY;
  score += polylineLength(poly) * LENGTH_WEIGHT;
  return score;
}

function pickBestPolyline(
  candidates: Pt[][],
  ownIds: readonly string[],
  obstacles: readonly Obstacle[],
  previous: readonly PreviousRoute[],
): { poly: Pt[]; bounds: Rect } | null {
  let best: { poly: Pt[]; bounds: Rect } | null = null;
  let bestScore = Infinity;
  for (let index = 0; index < candidates.length; index += 1) {
    const raw = candidates[index];
    if (raw.some((point) => !finite(point))) continue;
    const poly = simplify(raw);
    if (poly.length < 2) continue;
    const bounds = boundsOf(poly);
    const score = scorePolyline(
      poly,
      bounds,
      ownIds,
      obstacles,
      previous,
      index,
      bestScore,
    );
    if (!Number.isFinite(score)) continue;
    if (!best || score < bestScore) {
      best = { poly, bounds };
      bestScore = score;
    }
  }
  return best;
}

function labelCandidates(poly: Pt[]): Pt[] {
  const segments = segmentsOf(poly)
    .map((segment, index) => ({
      segment,
      index,
      length: Math.hypot(
        segment.b.x - segment.a.x,
        segment.b.y - segment.a.y,
      ),
    }))
    .sort((a, b) => b.length - a.length || a.index - b.index);
  const candidates: Pt[] = [];
  for (const { segment } of segments) {
    for (const t of LABEL_T_VALUES) {
      const x = segment.a.x + (segment.b.x - segment.a.x) * t;
      const y = segment.a.y + (segment.b.y - segment.a.y) * t;
      for (const offset of LABEL_OFFSETS) {
        candidates.push(
          segment.horizontal
            ? { x, y: y + offset }
            : { x: x + offset, y },
        );
      }
    }
  }
  return candidates;
}

function labelIsClear(c: Pt, nodes: GraphNode[], placed: Pt[]): boolean {
  const halfW = LABEL_HALF_WIDTH + LABEL_MARGIN;
  const halfH = LABEL_HALF_HEIGHT + LABEL_MARGIN;
  for (const node of nodes) {
    if (
      Math.abs(c.x - node.x) < halfW + node.w / 2 &&
      Math.abs(c.y - node.y) < halfH + node.h / 2
    ) {
      return false;
    }
  }
  for (const label of placed) {
    if (
      Math.abs(c.x - label.x) < halfW + LABEL_HALF_WIDTH &&
      Math.abs(c.y - label.y) < halfH + LABEL_HALF_HEIGHT
    ) {
      return false;
    }
  }
  return true;
}

function labelOverlap(c: Pt, nodes: GraphNode[], placed: Pt[]): number {
  let cost = 0;
  const halfW = LABEL_HALF_WIDTH + LABEL_MARGIN;
  const halfH = LABEL_HALF_HEIGHT + LABEL_MARGIN;
  for (const node of nodes) {
    const ox = halfW + node.w / 2 - Math.abs(c.x - node.x);
    const oy = halfH + node.h / 2 - Math.abs(c.y - node.y);
    if (ox > 0 && oy > 0) cost += ox * oy;
  }
  for (const label of placed) {
    const ox = halfW + LABEL_HALF_WIDTH - Math.abs(c.x - label.x);
    const oy = halfH + LABEL_HALF_HEIGHT - Math.abs(c.y - label.y);
    if (ox > 0 && oy > 0) cost += ox * oy;
  }
  return cost;
}

function chooseLabel(poly: Pt[], nodes: GraphNode[], placed: Pt[]): Pt {
  const candidates = labelCandidates(poly);
  let best: Pt = candidates[0] ?? poly[0];
  let bestCost = Infinity;
  for (const candidate of candidates) {
    if (!finite(candidate)) continue;
    if (labelIsClear(candidate, nodes, placed)) return candidate;
    const cost = labelOverlap(candidate, nodes, placed);
    if (cost < bestCost) {
      bestCost = cost;
      best = candidate;
    }
  }
  return best;
}


function cubicPoint(cubic: Cubic, t: number): Pt {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return {
    x: a * cubic.p0.x + b * cubic.c1.x + c * cubic.c2.x + d * cubic.p1.x,
    y: a * cubic.p0.y + b * cubic.c1.y + c * cubic.c2.y + d * cubic.p1.y,
  };
}

function cubicTangent(cubic: Cubic, t: number): Pt {
  const u = 1 - t;
  return {
    x:
      3 * u * u * (cubic.c1.x - cubic.p0.x) +
      6 * u * t * (cubic.c2.x - cubic.c1.x) +
      3 * t * t * (cubic.p1.x - cubic.c2.x),
    y:
      3 * u * u * (cubic.c1.y - cubic.p0.y) +
      6 * u * t * (cubic.c2.y - cubic.c1.y) +
      3 * t * t * (cubic.p1.y - cubic.c2.y),
  };
}

function curveLabelCandidates(cubics: Cubic[]): Pt[] {
  const measured = cubics
    .map((cubic, index) => {
      let length = 0;
      let prev = cubic.p0;
      for (let step = 1; step <= 8; step += 1) {
        const p = cubicPoint(cubic, step / 8);
        length += Math.hypot(p.x - prev.x, p.y - prev.y);
        prev = p;
      }
      return { cubic, index, length };
    })
    .sort((a, b) => b.length - a.length || a.index - b.index);
  const candidates: Pt[] = [];
  for (const { cubic } of measured) {
    for (const t of CURVE_LABEL_T_VALUES) {
      const point = cubicPoint(cubic, t);
      const tangent = cubicTangent(cubic, t);
      const length = Math.hypot(tangent.x, tangent.y);
      if (length < 1e-9) continue;
      const nx = -tangent.y / length;
      const ny = tangent.x / length;
      for (const offset of LABEL_OFFSETS) {
        candidates.push({
          x: point.x + nx * offset,
          y: point.y + ny * offset,
        });
      }
    }
  }
  return candidates;
}

function chooseCurveLabel(
  cubics: Cubic[],
  nodes: GraphNode[],
  placed: Pt[],
): Pt | null {
  const candidates = curveLabelCandidates(cubics);
  let best: Pt | null = null;
  let bestCost = Infinity;
  for (const candidate of candidates) {
    if (!finite(candidate)) continue;
    if (labelIsClear(candidate, nodes, placed)) return candidate;
    const cost = labelOverlap(candidate, nodes, placed);
    if (cost < bestCost) {
      bestCost = cost;
      best = candidate;
    }
  }
  return best;
}

function curveAnchor(cubics: Cubic[]): Pt {
  const points: Pt[] = [];
  for (const cubic of cubics) {
    if (points.length === 0) points.push(cubic.p0);
    for (let step = 1; step <= CURVE_ANCHOR_SAMPLES; step += 1) {
      points.push(cubicPoint(cubic, step / CURVE_ANCHOR_SAMPLES));
    }
  }
  return pointAlong(points, polylineLength(points) / 2);
}

function isInferredEdge(edge: GraphEdge): boolean {
  return edge.kind.startsWith("inferred");
}

function sideNormal(side: Side): Pt {
  if (side === "left") return { x: -1, y: 0 };
  if (side === "right") return { x: 1, y: 0 };
  if (side === "top") return { x: 0, y: -1 };
  return { x: 0, y: 1 }; // bottom
}

function sideCenter(node: GraphNode, side: Side): Pt {
  if (side === "left") return { x: node.x - node.w / 2, y: node.y };
  if (side === "right") return { x: node.x + node.w / 2, y: node.y };
  if (side === "top") return { x: node.x, y: node.y - node.h / 2 };
  return { x: node.x, y: node.y + node.h / 2 }; // bottom
}

function sidePoint(node: GraphNode, side: Side, coord: number): Pt {
  if (side === "left") return { x: node.x - node.w / 2, y: coord };
  if (side === "right") return { x: node.x + node.w / 2, y: coord };
  if (side === "top") return { x: coord, y: node.y - node.h / 2 };
  return { x: coord, y: node.y + node.h / 2 }; // bottom
}

function bowedCubic(
  p0: Pt,
  p1: Pt,
  factor: number,
  sign: 1 | -1,
): Cubic {
  const vx = p1.x - p0.x;
  const vy = p1.y - p0.y;
  const length = Math.hypot(vx, vy);
  if (length < 1e-6) {
    // Degenerate/coincident endpoints: keep the path finite.
    return {
      p0: { ...p0 },
      c1: { ...p0 },
      c2: { ...p1 },
      p1: { ...p1 },
    };
  }
  const nx = -vy / length;
  const ny = vx / length;
  const bow = sign * factor * length;
  return {
    p0: { ...p0 },
    c1: {
      x: p0.x + vx / 3 + nx * bow,
      y: p0.y + vy / 3 + ny * bow,
    },
    c2: {
      x: p0.x + (2 * vx) / 3 + nx * bow,
      y: p0.y + (2 * vy) / 3 + ny * bow,
    },
    p1: { ...p1 },
  };
}

function cubicStartAngle(cubic: Cubic): number {
  return Math.atan2(
    cubic.c1.y - cubic.p0.y,
    cubic.c1.x - cubic.p0.x,
  );
}

function cubicEndAngle(cubic: Cubic): number {
  return Math.atan2(
    cubic.p1.y - cubic.c2.y,
    cubic.p1.x - cubic.c2.x,
  );
}

function cubicPath(cubic: Cubic): string {
  return `M${num(cubic.p0.x)} ${num(cubic.p0.y)} C${num(cubic.c1.x)} ${num(cubic.c1.y)} ${num(cubic.c2.x)} ${num(cubic.c2.y)} ${num(cubic.p1.x)} ${num(cubic.p1.y)}`;
}

function cubicLength(cubic: Cubic, steps = 40): number {
  let total = 0;
  let prev = cubic.p0;
  for (let step = 1; step <= steps; step += 1) {
    const point = cubicPoint(cubic, step / steps);
    total += Math.hypot(point.x - prev.x, point.y - prev.y);
    prev = point;
  }
  return total;
}

function cubicObstacleHits(
  cubic: Cubic,
  ownIds: readonly string[],
  obstacles: readonly Obstacle[],
): Set<string> {
  const hit = new Set<string>();
  let from = cubic.p0;
  for (let step = 1; step <= CURVE_SAMPLES; step += 1) {
    const to = cubicPoint(cubic, step / CURVE_SAMPLES);
    for (const obstacle of obstacles) {
      if (hit.has(obstacle.id) || ownIds.includes(obstacle.id)) continue;
      if (segmentHitsRect(from, to, obstacle.rect)) hit.add(obstacle.id);
    }
    from = to;
  }
  return hit;
}

function cubicEntersNode(cubic: Cubic, node: GraphNode): boolean {
  const minX = node.x - node.w / 2 + 1;
  const maxX = node.x + node.w / 2 - 1;
  const minY = node.y - node.h / 2 + 1;
  const maxY = node.y + node.h / 2 - 1;
  for (let step = 1; step < CURVE_SAMPLES; step += 1) {
    const point = cubicPoint(cubic, step / CURVE_SAMPLES);
    if (
      point.x > minX &&
      point.x < maxX &&
      point.y > minY &&
      point.y < maxY
    ) {
      return true;
    }
  }
  return false;
}

type InferredArcChoice = {
  startSide: Side;
  endSide: Side;
  pairIndex: number;
  signIndex: number;
  factorIndex: number;
  selfHit: boolean;
  hits: number;
  length: number;
};

function candidateStats(
  cubic: Cubic,
  source: GraphNode,
  target: GraphNode,
  obstacles: readonly Obstacle[],
): { selfHit: boolean; hits: number; length: number } {
  return {
    selfHit: cubicEntersNode(cubic, source) || cubicEntersNode(cubic, target),
    hits: cubicObstacleHits(cubic, [source.id, target.id], obstacles).size,
    length: cubicLength(cubic),
  };
}

function betterInferredArc(
  candidate: InferredArcChoice,
  current: InferredArcChoice,
): boolean {
  if (candidate.selfHit !== current.selfHit) return !candidate.selfHit;
  if (candidate.hits !== current.hits) {
    return candidate.hits < current.hits;
  }
  if (candidate.factorIndex !== current.factorIndex) {
    return candidate.factorIndex < current.factorIndex;
  }
  if (candidate.length !== current.length) {
    return candidate.length < current.length;
  }
  if (candidate.pairIndex !== current.pairIndex) {
    return candidate.pairIndex < current.pairIndex;
  }
  return candidate.signIndex < current.signIndex;
}

function chooseInferredArc(
  source: GraphNode,
  target: GraphNode,
  obstacles: readonly Obstacle[],
): { startSide: Side; endSide: Side } {
  let best: InferredArcChoice | null = null;
  for (
    let startIndex = 0;
    startIndex < INFERRED_SIDES.length;
    startIndex += 1
  ) {
    const startSide = INFERRED_SIDES[startIndex];
    for (
      let endIndex = 0;
      endIndex < INFERRED_SIDES.length;
      endIndex += 1
    ) {
      const endSide = INFERRED_SIDES[endIndex];
      const pairIndex = startIndex * INFERRED_SIDES.length + endIndex;
      for (
        let signIndex = 0;
        signIndex < INFERRED_SIGNS.length;
        signIndex += 1
      ) {
        const sign = INFERRED_SIGNS[signIndex];
        for (
          let factorIndex = 0;
          factorIndex < INFERRED_BOW_FACTORS.length;
          factorIndex += 1
        ) {
          const cubic = bowedCubic(
            sideCenter(source, startSide),
            sideCenter(target, endSide),
            INFERRED_BOW_FACTORS[factorIndex],
            sign,
          );
          const candidate: InferredArcChoice = {
            startSide,
            endSide,
            pairIndex,
            signIndex,
            factorIndex,
            ...candidateStats(cubic, source, target, obstacles),
          };
          if (best === null || betterInferredArc(candidate, best)) {
            best = candidate;
          }
        }
      }
    }
  }
  // 16 side pairs x 2 signs x 4 factors are always evaluated.
  return { startSide: best!.startSide, endSide: best!.endSide };
}

function inferredSelfLoopCubic(node: GraphNode, side: Side): Cubic {
  const horizontal = side === "top" || side === "bottom";
  const sideLength = horizontal ? node.w : node.h;
  const inset = horizontal ? PORT_INSET_EDGE : PORT_INSET_SIDE;
  const maxSpread = Math.max(4, sideLength / 2 - inset - 2);
  const spread = Math.min(INFERRED_LOOP_SPREAD, maxSpread);
  const center = sideCenter(node, side);
  const normal = sideNormal(side);
  const p0 = horizontal
    ? { x: center.x - spread, y: center.y }
    : { x: center.x, y: center.y - spread };
  const p1 = horizontal
    ? { x: center.x + spread, y: center.y }
    : { x: center.x, y: center.y + spread };
  const h = INFERRED_LOOP_HANDLE;
  return {
    p0,
    c1: { x: p0.x + normal.x * h, y: p0.y + normal.y * h },
    c2: { x: p1.x + normal.x * h, y: p1.y + normal.y * h },
    p1,
  };
}

function chooseInferredSelfLoop(
  node: GraphNode,
  obstacles: readonly Obstacle[],
): { side: Side; cubic: Cubic } {
  let best: {
    side: Side;
    cubic: Cubic;
    selfHit: boolean;
    hits: number;
    length: number;
  } | null = null;
  for (const side of INFERRED_LOOP_SIDES) {
    const cubic = inferredSelfLoopCubic(node, side);
    const candidate = {
      side,
      cubic,
      selfHit: cubicEntersNode(cubic, node),
      hits: cubicObstacleHits(cubic, [node.id], obstacles).size,
      length: cubicLength(cubic),
    };
    const better =
      best === null ||
      Number(candidate.selfHit) < Number(best.selfHit) ||
      (candidate.selfHit === best.selfHit &&
        (candidate.hits < best.hits ||
          (candidate.hits === best.hits &&
            candidate.length < best.length)));
    if (better) best = candidate;
    if (!candidate.selfHit && candidate.hits === 0) break;
  }
  return { side: best!.side, cubic: best!.cubic };
}

type InferredEndpoint = {
  index: number;
  role: "start" | "end";
  other: GraphNode;
};

function sideLocation(
  node: GraphNode,
  point: Pt,
): { side: Side; coord: number } | null {
  const eps = 0.01;
  if (Math.abs(point.x - (node.x - node.w / 2)) < eps) {
    return { side: "left", coord: point.y };
  }
  if (Math.abs(point.x - (node.x + node.w / 2)) < eps) {
    return { side: "right", coord: point.y };
  }
  if (Math.abs(point.y - (node.y - node.h / 2)) < eps) {
    return { side: "top", coord: point.x };
  }
  if (Math.abs(point.y - (node.y + node.h / 2)) < eps) {
    return { side: "bottom", coord: point.x };
  }
  return null;
}

function collectStatedPorts(
  routed: ReadonlyArray<RoutedEdge | null>,
  nodeById: Map<string, GraphNode>,
): Map<string, Map<Side, number[]>> {
  const ports = new Map<string, Map<Side, number[]>>();
  const add = (nodeId: string, point: Pt) => {
    const node = nodeById.get(nodeId);
    if (!node) return;
    const location = sideLocation(node, point);
    if (!location) return;
    let sideMap = ports.get(nodeId);
    if (!sideMap) {
      sideMap = new Map();
      ports.set(nodeId, sideMap);
    }
    const coords = sideMap.get(location.side) ?? [];
    coords.push(location.coord);
    sideMap.set(location.side, coords);
  };
  for (const edge of routed) {
    if (!edge) continue;
    add(edge.a, edge.start);
    add(edge.b, edge.end);
  }
  for (const sideMap of ports.values()) {
    for (const coords of sideMap.values()) {
      coords.sort((a, b) => a - b);
    }
  }
  return ports;
}

function allocateInferredSidePorts(
  node: GraphNode,
  side: Side,
  entries: InferredEndpoint[],
  fixed: number[],
): Array<{ entry: InferredEndpoint; coord: number }> {
  const horizontal = side === "top" || side === "bottom";
  const sideMin = horizontal ? node.x - node.w / 2 : node.y - node.h / 2;
  const sideMax = horizontal ? node.x + node.w / 2 : node.y + node.h / 2;
  const midpoint = (sideMin + sideMax) / 2;
  const inset = horizontal ? PORT_INSET_EDGE : PORT_INSET_SIDE;
  const usableMin = sideMin + inset;
  const usableMax = sideMax - inset;
  const usableLength = Math.max(0, usableMax - usableMin);
  const otherCoord = (entry: InferredEndpoint) =>
    horizontal ? entry.other.x : entry.other.y;

  const sorted = [...entries].sort(
    (a, b) =>
      otherCoord(a) - otherCoord(b) ||
      a.index - b.index ||
      (a.role === b.role ? 0 : a.role === "start" ? -1 : 1),
  );
  const k = sorted.length;
  const spacing =
    k > 1 ? Math.min(INFERRED_PORT_SPACING, usableLength / (k - 1)) : 0;
  const meanOther =
    sorted.reduce((sum, entry) => sum + otherCoord(entry), 0) /
    Math.max(1, k);
  const biasSign = Math.sign(meanOther - midpoint);

  const grid: number[] = [];
  for (
    let coord = usableMin;
    coord <= usableMax + 1e-9;
    coord += INFERRED_PORT_STEP
  ) {
    grid.push(Math.min(coord, usableMax));
  }
  if (grid.length === 0) grid.push(midpoint);

  const findCoord = (
    desired: number,
    gap: number,
    placedNow: number[],
  ): number | null => {
    let best: number | null = null;
    let bestCost = Infinity;
    for (const coord of grid) {
      if (fixed.some((value) => Math.abs(value - coord) < gap)) continue;
      if (placedNow.some((value) => Math.abs(value - coord) < gap)) continue;
      const cost =
        Math.abs(coord - desired) - 0.3 * biasSign * (coord - midpoint);
      if (cost < bestCost) {
        bestCost = cost;
        best = coord;
      }
    }
    return best;
  };

  const placed: number[] = [];
  return sorted.map((entry, position) => {
    const desired = midpoint + (position - (k - 1) / 2) * spacing;
    let coord =
      findCoord(desired, INFERRED_PORT_GAP, placed) ??
      findCoord(desired, INFERRED_PORT_MIN_GAP, placed);
    if (coord === null) {
      coord = grid.reduce((nearest, value) =>
        Math.abs(value - desired) < Math.abs(nearest - desired)
          ? value
          : nearest,
      );
    }
    placed.push(coord);
    return { entry, coord };
  });
}

function finalInferredCubic(
  source: GraphNode,
  target: GraphNode,
  p0: Pt,
  p1: Pt,
  obstacles: readonly Obstacle[],
): Cubic {
  let best:
    | {
        cubic: Cubic;
        selfHit: boolean;
        hits: number;
        factorIndex: number;
        signIndex: number;
      }
    | null = null;
  for (
    let factorIndex = 0;
    factorIndex < INFERRED_BOW_FACTORS.length;
    factorIndex += 1
  ) {
    for (
      let signIndex = 0;
      signIndex < INFERRED_SIGNS.length;
      signIndex += 1
    ) {
      const cubic = bowedCubic(
        p0,
        p1,
        INFERRED_BOW_FACTORS[factorIndex],
        INFERRED_SIGNS[signIndex],
      );
      const selfHit =
        cubicEntersNode(cubic, source) || cubicEntersNode(cubic, target);
      const hits = cubicObstacleHits(
        cubic,
        [source.id, target.id],
        obstacles,
      ).size;
      const candidate = {
        cubic,
        selfHit,
        hits,
        factorIndex,
        signIndex,
      };
      const better =
        best === null ||
        (candidate.selfHit !== best.selfHit && !candidate.selfHit) ||
        (candidate.selfHit === best.selfHit &&
          (candidate.hits !== best.hits
            ? candidate.hits < best.hits
            : candidate.factorIndex !== best.factorIndex
              ? candidate.factorIndex < best.factorIndex
              : candidate.signIndex < best.signIndex));
      if (better) best = candidate;
    }
  }
  return best!.cubic;
}

function buildInferredEdge(
  edge: GraphEdge,
  cubic: Cubic,
  startAngle: number,
  endAngle: number,
  nodes: GraphNode[],
  placedLabels: Pt[],
): RoutedEdge | null {
  const d = cubicPath(cubic);
  if (!d || /NaN|undefined|Infinity/.test(d)) return null;
  const anchor = curveAnchor([cubic]);
  const curvePoints = Array.from({ length: CURVE_SAMPLES + 1 }, (_, step) =>
    cubicPoint(cubic, step / CURVE_SAMPLES),
  );
  const label =
    chooseCurveLabel([cubic], nodes, placedLabels) ??
    chooseLabel(curvePoints, nodes, placedLabels);
  if (!finite(anchor) || !finite(label)) return null;
  placedLabels.push(label);
  return {
    ...edge,
    x: label.x,
    y: label.y,
    d,
    anchor,
    start: { ...cubic.p0 },
    startAngle,
    end: { ...cubic.p1 },
    endAngle,
  };
}

function buildStatedEdge(
  edge: GraphEdge,
  poly: Pt[],
  nodes: GraphNode[],
  placedLabels: Pt[],
  obstacles: readonly Obstacle[],
): RoutedEdge | null {
  if (poly.length < 2) return null;
  const start = poly[0];
  const end = poly[poly.length - 1];
  const startAngle = angleOf(poly[0], poly[1]);
  const endAngle = angleOf(poly[poly.length - 2], poly[poly.length - 1]);
  if (!Number.isFinite(startAngle) || !Number.isFinite(endAngle)) return null;
  const blend = nearStraightCubic(poly);
  const smooth =
    blend !== null &&
    cubicObstacleHits(blend, [edge.a, edge.b], obstacles).size === 0;
  const d = smooth ? cubicPath(blend) : roundedPath(poly);
  const anchor = pointAlong(poly, polylineLength(poly) / 2);
  const label = chooseLabel(poly, nodes, placedLabels);
  if (!d || /NaN|undefined|Infinity/.test(d)) return null;
  if (!finite(anchor) || !finite(label)) return null;
  placedLabels.push(label);
  return {
    ...edge,
    x: label.x,
    y: label.y,
    d,
    anchor,
    start: { ...start },
    startAngle,
    end: { ...end },
    endAngle,
  };
}

function routeStated(
  allNodes: GraphNode[],
  obstacles: readonly Obstacle[],
  edges: GraphEdge[],
): { routed: Array<RoutedEdge | null>; placedLabels: Pt[] } {
  const dict = new Map<string, GraphNode>();
  for (const node of allNodes) dict.set(node.id, node);

  const placements: Placement[] = [];
  for (let index = 0; index < edges.length; index += 1) {
    const edge = edges[index];
    const a = dict.get(edge.a);
    const b = dict.get(edge.b);
    if (!a || !b) continue;
    if (a.id === b.id) {
      placements.push({ edge, index, selfLoop: true });
      continue;
    }
    const orientation = chooseOrientation(a, b);
    let startSide: Side;
    let endSide: Side;
    if (orientation === "horizontal") {
      const aLeft = a.x <= b.x;
      startSide = aLeft ? "right" : "left";
      endSide = aLeft ? "left" : "right";
    } else {
      const aAbove = a.y <= b.y;
      startSide = aAbove ? "bottom" : "top";
      endSide = aAbove ? "top" : "bottom";
    }
    placements.push({
      edge,
      index,
      selfLoop: false,
      orientation,
      startSide,
      endSide,
    });
  }

  const portGroups = new Map<
    string,
    { node: GraphNode; side: Side; entries: PortEntry[] }
  >();
  for (const placement of placements) {
    if (placement.selfLoop) continue;
    const a = dict.get(placement.edge.a)!;
    const b = dict.get(placement.edge.b)!;
    const horizontal = placement.orientation === "horizontal";
    const addEntry = (node: GraphNode, side: Side, entry: PortEntry) => {
      const key = `${node.id}|${side}`;
      const group = portGroups.get(key);
      if (group) group.entries.push(entry);
      else portGroups.set(key, { node, side, entries: [entry] });
    };
    addEntry(a, placement.startSide!, {
      placement,
      role: "start",
      other: horizontal ? b.y : b.x,
    });
    addEntry(b, placement.endSide!, {
      placement,
      role: "end",
      other: horizontal ? a.y : a.x,
    });
  }
  for (const { node, side, entries } of portGroups.values()) {
    assignPorts(node, side, entries);
  }

  const previous: PreviousRoute[] = [];
  const placedLabels: Pt[] = [];
  const routed: Array<RoutedEdge | null> = new Array(edges.length).fill(null);
  const loopIndex = new Map<string, number>();

  for (const placement of placements) {
    const a = dict.get(placement.edge.a)!;
    const b = dict.get(placement.edge.b)!;
    let candidates: Pt[][];
    let ownIds: readonly string[];
    if (placement.selfLoop) {
      const index = loopIndex.get(a.id) ?? 0;
      loopIndex.set(a.id, index + 1);
      candidates = selfLoopCandidates(a, index);
      ownIds = [a.id];
    } else {
      candidates =
        placement.orientation === "horizontal"
          ? horizontalCandidates(placement, allNodes)
          : verticalCandidates(placement, allNodes);
      ownIds = [a.id, b.id];
    }
    const best = pickBestPolyline(candidates, ownIds, obstacles, previous);
    if (!best) continue;
    const routedEdge = buildStatedEdge(
      placement.edge,
      best.poly,
      allNodes,
      placedLabels,
      obstacles,
    );
    if (!routedEdge) continue;
    previous.push({ segments: segmentsOf(best.poly), bounds: best.bounds });
    routed[placement.index] = routedEdge;
  }

  return { routed, placedLabels };
}

function routeInferred(
  nodeById: Map<string, GraphNode>,
  allNodes: GraphNode[],
  obstacles: readonly Obstacle[],
  statedPorts: Map<string, Map<Side, number[]>>,
  edges: GraphEdge[],
  placedLabels: Pt[],
): Array<RoutedEdge | null> {
  const result: Array<RoutedEdge | null> = new Array(edges.length).fill(null);
  const selections = new Map<
    number,
    { startSide: Side; endSide: Side; selfLoop: boolean; selfCubic?: Cubic }
  >();
  const endpointGroups = new Map<
    string,
    { node: GraphNode; side: Side; entries: InferredEndpoint[] }
  >();

  const addEndpoint = (
    node: GraphNode,
    side: Side,
    entry: InferredEndpoint,
  ) => {
    const key = `${node.id}|${side}`;
    const group = endpointGroups.get(key);
    if (group) group.entries.push(entry);
    else endpointGroups.set(key, { node, side, entries: [entry] });
  };

  for (let index = 0; index < edges.length; index += 1) {
    const edge = edges[index];
    const source = nodeById.get(edge.a);
    const target = nodeById.get(edge.b);
    if (!source || !target) continue;
    if (edge.a === edge.b) {
      const loop = chooseInferredSelfLoop(source, obstacles);
      selections.set(index, {
        startSide: loop.side,
        endSide: loop.side,
        selfLoop: true,
        selfCubic: loop.cubic,
      });
      continue;
    }
    const picked = chooseInferredArc(source, target, obstacles);
    selections.set(index, {
      startSide: picked.startSide,
      endSide: picked.endSide,
      selfLoop: false,
    });
    addEndpoint(source, picked.startSide, {
      index,
      role: "start",
      other: target,
    });
    addEndpoint(target, picked.endSide, {
      index,
      role: "end",
      other: source,
    });
  }

  const endpointPorts = new Map<string, Pt>();
  for (const group of endpointGroups.values()) {
    const fixed = statedPorts.get(group.node.id)?.get(group.side) ?? [];
    const placed = allocateInferredSidePorts(
      group.node,
      group.side,
      group.entries,
      fixed,
    );
    for (const { entry, coord } of placed) {
      endpointPorts.set(
        `${entry.index}:${entry.role}`,
        sidePoint(group.node, group.side, coord),
      );
    }
  }

  for (let index = 0; index < edges.length; index += 1) {
    const edge = edges[index];
    const source = nodeById.get(edge.a);
    const target = nodeById.get(edge.b);
    const selection = selections.get(index);
    if (!source || !target || !selection) continue;

    let cubic: Cubic;
    if (selection.selfLoop) {
      cubic = selection.selfCubic!;
    } else {
      const p0 = endpointPorts.get(`${index}:start`);
      const p1 = endpointPorts.get(`${index}:end`);
      if (!p0 || !p1) continue;
      cubic = finalInferredCubic(source, target, p0, p1, obstacles);
    }
    const startAngle = cubicStartAngle(cubic);
    const endAngle = cubicEndAngle(cubic);
    const routedEdge = buildInferredEdge(
      edge,
      cubic,
      startAngle,
      endAngle,
      allNodes,
      placedLabels,
    );
    if (routedEdge) result[index] = routedEdge;
  }

  return result;
}

export function route(nodes: GraphNode[], edges: GraphEdge[]): RoutedEdge[] {
  const dict = new Map<string, GraphNode>();
  for (const node of nodes) {
    if (validNode(node)) dict.set(node.id, node);
  }
  const allNodes = [...dict.values()];
  const obstacles: Obstacle[] = allNodes.map((node) => ({
    id: node.id,
    rect: nodeRect(node, OBSTACLE_MARGIN),
  }));

  const statedEdges: GraphEdge[] = [];
  const inferredEdges: GraphEdge[] = [];
  for (const edge of edges) {
    if (isInferredEdge(edge)) inferredEdges.push(edge);
    else statedEdges.push(edge);
  }

  const stated = routeStated(allNodes, obstacles, statedEdges);
  const statedPorts = collectStatedPorts(stated.routed, dict);
  const inferred = routeInferred(
    dict,
    allNodes,
    obstacles,
    statedPorts,
    inferredEdges,
    stated.placedLabels,
  );

  const merged: RoutedEdge[] = [];
  let statedIndex = 0;
  let inferredIndex = 0;
  for (const edge of edges) {
    const routed = isInferredEdge(edge)
      ? inferred[inferredIndex++]
      : stated.routed[statedIndex++];
    if (routed) merged.push(routed);
  }
  return merged;
}
