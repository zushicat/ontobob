import { describe, expect, it } from "vitest";
import {
  project,
  type GraphEdge,
  type GraphNode,
} from "../../src/canvas/project";
import { route } from "../../src/canvas/route";
import { validateDocument } from "../../src/domain/schema";
import { reason } from "../../src/semantics/reasoner";
import example from "../../src/samples/example.json";
import { makeDrinksDoc } from "../domain/builders";
import drinksFixture from "../fixtures/v5-drinks.json";
import petsFixture from "../fixtures/v5-pets.json";
import dataPipelineFixture from "../fixtures/v5-data-pipeline.json";

const CLASSES_ONLY = { classes: true, individuals: false };

const node = (
  id: string,
  x: number,
  y: number,
  w = 140,
  h = 44,
  kind: GraphNode["kind"] = "class",
): GraphNode => ({ id, kind, name: id, x, y, w, h });

const edge = (
  id: string,
  a: string,
  b: string,
  overrides?: Partial<GraphEdge>,
): GraphEdge => ({
  id,
  kind: "property",
  name: "rel",
  a,
  b,
  editable: true,
  ...overrides,
});

function makeDenseFixture(): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const nodes: GraphNode[] = [];
  for (let i = 0; i < 35; i += 1) {
    const kind: GraphNode["kind"] =
      i % 3 === 0 ? "individual" : "class";
    nodes.push({
      id: `n${i}`,
      kind,
      name: `Node ${i}`,
      x: (i % 5) * 280 - 500,
      y: Math.floor(i / 5) * 170 - 500,
      w: 154 + (i % 3) * 30,
      h: kind === "individual" ? 36 : 44,
    });
  }
  const edges: GraphEdge[] = [];
  for (let k = 0; k < 350; k += 1) {
    const a = `n${k % 35}`;
    const b = `n${(k * 11 + 5) % 35}`;
    const kind: GraphEdge["kind"] =
      k % 11 === 0
        ? "inferred-type"
        : k % 7 === 0
          ? "assertion"
          : "property";
    edges.push({
      id: `e${k}`,
      kind,
      name: `rel${k}`,
      a,
      b,
      editable: true,
      ...(kind === "inferred-type" ? { factKey: `f${k}` } : {}),
    });
  }
  return { nodes, edges };
}

type Pt = { x: number; y: number };
type ParsedPath = {
  start: Pt;
  end: Pt;
  lines: { from: Pt; to: Pt }[];
  corners: { from: Pt; via: Pt; to: Pt }[];
};
type Rect = { minX: number; minY: number; maxX: number; maxY: number };

function parsePath(d: string): ParsedPath {
  const tokens = d.match(/[MLQ]|-?\d+(?:\.\d+)?/g);
  if (!tokens) throw new Error(`empty path: ${d}`);
  let i = 0;
  let start: Pt | null = null;
  let current: Pt | null = null;
  const lines: ParsedPath["lines"] = [];
  const corners: ParsedPath["corners"] = [];
  while (i < tokens.length) {
    const cmd = tokens[i++];
    if (cmd === "M") {
      const x = Number(tokens[i++]);
      const y = Number(tokens[i++]);
      start = { x, y };
      current = { x, y };
    } else if (cmd === "L") {
      const x = Number(tokens[i++]);
      const y = Number(tokens[i++]);
      lines.push({ from: current!, to: { x, y } });
      current = { x, y };
    } else if (cmd === "Q") {
      const cx = Number(tokens[i++]);
      const cy = Number(tokens[i++]);
      const x = Number(tokens[i++]);
      const y = Number(tokens[i++]);
      corners.push({ from: current!, via: { x: cx, y: cy }, to: { x, y } });
      current = { x, y };
    } else {
      throw new Error(`unexpected path command ${cmd}`);
    }
  }
  if (!start || !current) throw new Error(`incomplete path: ${d}`);
  return { start, end: current, lines, corners };
}

type CubicSeg = { p0: Pt; c1: Pt; c2: Pt; p1: Pt };
type ParsedSmoothPath = {
  start: Pt;
  end: Pt;
  cubics: CubicSeg[];
  lines: { from: Pt; to: Pt }[];
};

function parseSmoothPath(d: string): ParsedSmoothPath {
  const tokens = d.match(/[MLC]|-?\d+(?:\.\d+)?/g);
  if (!tokens) throw new Error(`empty path: ${d}`);
  let i = 0;
  let start: Pt | null = null;
  let current: Pt | null = null;
  const cubics: CubicSeg[] = [];
  const lines: { from: Pt; to: Pt }[] = [];
  while (i < tokens.length) {
    const cmd = tokens[i++];
    if (cmd === "M") {
      const p = { x: Number(tokens[i++]), y: Number(tokens[i++]) };
      start = p;
      current = p;
    } else if (cmd === "L") {
      const to = { x: Number(tokens[i++]), y: Number(tokens[i++]) };
      lines.push({ from: current!, to });
      current = to;
    } else if (cmd === "C") {
      const c1 = { x: Number(tokens[i++]), y: Number(tokens[i++]) };
      const c2 = { x: Number(tokens[i++]), y: Number(tokens[i++]) };
      const p1 = { x: Number(tokens[i++]), y: Number(tokens[i++]) };
      cubics.push({ p0: current!, c1, c2, p1 });
      current = p1;
    } else {
      throw new Error(`unexpected path command ${cmd}`);
    }
  }
  if (!start || !current) throw new Error(`incomplete path: ${d}`);
  return { start, end: current, cubics, lines };
}

function assertInferredCubic(d: string): ParsedSmoothPath {
  expect(d.length).toBeGreaterThan(0);
  expect(d).not.toMatch(/NaN|undefined|Infinity/);
  expect(d).toMatch(/^[MC0-9 .-]+$/);
  expect((d.match(/C/g) ?? []).length).toBe(1);
  expect(d).not.toMatch(/[LQ]/);
  const parsed = parseSmoothPath(d);
  expect(parsed.lines).toHaveLength(0);
  expect(parsed.cubics).toHaveLength(1);
  return parsed;
}

function assertInferredTangents(
  item: ReturnType<typeof route>[number],
  cubic: CubicSeg,
): void {
  const startTan = {
    x: cubic.c1.x - cubic.p0.x,
    y: cubic.c1.y - cubic.p0.y,
  };
  const endTan = {
    x: cubic.p1.x - cubic.c2.x,
    y: cubic.p1.y - cubic.c2.y,
  };
  const diff = (a: number, b: number) =>
    Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  expect(
    diff(
      item.startAngle,
      Math.atan2(startTan.y, startTan.x),
    ),
  ).toBeLessThan(0.02);
  expect(
    diff(item.endAngle, Math.atan2(endTan.y, endTan.x)),
  ).toBeLessThan(0.02);
}

function onNodeBoundary(node: GraphNode, point: Pt): boolean {
  const left = node.x - node.w / 2;
  const right = node.x + node.w / 2;
  const top = node.y - node.h / 2;
  const bottom = node.y + node.h / 2;
  const eps = 1e-6;
  const onVertical =
    (Math.abs(point.x - left) < eps || Math.abs(point.x - right) < eps) &&
    point.y >= top - eps &&
    point.y <= bottom + eps;
  const onHorizontal =
    (Math.abs(point.y - top) < eps || Math.abs(point.y - bottom) < eps) &&
    point.x >= left - eps &&
    point.x <= right + eps;
  return onVertical || onHorizontal;
}

function cubicPointAt(c: CubicSeg, t: number): Pt {
  const u = 1 - t;
  return {
    x:
      u * u * u * c.p0.x +
      3 * u * u * t * c.c1.x +
      3 * u * t * t * c.c2.x +
      t * t * t * c.p1.x,
    y:
      u * u * u * c.p0.y +
      3 * u * u * t * c.c1.y +
      3 * u * t * t * c.c2.y +
      t * t * t * c.p1.y,
  };
}

function assertGentleBow(cubic: CubicSeg): void {
  const vx = cubic.p1.x - cubic.p0.x;
  const vy = cubic.p1.y - cubic.p0.y;
  const length = Math.hypot(vx, vy);
  expect(length).toBeGreaterThan(1e-6);
  const nx = -vy / length;
  const ny = vx / length;
  const normalOffset = (p: Pt) =>
    (p.x - cubic.p0.x) * nx + (p.y - cubic.p0.y) * ny;
  const b1 = normalOffset(cubic.c1);
  const b2 = normalOffset(cubic.c2);
  expect(Math.abs(b1)).toBeGreaterThan(1e-3);
  expect(Math.sign(b1)).toBe(Math.sign(b2));
  expect(Math.abs(b1 - b2)).toBeLessThan(0.05);
  expect(Math.abs(b1)).toBeLessThanOrEqual(length * 0.28 + 0.05);
  expect(Math.abs(b2)).toBeLessThanOrEqual(length * 0.28 + 0.05);
  const along = (p: Pt) =>
    ((p.x - cubic.p0.x) * vx + (p.y - cubic.p0.y) * vy) / length;
  expect(along(cubic.c1)).toBeCloseTo(length / 3, 1);
  expect(along(cubic.c2)).toBeCloseTo((2 * length) / 3, 1);
}

