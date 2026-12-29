import { CircleHelp } from "lucide-react";
import type { Ref } from "react";
import { IconButton } from "../ui/IconButton";
import styles from "./InfoBar.module.css";

export type InfoBarProps = {
  classes: number;
  properties: number;
  connections: number;
  individuals?: number;
  onHelp?: () => void;
  helpButtonRef?: Ref<HTMLButtonElement>;
};

function countLabel(count: number, singular: string, plural: string) {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function InfoBar({
  classes,
  properties,
  connections,
  individuals = 0,
  onHelp,
  helpButtonRef,
}: InfoBarProps) {
  const summary = [
    countLabel(classes, "class", "classes"),
    countLabel(properties, "property", "properties"),
    countLabel(connections, "connection", "connections"),
    countLabel(individuals, "individual", "individuals"),
  ].join(" · ");

  return (
    <div className={styles.infoBar}>
      <IconButton ref={helpButtonRef} label="Help" onClick={onHelp}>
        <CircleHelp aria-hidden="true" />
      </IconButton>
      <span className={styles.text}>{summary}</span>
      <span className={styles.text}>v1.0</span>
      <div>
        <a
          href="https://github.com/zushicat/ontobob"
          target="_blank"
          rel="noopener noreferrer"
          style={{ pointerEvents: "auto" }}
        >
          <img
            src={`${import.meta.env.BASE_URL}github-icon.svg`}
            alt="GitHub"
            width={24}
            height={24}
          />
          <span className={styles.text}>Ontobob on github</span>
        </a>
      </div>
    </div>
  );
}
