import { describe, expect, it } from "vitest";
import {
  INITIAL_CAMERA,
  centerOn,
  fit,
  toScreen,
  toWorld,
  zoomAt,
  type Camera,
  type Viewport,
} from "../../src/canvas/camera";
import type { GraphNode } from "../../src/canvas/project";

const node = (
  id: string,
  x: number,
  y: number,
  w = 154,
  h = 44,
  kind: GraphNode["kind"] = "class",
): GraphNode => ({ id, kind, name: id, x, y, w, h });

const viewport: Viewport = { width: 800, height: 600 };

describe("transforms", () => {
  it("round-trips screen and world coordinates", () => {
    const camera: Camera = { x: 42, y: -17, z: 1.7 };
    const points = [
      { x: 0, y: 0 },
      { x: 123.5, y: -88.25 },
      { x: -400, y: 300 },
    ];
    for (const point of points) {
      const screen = toScreen(point, camera, viewport);
      const world = toWorld(screen, camera, viewport);
      expect(world.x).toBeCloseTo(point.x);
      expect(world.y).toBeCloseTo(point.y);
    }
    const screen = { x: 310, y: 220 };
    const world = toWorld(screen, camera, viewport);
    const back = toScreen(world, camera, viewport);
    expect(back.x).toBeCloseTo(screen.x);
    expect(back.y).toBeCloseTo(screen.y);
  });

  it("uses the canvas center as world origin", () => {
    expect(toScreen({ x: 0, y: 0 }, INITIAL_CAMERA, viewport)).toEqual({
      x: 400,
      y: 300,
    });
    expect(toScreen({ x: 10, y: 20 }, INITIAL_CAMERA, viewport)).toEqual({
      x: 410,
      y: 320,
    });
  });
});

describe("zoomAt", () => {
  it("keeps the world point under the pointer fixed", () => {
    const camera: Camera = { x: 30, y: -40, z: 1.2 };
    const point = { x: 280, y: 410 };
    const before = toWorld(point, camera, viewport);
    const zoomed = zoomAt(camera, 1.5, point, viewport);
    expect(zoomed.z).toBeCloseTo(1.8);
    const after = toScreen(before, zoomed, viewport);
    expect(after.x).toBeCloseTo(point.x);
    expect(after.y).toBeCloseTo(point.y);

    const narrowed = zoomAt(camera, 0.5, point, viewport);
    expect(narrowed.z).toBeCloseTo(0.6);
    const afterNarrow = toScreen(before, narrowed, viewport);
    expect(afterNarrow.x).toBeCloseTo(point.x);
    expect(afterNarrow.y).toBeCloseTo(point.y);
  });

  it("clamps zoom and returns the same camera when nothing changes", () => {
    const point = { x: 300, y: 200 };
    expect(zoomAt({ x: 0, y: 0, z: 2.5 }, 2, point, viewport).z).toBe(3);
    expect(zoomAt({ x: 0, y: 0, z: 0.3 }, 0.5, point, viewport).z).toBe(
      0.25,
    );
    const atMax: Camera = { x: 12, y: 34, z: 3 };
    expect(zoomAt(atMax, 2, point, viewport)).toBe(atMax);
    const atMin: Camera = { x: 12, y: 34, z: 0.25 };
    expect(zoomAt(atMin, 0.5, point, viewport)).toBe(atMin);
    const steady: Camera = { x: 5, y: 6, z: 1.5 };
    expect(zoomAt(steady, 1, point, viewport)).toBe(steady);
  });
});

describe("centerOn", () => {
  it("maps the point to the viewport center and preserves zoom", () => {
    const camera: Camera = { x: 10, y: 20, z: 1.4 };
    const point = { x: 230, y: -140 };
    const centered = centerOn(camera, point, viewport);
    expect(centered.z).toBe(camera.z);
    const screen = toScreen(point, centered, viewport);
    expect(screen.x).toBeCloseTo(viewport.width / 2);
    expect(screen.y).toBeCloseTo(viewport.height / 2);
  });
});