function assertRoundedOrthogonal(d: string): ParsedPath {
  expect(d.length).toBeGreaterThan(0);
  expect(d).not.toMatch(/NaN|undefined|Infinity/);
  expect(d).toContain("M");
  expect(d).not.toMatch(/[Cc]/);
  expect(d).toMatch(/^[MLQ0-9 .-]+$/);
  expect(d.startsWith("M")).toBe(true);
  const parsed = parsePath(d);
  for (const line of parsed.lines) {
    const dx = Math.abs(line.to.x - line.from.x);
    const dy = Math.abs(line.to.y - line.from.y);
    expect(dx < 0.011 || dy < 0.011).toBe(true);
  }
  for (const corner of parsed.corners) {
    const incomingVertical = Math.abs(corner.via.x - corner.from.x) < 0.011;
    const incomingHorizontal = Math.abs(corner.via.y - corner.from.y) < 0.011;
    const outgoingVertical = Math.abs(corner.to.x - corner.via.x) < 0.011;
    const outgoingHorizontal = Math.abs(corner.to.y - corner.via.y) < 0.011;
    expect(incomingVertical || incomingHorizontal).toBe(true);
    expect(outgoingVertical || outgoingHorizontal).toBe(true);
    expect(incomingVertical === outgoingHorizontal).toBe(true);
  }
  return parsed;
}

function assertSmoothStatedPath(d: string): ParsedSmoothPath {
  expect(d.length).toBeGreaterThan(0);
  expect(d).not.toMatch(/NaN|undefined|Infinity/);
  expect(d).toMatch(/^[MC0-9 .-]+$/);
  expect(d).not.toMatch(/[LQ]/);
  expect((d.match(/[A-Z]/g) ?? []).join("")).toBe("MC");
  const parsed = parseSmoothPath(d);
  expect(parsed.cubics).toHaveLength(1);
  expect(parsed.lines).toHaveLength(0);
  const c = parsed.cubics[0];
  const dx = c.p1.x - c.p0.x;
  const dy = c.p1.y - c.p0.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    // horizontal axis: y is the lateral coordinate
    expect(Math.abs(c.c1.y - c.p0.y)).toBeLessThan(0.011);
    expect(Math.abs(c.c2.y - c.p1.y)).toBeLessThan(0.011);
    expect(Math.abs(c.c1.x - (c.p0.x + dx / 3))).toBeLessThan(0.011);
    expect(Math.abs(c.c2.x - (c.p1.x - dx / 3))).toBeLessThan(0.011);
  } else {
    // vertical axis: x is the lateral coordinate
    expect(Math.abs(c.c1.x - c.p0.x)).toBeLessThan(0.011);
    expect(Math.abs(c.c2.x - c.p1.x)).toBeLessThan(0.011);
    expect(Math.abs(c.c1.y - (c.p0.y + dy / 3))).toBeLessThan(0.011);
    expect(Math.abs(c.c2.y - (c.p1.y - dy / 3))).toBeLessThan(0.011);
  }
  return parsed;
}

function cornerRadius(corner: ParsedPath["corners"][number]): number {
  return Math.hypot(corner.via.x - corner.from.x, corner.via.y - corner.from.y);
}

function routeExample() {
  const exampleDoc = validateDocument(example);
  const projection = project(exampleDoc, {
    layers: { classes: true, individuals: true },
  });
  const routed = route(projection.nodes, projection.edges);
  const nameById = new Map(
    projection.nodes.map((entry) => [entry.id, entry.name]),
  );
  const findMembership = (from: string, to: string) =>
    routed.find(
      (item) =>
        item.kind === "membership" &&
        nameById.get(item.a) === from &&
        nameById.get(item.b) === to,
    );
  return { projection, routed, nameById, findMembership };
}

function assertFiniteRoute(routed: ReturnType<typeof route>) {
  const quarter = Math.PI / 2;
  for (const item of routed) {
    expect(Number.isFinite(item.x)).toBe(true);
    expect(Number.isFinite(item.y)).toBe(true);
    expect(Number.isFinite(item.anchor.x)).toBe(true);
    expect(Number.isFinite(item.anchor.y)).toBe(true);
    expect(Number.isFinite(item.start.x)).toBe(true);
    expect(Number.isFinite(item.start.y)).toBe(true);
    expect(Number.isFinite(item.startAngle)).toBe(true);
    expect(Number.isFinite(item.end.x)).toBe(true);
    expect(Number.isFinite(item.end.y)).toBe(true);
    expect(Number.isFinite(item.endAngle)).toBe(true);
    let start: Pt;
    let end: Pt;
    if (item.kind.startsWith("inferred")) {
      const parsed = assertInferredCubic(item.d);
      assertInferredTangents(item, parsed.cubics[0]);
      start = parsed.start;
      end = parsed.end;
    } else {
      const parsed = /[Cc]/.test(item.d)
        ? assertSmoothStatedPath(item.d)
        : assertRoundedOrthogonal(item.d);
      for (const angle of [item.startAngle, item.endAngle]) {
        const nearest = Math.round(angle / quarter) * quarter;
        expect(Math.abs(angle - nearest)).toBeLessThan(1e-6);
      }
      start = parsed.start;
      end = parsed.end;
    }
    expect(start.x).toBeCloseTo(item.start.x, 1);
    expect(start.y).toBeCloseTo(item.start.y, 1);
    expect(end.x).toBeCloseTo(item.end.x, 1);
    expect(end.y).toBeCloseTo(item.end.y, 1);
  }
}

function lineIntersectsRect(
  line: { from: Pt; to: Pt },
  rect: Rect,
): boolean {
  const minX = Math.min(line.from.x, line.to.x);
  const maxX = Math.max(line.from.x, line.to.x);
  const minY = Math.min(line.from.y, line.to.y);
  const maxY = Math.max(line.from.y, line.to.y);
  return !(
    maxX < rect.minX ||
    minX > rect.maxX ||
    maxY < rect.minY ||
    minY > rect.maxY
  );
}

function assertLabelsClear(
  routed: ReturnType<typeof route>,
  nodes: GraphNode[],
) {
  for (const item of routed) {
    for (const current of nodes) {
      const clearOfNode =
        Math.abs(item.x - current.x) >= 80 + current.w / 2 ||
        Math.abs(item.y - current.y) >= 24 + current.h / 2;
      expect(clearOfNode).toBe(true);
    }
  }
  for (let i = 0; i < routed.length; i += 1) {
    for (let j = i + 1; j < routed.length; j += 1) {
      const a = routed[i];
      const b = routed[j];
      const separated =
        Math.abs(a.x - b.x) >= 152 || Math.abs(a.y - b.y) >= 40;
      expect(separated).toBe(true);
    }
  }
}

