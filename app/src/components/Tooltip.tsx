import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from "react";

/**
 * Tooltip shown on hover and keyboard focus. The trigger gets aria-describedby.
 * Keep content short; it is not interactive.
 */
export function Tooltip({ content, children, placement = "top" }: { content: ReactNode; children: ReactNode; placement?: "top" | "bottom" }) {
  const id = useId();
  const trigger = isValidElement(children)
    ? cloneElement(children as ReactElement<{ "aria-describedby"?: string }>, { "aria-describedby": id })
    : <span tabIndex={0} aria-describedby={id}>{children}</span>;
  return (
    <span className="tip-wrap">
      {trigger}
      <span role="tooltip" id={id} className={`tip ${placement === "bottom" ? "bottom" : ""}`}>
        {content}
      </span>
    </span>
  );
}
