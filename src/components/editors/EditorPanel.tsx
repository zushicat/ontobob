import { useEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { clamp, topChromeHeight } from "../../app/form-helpers";
import type { Point } from "../../domain/types";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import styles from "./EditorPanel.module.css";

export type EditorPanelProps = {
  title: string;
  anchor?: Point;
  onRequestClose(): void;
  onSubmit(): void;
  submitLabel?: string;
  submitDisabled?: boolean;
  error?: string;
  footerStart?: ReactNode;
  children: ReactNode;
  hideSubmit?: boolean;
  embedded?: boolean;
};

export function EditorPanel({
  title,
  anchor,
  onRequestClose,
  onSubmit,
  submitLabel = "Save",
  submitDisabled = false,
  error,
  footerStart,
  children,
  hideSubmit = false,
  embedded = false,
}: EditorPanelProps) {
  const panelRef = useRef<HTMLFormElement>(null);
  const [size, setSize] = useState({ width: 344, height: 380 });

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const measure = () =>
      setSize({ width: panel.offsetWidth, height: panel.offsetHeight });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    return () => observer.disconnect();
  }, []);

  const viewportWidth =
    typeof window === "undefined" ? 1440 : window.innerWidth;
  const viewportHeight =
    typeof window === "undefined" ? 900 : window.innerHeight;
  const rawLeft = anchor
    ? anchor.x + 16
    : viewportWidth / 2 - size.width / 2;
  const rawTop = anchor ? anchor.y + 16 : 96;
  const chromeTop = topChromeHeight();
  const left = clamp(
    rawLeft,
    12,
    Math.max(12, viewportWidth - size.width - 12),
  );
  const top = clamp(
    rawTop,
    chromeTop + 10,
    Math.max(chromeTop + 10, viewportHeight - size.height - 12),
  );

  const body = (
    <>
      <div className={styles.body}>{children}</div>
      {error ? (
        <small role="alert" className={styles.error}>
          {error}
        </small>
      ) : null}
      <div className={styles.actions}>
        {footerStart}
        <div className={styles.spacer} />
        <Button variant="outline" onClick={onRequestClose}>
          Cancel
        </Button>
        {!hideSubmit && (
          <Button
            type="submit"
            variant="primary"
            disabled={submitDisabled}
          >
            {submitLabel}
          </Button>
        )}
      </div>
    </>
  );

  if (embedded) {
    return (
      <form
        className={styles.embedded}
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        {body}
      </form>
    );
  }

  return (
    <form
      ref={panelRef}
      className={`panel ${styles.panel}`}
      style={{ left, top }}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <div className={styles.head}>
        <strong>{title}</strong>
        <IconButton label="Close" onClick={onRequestClose}>
          <X aria-hidden="true" />
        </IconButton>
      </div>
      {body}
    </form>
  );
}
