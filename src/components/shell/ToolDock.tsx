import { DiagramFlowHorizontal, Link2, Plus, Search } from "lucide-react";
import type { Ref } from "react";
import { IconButton } from "../ui/IconButton";
import styles from "./ToolDock.module.css";

export type ToolDockProps = {
  factsOpen: boolean;
  propertiesOpen: boolean;
  findOpen: boolean;
  onAddClass?: () => void;
  onToggleProperties?: () => void;
  onToggleFacts?: () => void;
  onToggleFind?: () => void;
  propertiesButtonRef?: Ref<HTMLButtonElement>;
  factsButtonRef?: Ref<HTMLButtonElement>;
  findButtonRef?: Ref<HTMLButtonElement>;
  addClassButtonRef?: Ref<HTMLButtonElement>;
};

export function ToolDock({
  factsOpen,
  propertiesOpen,
  findOpen,
  onAddClass,
  onToggleProperties,
  onToggleFacts,
  onToggleFind,
  propertiesButtonRef,
  factsButtonRef,
  findButtonRef,
  addClassButtonRef,
}: ToolDockProps) {
  return (
    <aside
      className={styles.dock}
      aria-label="Tools"
      data-top-cluster="tools"
    >
      <IconButton
        ref={addClassButtonRef}
        label="Add class"
        variant="clay"
        onClick={onAddClass}
      >
        <Plus aria-hidden="true" />
      </IconButton>
      <IconButton
        ref={propertiesButtonRef}
        label="Properties"
        variant="clay"
        active={propertiesOpen}
        aria-pressed={propertiesOpen}
        aria-controls="properties-drawer"
        onClick={onToggleProperties}
      >
        <Link2 aria-hidden="true" />
      </IconButton>
      <IconButton
        ref={factsButtonRef}
        label="Stated facts"
        variant="clay"
        active={factsOpen}
        aria-pressed={factsOpen}
        aria-controls="facts-drawer"
        onClick={onToggleFacts}
      >
        <DiagramFlowHorizontal aria-hidden="true" />
      </IconButton>
      <hr className={styles.divider} />
      <IconButton
        ref={findButtonRef}
        label="Find"
        variant="clay"
        active={findOpen}
        aria-pressed={findOpen}
        aria-controls="find-drawer"
        onClick={onToggleFind}
      >
        <Search aria-hidden="true" />
      </IconButton>
    </aside>
  );
}
