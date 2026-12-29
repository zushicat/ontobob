import { useEffect, useRef } from "react";

export type HotkeyOptions = {
  onEscape(): void;
  onEdit?: () => void;
  onRemove?: () => void;
  onCycle(direction: 1 | -1): void;
  onMove(dx: number, dy: number): void;
  hasNodeSelection: boolean;
  hasSelection?: boolean;
};

function isTypingTarget(active: Element | null): boolean {
  if (!active) return false;
  const element = active as HTMLElement;
  const tag = element.tagName;
  if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return true;
  if (element.isContentEditable) return true;
  return Boolean(element.closest?.('[contenteditable="true"]'));
}

export function useHotkeys(options: HotkeyOptions): void {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const active = document.activeElement;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;

      const current = optionsRef.current;
      const key = event.key;
      const inDrawer =
        active instanceof Element &&
        active.closest('[data-drawer="true"]') !== null;
      if (inDrawer && key !== "Escape") return;

      if (isTypingTarget(active)) {
        if (key === "Escape") {
          event.preventDefault();
          current.onEscape();
        }
        return;
      }

      if (key === "Escape") {
        current.onEscape();
        return;
      }

      if (key === "F2") {
        if (current.onEdit) {
          event.preventDefault();
          current.onEdit();
        }
        return;
      }

      const activeIsSelectedCanvasItem =
        active instanceof Element &&
        active.matches(".plate, .edge") &&
        active.classList.contains("selected");
      if (
        key === "Enter" &&
        (active === document.body || activeIsSelectedCanvasItem) &&
        (current.hasSelection ?? current.hasNodeSelection)
      ) {
        if (current.onEdit) {
          event.preventDefault();
          current.onEdit();
        }
        return;
      }

      if (key === "Delete") {
        if (
          (current.hasSelection ?? current.hasNodeSelection) &&
          current.onRemove
        ) {
          event.preventDefault();
          current.onRemove();
        }
        return;
      }

      if (event.altKey && (key === "ArrowLeft" || key === "ArrowRight")) {
        event.preventDefault();
        current.onCycle(key === "ArrowLeft" ? -1 : 1);
        return;
      }

      if (event.altKey) return;

      if (current.hasNodeSelection && key.startsWith("Arrow")) {
        const dx =
          24 *
          (Number(key === "ArrowRight") - Number(key === "ArrowLeft"));
        const dy =
          24 * (Number(key === "ArrowDown") - Number(key === "ArrowUp"));
        if (dx !== 0 || dy !== 0) {
          event.preventDefault();
          current.onMove(dx, dy);
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);
}
