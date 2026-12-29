import type { Ref } from "react";
import { ChevronDown, Maximize, TriangleAlert } from "lucide-react";
import type { LayerName, LayerVisibility } from "../../domain/types";
import { IconButton } from "../ui/IconButton";
import { LayerSwitch } from "./LayerSwitch";
import { SemanticTabs, type SemanticPanel } from "./SemanticTabs";
import { ToolDock, type ToolDockProps } from "./ToolDock";
import styles from "./TopChrome.module.css";

export type SaveWarning = {
  label: "Unsaved" | "Memory only";
  title: string;
  onClick: () => void;
};

export type TopChromeProps = {
  title: string;
  titleMenuOpen: boolean;
  onTitleMenu: () => void;
  titleButtonRef?: Ref<HTMLButtonElement>;
  saveWarning?: SaveWarning | null;
  layers: LayerVisibility;
  onToggleLayer: (layer: LayerName) => void;
  tools: ToolDockProps;
  semanticOpen: SemanticPanel | null;
  reasonerActive: boolean;
  onToggleSemantic: (panel: SemanticPanel) => void;
  reasonTabRef?: Ref<HTMLButtonElement>;
  owlTabRef?: Ref<HTMLButtonElement>;
  onFit: () => void;
};

export function TopChrome({
  title,
  titleMenuOpen,
  onTitleMenu,
  titleButtonRef,
  saveWarning,
  layers,
  onToggleLayer,
  tools,
  semanticOpen,
  reasonerActive,
  onToggleSemantic,
  reasonTabRef,
  owlTabRef,
  onFit,
}: TopChromeProps) {
  return (
    <div className={styles.topChrome} data-top-chrome="true">
      <div className={styles.left}>
        <h1 className={styles.brand}>
          {/* <img src="/mark.svg" alt="" aria-hidden="true" /> */}
          <span>ONTOBOB</span>
        </h1>
        <span className={styles.divider} aria-hidden="true" />
        <button
          ref={titleButtonRef}
          type="button"
          className={styles.title}
          title={title}
          aria-haspopup="menu"
          aria-expanded={titleMenuOpen}
          data-file-menu-trigger="true"
          onClick={onTitleMenu}
        >
          <span>{title}</span>
          <ChevronDown aria-hidden="true" />
        </button>
        {saveWarning ? (
          <button
            type="button"
            className={styles.saveWarning}
            aria-label={saveWarning.label}
            title={saveWarning.title}
            onClick={saveWarning.onClick}
          >
            <TriangleAlert aria-hidden="true" />
            <span className={styles.saveWarningLabel}>
              {saveWarning.label}
            </span>
          </button>
        ) : null}
      </div>
      <div className={styles.tools}>
        <ToolDock {...tools} />
      </div>
      <div className={styles.right}>
        <LayerSwitch layers={layers} onToggle={onToggleLayer} />
        <div className={styles.semanticPanel} data-top-cluster="semantic">
          <SemanticTabs
            openPanel={semanticOpen}
            onToggle={onToggleSemantic}
            reasonTabRef={reasonTabRef}
            owlTabRef={owlTabRef}
            reasonerActive={reasonerActive}
          />
          <span className={styles.semanticDivider} aria-hidden="true" />
          <IconButton label="Fit graph" variant="clay" onClick={onFit}>
            <Maximize aria-hidden="true" />
          </IconButton>
        </div>
      </div>
    </div>
  );
}