describe("fit", () => {
  it("returns the initial camera for no nodes", () => {
    expect(fit([], viewport)).toEqual({ x: 0, y: 0, z: 1 });
  });

  it("centers a single node and clamps zoom", () => {
    const target = node("a", 120, -80, 154);
    const camera = fit([target], viewport);
    expect(camera.z).toBeGreaterThanOrEqual(0.25);
    expect(camera.z).toBeLessThanOrEqual(1.2);
    const screen = toScreen({ x: target.x, y: target.y }, camera, viewport);
    expect(screen.x).toBeCloseTo(viewport.width / 2);
    expect(screen.y).toBeCloseTo(viewport.height / 2);
  });

  it("frames multiple nodes with bounded zoom", () => {
    const nodes = [
      node("a", -500, -300),
      node("b", 600, 100),
      node("c", 0, 450),
    ];
    const camera = fit(nodes, viewport);
    expect(camera.z).toBeGreaterThanOrEqual(0.25);
    expect(camera.z).toBeLessThanOrEqual(1.2);
    for (const item of nodes) {
      const screen = toScreen({ x: item.x, y: item.y }, camera, viewport);
      expect(screen.x).toBeGreaterThanOrEqual(0);
      expect(screen.x).toBeLessThanOrEqual(viewport.width);
      expect(screen.y).toBeGreaterThanOrEqual(0);
      expect(screen.y).toBeLessThanOrEqual(viewport.height);
    }
    expect(Number.isFinite(camera.x)).toBe(true);
    expect(Number.isFinite(camera.y)).toBe(true);
  });

  it("clamps tiny viewports to the minimum zoom", () => {
    const camera = fit(
      [node("a", 0, 0), node("b", 2000, 1200)],
      { width: 100, height: 80 },
    );
    expect(camera.z).toBe(0.25);
  });

  it("uses node heights when framing mixed classes and individuals", () => {
    const nodes = [
      node("c", 0, 0, 140, 44, "class"),
      node("i", 200, 90, 112, 36, "individual"),
    ];
    const camera = fit(nodes, viewport);
    expect(camera.z).toBeGreaterThanOrEqual(0.25);
    expect(camera.z).toBeLessThanOrEqual(1.2);
    for (const item of nodes) {
      const screen = toScreen({ x: item.x, y: item.y }, camera, viewport);
      expect(screen.x).toBeGreaterThanOrEqual(0);
      expect(screen.x).toBeLessThanOrEqual(viewport.width);
      expect(screen.y).toBeGreaterThanOrEqual(0);
      expect(screen.y).toBeLessThanOrEqual(viewport.height);
    }
  });

  it("derives the vertical fit from node.h rather than fixed 32px bounds", () => {
    const narrow = { width: 1000, height: 200 };
    const individual = fit([node("i", 0, 0, 112, 36, "individual")], narrow);
    expect(individual.z).toBeCloseTo((200 - 120) / (36 + 220));
    const klass = fit([node("c", 0, 0, 112, 44, "class")], narrow);
    expect(klass.z).toBeCloseTo((200 - 120) / (44 + 220));
  });

  it("frames inside the area below a top inset", () => {
    const nodes = [node("a", -300, -200), node("b", 320, 260)];
    const full: Viewport = { width: 1000, height: 700 };
    const inset = 96;
    const framed = fit(nodes, full, inset);
    const below = fit(nodes, {
      width: full.width,
      height: full.height - inset,
    });
    expect(framed.z).toBeCloseTo(below.z);
    expect(framed.x).toBeCloseTo(below.x);
    expect(framed.y).toBeCloseTo(below.y + inset / 2);
    for (const item of nodes) {
      const screen = toScreen(item, framed, full);
      expect(screen.y - (item.h * framed.z) / 2).toBeGreaterThanOrEqual(
        inset - 1e-6,
      );
      expect(screen.y + (item.h * framed.z) / 2).toBeLessThanOrEqual(
        full.height + 1e-6,
      );
    }
    expect(fit([], full, inset)).toEqual(INITIAL_CAMERA);
  });
});
