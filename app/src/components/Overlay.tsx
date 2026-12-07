/** Modal, Sheet and dropdown Menu: focus trap, Esc to close, focus return, background inert. */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./Icon";
import { IconButton } from "./Button";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Open layers, innermost last. Only the top layer handles keys and refocus. */
const layers: HTMLElement[] = [];

const pickFocus = (el: HTMLElement, initial?: HTMLElement | null) =>
  (initial && el.contains(initial) ? initial : null) ??
  el.querySelector<HTMLElement>("[data-autofocus]") ??
  el.querySelector<HTMLElement>(FOCUSABLE) ??
  el;

/**
 * Traps focus inside `ref` while `active`, closes on Esc, makes #root inert and
 * returns focus to the previously focused element on close. When the content
 * swaps (form footer replaced by a success view) and the focused control is
 * removed, focus moves to the new [data-autofocus] or first focusable element.
 */
export function useFocusTrap(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
  onEscape?: () => void,
  initialFocus?: RefObject<HTMLElement | null>,
) {
  const escRef = useRef(onEscape);
  escRef.current = onEscape;
  useEffect(() => {
    if (!active) return;
    const el = ref.current;
    if (!el) return;
    const before = document.activeElement as HTMLElement | null;
    const root = document.getElementById("root");
    layers.push(el);
    if (root) root.inert = true;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    pickFocus(el, initialFocus?.current).focus({ preventScroll: true });

    const isTop = () => layers[layers.length - 1] === el;
    const lost = () => {
      const a = document.activeElement;
      return !a || a === document.body || !document.contains(a) || !el.contains(a);
    };

    // Content swaps remove the focused button; put focus back inside the dialog.
    // Focus parked on the dialog itself moves on once a [data-autofocus] control
    // (e.g. the success view's main action) appears.
    const mo = new MutationObserver(() => {
      if (!isTop()) return;
      const auto = el.querySelector<HTMLElement>("[data-autofocus]");
      if (lost() || (document.activeElement === el && auto)) (auto ?? el).focus({ preventScroll: true });
    });
    mo.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "hidden"] });

    // Listen on document so keys still work if focus ever lands on <body>.
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!isTop()) return;
      if (e.key === "Escape") {
        if (e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        escRef.current?.();
        return;
      }
      if (e.key !== "Tab") return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null || n === document.activeElement);
      if (!items.length) {
        e.preventDefault();
        el.focus({ preventScroll: true });
        return;
      }
      const a = items[0]!;
      const z = items[items.length - 1]!;
      const outside = !el.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === a || outside)) {
        e.preventDefault();
        z.focus();
      } else if (!e.shiftKey && (document.activeElement === z || outside)) {
        e.preventDefault();
        a.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      mo.disconnect();
      const i = layers.lastIndexOf(el);
      if (i >= 0) layers.splice(i, 1);
      if (root && layers.length === 0) root.inert = false;
      document.body.style.overflow = prevOverflow;
      before?.focus?.({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);
}

/**
 * Open overlays that own a history entry, innermost last. Each open dialog pushes one
 * entry with the same URL (no hashchange, so the router is unaffected); the phone or
 * browser back button then pops it and closes the top dialog instead of leaving the page.
 */
interface BackEntry {
  id: string;
  popped: boolean;
  close: () => void;
  dismissible: () => boolean;
}
const backStack: BackEntry[] = [];
/** popstate events caused by our own history.back() after a dialog closed from the UI. */
let ownPops = 0;
let listening = false;

function onPopState() {
  if (ownPops > 0) {
    ownPops--;
    return;
  }
  const top = backStack[backStack.length - 1];
  if (!top || (history.state as { qwOverlay?: string } | null)?.qwOverlay === top.id) return;
  if (top.dismissible()) {
    top.popped = true;
    top.close();
  } else {
    // Waiting for a signature or confirmation: back does nothing until it settles.
    history.pushState({ qwOverlay: top.id }, "", location.href);
  }
}

/** Closes the dialog on browser back while `active`; non-dismissible dialogs stay open. */
export function useBackToClose(active: boolean, onClose: () => void, dismissible = true) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const dismissRef = useRef(dismissible);
  dismissRef.current = dismissible;
  useEffect(() => {
    if (!active) return;
    if (!listening) {
      window.addEventListener("popstate", onPopState);
      listening = true;
    }
    const entry: BackEntry = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
      popped: false,
      close: () => closeRef.current(),
      dismissible: () => dismissRef.current,
    };
    history.pushState({ qwOverlay: entry.id }, "", location.href);
    backStack.push(entry);
    return () => {
      const i = backStack.lastIndexOf(entry);
      if (i >= 0) backStack.splice(i, 1);
      // Closed from the UI (X, scrim, Esc, success): drop the entry it pushed. Checked after
      // the current event, so a link clicked inside the dialog has navigated by then and
      // its new entry is left alone (going back would undo that navigation).
      if (entry.popped) return;
      window.setTimeout(() => {
        if ((history.state as { qwOverlay?: string } | null)?.qwOverlay !== entry.id) return;
        ownPops++;
        history.back();
      }, 0);
    };
  }, [active]);
}

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  /** Footer actions, e.g. Cancel (secondary) + primary; rendered with equal widths. */
  footer?: ReactNode;
  /** When false (e.g. while waiting for a signature) Esc and scrim clicks do nothing. */
  dismissible?: boolean;
  /** Element to focus first (price input, primary button). Otherwise [data-autofocus] or the first focusable. */
  initialFocus?: RefObject<HTMLElement | null>;
  size?: "sm" | "md" | "lg";
  /** Accessible description id target text (optional). */
  description?: ReactNode;
}

