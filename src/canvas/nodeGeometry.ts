export type NodeKind = "class" | "individual";
export const CLASS_HEIGHT = 44;
export const INDIVIDUAL_HEIGHT = 36;

export function nodeHeight(kind: NodeKind): number {
  return kind === "class" ? CLASS_HEIGHT : INDIVIDUAL_HEIGHT;
}

export function widthFor(kind: NodeKind, name: string): number {
  if (kind === "class") {
    return Math.min(248, Math.max(140, Math.round(name.length * 9 + 74)));
  }
  return Math.min(220, Math.max(112, Math.round(name.length * 8 + 62)));
}
