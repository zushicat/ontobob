import type { Point } from "../domain/types";
import type { GraphNode } from "./project";

export type Camera = { x: number; y: number; z: number };
export type Viewport = { width: number; height: number };

export const INITIAL_CAMERA: Camera = { x: 0, y: 0, z: 1 };

export function fit(
  nodes: GraphNode[],
  viewport: Viewport,
  topInset = 0,
): Camera {
  if (nodes.length === 0) return { x: 0, y: 0, z: 1 };

  const left = Math.min(...nodes.map((node) => node.x - node.w / 2));
  const right = Math.max(...nodes.map((node) => node.x + node.w / 2));
  const top = Math.min(...nodes.map((node) => node.y - node.h / 2));
  const bottom = Math.max(...nodes.map((node) => node.y + node.h / 2));
  const inset = Math.min(
    Math.max(topInset, 0),
    Math.max(0, viewport.height - 1),
  );
  const usableHeight = Math.max(1, viewport.height - inset);

  const z = Math.max(
    0.25,
    Math.min(
      1.2,
      (viewport.width - 80) / (right - left + 125),
      (usableHeight - 120) / (bottom - top + 220),
    ),
  );

  return {
    x: (-(right + left) * z) / 2,
    y: inset / 2 - ((top + bottom) * z) / 2,
    z,
  };
}

export function toScreen(
  point: Point,
  camera: Camera,
  viewport: Viewport,
): Point {
  return {
    x: viewport.width / 2 + camera.x + point.x * camera.z,
    y: viewport.height / 2 + camera.y + point.y * camera.z,
  };
}

export function toWorld(
  point: Point,
  camera: Camera,
  viewport: Viewport,
): Point {
  return {
    x: (point.x - viewport.width / 2 - camera.x) / camera.z,
    y: (point.y - viewport.height / 2 - camera.y) / camera.z,
  };
}

export function zoomAt(
  camera: Camera,
  factor: number,
  point: Point,
  viewport: Viewport,
): Camera {
  if (!Number.isFinite(factor)) return camera;
  const z = Math.min(3, Math.max(0.25, camera.z * factor));
  if (z === camera.z) return camera;

  const world = toWorld(point, camera, viewport);
  return {
    x: point.x - viewport.width / 2 - world.x * z,
    y: point.y - viewport.height / 2 - world.y * z,
    z,
  };
}

export function centerOn(
  camera: Camera,
  point: Point,
  viewport: Viewport,
): Camera {
  void viewport;
  return {
    x: -point.x * camera.z,
    y: -point.y * camera.z,
    z: camera.z,
  };
}
