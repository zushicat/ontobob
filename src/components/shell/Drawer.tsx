import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { X } from "lucide-react";
import { IconButton } from "../ui/IconButton";
import styles from "./Drawer.module.css";

export type DrawerProps = {
  open: boolean;
  title: string;
  onClose: () => void;
  onExited?: () => void;
  children: ReactNode;
  wide?: boolean;
  returnFocusTo?: RefObject<HTMLElement | null>;
  id?: string;
  titleMeta?: ReactNode;
  initialFocusRef?: RefObject<HTMLElement | null>;
};

const EXIT_FALLBACK_MS = 320;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function Drawer({
  open,
  title,
  onClose,
  onExited,
  children,
  wide = false,
  returnFocusTo,
  id,
  titleMeta,
  initialFocusRef,
}: DrawerProps) {
  const [entered, setEntered] = useState(false);
  const drawerRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onExitedRef = useRef(onExited);
  onExitedRef.current = onExited;
  const returnFocusRef = useRef(returnFocusTo);
  returnFocusRef.current = returnFocusTo;
  const focusInsideRef = useRef(false);
  const openRef = useRef(open);
  openRef.current = open;
  const fallbackId = useId();
  const dialogId = id ?? `drawer-${fallbackId.replace(/:/g, "")}`;
  const state = open ? (entered ? "open" : "entering") : "closing";

  // Enter: add the .open class one frame after mount/opening so the CSS
  // transition starts from the translated-out base position.
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(frame);
  }, [open]);

  // Focus the card's initial target after entering and when the title swaps while open.
  useEffect(() => {
    if (!open || !entered) return;
    (initialFocusRef?.current ?? closeRef.current)?.focus();
  }, [entered, open, title, initialFocusRef]);

  // Exit: remove .open (CSS animates the slide-out), restore focus only when
  // the card owned focus, and call onExited after the transform transition
  // (or the fallback timer).
  useEffect(() => {
    if (open) return;

    setEntered(false);
    const shouldReturnFocus =
      focusInsideRef.current &&
      Boolean(drawerRef.current?.contains(document.activeElement));
    focusInsideRef.current = false;
    if (shouldReturnFocus) {
      returnFocusRef.current?.current?.focus();
    }

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      onExitedRef.current?.();
    };

    if (prefersReducedMotion()) {
      const frame = requestAnimationFrame(finish);
      return () => cancelAnimationFrame(frame);
    }

    const drawer = drawerRef.current;
    let timer = 0;
    const cleanup = () => {
      if (timer) window.clearTimeout(timer);
      drawer?.removeEventListener("transitionend", handleTransitionEnd);
    };
    function handleTransitionEnd(event: TransitionEvent) {
      if (event.target !== drawer || event.propertyName !== "transform") return;
      cleanup();
      finish();
    }
    timer = window.setTimeout(() => {
      cleanup();
      finish();
    }, EXIT_FALLBACK_MS);
    drawer?.addEventListener("transitionend", handleTransitionEnd);
    return cleanup;
  }, [open]);

  const classes = [
    styles.drawer,
    open && entered ? styles.open : undefined,
    wide ? styles.wide : undefined,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <aside
      ref={drawerRef}
      id={dialogId}
      className={classes}
      data-state={state}
      data-drawer="true"
      role="dialog"
      aria-hidden={open ? undefined : true}
      aria-label={title}
      inert={!open}
      onFocus={() => {
        focusInsideRef.current = true;
      }}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (next instanceof Node && event.currentTarget.contains(next)) return;
        // The card becomes inert as soon as it starts closing; ignore that
        // blur so focus restoration is decided by where the user really was.
        if (!openRef.current) return;
        focusInsideRef.current = false;
      }}
    >
      <div className={styles.head}>
        <h2>{title}</h2>
        {titleMeta ? <span className={styles.titleMeta}>{titleMeta}</span> : null}
        <IconButton
          ref={closeRef}
          label={`Close ${title}`}
          onClick={() => onCloseRef.current()}
        >
          <X aria-hidden="true" />
        </IconButton>
      </div>
      <div className={styles.body}>{children}</div>
    </aside>
  );
}
