import { describe, expect, it } from "vitest";
import {
  TOP_CHROME_FALLBACK,
  clamp,
  countLabel,
  topChromeHeight,
} from "../../src/app/form-helpers";

describe("form helpers", () => {
  it("falls back to the desktop top-chrome band without a DOM", () => {
    expect(TOP_CHROME_FALLBACK).toBe(64);
    expect(topChromeHeight()).toBe(64);
  });

  it("clamps values safely even when the maximum is below the minimum", () => {
    expect(clamp(5, 1, 10)).toBe(5);
    expect(clamp(-5, 1, 10)).toBe(1);
    expect(clamp(50, 1, 10)).toBe(10);
    expect(clamp(5, 10, 2)).toBe(10);
  });

  it("formats singular and plural counts", () => {
    expect(countLabel(0, "class", "classes")).toBe("0 classes");
    expect(countLabel(1, "class", "classes")).toBe("1 class");
    expect(countLabel(2, "connection", "connections")).toBe(
      "2 connections",
    );
  });
});
