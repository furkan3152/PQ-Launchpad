import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { Icon, type IconName } from "./Icon";

/**
 * Label + control + hint/error. The control gets the id; pass it to your input
 * via the render prop: <Field label="Price">{(id, describedBy) => <Input id={id} aria-describedby={describedBy} />}</Field>
 */
export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  children: (id: string, describedBy: string | undefined) => ReactNode;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id, hint || error ? hintId : undefined)}
      {(error || hint) && (
        <div id={hintId} className={`hint ${error ? "err" : ""}`} role={error ? "alert" : undefined}>
          {error || hint}
        </div>
      )}
    </div>
  );
}

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
  size?: "sm" | "md" | "lg";
  /** Leading icon. */
  icon?: IconName;
  /** Trailing unit, e.g. "ETH". */
  suffix?: ReactNode;
  invalid?: boolean;
  mono?: boolean;
}

/** Text input in the sunken input shell. `size="lg"` is the 52px price input. */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ size = "md", icon, suffix, invalid, mono, className, ...rest }, ref) {
  return (
    <div className={["input", size === "md" ? "" : size, invalid ? "error" : "", mono ? "mono" : "", className ?? ""].filter(Boolean).join(" ")}>
      {icon && (
        <span className="lead">
          <Icon name={icon} />
        </span>
      )}
      <input ref={ref} aria-invalid={invalid || undefined} {...rest} />
      {suffix && <span className="suffix">{suffix}</span>}
    </div>
  );
});

/** Price input: 52px, numeric keyboard, ETH suffix. */
export const PriceInput = forwardRef<HTMLInputElement, Omit<InputProps, "size" | "suffix">>(function PriceInput(props, ref) {
  return <Input ref={ref} size="lg" suffix="ETH" inputMode="decimal" autoComplete="off" placeholder="0.00" {...props} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }>(function Textarea(
  { invalid, className, ...rest },
  ref,
) {
  return (
    <div className={`input area ${invalid ? "error" : ""} ${className ?? ""}`}>
      <textarea ref={ref} aria-invalid={invalid || undefined} {...rest} />
    </div>
  );
});

/** Native select with the input look. */
export function Select<T extends string>({
  value,
  onChange,
  options,
  size,
  className,
  ...rest
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, "onChange" | "value" | "size"> & {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  size?: "sm" | "md";
}) {
  return (
    <span className={`select ${size === "sm" ? "sm" : ""} ${className ?? ""}`}>
      <select value={value} onChange={(e) => onChange(e.target.value as T)} {...rest}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <Icon name="down" size="sm" />
    </span>
  );
}

/** Checkbox with label. */
export function Checkbox({ checked, onChange, children, disabled }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; disabled?: boolean }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

/** Switch (role="switch"). */
export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} className="toggle" disabled={disabled} onClick={() => onChange(!checked)}>
      <span className="track" aria-hidden />
      <span>{label}</span>
    </button>
  );
}

/** Quantity stepper (mint quantity). */
export function Stepper({ value, onChange, min = 1, max, label = "Quantity" }: { value: number; onChange: (v: number) => void; min?: number; max: number; label?: string }) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" aria-label="Decrease" disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))}>
        <Icon name="minus" size="sm" />
      </button>
      <output aria-live="polite">{value}</output>
      <button type="button" aria-label="Increase" disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}>
        <Icon name="plus" size="sm" />
      </button>
    </div>
  );
}
