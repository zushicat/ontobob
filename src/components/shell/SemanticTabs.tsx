import type { Ref } from "react";
import { FileCode2, Lightbulb } from "lucide-react";
import styles from "./SemanticTabs.module.css";

export type SemanticPanel = "reason" | "owl";

export type SemanticTabsProps = {
  openPanel: SemanticPanel | null;
  onToggle: (panel: SemanticPanel) => void;
  reasonTabRef?: Ref<HTMLButtonElement>;
  owlTabRef?: Ref<HTMLButtonElement>;
  reasonerActive?: boolean;
};

export function SemanticTabs({
  openPanel,
  onToggle,
  reasonTabRef,
  owlTabRef,
  reasonerActive = false,
}: SemanticTabsProps) {
  return (
    <div className={styles.tabs} role="group" aria-label="Semantic views">
      <button
        ref={reasonTabRef}
        type="button"
        id="rail-reason"
        className={styles.tab}
        aria-label="Reasoner"
        title="Reasoner"
        aria-expanded={openPanel === "reason"}
        aria-controls="reason-drawer"
        onClick={() => onToggle("reason")}
      >
        <Lightbulb aria-hidden="true" />
        <span className={styles.label}>Reason</span>
        <span
          className={styles.statusDot}
          aria-hidden="true"
          data-reasoner-dot="true"
          data-reasoner-active={reasonerActive ? "true" : "false"}
        />
      </button>
      <button
        ref={owlTabRef}
        type="button"
        id="rail-owl"
        className={styles.tab}
        aria-label="OWL"
        title="OWL"
        aria-expanded={openPanel === "owl"}
        aria-controls="owl-drawer"
        onClick={() => onToggle("owl")}
      >
        <FileCode2 aria-hidden="true" />
        <span className={styles.label}>OWL</span>
      </button>
    </div>
  );
}
