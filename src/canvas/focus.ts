import type { GraphEdge, GraphNode } from "./project";

export type NodeFocus = {
  nodeId: string;
  nodeIds: ReadonlySet<string>; // selected node + direct visible neighbour nodes
  edgeIds: ReadonlySet<string>; // all visible edges incident to the selected node
};

export function focusForNode(
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[],
  selectedId: string | null,
): NodeFocus | null {
  if (selectedId === null) return null;
  let isVisibleNode = false;
  for (const node of nodes) {
    if (node.id === selectedId) {
      isVisibleNode = true;
      break;
    }
  }
  if (!isVisibleNode) return null;

  const nodeIds = new Set<string>([selectedId]);
  const edgeIds = new Set<string>();
  for (const edge of edges) {
    if (edge.a !== selectedId && edge.b !== selectedId) continue;
    edgeIds.add(edge.id);
    if (edge.a === selectedId) nodeIds.add(edge.b);
    if (edge.b === selectedId) nodeIds.add(edge.a);
  }
  return { nodeId: selectedId, nodeIds, edgeIds };
}
