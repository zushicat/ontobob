import { DomainError } from "./errors";
import type { Point, Position } from "./types";

export function freeSpot(
  occupied: Position[],
  preferred: Point,
  opts?: { dx?: number; dy?: number },
): Point {
  const dx = opts?.dx ?? 300;
  const dy = opts?.dy ?? 145;
  const occupiedAt = (x: number, y: number) =>
    occupied.some((p) => Math.abs(p.x - x) < 280 && Math.abs(p.y - y) < 115);

  if (!occupiedAt(preferred.x, preferred.y)) {
    return { x: preferred.x, y: preferred.y };
  }

  for (let j = 1; j <= 200; j += 1) {
    const x = preferred.x + Math.floor(j / 8) * dx;
    const y =
      preferred.y +
      Math.ceil((j % 8) / 2) * (j % 2 ? 1 : -1) * dy;
    if (!occupiedAt(x, y)) return { x, y };
  }

  throw new DomainError("invalid-input", "No free space");
}

export function gridPosition(index: number): Point {
  return { x: (index % 3) * 300, y: Math.floor(index / 3) * 180 };
}
