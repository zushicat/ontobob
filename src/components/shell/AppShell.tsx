import type { ReactNode } from "react";
import type { SaveStatus } from "../../app/persistence";
import styles from "./AppShell.module.css";

export type AppShellProps = {
  children: ReactNode;
  chrome: ReactNode;
  infoBar: ReactNode;
  extra?: ReactNode;
  saveStatus?: SaveStatus;
};

export function AppShell({
  children,
  chrome,
  infoBar,
  extra,
  saveStatus,
}: AppShellProps) {
  return (
    <div className={styles.shell} data-save-status={saveStatus}>
      {chrome}
      <div className={styles.canvasSlot}>{children}</div>
      {infoBar}
      {extra}
    </div>
  );
}