/** Centered dialog (480px); becomes a bottom sheet under 640px. */
export function Modal({ open, onClose, title, children, footer, dismissible = true, initialFocus, size = "md", description }: ModalProps) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();
  useFocusTrap(ref, open, dismissible ? onClose : undefined, initialFocus);
  useBackToClose(open, onClose, dismissible);
  if (!open) return null;
  return createPortal(
    <div className="scrim modal-scrim" onMouseDown={(e) => dismissible && e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        className={`modal sheet-m ${size === "md" ? "" : size}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
      >
        <div className="modal-h">
          <h2 id={titleId}>{title}</h2>
          <IconButton icon="x" label="Close" size="sm" plain onClick={onClose} disabled={!dismissible} />
        </div>
        <div className="modal-b">
          {description && (
            <p id={descId} className="muted">
              {description}
            </p>
          )}
          {children}
        </div>
        {footer && <div className="modal-f">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** `full` covers the screen (mobile search); default slides up from the bottom. */
  variant?: "bottom" | "full";
  initialFocus?: RefObject<HTMLElement | null>;
}

/** Bottom sheet (filters, account menu on mobile) or full-screen panel (search). */
export function Sheet({ open, onClose, title, children, footer, variant = "bottom", initialFocus }: SheetProps) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useFocusTrap(ref, open, onClose, initialFocus);
  useBackToClose(open, onClose);
  if (!open) return null;
  return createPortal(
    <div className="scrim sheet-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className={`sheet ${variant === "full" ? "full" : ""}`} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className="modal-h">
          <h2 id={titleId}>{title}</h2>
          <IconButton icon="x" label="Close" size="sm" plain onClick={onClose} />
        </div>
        <div className="modal-b">{children}</div>
        {footer && <div className="modal-f">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export interface MenuItem {
  label: ReactNode;
  icon?: IconName;
  onSelect?: () => void;
  /** Hash route ("/me") or absolute URL. */
  href?: string;
  danger?: boolean;
}

/**
 * Dropdown menu. `trigger` renders the button and must spread the given props.
 * Arrow keys move between items, Esc closes and returns focus to the trigger.
 */
export function Menu({
  trigger,
  items,
  head,
  align = "right",
  label,
}: {
  trigger: (p: { "aria-haspopup": "menu"; "aria-expanded": boolean; "aria-controls": string; onClick: () => void; ref: RefObject<HTMLButtonElement | null> }) => ReactNode;
  items: (MenuItem | "sep")[];
  head?: ReactNode;
  align?: "left" | "right";
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const first = box.current?.querySelector<HTMLElement>('[role="menuitem"]');
    first?.focus();
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) btn.current?.focus();
  };

  const onKey = (e: KeyboardEvent) => {
    const els = [...(box.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const i = els.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      els[(i + 1) % els.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      els[(i - 1 + els.length) % els.length]?.focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      els[0]?.focus();
    } else if (e.key === "End") {
      e.preventDefault();
      els[els.length - 1]?.focus();
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <div className="menu-anchor">
      {trigger({ "aria-haspopup": "menu", "aria-expanded": open, "aria-controls": id, onClick: () => setOpen((o) => !o), ref: btn })}
      {open && (
        <div ref={box} id={id} className={`menu ${align === "left" ? "left" : ""}`} role="menu" aria-label={label} onKeyDown={onKey}>
          {head && <div className="menu-head">{head}</div>}
          {items.map((it, i) =>
            it === "sep" ? (
              <div key={i} className="menu-sep" role="separator" />
            ) : it.href ? (
              <a
                key={i}
                role="menuitem"
                tabIndex={-1}
                className={`menu-item ${it.danger ? "danger" : ""}`}
                href={/^https?:/.test(it.href) ? it.href : `#${it.href}`}
                onClick={() => close(false)}
              >
                {it.icon && <Icon name={it.icon} />}
                {it.label}
              </a>
            ) : (
              <button
                key={i}
                type="button"
                role="menuitem"
                tabIndex={-1}
                className={`menu-item ${it.danger ? "danger" : ""}`}
                onClick={() => {
                  close();
                  it.onSelect?.();
                }}
              >
                {it.icon && <Icon name={it.icon} />}
                {it.label}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
