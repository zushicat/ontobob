import { describe, expect, it } from "vitest";
import { focusForNode } from "../../src/canvas/focus";
import type { GraphEdge, GraphNode } from "../../src/canvas/project";

const node = (id: string): GraphNode => ({
  id,
  kind: "class",
  name: id,
  x: 0,
  y: 0,
  w: 140,
  h: 44,
});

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

const sorted = (values: ReadonlySet<string>) => [...values].sort();

describe("focusForNode", () => {
  it("returns null for null, edge, unknown and non-node selections", () => {
    const nodes = [node("A"), node("B")];
    const edges = [edge("e1", "A", "B")];
    expect(focusForNode(nodes, edges, null)).toBeNull();
    expect(focusForNode(nodes, edges, "e1")).toBeNull();
    expect(focusForNode(nodes, edges, "label:e1")).toBeNull();
    expect(focusForNode(nodes, edges, "missing")).toBeNull();
  });

  it("collects only the 1-hop neighbourhood and incident edges", () => {
    const nodes = [node("A"), node("B"), node("C"), node("D")];
    const edges = [
      edge("e1", "A", "B"),
      edge("e2", "A", "C"),
      edge("e3", "B", "C"),
      edge("e4", "B", "D"),
    ];

    const a = focusForNode(nodes, edges, "A");
    expect(a).not.toBeNull();
    expect(a?.nodeId).toBe("A");
    expect(sorted(a!.nodeIds)).toEqual(["A", "B", "C"]);
    expect(sorted(a!.edgeIds)).toEqual(["e1", "e2"]);
    expect(a!.nodeIds.has("D")).toBe(false);
    expect(a!.edgeIds.has("e3")).toBe(false);
    expect(a!.edgeIds.has("e4")).toBe(false);

    const b = focusForNode(nodes, edges, "B");
    expect(b?.nodeId).toBe("B");
    expect(sorted(b!.nodeIds)).toEqual(["A", "B", "C", "D"]);
    expect(sorted(b!.edgeIds)).toEqual(["e1", "e3", "e4"]);
  });

  it("includes parallel edges and self-loops exactly once", () => {
    const nodes = [node("A"), node("B")];
    const edges = [
      edge("e1", "A", "B"),
      edge("e2", "A", "B"),
      edge("e3", "A", "A"),
    ];
    const focus = focusForNode(nodes, edges, "A");
    expect(focus).not.toBeNull();
    expect(sorted(focus!.nodeIds)).toEqual(["A", "B"]);
    expect(sorted(focus!.edgeIds)).toEqual(["e1", "e2", "e3"]);
    expect(focus!.nodeIds.size).toBe(2);
    expect(focus!.edgeIds.size).toBe(3);
  });

  it("focuses an isolated node without edges", () => {
    const focus = focusForNode([node("A")], [], "A");
    expect(focus).not.toBeNull();
    expect(focus?.nodeId).toBe("A");
    expect(sorted(focus!.nodeIds)).toEqual(["A"]);
    expect(sorted(focus!.edgeIds)).toEqual([]);
  });

  it("includes inferred edges only when they are part of the passed edges", () => {
    const nodes = [node("A"), node("B")];
    const stated = [edge("e1", "A", "B")];
    const withInferred = [
      ...stated,
      edge("inferred:key", "A", "B", {
        kind: "inferred-assertion",
        editable: false,
      }),
    ];
    const off = focusForNode(nodes, stated, "A");
    expect(sorted(off!.edgeIds)).toEqual(["e1"]);
    const on = focusForNode(nodes, withInferred, "A");
    expect(sorted(on!.edgeIds)).toEqual(["e1", "inferred:key"]);
  });

  it("tolerates edges referencing missing nodes and never mutates inputs", () => {
    const nodes = [node("A")];
    const edges = [edge("e1", "A", "B")];
    const nodesSnapshot = structuredClone(nodes);
    const edgesSnapshot = structuredClone(edges);
    const focus = focusForNode(nodes, edges, "A");
    expect(focus).not.toBeNull();
    expect(sorted(focus!.nodeIds)).toEqual(["A", "B"]);
    expect(sorted(focus!.edgeIds)).toEqual(["e1"]);
    expect(nodes).toEqual(nodesSnapshot);
    expect(edges).toEqual(edgesSnapshot);
  });
});