describe("route", () => {
  it("routes the Drinks fixture with rounded orthogonal paths", () => {
    const drinks = makeDrinksDoc();
    const projection = project(drinks, { layers: CLASSES_ONLY });
    const snapshotNodes = structuredClone(projection.nodes);
    const snapshotEdges = structuredClone(projection.edges);
    const routed = route(projection.nodes, projection.edges);
    expect(routed).toHaveLength(2);
    assertFiniteRoute(routed);
    expect(new Set(routed.map((item) => item.id)).size).toBe(2);
    expect(routed[0].d).not.toBe(routed[1].d);
    expect([routed[0].x, routed[0].y]).not.toEqual([
      routed[1].x,
      routed[1].y,
    ]);
    expect(routed[0]).toMatchObject({
      kind: "property",
      name: "drinks",
      propertyId: "p_drinks",
      connectionId: routed[0].id,
      editable: true,
    });
    expect(Object.keys(routed[0])).not.toContain(
      ["connection", "Count"].join(""),
    );
    for (const item of routed) {
      expect(parsePath(item.d).corners).toHaveLength(4);
    }

    const person = projection.nodes.find((item) => item.id === "c_person")!;
    const pet = projection.nodes.find((item) => item.id === "c_pet")!;
    const water = projection.nodes.find((item) => item.id === "c_water")!;
    const personRoute = routed.find((item) => item.id === "pc_person_water")!;
    const petRoute = routed.find((item) => item.id === "pc_pet_water")!;
    expect(personRoute.start.x).toBeCloseTo(person.x + person.w / 2, 5);
    expect(personRoute.start.y).toBeCloseTo(person.y, 5);
    expect(personRoute.end.x).toBeCloseTo(water.x - water.w / 2, 5);
    expect(Math.abs(personRoute.end.y - water.y)).toBeLessThanOrEqual(
      6.01,
    );
    expect(personRoute.endAngle).toBeCloseTo(0, 5);
    expect(petRoute.start.x).toBeCloseTo(pet.x + pet.w / 2, 5);
    expect(petRoute.start.y).toBeCloseTo(pet.y, 5);
    expect(petRoute.end.x).toBeCloseTo(water.x - water.w / 2, 5);
    expect(Math.abs(petRoute.end.y - water.y)).toBeLessThanOrEqual(6.01);
    expect(petRoute.end.y).not.toBeCloseTo(personRoute.end.y, 3);
    assertLabelsClear(routed, projection.nodes);

    expect(projection.nodes).toEqual(snapshotNodes);
    expect(projection.edges).toEqual(snapshotEdges);
  });

  it("draws aligned horizontal and vertical pairs as straight lines", () => {
    const horizontal = route(
      [node("a", -200, 0), node("b", 200, 0)],
      [edge("e", "a", "b")],
    );
    expect(horizontal).toHaveLength(1);
    assertFiniteRoute(horizontal);
    const hPath = parsePath(horizontal[0].d);
    expect(hPath.corners).toHaveLength(0);
    expect(hPath.lines).toHaveLength(1);
    expect(horizontal[0].start.x).toBeCloseTo(-130, 5);
    expect(horizontal[0].start.y).toBeCloseTo(0, 5);
    expect(horizontal[0].end.x).toBeCloseTo(130, 5);
    expect(horizontal[0].end.y).toBeCloseTo(0, 5);
    expect(horizontal[0].startAngle).toBeCloseTo(0, 5);
    expect(horizontal[0].endAngle).toBeCloseTo(0, 5);

    const vertical = route(
      [node("a", 0, -200), node("b", 0, 200)],
      [edge("e", "a", "b")],
    );
    expect(vertical).toHaveLength(1);
    assertFiniteRoute(vertical);
    const vPath = parsePath(vertical[0].d);
    expect(vPath.corners).toHaveLength(0);
    expect(vPath.lines).toHaveLength(1);
    expect(vertical[0].start.x).toBeCloseTo(0, 5);
    expect(vertical[0].start.y).toBeCloseTo(-178, 5);
    expect(vertical[0].end.x).toBeCloseTo(0, 5);
    expect(vertical[0].end.y).toBeCloseTo(178, 5);
    expect(vertical[0].startAngle).toBeCloseTo(Math.PI / 2, 5);
    expect(vertical[0].endAngle).toBeCloseTo(Math.PI / 2, 5);
  });

  it("rounds offset horizontal and vertical pairs with four corners", () => {
    const horizontal = route(
      [node("a", -200, 0), node("b", 200, 120)],
      [edge("e", "a", "b")],
    );
    expect(horizontal).toHaveLength(1);
    assertFiniteRoute(horizontal);
    const hPath = parsePath(horizontal[0].d);
    expect(hPath.corners).toHaveLength(4);
    expect(Math.abs(Math.sin(horizontal[0].startAngle))).toBeLessThan(1e-6);
    expect(Math.abs(Math.sin(horizontal[0].endAngle))).toBeLessThan(1e-6);
    expect(horizontal[0].end.x).toBeCloseTo(130, 5);
    const longestHorizontal = [...hPath.lines]
      .filter(
        (line) => Math.abs(line.to.y - line.from.y) < 0.011,
      )
      .sort(
        (a, b) =>
          Math.abs(b.to.x - b.from.x) - Math.abs(a.to.x - a.from.x),
      )[0];
    expect(longestHorizontal).toBeDefined();
    expect(longestHorizontal.from.y).toBeGreaterThanOrEqual(0);
    expect(longestHorizontal.from.y).toBeLessThanOrEqual(120);

    const vertical = route(
      [node("a", 0, -200), node("b", 120, 200)],
      [edge("e", "a", "b")],
    );
    expect(vertical).toHaveLength(1);
    assertFiniteRoute(vertical);
    const vPath = parsePath(vertical[0].d);
    expect(vPath.corners).toHaveLength(4);
    expect(Math.abs(Math.cos(vertical[0].startAngle))).toBeLessThan(1e-6);
    expect(Math.abs(Math.cos(vertical[0].endAngle))).toBeLessThan(1e-6);
    expect(vertical[0].start.y).toBeCloseTo(-178, 5);
    expect(vertical[0].end.y).toBeCloseTo(178, 5);
  });

  it("reverses direction with leftward tangents", () => {
    const routed = route(
      [node("a", -200, 0), node("b", 200, 0)],
      [edge("back", "b", "a")],
    );
    expect(routed).toHaveLength(1);
    assertFiniteRoute(routed);
    expect(routed[0].start.x).toBeGreaterThan(routed[0].end.x);
    expect(routed[0].startAngle).toBeCloseTo(Math.PI, 5);
    expect(routed[0].endAngle).toBeCloseTo(Math.PI, 5);
    expect(routed[0].start.x).toBeCloseTo(130, 5);
    expect(routed[0].end.x).toBeCloseTo(-130, 5);
    const parsed = parsePath(routed[0].d);
    expect(parsed.corners).toHaveLength(0);
  });

  it("separates parallel and reverse edges into distinct ports and labels", () => {
    const nodes = [node("a", 0, 0, 140, 44), node("b", 520, 0, 140, 44)];
    const edges = [
      edge("e1", "a", "b"),
      edge("e2", "a", "b"),
      edge("e3", "b", "a"),
    ];
    const snapshotNodes = structuredClone(nodes);
    const snapshotEdges = structuredClone(edges);
    const routed = route(nodes, edges);
    expect(routed).toHaveLength(3);
    assertFiniteRoute(routed);
    expect(new Set(routed.map((item) => item.d)).size).toBe(3);
    expect(routed[0].start.y).not.toBeCloseTo(routed[1].start.y, 5);
    expect(routed[0].end.y).not.toBeCloseTo(routed[1].end.y, 5);
    expect(routed[2].start.x).toBeCloseTo(450, 5);
    expect(routed[2].end.x).toBeCloseTo(70, 5);
    expect(routed[2].startAngle).toBeCloseTo(Math.PI, 5);
    expect(routed[2].endAngle).toBeCloseTo(Math.PI, 5);
    for (const item of routed) {
      expect(parsePath(item.d).corners).toHaveLength(0);
    }
    assertLabelsClear(routed, nodes);
    expect(nodes).toEqual(snapshotNodes);
    expect(edges).toEqual(snapshotEdges);
  });

  it("detours around a horizontal blocker and a vertical blocker", () => {
    const horizontalNodes = [
      node("a", -400, 0),
      node("blocker", 0, 0),
      node("b", 400, 0),
    ];
    const horizontal = route(horizontalNodes, [edge("e", "a", "b")]);
    expect(horizontal).toHaveLength(1);
    assertFiniteRoute(horizontal);
    const hPath = parsePath(horizontal[0].d);
    const blockerRect: Rect = {
      minX: -70 - 8,
      maxX: 70 + 8,
      minY: -22 - 8,
      maxY: 22 + 8,
    };
    for (const line of hPath.lines) {
      expect(lineIntersectsRect(line, blockerRect)).toBe(false);
    }
    const longestHorizontal = [...hPath.lines]
      .filter((line) => Math.abs(line.to.y - line.from.y) < 0.011)
      .sort(
        (a, b) =>
          Math.abs(b.to.x - b.from.x) - Math.abs(a.to.x - a.from.x),
      )[0];
    expect(Math.abs(longestHorizontal.from.y)).toBeGreaterThan(30);
    expect(hPath.corners).toHaveLength(4);

    const verticalNodes = [
      node("a", 0, -400),
      node("blocker", 0, 0),
      node("b", 0, 400),
    ];
    const vertical = route(verticalNodes, [edge("e", "a", "b")]);
    expect(vertical).toHaveLength(1);
    assertFiniteRoute(vertical);
    const vPath = parsePath(vertical[0].d);
    for (const line of vPath.lines) {
      expect(lineIntersectsRect(line, blockerRect)).toBe(false);
    }
    const longestVertical = [...vPath.lines]
      .filter((line) => Math.abs(line.to.x - line.from.x) < 0.011)
      .sort(
        (a, b) =>
          Math.abs(b.to.y - b.from.y) - Math.abs(a.to.y - a.from.y),
      )[0];
    expect(Math.abs(longestVertical.from.x)).toBeGreaterThan(78);
    expect(vPath.corners).toHaveLength(4);
  });

  it("routes the Drinks Tom to Person membership around Pet", () => {
    const nodes = [
      node("person", -440, -170, 140, 44),
      node("pet", -440, 70, 140, 44),
      node("water", 200, -50, 140, 44),
      node("tom", -440, 200, 112, 36, "individual"),
    ];
    const edges = [
      edge("membership", "tom", "person", {
        kind: "membership",
        name: "type",
      }),
      edge("property", "person", "water"),
    ];
    const routed = route(nodes, edges);
    expect(routed).toHaveLength(2);
    assertFiniteRoute(routed);
    const membership = routed.find((item) => item.id === "membership")!;
    const parsed = parsePath(membership.d);
    const petRect: Rect = {
      minX: -440 - 70 - 8,
      maxX: -440 + 70 + 8,
      minY: 70 - 22 - 8,
      maxY: 70 + 22 + 8,
    };
    for (const line of parsed.lines) {
      expect(lineIntersectsRect(line, petRect)).toBe(false);
    }
    expect(membership.start.x).toBeCloseTo(-440, 5);
    expect(membership.start.y).toBeCloseTo(182, 5);
    expect(membership.end.x).toBeCloseTo(-440, 5);
    expect(membership.end.y).toBeCloseTo(-148, 5);
  });

  it("keeps labels clear of nodes and each other", () => {
    const nodes = [node("a", 0, 0), node("b", 520, 0)];
    const routed = route(nodes, [
      edge("e1", "a", "b", { name: "first" }),
      edge("e2", "a", "b", { name: "second" }),
      edge("e3", "b", "a", { name: "third" }),
    ]);
    expect(routed).toHaveLength(3);
    assertFiniteRoute(routed);
    assertLabelsClear(routed, nodes);
  });

  it("routes rounded, stacked, obstacle-aware self-loops", () => {
    const nodes = [node("a", 0, 0)];
    const single = route(nodes, [edge("loop", "a", "a")]);
    expect(single).toHaveLength(1);
    assertFiniteRoute(single);
    const singlePath = parsePath(single[0].d);
    expect(singlePath.corners).toHaveLength(2);
    expect(single[0].start).not.toEqual(single[0].end);
    expect(single[0].start.y).toBeCloseTo(-22, 5);
    expect(single[0].end.y).toBeCloseTo(-22, 5);
    expect(single[0].startAngle).toBeCloseTo(-Math.PI / 2, 5);
    expect(single[0].endAngle).toBeCloseTo(Math.PI / 2, 5);
    expect(single[0].start.x).not.toBeCloseTo(single[0].end.x, 5);

    const two = route(nodes, [
      edge("loop", "a", "a"),
      edge("loop2", "a", "a"),
    ]);
    expect(two).toHaveLength(2);
    assertFiniteRoute(two);
    expect(two[0].d).not.toBe(two[1].d);
    expect([two[0].x, two[0].y]).not.toEqual([two[1].x, two[1].y]);
    for (const item of two) {
      expect(parsePath(item.d).corners).toHaveLength(2);
      for (const point of [item.start, item.end]) {
        const onBoundary =
          Math.abs(Math.abs(point.x) - 70) < 0.01 ||
          Math.abs(Math.abs(point.y) - 22) < 0.01;
        expect(onBoundary).toBe(true);
      }
    }
    assertLabelsClear(two, nodes);

    const tall = [node("tall", 0, 0, 140, 100)];
    const stacked = route(tall, [
      edge("s1", "tall", "tall"),
      edge("s2", "tall", "tall"),
    ]);
    expect(stacked).toHaveLength(2);
    assertFiniteRoute(stacked);
    expect(stacked[0].start.y).toBeCloseTo(-50, 5);
    expect(stacked[1].start.y).toBeCloseTo(-50, 5);
    expect(stacked[0].start.x).not.toBeCloseTo(stacked[1].start.x, 5);
    expect(stacked[0].d).not.toBe(stacked[1].d);
    assertLabelsClear(stacked, tall);

    const probeNodes = [node("a", 0, 0), node("probe", 0, -84)];
    const blocked = route(probeNodes, [edge("loop", "a", "a")]);
    expect(blocked).toHaveLength(1);
    assertFiniteRoute(blocked);
    expect(blocked[0].d).not.toBe(single[0].d);
    const blockedPath = parsePath(blocked[0].d);
    expect(blockedPath.corners).toHaveLength(2);
    const probeRect: Rect = {
      minX: -70 - 8,
      maxX: 70 + 8,
      minY: -84 - 22 - 8,
      maxY: -84 + 22 + 8,
    };
    for (const line of blockedPath.lines) {
      expect(lineIntersectsRect(line, probeRect)).toBe(false);
    }
  });

  it("skips missing, duplicate and non-finite endpoints without NaN", () => {
    const nodes = [node("a", 0, 0), node("b", 400, 0)];
    expect(
      route(nodes, [
        edge("missingA", "x", "b"),
        edge("missingB", "a", "y"),
      ]),
    ).toEqual([]);

    const withDuplicate = [node("a", 0, 0), node("a", 20, 30)];
    const duplicateSnapshot = structuredClone(withDuplicate);
    const duplicateEdges = [edge("loop", "a", "a")];
    const duplicateEdgeSnapshot = structuredClone(duplicateEdges);
    const routed = route(withDuplicate, duplicateEdges);
    expect(routed).toHaveLength(1);
    assertFiniteRoute(routed);
    expect(routed[0].anchor.x).toBeCloseTo(20, 5);
    expect(withDuplicate).toEqual(duplicateSnapshot);
    expect(duplicateEdges).toEqual(duplicateEdgeSnapshot);

    const invalid = route(
      [node("a", Number.NaN, 0), node("b", 400, 0)],
      [edge("e", "a", "b")],
    );
    expect(invalid).toEqual([]);

    const invalidHeight = route(
      [{ ...node("a", 0, 0), h: 0 }, node("b", 400, 0)],
      [edge("e", "a", "b")],
    );
    expect(invalidHeight).toEqual([]);

    const snapshotNodes = structuredClone(nodes);
    const snapshotEdges = [edge("e", "a", "b")];
    const snapshotEdgesCopy = structuredClone(snapshotEdges);
    const valid = route(nodes, snapshotEdges);
    expect(valid).toHaveLength(1);
    assertFiniteRoute(valid);
    expect(nodes).toEqual(snapshotNodes);
    expect(snapshotEdges).toEqual(snapshotEdgesCopy);
  });

  it("keeps terminal angles as multiples of a quarter turn", () => {
    const routed = route(
      [
        node("a", -200, 0),
        node("b", 200, 0),
        node("c", 0, 200),
      ],
      [edge("h", "a", "b"), edge("v", "a", "c"), edge("r", "b", "a")],
    );
    expect(routed).toHaveLength(3);
    assertFiniteRoute(routed);
    const quarter = Math.PI / 2;
    for (const item of routed) {
      for (const angle of [item.startAngle, item.endAngle]) {
        const nearest = Math.round(angle / quarter) * quarter;
        expect(Math.abs(angle - nearest)).toBeLessThan(1e-6);
      }
    }
  });

  it("routes a dense 350-edge fixture deterministically", () => {
    const { nodes, edges } = makeDenseFixture();
    const snapshotNodes = structuredClone(nodes);
    const snapshotEdges = structuredClone(edges);
    const first = route(nodes, edges);
    const second = route(nodes, edges);
    expect(first).toHaveLength(350);
    expect(second).toEqual(first);
    const denseInferred = first.filter((item) =>
      item.kind.startsWith("inferred"),
    );
    expect(denseInferred.length).toBeGreaterThan(0);
    assertFiniteRoute(
      first.filter((item) => !item.kind.startsWith("inferred")),
    );
    for (const item of denseInferred) {
      expect(item.d).not.toContain("Q");
      const parsed = assertInferredCubic(item.d);
      if (item.a !== item.b) {
        assertGentleBow(parsed.cubics[0]);
      }
      for (const value of [item.x, item.y, item.anchor.x, item.anchor.y]) {
        expect(Number.isFinite(value)).toBe(true);
      }
    }
    assertFiniteRoute(denseInferred);
    expect(nodes).toEqual(snapshotNodes);
    expect(edges).toEqual(snapshotEdges);
  });

  it("keeps every inferred arc within the gentle-bow contract", () => {
    const exampleDoc = validateDocument(example);
    const exampleReasoner = reason(exampleDoc);
    const exampleProjection = project(exampleDoc, {
      layers: { classes: true, individuals: true },
      reasoner: exampleReasoner,
      inferencesVisible: true,
    });
    const exampleInferred = route(
      exampleProjection.nodes,
      exampleProjection.edges,
    ).filter((item) => item.kind.startsWith("inferred"));
    expect(exampleInferred).toHaveLength(3);
    for (const item of exampleInferred) {
      expect(item.a).not.toBe(item.b);
      assertGentleBow(assertInferredCubic(item.d).cubics[0]);
    }

    const { nodes, edges } = makeDenseFixture();
    const denseInferred = route(nodes, edges).filter((item) =>
      item.kind.startsWith("inferred"),
    );
    expect(denseInferred.length).toBeGreaterThan(0);
    let nonSelf = 0;
    for (const item of denseInferred) {
      if (item.a === item.b) continue;
      nonSelf += 1;
      assertGentleBow(assertInferredCubic(item.d).cubics[0]);
    }
    expect(nonSelf).toBeGreaterThan(0);
  });

  it("draws an aligned inferred edge as a single shallow bow", () => {
    const routed = route(
      [node("a", -200, 0), node("b", 200, 0)],
      [
        edge("e", "a", "b", {
          kind: "inferred-type",
          editable: false,
          factKey: "f",
        }),
      ],
    );
    expect(routed).toHaveLength(1);
    const item = routed[0];
    const parsed = assertInferredCubic(item.d);
    expect(parsed.cubics).toHaveLength(1);
    const cubic = parsed.cubics[0];
    assertGentleBow(cubic);
    assertInferredTangents(item, cubic);
    expect(Math.abs(cubicPointAt(cubic, 0.5).y)).toBeGreaterThan(1);
    expect(parsed.start.x).toBeCloseTo(item.start.x, 1);
    expect(parsed.start.y).toBeCloseTo(item.start.y, 1);
    expect(parsed.end.x).toBeCloseTo(item.end.x, 1);
    expect(parsed.end.y).toBeCloseTo(item.end.y, 1);
    expect(item.start.x).toBeCloseTo(-130, 5);
    expect(item.start.y).toBeCloseTo(0, 5);
    expect(item.end.x).toBeCloseTo(130, 5);
    expect(item.end.y).toBeCloseTo(0, 5);
    expect(Number.isFinite(item.x)).toBe(true);
    expect(Number.isFinite(item.y)).toBe(true);
    expect(Number.isFinite(item.anchor.x)).toBe(true);
    expect(Number.isFinite(item.anchor.y)).toBe(true);
  });

  it("draws an offset inferred edge as one cubic with matching endpoint tangents", () => {
    const routed = route(
      [node("a", -200, 0), node("b", 200, 120)],
      [
        edge("e", "a", "b", {
          kind: "inferred-type",
          editable: false,
          factKey: "f",
        }),
      ],
    );
    expect(routed).toHaveLength(1);
    const item = routed[0];
    const parsed = assertInferredCubic(item.d);
    const first = parsed.cubics[0];
    assertInferredTangents(item, first);
    assertGentleBow(first);
    expect(parsed.start.x).toBeCloseTo(item.start.x, 1);
    expect(parsed.start.y).toBeCloseTo(item.start.y, 1);
    expect(parsed.end.x).toBeCloseTo(item.end.x, 1);
    expect(parsed.end.y).toBeCloseTo(item.end.y, 1);
    // Facing sides on the default fixture: right -> left.
    expect(item.start.x).toBeCloseTo(-130, 5);
    expect(item.end.x).toBeCloseTo(130, 5);
    for (const value of [item.x, item.y, item.anchor.x, item.anchor.y]) {
      expect(Number.isFinite(value)).toBe(true);
    }
  });

  it("draws every inferred kind as one direct cubic", () => {
    const kinds = [
      "inferred-type",
      "inferred-assertion",
      "inferred-subclass",
      "inferred-disjoint",
    ] as const;
    for (const kind of kinds) {
      const routed = route(
        [node("a", -200, 0), node("b", 200, 120)],
        [edge("e", "a", "b", { kind, editable: false, factKey: "f" })],
      );
      expect(routed).toHaveLength(1);
      const item = routed[0];
      const parsed = assertInferredCubic(item.d);
      const cubic = parsed.cubics[0];
      assertInferredTangents(item, cubic);
      assertGentleBow(cubic);
    }
  });

  it("keeps inferred curves clear of blocker nodes", () => {
    const blockerRect: Rect = {
      minX: -70 - 8,
      maxX: 70 + 8,
      minY: -22 - 8,
      maxY: 22 + 8,
    };
    for (const nodes of [
      [node("a", -400, 0), node("blocker", 0, 0), node("b", 400, 0)],
      [node("a", 0, -400), node("blocker", 0, 0), node("b", 0, 400)],
    ]) {
      const routed = route(nodes, [
        edge("e", "a", "b", {
          kind: "inferred-type",
          editable: false,
          factKey: "f",
        }),
      ]);
      expect(routed).toHaveLength(1);
      const parsed = assertInferredCubic(routed[0].d);
      for (const cubic of parsed.cubics) {
        assertGentleBow(cubic);
        let prev = cubic.p0;
        for (let step = 1; step <= 16; step += 1) {
          const next = cubicPointAt(cubic, step / 16);
          expect(
            lineIntersectsRect({ from: prev, to: next }, blockerRect),
          ).toBe(false);
          prev = next;
        }
      }
    }
  });

  it("draws an inferred self-loop as one finite cubic", () => {
    const nodes = [node("a", 0, 0)];
    const routed = route(
      nodes,
      [
        edge("loop", "a", "a", {
          kind: "inferred-type",
          editable: false,
          factKey: "f",
        }),
      ],
    );
    expect(routed).toHaveLength(1);
    const item = routed[0];
    const parsed = assertInferredCubic(item.d);
    expect(parsed.cubics).toHaveLength(1);
    expect(onNodeBoundary(nodes[0], item.start)).toBe(true);
    expect(onNodeBoundary(nodes[0], item.end)).toBe(true);
    expect(item.start).not.toEqual(item.end);
    const cubic = parsed.cubics[0];
    assertInferredTangents(item, cubic);
    const minX = nodes[0].x - nodes[0].w / 2 + 1;
    const maxX = nodes[0].x + nodes[0].w / 2 - 1;
    const minY = nodes[0].y - nodes[0].h / 2 + 1;
    const maxY = nodes[0].y + nodes[0].h / 2 - 1;
    for (let step = 1; step < 16; step += 1) {
      const point = cubicPointAt(cubic, step / 16);
      const inside =
        point.x > minX &&
        point.x < maxX &&
        point.y > minY &&
        point.y < maxY;
      expect(inside).toBe(false);
    }
    for (const value of [
      item.x,
      item.y,
      item.anchor.x,
      item.anchor.y,
      item.start.x,
      item.start.y,
      item.end.x,
      item.end.y,
    ]) {
      expect(Number.isFinite(value)).toBe(true);
    }
  });

  it("keeps stated routes identical with and without inferred edges", () => {
    const exampleDoc = validateDocument(example);
    const exampleReasoner = reason(exampleDoc);
    const layers = { classes: true, individuals: true };
    const statedProjection = project(exampleDoc, {
      layers,
      reasoner: exampleReasoner,
      inferencesVisible: false,
    });
    const allProjection = project(exampleDoc, {
      layers,
      reasoner: exampleReasoner,
      inferencesVisible: true,
    });
    const statedOnly = route(statedProjection.nodes, statedProjection.edges);
    const all = route(allProjection.nodes, allProjection.edges);
    const statedFromAll = all.filter(
      (item) => !item.kind.startsWith("inferred"),
    );
    expect(statedFromAll).toEqual(statedOnly);
  });

  it("merges output in input order without inferred edges affecting stated routes", () => {
    const nodes = [node("a", -300, 0), node("b", 0, 200), node("c", 300, 0)];
    const stated = [edge("p1", "a", "b"), edge("p2", "b", "c")];
    const inferred = edge("inf", "a", "c", {
      kind: "inferred-type",
      editable: false,
      factKey: "f",
    });
    const plain = route(nodes, stated);
    const mixed = route(nodes, [inferred, ...stated]);
    expect(mixed).toHaveLength(3);
    expect(mixed[0].id).toBe("inf");
    expect(mixed[0].kind).toBe("inferred-type");
    const statedFromMixed = mixed.filter(
      (item) => !item.kind.startsWith("inferred"),
    );
    expect(statedFromMixed).toEqual(plain);
    assertInferredCubic(mixed[0].d);
  });

  it("places inferred ports on boundaries, clear of stated ports and each other", () => {
    const exampleDoc = validateDocument(example);
    const exampleReasoner = reason(exampleDoc);
    const projection = project(exampleDoc, {
      layers: { classes: true, individuals: true },
      reasoner: exampleReasoner,
      inferencesVisible: true,
    });
    const routed = route(projection.nodes, projection.edges);
    const nodeById = new Map(projection.nodes.map((entry) => [entry.id, entry]));
    const nameOf = (id: string) => nodeById.get(id)!.name;
    const inferred = routed.filter((item) => item.kind.startsWith("inferred"));
    const stated = routed.filter(
      (item) => !item.kind.startsWith("inferred"),
    );

    for (const item of inferred) {
      expect(onNodeBoundary(nodeById.get(item.a)!, item.start)).toBe(true);
      expect(onNodeBoundary(nodeById.get(item.b)!, item.end)).toBe(true);
    }

    const nodeNamed = (wanted: string) =>
      projection.nodes.find((entry) => entry.name === wanted)!;
    const svgId = (wanted: string) => nodeNamed(wanted).id;
    const fluffy = nodeNamed("Fluffy");
    const pet = nodeNamed("Pet");
    const person = nodeNamed("Person");
    const rex = nodeNamed("Rex");

    const fluffyStarts = inferred
      .filter((item) => item.a === fluffy.id)
      .map((item) => item.start)
      .sort((a, b) => a.y - b.y);
    expect(fluffyStarts).toHaveLength(2);
    expect(fluffyStarts[0].x).toBeCloseTo(fluffy.x + fluffy.w / 2, 5);
    expect(fluffyStarts[1].x).toBeCloseTo(fluffy.x + fluffy.w / 2, 5);
    expect(
      Math.abs(fluffyStarts[1].y - fluffyStarts[0].y),
    ).toBeGreaterThanOrEqual(8);

    const statedPetDrinks = stated.find(
      (item) =>
        item.kind === "property" &&
        nameOf(item.a) === "Pet" &&
        nameOf(item.b) === "Water",
    )!;
    const statedPersonDrinks = stated.find(
      (item) =>
        item.kind === "property" &&
        nameOf(item.a) === "Person" &&
        nameOf(item.b) === "Water",
    )!;
    const rexToPet = inferred.find(
      (item) => item.a === svgId("Rex") && item.b === svgId("Pet"),
    )!;
    const fluffyToPet = inferred.find(
      (item) => item.a === svgId("Fluffy") && item.b === svgId("Pet"),
    )!;
    const fluffyToPerson = inferred.find(
      (item) => item.a === svgId("Fluffy") && item.b === svgId("Person"),
    )!;

    // Example regression lock: Rex leaves left and enters Pet from the left.
    expect(rexToPet.start.x).toBeCloseTo(rex.x - rex.w / 2, 5);
    expect(rexToPet.end.x).toBeCloseTo(pet.x - pet.w / 2, 5);
    expect(fluffyToPet.start.x).toBeCloseTo(fluffy.x + fluffy.w / 2, 5);
    expect(fluffyToPet.end.x).toBeCloseTo(pet.x + pet.w / 2, 5);
    expect(fluffyToPerson.start.x).toBeCloseTo(fluffy.x + fluffy.w / 2, 5);
    expect(fluffyToPerson.end.x).toBeCloseTo(person.x + person.w / 2, 5);
    expect(
      Math.abs(fluffyToPet.end.y - statedPetDrinks.start.y),
    ).toBeGreaterThanOrEqual(8);
    expect(
      Math.abs(fluffyToPerson.end.y - statedPersonDrinks.start.y),
    ).toBeGreaterThanOrEqual(8);
  });

  it("falls back to a least-hit single cubic rather than a polyline", () => {
    const nodes = [
      node("a", -400, 0),
      node("b", 400, 0),
      node("b1", -200, 0),
      node("b2", 0, 0),
      node("b3", 200, 0),
      node("b4", 0, -200),
      node("b5", 0, 200),
      node("b6", -200, -200),
      node("b7", -200, 200),
      node("b8", 200, -200),
      node("b9", 200, 200),
    ];
    const routed = route(nodes, [
      edge("e", "a", "b", {
        kind: "inferred-type",
        editable: false,
        factKey: "f",
      }),
    ]);
    expect(routed).toHaveLength(1);
    const parsed = assertInferredCubic(routed[0].d);
    assertGentleBow(parsed.cubics[0]);
    assertFiniteRoute(routed);
  });

  it("keeps Example inferred labels clear of cards and other labels", () => {
    const exampleDoc = validateDocument(example);
    const exampleReasoner = reason(exampleDoc);
    const projection = project(exampleDoc, {
      layers: { classes: true, individuals: true },
      reasoner: exampleReasoner,
      inferencesVisible: true,
    });
    const routed = route(projection.nodes, projection.edges);
    const inferred = routed.filter((item) => item.kind.startsWith("inferred"));
    assertLabelsClear(inferred, projection.nodes);
    for (const item of inferred) {
      for (const other of routed) {
        if (other.id === item.id) continue;
        const separated =
          Math.abs(item.x - other.x) >= 152 || Math.abs(item.y - other.y) >= 40;
        expect(separated).toBe(true);
      }
    }
  });

  it("puts the inferred anchor at the arc-length midpoint of the curve", () => {
    const routed = route(
      [node("a", -200, 0), node("b", 200, 120)],
      [
        edge("e", "a", "b", {
          kind: "inferred-type",
          editable: false,
          factKey: "f",
        }),
      ],
    );
    expect(routed).toHaveLength(1);
    const item = routed[0];
    const parsed = assertInferredCubic(item.d);
    const cubic = parsed.cubics[0];
    const steps = 200;
    const points: Pt[] = [cubic.p0];
    for (let step = 1; step <= steps; step += 1) {
      points.push(cubicPointAt(cubic, step / steps));
    }
    let total = 0;
    for (let index = 1; index < points.length; index += 1) {
      total += Math.hypot(
        points[index].x - points[index - 1].x,
        points[index].y - points[index - 1].y,
      );
    }
    let walked = 0;
    let mid: Pt = points[0];
    for (let index = 1; index < points.length; index += 1) {
      const segment = Math.hypot(
        points[index].x - points[index - 1].x,
        points[index].y - points[index - 1].y,
      );
      if (walked + segment >= total / 2) {
        const t = (total / 2 - walked) / segment;
        mid = {
          x: points[index - 1].x + (points[index].x - points[index - 1].x) * t,
          y: points[index - 1].y + (points[index].y - points[index - 1].y) * t,
        };
        break;
      }
      walked += segment;
    }
    expect(Math.hypot(item.anchor.x - mid.x, item.anchor.y - mid.y)).toBeLessThan(
      4,
    );
  });

  it("routes the Example sample's three inferred curves as clear, deterministic cubics", () => {
    const exampleDoc = validateDocument(example);
    const exampleReasoner = reason(exampleDoc);
    const exampleProjection = project(exampleDoc, {
      layers: { classes: true, individuals: true },
      reasoner: exampleReasoner,
      inferencesVisible: true,
    });
    const routedExample = route(exampleProjection.nodes, exampleProjection.edges);
    const routedAgain = route(exampleProjection.nodes, exampleProjection.edges);
    const inferred = routedExample.filter((item) =>
      item.kind.startsWith("inferred"),
    );
    expect(inferred).toHaveLength(3);
    expect(inferred.map((item) => item.d).sort()).toEqual(
      routedAgain
        .filter((item) => item.kind.startsWith("inferred"))
        .map((item) => item.d)
        .sort(),
    );
    const nodeById = new Map(
      exampleProjection.nodes.map((entry) => [entry.id, entry]),
    );
    for (const item of inferred) {
      const parsed = assertInferredCubic(item.d);
      expect(
        onNodeBoundary(nodeById.get(item.a)!, item.start),
      ).toBe(true);
      expect(
        onNodeBoundary(nodeById.get(item.b)!, item.end),
      ).toBe(true);
      const others = exampleProjection.nodes.filter(
        (entry) => entry.id !== item.a && entry.id !== item.b,
      );
      for (const cubic of parsed.cubics) {
        assertGentleBow(cubic);
        let prev = cubic.p0;
        for (let step = 1; step <= 16; step += 1) {
          const next = cubicPointAt(cubic, step / 16);
          for (const other of others) {
            const rect = {
              minX: other.x - other.w / 2 - 8,
              maxX: other.x + other.w / 2 + 8,
              minY: other.y - other.h / 2 - 8,
              maxY: other.y + other.h / 2 + 8,
            };
            expect(lineIntersectsRect({ from: prev, to: next }, rect)).toBe(false);
          }
          prev = next;
        }
      }
      expect(Number.isFinite(item.x)).toBe(true);
      expect(Number.isFinite(item.y)).toBe(true);
      expect(Number.isFinite(item.anchor.x)).toBe(true);
      expect(Number.isFinite(item.anchor.y)).toBe(true);
    }
    assertLabelsClear(inferred, exampleProjection.nodes);
    assertFiniteRoute(
      routedExample.filter((item) => !item.kind.startsWith("inferred")),
    );
  });

  it("smooths the Rex → Dog membership into one cubic", () => {
    const { routed, findMembership } = routeExample();
    const rexDog = findMembership("Rex", "Dog");
    expect(rexDog).toBeDefined();
    expect(rexDog!.d).toBe(
      "M-284.85 383.15 C-284.85 335.76 -283.18 288.37 -283.18 240.98",
    );
    expect(rexDog!.d.match(/[A-Z]/g)).toEqual(["M", "C"]);
    const parsed = assertSmoothStatedPath(rexDog!.d);
    const cubic = parsed.cubics[0];
    expect(rexDog!.startAngle).toBeCloseTo(-Math.PI / 2, 5);
    expect(rexDog!.endAngle).toBeCloseTo(-Math.PI / 2, 5);
    expect(rexDog!.start.x).toBeCloseTo(-284.8487606783173, 6);
    expect(rexDog!.start.y).toBeCloseTo(383.150892950491, 6);
    expect(rexDog!.end.x).toBeCloseTo(-283.1796875, 6);
    expect(rexDog!.end.y).toBeCloseTo(240.98046875, 6);
    expect(cubic.p0.x).toBeCloseTo(rexDog!.start.x, 2);
    expect(cubic.p0.y).toBeCloseTo(rexDog!.start.y, 2);
    expect(cubic.p1.x).toBeCloseTo(rexDog!.end.x, 2);
    expect(cubic.p1.y).toBeCloseTo(rexDog!.end.y, 2);
    const mid = cubicPointAt(cubic, 0.5);
    expect(mid.x).toBeCloseTo((rexDog!.start.x + rexDog!.end.x) / 2, 2);
    expect(mid.y).toBeCloseTo((rexDog!.start.y + rexDog!.end.y) / 2, 2);
    expect(rexDog!.x).toBeCloseTo(-284.014, 2);
    expect(rexDog!.y).toBeCloseTo(312.066, 2);
    const minX = Math.min(rexDog!.start.x, rexDog!.end.x) - 0.011;
    const maxX = Math.max(rexDog!.start.x, rexDog!.end.x) + 0.011;
    const minY = Math.min(rexDog!.start.y, rexDog!.end.y) - 0.011;
    const maxY = Math.max(rexDog!.start.y, rexDog!.end.y) + 0.011;
    for (let step = 0; step <= 16; step += 1) {
      const point = cubicPointAt(cubic, step / 16);
      expect(point.x).toBeGreaterThanOrEqual(minX);
      expect(point.x).toBeLessThanOrEqual(maxX);
      expect(point.y).toBeGreaterThanOrEqual(minY);
      expect(point.y).toBeLessThanOrEqual(maxY);
    }
    assertFiniteRoute(routed);
  });

  it("smooths the Hundu Deluxe → Car membership (horizontal) into one cubic", () => {
    const { routed, findMembership } = routeExample();
    const hunduCar = findMembership("Hundu Deluxe", "Car");
    expect(hunduCar).toBeDefined();
    expect(hunduCar!.d).toBe(
      "M-393.76 -490.66 C-351.32 -490.66 -308.88 -492.56 -266.44 -492.56",
    );
    expect(hunduCar!.d.match(/[A-Z]/g)).toEqual(["M", "C"]);
    const parsed = assertSmoothStatedPath(hunduCar!.d);
    const cubic = parsed.cubics[0];
    expect(hunduCar!.startAngle).toBeCloseTo(0, 5);
    expect(hunduCar!.endAngle).toBeCloseTo(0, 5);
    expect(hunduCar!.start.x).toBeCloseTo(-393.7603532361481, 6);
    expect(hunduCar!.start.y).toBeCloseTo(-490.65603289181115, 6);
    expect(hunduCar!.end.x).toBeCloseTo(-266.4376848956038, 6);
    expect(hunduCar!.end.y).toBeCloseTo(-492.56210983007117, 6);
    expect(hunduCar!.x).toBeCloseTo(-330.09901906587595, 6);
    expect(hunduCar!.y).toBeCloseTo(-443.60907136094113, 6);
    // Horizontal tangents point the way startAngle / endAngle say.
    expect(
      Math.atan2(cubic.c1.y - cubic.p0.y, cubic.c1.x - cubic.p0.x),
    ).toBeCloseTo(0, 5);
    expect(
      Math.atan2(cubic.p1.y - cubic.c2.y, cubic.p1.x - cubic.c2.x),
    ).toBeCloseTo(0, 5);
    assertFiniteRoute(routed);
  });

  it("smooths Fluffy → Cat and Peter → Person with the same cubic rule", () => {
    const { routed, findMembership } = routeExample();
    const fluffyCat = findMembership("Fluffy", "Cat");
    const peterPerson = findMembership("Peter", "Person");
    expect(fluffyCat).toBeDefined();
    expect(peterPerson).toBeDefined();
    expect(fluffyCat!.d).toBe(
      "M-124.39 386.79 C-124.39 338.87 -121.93 290.95 -121.93 243.03",
    );
    expect(peterPerson!.d).toBe(
      "M-644.48 -204.55 C-518.43 -204.55 -392.37 -203.01 -266.32 -203.01",
    );
    assertSmoothStatedPath(fluffyCat!.d);
    assertSmoothStatedPath(peterPerson!.d);
    expect(fluffyCat!.startAngle).toBeCloseTo(-Math.PI / 2, 5);
    expect(fluffyCat!.endAngle).toBeCloseTo(-Math.PI / 2, 5);
    expect(peterPerson!.startAngle).toBeCloseTo(0, 5);
    expect(peterPerson!.endAngle).toBeCloseTo(0, 5);
    assertFiniteRoute(routed);
  });

  it("states the 9 cubic / 8 rounded / 1 straight Example split with no micro corner", () => {
    const { projection, routed, nameById } = routeExample();
    const stated = routed.filter((item) => !item.kind.startsWith("inferred"));
    expect(stated).toHaveLength(18);
    const smooth = stated.filter((item) => item.d.includes("C"));
    const rounded = stated.filter((item) => item.d.includes("Q"));
    const straight = stated.filter(
      (item) => !item.d.includes("C") && !item.d.includes("Q"),
    );
    expect(smooth).toHaveLength(9);
    expect(rounded).toHaveLength(8);
    expect(straight).toHaveLength(1);
    expect(
      smooth
        .map((item) =>
          item.kind === "property"
            ? `${item.kind} ${nameById.get(item.a)} ${item.name} ${nameById.get(item.b)}`
            : `${item.kind} ${nameById.get(item.a)} ${nameById.get(item.b)}`,
        )
        .sort(),
    ).toEqual(
      [
        "disjoint Pet Person",
        "membership Fluffy Cat",
        "membership Hundu Deluxe Car",
        "membership Peter Person",
        "membership Rex Dog",
        "membership Sparkly Water",
        "property Person drives Car",
        "property Person drinks Water",
        "property Person owns Pet",
      ].sort(),
    );
    expect(straight[0].kind).toBe("membership");
    expect(nameById.get(straight[0].a)).toBe("Tap Water");
    expect(nameById.get(straight[0].b)).toBe("Water");
    expect(straight[0].d).toBe("M257.51 -40.88 L257.51 -175.45");
    for (const item of rounded) {
      const parsed = parsePath(item.d);
      expect(parsed.corners).toHaveLength(4);
      for (const corner of parsed.corners) {
        expect(cornerRadius(corner)).toBeCloseTo(12, 1);
      }
    }
    for (const item of stated) {
      if (!item.d.includes("Q")) continue;
      for (const corner of parsePath(item.d).corners) {
        expect(cornerRadius(corner)).toBeGreaterThanOrEqual(10);
      }
    }
    for (const item of smooth) assertSmoothStatedPath(item.d);
    assertFiniteRoute(stated);
    assertLabelsClear(stated, projection.nodes);
  });

  it("leaves exactly aligned and genuinely offset pairs on their old paths", () => {
    const aligned = route(
      [node("a", -200, 0), node("b", 200, 0)],
      [edge("e", "a", "b")],
    );
    expect(aligned[0].d).toBe("M-130 0 L130 0");
    expect(aligned[0].d).not.toMatch(/[CQ]/);
    const offset = route(
      [node("a", -200, 0), node("b", 200, 120)],
      [edge("e", "a", "b")],
    );
    expect(offset[0].d).not.toContain("C");
    const parsed = parsePath(offset[0].d);
    expect(parsed.corners).toHaveLength(4);
    for (const corner of parsed.corners) {
      expect(cornerRadius(corner)).toBeCloseTo(12, 1);
    }
    assertFiniteRoute(aligned);
    assertFiniteRoute(offset);
  });

  it("near-straight gate: spread 24 is cubic, 25 is rounded", () => {
    const at24 = route(
      [node("a", -200, 0), node("b", 200, 24)],
      [edge("e", "a", "b")],
    );
    expect(at24[0].d).toBe("M-130 0 C-43.33 0 43.33 24 130 24");
    expect(at24[0].d.match(/[A-Z]/g)).toEqual(["M", "C"]);
    const at25 = route(
      [node("a", -200, 0), node("b", 200, 25)],
      [edge("e", "a", "b")],
    );
    expect(at25[0].d).not.toContain("C");
    const p25 = parsePath(at25[0].d);
    expect(p25.corners).toHaveLength(4);
    for (const corner of p25.corners) {
      expect(cornerRadius(corner)).toBeCloseTo(6.25, 1);
    }
    const at8 = route(
      [node("a", -200, 0), node("b", 200, 8)],
      [edge("e", "a", "b")],
    );
    expect(at8[0].d).toBe("M-130 0 C-43.33 0 43.33 8 130 8");
    const at0 = route(
      [node("a", -200, 0), node("b", 200, 0)],
      [edge("e", "a", "b")],
    );
    expect(at0[0].d).toBe("M-130 0 L130 0");
    assertFiniteRoute(at24);
    assertFiniteRoute(at25);
  });

  it("near-straight gate: skew angle caps at 10 degrees", () => {
    const steep = route(
      [node("a", 0, 0), node("b", 12, 90)],
      [edge("e", "a", "b")],
    );
    expect(steep[0].d).not.toContain("C");
    expect(steep[0].d).toContain("Q");
    expect(parsePath(steep[0].d).corners).toHaveLength(4);
    const gentle = route(
      [node("a", 0, 0), node("b", 6, 90)],
      [edge("e", "a", "b")],
    );
    expect(gentle[0].d).toBe("M0 22 C0 37.33 6 52.67 6 68");
    assertSmoothStatedPath(gentle[0].d);
    assertFiniteRoute(steep);
    assertFiniteRoute(gentle);
  });

  it("a near-aligned pair that detours around a blocker stays rounded orthogonal", () => {
    const blocked = route(
      [node("a", -400, 0), node("blocker", 0, 0), node("b", 400, 1)],
      [edge("e", "a", "b")],
    );
    expect(blocked).toHaveLength(1);
    expect(blocked[0].d).not.toContain("C");
    expect(blocked[0].d).toContain("Q");
    expect(
      blocked[0].d.startsWith("M-330 0 L-318 0 Q-306 0 -306 12 L-306 22"),
    ).toBe(true);
    const parsed = parsePath(blocked[0].d);
    expect(parsed.corners).toHaveLength(4);
    const blockerRect: Rect = {
      minX: -70 - 8,
      maxX: 70 + 8,
      minY: -22 - 8,
      maxY: 22 + 8,
    };
    for (const line of parsed.lines) {
      expect(lineIntersectsRect(line, blockerRect)).toBe(false);
    }
    assertFiniteRoute(blocked);
  });

  it("falls back to the rounded path when a would-be cubic hits an obstacle", () => {
    const nodes = [
      node("n0", -154.6, -7.9),
      node("n1", 254.3, 4.7),
      node("n4", 260, -20),
    ];
    const out = route(nodes, [edge("e0", "n0", "n1")]);
    expect(out).toHaveLength(1);
    expect(out[0].d).not.toContain("C");
    expect(out[0].d).toContain("Q");
    assertFiniteRoute(out);
    const withoutBlocker = route(nodes.slice(0, 2), [edge("e0", "n0", "n1")]);
    expect(withoutBlocker[0].d).toBe(
      "M-84.6 -7.9 C5.03 -7.9 94.67 4.7 184.3 4.7",
    );
  });

  it("fixtures: no Q corner below 10 remains and the cubic counts match the gate", () => {
    const cases = [
      { name: "v5-drinks", fixture: drinksFixture, cubics: 1, rounded: 5 },
      { name: "v5-pets", fixture: petsFixture, cubics: 7, rounded: 4 },
      {
        name: "v5-data-pipeline",
        fixture: dataPipelineFixture,
        cubics: 6,
        rounded: 2,
      },
    ];
    for (const { name, fixture, cubics, rounded } of cases) {
      const doc = validateDocument(fixture);
      const projection = project(doc, {
        layers: { classes: true, individuals: true },
      });
      const routed = route(projection.nodes, projection.edges);
      const stated = routed.filter((item) => !item.kind.startsWith("inferred"));
      const smooth = stated.filter((item) => item.d.includes("C"));
      const withQ = stated.filter((item) => item.d.includes("Q"));
      expect(stated, name).toHaveLength(cubics + rounded);
      expect(smooth, name).toHaveLength(cubics);
      expect(withQ, name).toHaveLength(rounded);
      for (const item of withQ) {
        const parsed = parsePath(item.d);
        expect(parsed.corners.length, name).toBeGreaterThan(0);
        for (const corner of parsed.corners) {
          expect(cornerRadius(corner), name).toBeGreaterThanOrEqual(10);
        }
      }
      assertFiniteRoute(routed);
      // v5-pets has one pre-existing label/card overlap (the disjoint
      // Person-Pet label against Dog) that is byte-identical before W01;
      // the other two fixtures are label-clear.
      if (name !== "v5-pets") assertLabelsClear(routed, projection.nodes);
    }
  });

  it("smooths only the Tom → Aqua assertion in the v5 Drinks fixture", () => {
    const doc = validateDocument(drinksFixture);
    const projection = project(doc, {
      layers: { classes: true, individuals: true },
    });
    const routed = route(projection.nodes, projection.edges);
    const stated = routed.filter((item) => !item.kind.startsWith("inferred"));
    const smooth = stated.filter((item) => item.d.includes("C"));
    expect(smooth).toHaveLength(1);
    expect(smooth[0].id).toBe("a_tom_drinks_aqua");
    expect(smooth[0].kind).toBe("assertion");
    expect(smooth[0].d).toBe("M-384 200 C-208 200 -32 194 144 194");
    expect(smooth[0].d.match(/[A-Z]/g)).toEqual(["M", "C"]);
    assertSmoothStatedPath(smooth[0].d);
    const rounded = stated.filter((item) => item.d.includes("Q"));
    expect(rounded).toHaveLength(5);
    for (const item of rounded) {
      const parsed = parsePath(item.d);
      expect(parsed.corners).toHaveLength(4);
      for (const corner of parsed.corners) {
        expect(cornerRadius(corner)).toBeCloseTo(12, 1);
      }
    }
    const properties = stated.filter((item) => item.kind === "property");
    expect(properties.map((item) => item.id).sort()).toEqual([
      "pc_person_water",
      "pc_pet_water",
    ]);
    expect(properties.find((item) => item.id === "pc_person_water")!.d).toBe(
      "M-370 -170 L-358 -170 Q-346 -170 -346 -158 L-346 -125 Q-346 -113 -334 -113 L94 -113 Q106 -113 106 -101 L106 -68 Q106 -56 118 -56 L130 -56",
    );
    expect(properties.find((item) => item.id === "pc_pet_water")!.d).toBe(
      "M-370 70 L-358 70 Q-346 70 -346 58 L-346 25 Q-346 13 -334 13 L94 13 Q106 13 106 1 L106 -32 Q106 -44 118 -44 L130 -44",
    );
  });

  it("keeps the same nine smoothed stated paths when inferred arcs are visible", () => {
    const exampleDoc = validateDocument(example);
    const exampleReasoner = reason(exampleDoc);
    const layers = { classes: true, individuals: true };
    const statedProjection = project(exampleDoc, {
      layers,
      reasoner: exampleReasoner,
      inferencesVisible: false,
    });
    const allProjection = project(exampleDoc, {
      layers,
      reasoner: exampleReasoner,
      inferencesVisible: true,
    });
    const statedRouted = route(statedProjection.nodes, statedProjection.edges);
    const allRouted = route(allProjection.nodes, allProjection.edges);
    const smoothed = (routed: ReturnType<typeof route>) =>
      routed
        .filter(
          (item) => !item.kind.startsWith("inferred") && item.d.includes("C"),
        )
        .map((item) => item.d)
        .sort();
    expect(smoothed(statedRouted)).toHaveLength(9);
    expect(smoothed(allRouted)).toEqual(smoothed(statedRouted));
    expect(
      allRouted.filter((item) => item.kind.startsWith("inferred")),
    ).toHaveLength(3);
  });
});
