import { forwardRef, type AnchorHTMLAttributes, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import { Tooltip } from "./Tooltip";

/** `violet` is the older name of `gold`: the house / official action. */
export type ButtonVariant = "primary" | "secondary" | "ghost" | "violet" | "gold" | "danger" | "danger-ghost";
export type ButtonSize = "sm" | "md" | "lg";

interface Common {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a spinner before the label, sets aria-busy and blocks clicks. */
  loading?: boolean;
  /** Full width. */
  block?: boolean;
  icon?: IconName;
  iconRight?: IconName;
}

export interface ButtonProps extends Common, ButtonHTMLAttributes<HTMLButtonElement> {
  /** When disabled, explains why in a tooltip (e.g. "Not enough ETH"). */
  disabledReason?: string;
}

export function btnClass({ variant = "secondary", size = "md", loading, block }: Common, extra?: string) {
  return ["btn", variant, size === "md" ? "" : size, loading ? "loading" : "", block ? "block" : "", extra ?? ""].filter(Boolean).join(" ");
}

function Inner({ loading, icon, iconRight, children }: Common & { children?: ReactNode }) {
  return (
    <>
      {loading ? <span className="spinner" aria-hidden /> : icon ? <Icon name={icon} /> : null}
      {children}
      {iconRight && <Icon name={iconRight} />}
    </>
  );
}

/** Button. One `primary` per view region; default variant is `secondary`. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant, size, loading, block, icon, iconRight, disabledReason, className, children, disabled, type = "button", ...rest },
  ref,
) {
  const btn = (
    <button
      ref={ref}
      type={type}
      className={btnClass({ variant, size, loading, block }, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      <Inner loading={loading} icon={icon} iconRight={iconRight}>
        {children}
      </Inner>
    </button>
  );
  return disabled && disabledReason ? <Tooltip content={disabledReason}>{btn}</Tooltip> : btn;
});

export interface ButtonLinkProps extends Common, AnchorHTMLAttributes<HTMLAnchorElement> {
  /** Hash route ("/c/0x…") or absolute URL. Routes get the "#" prefix automatically. */
  to: string;
}

/** A link styled as a button. */
export function ButtonLink({ variant, size, block, icon, iconRight, to, className, children, ...rest }: ButtonLinkProps) {
  const external = /^https?:/.test(to);
  return (
    <a
      href={external ? to : `#${to}`}
      className={btnClass({ variant, size, block }, className)}
      {...(external ? { target: "_blank", rel: "noreferrer noopener" } : {})}
      {...rest}
    >
      <Inner icon={icon} iconRight={iconRight}>
        {children}
      </Inner>
    </a>
  );
}

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: IconName;
  /** Accessible name (required: icon buttons have no visible text). */
  label: string;
  size?: "sm" | "md";
  /** Transparent background. */
  plain?: boolean;
  /** Pressed / selected state (sets aria-pressed). */
  active?: boolean;
  /** Show the label as a tooltip on hover/focus. */
  tooltip?: boolean;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon, label, size = "md", plain, active, tooltip, className, type = "button", ...rest },
  ref,
) {
  const btn = (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      aria-pressed={active}
      className={["icon-btn", size === "sm" ? "sm" : "", plain ? "plain" : "", className ?? ""].filter(Boolean).join(" ")}
      {...rest}
    >
      <Icon name={icon} size={size === "sm" ? "sm" : "md"} />
    </button>
  );
  return tooltip ? <Tooltip content={label}>{btn}</Tooltip> : btn;
});
