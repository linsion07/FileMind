import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { useToastStore, type ToastItem } from "@/store/app";

/* ------------------------------------------------------------------ */
/* Button                                                              */
/* ------------------------------------------------------------------ */

type ButtonVariant = "primary" | "brand" | "outline" | "ghost" | "danger";
type ButtonSize = "sm" | "md";

const buttonVariants: Record<ButtonVariant, string> = {
  primary:
    "bg-ink text-panel border border-transparent hover:bg-ink/90 active:bg-ink/80 shadow-[0_1px_1px_rgb(0_0_0/0.06)]",
  brand:
    "bg-brand text-white border border-transparent hover:brightness-105 active:brightness-95 shadow-[0_1px_1px_rgb(0_0_0/0.08)]",
  outline:
    "bg-panel text-ink border border-line hover:bg-hover active:bg-active",
  ghost: "bg-transparent text-ink-2 border border-transparent hover:bg-hover hover:text-ink",
  danger:
    "bg-danger text-white border border-transparent hover:brightness-105 active:brightness-95",
};

const buttonSizes: Record<ButtonSize, string> = {
  sm: "h-7 px-2.5 text-xs rounded-[6px] gap-1.5",
  md: "h-8 px-3 text-[13px] rounded-[7px] gap-1.5",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
}

export function Button({
  variant = "outline",
  size = "md",
  icon,
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex select-none items-center justify-center font-medium transition-[background-color,color,filter,opacity] duration-150 disabled:pointer-events-none disabled:opacity-45",
        buttonVariants[variant],
        buttonSizes[size],
        className,
      )}
      {...rest}
    >
      {icon ? <span className="[&>svg]:size-3.5 shrink-0">{icon}</span> : null}
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Icon button                                                         */
/* ------------------------------------------------------------------ */

