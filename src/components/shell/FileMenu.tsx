import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  Database,
  DiagramFlowVertical,
  Download,
  FilePlus,
  FolderOpen,
  Pencil,
} from "lucide-react";
import styles from "./FileMenu.module.css";

export type FileMenuProps = {
  triggerRef?: RefObject<HTMLElement | null>;
  onClose(): void;
  onNewGraph(): void;
  onRenameGraph(): void;
  onOpenJson(): void;
  onExportJson(): void;
  onRecoverPrevious(): void;
  onTryExample(): void;
};

export function FileMenu({
  triggerRef,
  onClose,
  onNewGraph,
  onRenameGraph,
  onOpenJson,
  onExportJson,
  onRecoverPrevious,
  onTryExample,
}: FileMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: 16, top: 60 });

  useLayoutEffect(() => {
    const rect = triggerRef?.current?.getBoundingClientRect();
    const width = 250;
    if (!rect) {
      setPosition({ left: 16, top: 60 });
      return;
    }
    setPosition({
      left: Math.max(
        8,
        Math.min(rect.left, window.innerWidth - width - 8),
      ),
      top: rect.bottom + 6,
    });
  }, [triggerRef]);

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && menuRef.current?.contains(target)) return;
      if (target && triggerRef?.current?.contains(target)) return;
      onClose();
    };
    document.addEventListener("pointerdown", handlePointerDown, true);
    return () =>
      document.removeEventListener("pointerdown", handlePointerDown, true);
  }, [onClose, triggerRef]);

  const run = (action: () => void) => {
    onClose();
    action();
  };

  return (
    <div
      ref={menuRef}
      className={styles.menu}
      role="menu"
      aria-label="File menu"
      style={{ left: position.left, top: position.top }}
    >
      <button
        type="button"
        className={styles.item}
        onClick={() => run(onNewGraph)}
      >
        <FilePlus aria-hidden="true" />
        <span>New graph</span>
      </button>
      <button
        type="button"
        className={styles.item}
        onClick={() => run(onRenameGraph)}
      >
        <Pencil aria-hidden="true" />
        <span>Rename graph</span>
      </button>
      <button
        type="button"
        className={styles.item}
        onClick={() => run(onOpenJson)}
      >
        <FolderOpen aria-hidden="true" />
        <span>Open JSON</span>
      </button>
      <button
        type="button"
        className={styles.item}
        onClick={() => run(onExportJson)}
      >
        <Download aria-hidden="true" />
        <span>Export JSON</span>
      </button>
      <button
        type="button"
        className={styles.item}
        onClick={() => run(onRecoverPrevious)}
      >
        <Database aria-hidden="true" />
        <span>Recover previous save</span>
      </button>
      <div className={styles.separator} role="separator" />
      <small className={styles.groupLabel}>Sample graph</small>
      <button
        type="button"
        className={styles.item}
        onClick={() => run(onTryExample)}
      >
        <DiagramFlowVertical aria-hidden="true" />
        <span>Try Example</span>
      </button>
    </div>
  );
}
