import { describe, expect, it } from "vitest";
import { slugify } from "../../src/storage/download";

describe("slugify", () => {
  it("lowercases and hyphenates a graph name", () => {
    expect(slugify("Drinks")).toBe("drinks");
    expect(slugify("  My Graph!  ")).toBe("my-graph");
  });

  it("falls back to graph when nothing remains", () => {
    expect(slugify("")).toBe("graph");
    expect(slugify("   ")).toBe("graph");
    expect(slugify("!!!")).toBe("graph");
  });

  it("keeps unicode letters and digits", () => {
    expect(slugify("Über Graph")).toBe("über-graph");
    expect(slugify("数据 管线")).toBe("数据-管线");
    expect(slugify("Pets 2")).toBe("pets-2");
  });

  it("collapses hyphen runs and trims the ends", () => {
    expect(slugify("a---b")).toBe("a-b");
    expect(slugify("--hello--")).toBe("hello");
    expect(slugify("_draft--2_")).toBe("_draft-2_");
  });
});
