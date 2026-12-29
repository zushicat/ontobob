import { describe, expect, it } from "vitest";
import { DomainError } from "../../src/domain/errors";
import { freeSpot, gridPosition } from "../../src/domain/placement";
import type { Position } from "../../src/domain/types";

const pos = (x: number, y: number, nodeId = "n"): Position => ({
  nodeId,
  x,
  y,
});

describe("freeSpot", () => {
  it("returns the preferred point when it is free", () => {
    expect(freeSpot([], { x: 10, y: 20 })).toEqual({ x: 10, y: 20 });
    expect(freeSpot([pos(500, 500)], { x: 10, y: 20 })).toEqual({
      x: 10,
      y: 20,
    });
  });

  it("moves deterministically when the preferred slot is occupied", () => {
    const occupied = [pos(0, 0)];
    expect(freeSpot(occupied, { x: 0, y: 0 })).toEqual({ x: 0, y: 145 });
    expect(freeSpot([...occupied, pos(0, 145)], { x: 0, y: 0 })).toEqual({
      x: 0,
      y: -145,
    });
    expect(
      freeSpot(
        [...occupied, pos(0, 145), pos(0, -145)],
        { x: 0, y: 0 },
      ),
    ).toEqual({ x: 0, y: 290 });
  });

  it("avoids every occupied slot and is deterministic across calls", () => {
    const occupied = [
      pos(0, 0),
      pos(0, 145),
      pos(0, -145),
      pos(0, 290),
      pos(0, -290),
    ];
    const first = freeSpot(occupied, { x: 0, y: 0 });
    const second = freeSpot(occupied, { x: 0, y: 0 });
    expect(first).toEqual({ x: 0, y: 435 });
    expect(second).toEqual(first);
    for (const slot of occupied) {
      expect(
        Math.abs(slot.x - first.x) < 280 &&
          Math.abs(slot.y - first.y) < 115,
      ).toBe(false);
    }
  });

  it("honours custom dx and dy spacing", () => {
    expect(
      freeSpot([pos(0, 0)], { x: 0, y: 0 }, { dx: 400, dy: 200 }),
    ).toEqual({ x: 0, y: 200 });
    const allNear = [
      pos(0, 0),
      pos(0, 50),
      pos(0, -50),
      pos(0, 100),
      pos(0, -100),
      pos(0, 150),
      pos(0, -150),
      pos(0, 200),
      pos(0, -200),
    ];
    expect(
      freeSpot(allNear, { x: 0, y: 0 }, { dx: 400, dy: 50 }),
    ).toEqual({ x: 400, y: 0 });
  });

  it("does not mutate the occupied array or its entries", () => {
    const occupied: Position[] = [pos(0, 0), pos(0, 145)];
    for (const entry of occupied) Object.freeze(entry);
    Object.freeze(occupied);
    const snapshot = structuredClone(occupied);
    const result = freeSpot(occupied, { x: 0, y: 0 });
    expect(result).toEqual({ x: 0, y: -145 });
    expect(occupied).toEqual(snapshot);
  });

  it("throws No free space after the attempt guard", () => {
    const occupied: Position[] = [pos(0, 0)];
    for (let j = 1; j <= 200; j += 1) {
      occupied.push(
        pos(
          Math.floor(j / 8) * 300,
          Math.ceil((j % 8) / 2) * (j % 2 ? 1 : -1) * 145,
          `candidate_${j}`,
        ),
      );
    }
    try {
      freeSpot(occupied, { x: 0, y: 0 });
      throw new Error("expected freeSpot to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).message).toBe("No free space");
    }
  });
});

describe("gridPosition", () => {
  it("places nodes on a deterministic 3-column grid", () => {
    expect(gridPosition(0)).toEqual({ x: 0, y: 0 });
    expect(gridPosition(1)).toEqual({ x: 300, y: 0 });
    expect(gridPosition(2)).toEqual({ x: 600, y: 0 });
    expect(gridPosition(3)).toEqual({ x: 0, y: 180 });
    expect(gridPosition(4)).toEqual({ x: 300, y: 180 });
    expect(gridPosition(7)).toEqual({ x: 300, y: 360 });
    expect(gridPosition(4)).toEqual(gridPosition(4));
  });
});