export function IconButton({
  label,
  icon,
  className,
  active,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  icon: ReactNode;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      data-tip={label}
      className={cn(
        "tip inline-flex size-7 shrink-0 items-center justify-center rounded-[6px] border border-transparent text-ink-2 transition-colors duration-150 hover:bg-hover hover:text-ink active:bg-active disabled:pointer-events-none disabled:opacity-40",
        active && "bg-active text-ink",
        className,
      )}
      {...rest}
    >
      <span className="[&>svg]:size-4">{icon}</span>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Segmented                                                           */
/* ------------------------------------------------------------------ */

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  size = "md",
  className,
}: {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <div
      role="tablist"
      className={cn(
        "inline-flex items-center rounded-[7px] border border-line bg-panel-alt p-0.5",
        className,
      )}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            role="tab"
            aria-selected={selected}
            type="button"
            onClick={() => onChange(option.value)}
            className={cn(
              "relative rounded-[5px] font-medium transition-colors duration-150",
              size === "sm" ? "h-6 px-2 text-[11px]" : "h-[26px] px-2.5 text-xs",
              selected
                ? "bg-panel text-ink shadow-[0_1px_1px_rgb(0_0_0/0.06)]"
                : "text-ink-2 hover:text-ink",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Badge                                                               */
/* ------------------------------------------------------------------ */

type BadgeTone = "neutral" | "brand" | "success" | "warning" | "danger";

const badgeTones: Record<BadgeTone, string> = {
  neutral: "bg-panel-alt text-ink-2 border-line",
  brand: "bg-brand-soft text-brand border-brand/20",
  success: "bg-success-soft text-success border-success/20",
  warning: "bg-warning-soft text-warning border-warning/20",
  danger: "bg-danger-soft text-danger border-danger/20",
};

export function Badge({
  tone = "neutral",
  children,
  className,
  dot,
}: {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
  dot?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-[20px] items-center gap-1 rounded-[4px] border px-1.5 text-[11px] font-medium leading-none",
        badgeTones[tone],
        className,
      )}
    >
      {dot ? <span className="size-1.5 rounded-full bg-current" /> : null}
      {children}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Switch                                                              */
/* ------------------------------------------------------------------ */

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label?: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <button
      id={id}
      role="switch"
      type="button"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-[20px] w-[34px] shrink-0 items-center rounded-full border transition-colors duration-150 disabled:opacity-40",
        checked
          ? "border-brand bg-brand"
          : "border-line-strong bg-panel-alt hover:border-ink-3",
      )}
    >
      <motion.span
        layout
        transition={{ type: "tween", duration: 0.15, ease: [0.2, 0.8, 0.2, 1] }}
        className={cn(
          "block size-[14px] rounded-full bg-white shadow-[0_1px_2px_rgb(0_0_0/0.25)]",
          checked ? "ml-[17px]" : "ml-[2px]",
        )}
      />
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Checkbox                                                            */
/* ------------------------------------------------------------------ */

export function Checkbox({
  checked,
  indeterminate,
  onChange,
  label,
}: {
  checked: boolean;
  indeterminate?: boolean;
  onChange: (value: boolean) => void;
  label: string;
}) {
  return (
    <label className="inline-flex size-4 cursor-default items-center justify-center">
      <span className="sr-only">{label}</span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden
        className={cn(
          "flex size-[15px] items-center justify-center rounded-[4px] border transition-colors duration-150",
          checked || indeterminate
            ? "border-brand bg-brand text-white"
            : "border-line-strong bg-panel hover:border-ink-3",
        )}
      >
        {indeterminate ? (
          <span className="h-[2px] w-2 rounded-full bg-current" />
        ) : checked ? (
          <svg viewBox="0 0 12 12" className="size-[10px]" fill="none">
            <path
              d="M2.4 6.2 4.8 8.6 9.6 3.4"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : null}
      </span>
    </label>
  );
}

/* ------------------------------------------------------------------ */
/* Progress                                                            */
/* ------------------------------------------------------------------ */

export function Progress({
  value,
  tone = "brand",
  height = 6,
  className,
}: {
  value: number;
  tone?: "brand" | "success" | "warning" | "danger" | "neutral";
  height?: number;
  className?: string;
}) {
  const colors = {
    brand: "var(--c-brand)",
    success: "var(--c-success)",
    warning: "var(--c-warning)",
    danger: "var(--c-danger)",
    neutral: "var(--c-ink-3)",
  };
  return (
    <div
      className={cn("w-full overflow-hidden rounded-full bg-line-soft", className)}
      style={{ height }}
      role="progressbar"
      aria-valuenow={Math.round(value)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <motion.div
        initial={false}
        animate={{ width: `${Math.max(0, Math.min(100, value))}%` }}
        transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
        className="h-full rounded-full"
        style={{ background: colors[tone] }}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Skeleton                                                            */
/* ------------------------------------------------------------------ */

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn("animate-pulse rounded-[5px] bg-line-soft", className)}
      style={{ animationDuration: "1.4s" }}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Panel                                                               */
/* ------------------------------------------------------------------ */

export function Panel({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <section className={cn("panel", className)}>{children}</section>;
}

export function PanelHeader({
  title,
  subtitle,
  actions,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-start justify-between gap-4 px-4 pt-3.5 pb-3", className)}>
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">{title}</div>
        {subtitle ? <div className="mt-0.5 text-[11.5px] text-ink-3">{subtitle}</div> : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Inputs                                                              */
/* ------------------------------------------------------------------ */

export function TextInput({
  className,
  ...rest
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "h-8 w-full rounded-[7px] border border-line bg-panel px-2.5 text-[13px] text-ink placeholder:text-ink-3 transition-colors duration-150 hover:border-line-strong focus:border-brand/60 focus:outline-none",
        className,
      )}
      {...rest}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Empty state                                                         */
/* ------------------------------------------------------------------ */

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-3 flex size-10 items-center justify-center rounded-[10px] border border-line bg-panel-alt text-ink-3 [&>svg]:size-[18px]">
        {icon}
      </div>
      <div className="text-[13px] font-medium text-ink">{title}</div>
      {description ? <div className="mt-1 max-w-[280px] text-xs text-ink-3">{description}</div> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Dialog                                                              */
/* ------------------------------------------------------------------ */

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
  width?: number;
}

export function Dialog({ open, onClose, title, description, children, footer, width = 420 }: DialogProps) {
  const reduce = useReducedMotion();
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return createPortal(
    <AnimatePresence>
      {open ? (
        <motion.div
          className="fixed inset-0 z-[80] flex items-start justify-center pt-[14vh]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduce ? 0 : 0.16 }}
        >
          <button
            type="button"
            aria-label="关闭对话框"
            className="absolute inset-0 bg-[var(--overlay)]"
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className="relative z-10 overflow-hidden rounded-[12px] border border-line bg-panel shadow-pop"
            style={{ width }}
            initial={reduce ? false : { opacity: 0, scale: 0.98, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduce ? undefined : { opacity: 0, scale: 0.985, y: -4 }}
            transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <div className="px-5 pt-5">
              <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
              {description ? <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-2">{description}</p> : null}
            </div>
            {children ? <div className="px-5 pt-4">{children}</div> : null}
            <div className="mt-5 flex items-center justify-end gap-2 border-t border-line-soft bg-panel-alt px-5 py-3">
              {footer}
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}

/* ------------------------------------------------------------------ */
/* Toast                                                               */
/* ------------------------------------------------------------------ */

const toastIcons: Record<NonNullable<ToastItem["tone"]>, ReactNode> = {
  default: <Info />,
  success: <CheckCircle2 />,
  warning: <AlertTriangle />,
  danger: <AlertTriangle />,
};

const toastColors: Record<NonNullable<ToastItem["tone"]>, string> = {
  default: "text-ink-2",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
};

export function ToastViewport() {
  const toasts = useToastStore((state) => state.toasts);
  const dismiss = useToastStore((state) => state.dismiss);

  return createPortal(
    <div className="pointer-events-none fixed bottom-4 right-4 z-[90] flex w-[340px] flex-col gap-2">
      <AnimatePresence initial={false}>
        {toasts.map((item) => (
          <motion.div
            key={item.id}
            layout
            initial={{ opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.985 }}
            transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
            className="pointer-events-auto flex items-start gap-2.5 rounded-[9px] border border-line bg-panel px-3.5 py-3 shadow-pop"
          >
            <span className={cn("mt-0.5 [&>svg]:size-4", toastColors[item.tone ?? "default"])}>
              {toastIcons[item.tone ?? "default"]}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[12.5px] font-medium text-ink">{item.title}</div>
              {item.description ? (
                <div className="mt-0.5 text-[11.5px] leading-relaxed text-ink-2">{item.description}</div>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              className="-mr-1 -mt-0.5 flex size-6 items-center justify-center rounded-[5px] text-ink-3 hover:bg-hover hover:text-ink"
              aria-label="关闭提示"
            >
              <X className="size-3.5" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>,
    document.body,
  );
}

/* ------------------------------------------------------------------ */
/* Context menu                                                        */
/* ------------------------------------------------------------------ */

interface ContextMenuState {
  x: number;
  y: number;
}

export function useContextMenu<T>() {
  const [state, setState] = useState<(ContextMenuState & { target: T }) | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!state) return;
    const close = () => setState(null);
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [state]);

  return { state, setState, ref };
}

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  hint?: string;
  onSelect: () => void;
}

export function ContextMenu({
  x,
  y,
  items,
  onClose,
}: {
  x: number;
  y: number;
  items: MenuItem[];
  onClose: () => void;
}) {
  const reduce = useReducedMotion();
  return createPortal(
    <motion.div
      initial={reduce ? false : { opacity: 0, scale: 0.98, y: -2 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.13, ease: [0.2, 0.8, 0.2, 1] }}
      className="fixed z-[70] w-[196px] overflow-hidden rounded-[8px] border border-line bg-panel p-1 shadow-pop"
      style={{ left: Math.min(x, window.innerWidth - 208), top: Math.min(y, window.innerHeight - 260) }}
      onClick={(event) => event.stopPropagation()}
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          disabled={item.disabled}
          onClick={() => {
            item.onSelect();
            onClose();
          }}
          className={cn(
            "flex h-7 w-full items-center gap-2 rounded-[5px] px-2 text-left text-xs transition-colors duration-100 disabled:opacity-40",
            item.danger
              ? "text-danger hover:bg-danger-soft"
              : "text-ink-2 hover:bg-hover hover:text-ink",
          )}
        >
          <span className="[&>svg]:size-3.5 shrink-0">{item.icon}</span>
          <span className="flex-1">{item.label}</span>
          {item.hint ? <span className="text-[10px] text-ink-3">{item.hint}</span> : null}
        </button>
      ))}
    </motion.div>,
    document.body,
  );
}

/* ------------------------------------------------------------------ */
/* Simple tooltip wrapper                                              */
/* ------------------------------------------------------------------ */

const TooltipContext = createContext<{ open: boolean; setOpen: (v: boolean) => void } | null>(null);

export function HoverCard({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <TooltipContext.Provider value={{ open, setOpen }}>
      <div className="relative inline-flex" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
        {children}
      </div>
    </TooltipContext.Provider>
  );
}

export function useHoverCard() {
  return useContext(TooltipContext) ?? { open: false, setOpen: () => {} };
}
