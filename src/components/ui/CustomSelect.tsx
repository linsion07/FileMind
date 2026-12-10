import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/app";
import { useMotionAdapter, usePresence, type FluidMotionAdapter } from "./motion";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export interface SelectOption<T extends string = string> {
  value: T;
  /** 主标题 */
  label: string;
  /** 副标题，用于补充说明（模型能力、设备容量等） */
  subtitle?: string;
  /** 前置图标，例如模型图标 */
  icon?: ReactNode;
  /** 额外的搜索关键词 */
  keywords?: string[];
  disabled?: boolean;
}

export interface CustomSelectProps<T extends string = string> {
  value: T;
  onChange: (value: T) => void;
  options: SelectOption<T>[];
  placeholder?: string;
  /** 无可见标签时提供，用于无障碍朗读 */
  ariaLabel?: string;
  id?: string;
  size?: "sm" | "md";
  variant?: "outline" | "ghost";
  searchable?: boolean;
  searchPlaceholder?: string;
  disabled?: boolean;
  /** 菜单与触发器的对齐方向 */
  align?: "start" | "end";
  className?: string;
  menuClassName?: string;
  minMenuWidth?: number;
  maxMenuHeight?: number;
  emptyText?: string;
  /** 覆盖全局 FluidMotion 适配器 */
  motion?: FluidMotionAdapter;
}

interface MenuPosition {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  listMaxHeight: number;
  placement: "bottom" | "top";
}

const VIEWPORT_MARGIN = 8;
const TRIGGER_GAP = 4;

function matchesQuery(option: SelectOption<string>, query: string): boolean {
  if (!query) return true;
  const haystack = [option.label, option.subtitle ?? "", ...(option.keywords ?? [])]
    .join(" ")
    .toLowerCase();
  return haystack.includes(query);
}

function isSamePosition(a: MenuPosition | null, b: MenuPosition): boolean {
  return (
    !!a &&
    a.top === b.top &&
    a.bottom === b.bottom &&
    a.left === b.left &&
    a.width === b.width &&
    a.listMaxHeight === b.listMaxHeight &&
    a.placement === b.placement
  );
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export function CustomSelect<T extends string = string>({
  value,
  onChange,
  options,
  placeholder = "请选择",
  ariaLabel,
  id,
  size = "md",
  variant = "outline",
  searchable = false,
  searchPlaceholder = "搜索",
  disabled = false,
  align = "start",
  className,
  menuClassName,
  minMenuWidth = 160,
  maxMenuHeight = 264,
  emptyText = "无匹配结果",
  motion,
}: CustomSelectProps<T>) {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const listboxId = `${uid}-listbox`;
  const optionId = (index: number) => `${uid}-option-${index}`;

  const reducedMotion = useAppStore((state) => state.reducedMotion);
  const adapter = useMotionAdapter(motion);
  const duration = reducedMotion ? 0 : adapter.duration;

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const focusPending = useRef(false);

  const [open, setOpen] = useState(false);
  const [entered, setEntered] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [position, setPosition] = useState<MenuPosition | null>(null);

  const mounted = usePresence(open, duration);
  const selected = options.find((option) => option.value === value) ?? null;

  const filtered = useMemo(() => {
    const q = searchable ? query.trim().toLowerCase() : "";
    return q ? options.filter((option) => matchesQuery(option, q)) : options;
  }, [options, query, searchable]);

  const enabledIndexes = useMemo(
    () => filtered.flatMap((option, index) => (option.disabled ? [] : [index])),
    [filtered],
  );

  /* ---------- 定位与边缘检测 ---------- */

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!trigger || !menu) return;

    const rect = trigger.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    const width = Math.max(rect.width, minMenuWidth);
    const spaceBelow = viewportHeight - rect.bottom - TRIGGER_GAP - VIEWPORT_MARGIN;
    const spaceAbove = rect.top - TRIGGER_GAP - VIEWPORT_MARGIN;
    const naturalHeight = menu.offsetHeight;

    const placement: "bottom" | "top" =
      naturalHeight > spaceBelow && spaceAbove > spaceBelow ? "top" : "bottom";
    const available = Math.max(placement === "bottom" ? spaceBelow : spaceAbove, 96);
    const listMaxHeight = Math.max(96, Math.min(maxMenuHeight, available - (searchable ? 33 : 0)));

    const rawLeft = align === "end" ? rect.right - width : rect.left;
    const left = Math.min(
      Math.max(VIEWPORT_MARGIN, rawLeft),
      Math.max(VIEWPORT_MARGIN, viewportWidth - width - VIEWPORT_MARGIN),
    );

    const next: MenuPosition = {
      left,
      width,
      listMaxHeight,
      placement,
      ...(placement === "bottom"
        ? { top: rect.bottom + TRIGGER_GAP }
        : { bottom: viewportHeight - rect.top + TRIGGER_GAP }),
    };

    setPosition((prev) => (isSamePosition(prev, next) ? prev : next));
  }, [align, maxMenuHeight, minMenuWidth, searchable]);

  useLayoutEffect(() => {
    if (!mounted || !open) return;
    updatePosition();
  }, [mounted, open, filtered.length, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const handle = () => updatePosition();
    window.addEventListener("scroll", handle, true);
    window.addEventListener("resize", handle);
    return () => {
      window.removeEventListener("scroll", handle, true);
      window.removeEventListener("resize", handle);
    };
  }, [open, updatePosition]);

  /* ---------- 进出场 ---------- */

  useEffect(() => {
    if (!open || !mounted) {
      setEntered(false);
      return;
    }
    let second = 0;
    const first = window.requestAnimationFrame(() => {
      second = window.requestAnimationFrame(() => setEntered(true));
    });
    return () => {
      window.cancelAnimationFrame(first);
      window.cancelAnimationFrame(second);
    };
  }, [open, mounted]);

  useEffect(() => {
    if (!open || !mounted || !searchable || !position) return;
    if (!focusPending.current) return;
    focusPending.current = false;
    searchRef.current?.focus({ preventScroll: true });
  }, [open, mounted, searchable, position]);

  useEffect(() => {
    if (!open || !mounted) return;
    const node = menuRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    node?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open, mounted]);

  /* ---------- 开关与选择 ---------- */

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) {
      window.requestAnimationFrame(() => triggerRef.current?.focus());
    }
  }, []);

  const openMenu = useCallback(() => {
    if (disabled) return;
    setQuery("");
    const index = options.findIndex((option) => option.value === value);
    setActiveIndex(index >= 0 ? index : 0);
    setEntered(false);
    focusPending.current = searchable;
    setOpen(true);
  }, [disabled, options, searchable, value]);

  const select = useCallback(
    (option: SelectOption<T>) => {
      if (option.disabled) return;
      if (option.value !== value) onChange(option.value);
      close(true);
    },
    [close, onChange, value],
  );

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      close(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [open, close]);

  /* ---------- 键盘 ---------- */

  const move = (delta: number) => {
    if (!enabledIndexes.length) return;
    const current = enabledIndexes.indexOf(activeIndex);
    const next =
      current === -1
        ? delta > 0
          ? 0
          : enabledIndexes.length - 1
        : (current + delta + enabledIndexes.length) % enabledIndexes.length;
    setActiveIndex(enabledIndexes[next]);
  };

  const handleKeyDown = (event: ReactKeyboardEvent) => {
    if (disabled) return;

    if (!open) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openMenu();
      }
      return;
    }

    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        move(1);
        break;
      case "ArrowUp":
        event.preventDefault();
        move(-1);
        break;
      case "Home":
        event.preventDefault();
        if (enabledIndexes.length) setActiveIndex(enabledIndexes[0]);
        break;
      case "End":
        event.preventDefault();
        if (enabledIndexes.length) setActiveIndex(enabledIndexes[enabledIndexes.length - 1]);
        break;
      case "Enter": {
        event.preventDefault();
        const option = filtered[activeIndex];
        if (option) select(option);
        break;
      }
      case " ": {
        if (searchable) break;
        event.preventDefault();
        const option = filtered[activeIndex];
        if (option) select(option);
        break;
      }
      case "Escape":
        event.preventDefault();
        event.nativeEvent.stopPropagation();
        close(true);
        break;
      case "Tab":
        close(false);
        break;
      default:
        break;
    }
  };

  const onSearchChange = (next: string) => {
    setQuery(next);
    const q = next.trim().toLowerCase();
    const list = q ? options.filter((option) => matchesQuery(option, q)) : options;
    const first = list.findIndex((option) => !option.disabled);
    setActiveIndex(first >= 0 ? first : 0);
  };

  /* ---------- 渲染 ---------- */

  const activeOption = filtered[activeIndex];
  const activeId = open && activeOption ? optionId(activeIndex) : undefined;

  const motionOutput = adapter.resolve({
    phase: open && entered ? "open" : "closed",
    placement: position?.placement ?? "bottom",
    reducedMotion,
  });

  const positionStyle: CSSProperties = position
    ? {
        left: position.left,
        width: position.width,
        ...(position.placement === "bottom"
          ? { top: position.top }
          : { bottom: position.bottom, top: "auto" }),
      }
    : { top: -9999, left: -9999 };

  const origin =
    (position?.placement ?? "bottom") === "top" ? "bottom" : "top";
  const originX = align === "end" ? "right" : "left";

  const dense = size === "sm";

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        id={id}
        role={searchable ? undefined : "combobox"}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={!searchable ? activeId : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        data-state={open ? "open" : "closed"}
        onClick={() => (open ? close(true) : openMenu())}
        onKeyDown={handleKeyDown}
        className={cn(
          "group inline-flex items-center text-left transition-colors duration-150 disabled:pointer-events-none disabled:opacity-45",
          dense
            ? "h-6 gap-1 rounded-[5px] px-1.5 text-[10.5px]"
            : "h-8 gap-1.5 rounded-[7px] px-2.5 text-[13px]",
          variant === "outline"
            ? "border border-line bg-panel text-ink hover:border-line-strong data-[state=open]:border-line-strong"
            : "border border-transparent bg-transparent text-ink-2 hover:border-line hover:bg-panel-alt hover:text-ink data-[state=open]:border-line data-[state=open]:bg-panel-alt data-[state=open]:text-ink",
          className,
        )}
      >
        {selected?.icon ? (
          <span className="shrink-0 text-ink-2 [&>svg]:size-3.5">{selected.icon}</span>
        ) : null}
        <span className={cn("min-w-0 flex-1 truncate", !selected && "text-ink-3")}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          className={cn(
            "size-3.5 shrink-0 text-ink-3 transition-transform duration-150",
            open && "rotate-180",
          )}
          strokeWidth={1.8}
        />
      </button>

      {mounted
        ? createPortal(
            <div
              ref={menuRef}
              {...motionOutput.data}
              className={cn(
                "fixed z-[75] flex flex-col overflow-hidden",
                motionOutput.className,
                menuClassName,
              )}
              style={{
                ...positionStyle,
                ...motionOutput.style,
                ["--fm-origin" as string]: `${origin} ${originX}`,
              }}
              onKeyDown={handleKeyDown}
            >
              {searchable ? (
                <div className="fm-menu-search flex h-8 shrink-0 items-center gap-1.5 border-b border-line-soft px-2.5">
                  <Search className="size-3.5 shrink-0 text-ink-3" />
                  <input
                    ref={searchRef}
                    value={query}
                    onChange={(event) => onSearchChange(event.target.value)}
                    placeholder={searchPlaceholder}
                    role="combobox"
                    aria-expanded
                    aria-controls={listboxId}
                    aria-activedescendant={activeId}
                    aria-autocomplete="list"
                    aria-label={ariaLabel ? `搜索${ariaLabel}` : "搜索选项"}
                    className="h-full w-full min-w-0 bg-transparent text-[12.5px] text-ink placeholder:text-ink-3 focus:outline-none"
                  />
                </div>
              ) : null}

              <ul
                id={listboxId}
                role="listbox"
                aria-label={ariaLabel}
                className="scroll-thin min-h-0 flex-1 overflow-y-auto p-1"
                style={{ maxHeight: position?.listMaxHeight ?? maxMenuHeight }}
              >
                {filtered.length === 0 ? (
                  <li role="presentation" className="px-2 py-3 text-center text-[11px] text-ink-3">
                    {emptyText}
                  </li>
                ) : (
                  filtered.map((option, index) => {
                    const isSelected = option.value === value;
                    const isActive = index === activeIndex;
                    return (
                      <li
                        key={option.value}
                        id={optionId(index)}
                        role="option"
                        data-index={index}
                        aria-selected={isSelected}
                        aria-disabled={option.disabled || undefined}
                        onMouseEnter={() => setActiveIndex(index)}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => select(option)}
                        className={cn(
                          "flex cursor-default items-start gap-2 rounded-[5px] px-2 transition-colors duration-100",
                          dense ? "py-1" : "py-1.5",
                          isActive ? "bg-hover" : "bg-transparent",
                          option.disabled && "pointer-events-none opacity-40",
                        )}
                      >
                        {option.icon ? (
                          <span className="mt-px shrink-0 text-ink-2 [&>svg]:size-3.5">{option.icon}</span>
                        ) : null}
                        <span className="min-w-0 flex-1">
                          <span
                            className={cn(
                              "block truncate leading-4",
                              dense ? "text-[11.5px]" : "text-[12.5px]",
                              isSelected || isActive ? "text-ink" : "text-ink-2",
                            )}
                          >
                            <Highlight text={option.label} query={searchable ? query : ""} />
                          </span>
                          {option.subtitle ? (
                            <span className="mt-0.5 block truncate text-[10.5px] leading-[14px] text-ink-3">
                              {option.subtitle}
                            </span>
                          ) : null}
                        </span>
                        {isSelected ? (
                          <Check className="mt-px size-3.5 shrink-0 text-ink" strokeWidth={2} />
                        ) : null}
                      </li>
                    );
                  })
                )}
              </ul>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Search highlight                                                    */
/* ------------------------------------------------------------------ */

function Highlight({ text, query }: { text: string; query: string }) {
  const needle = query.trim();
  if (!needle) return <>{text}</>;
  const index = text.toLowerCase().indexOf(needle.toLowerCase());
  if (index === -1) return <>{text}</>;
  return (
    <>
      {text.slice(0, index)}
      <span className="rounded-[2px] bg-active text-ink">
        {text.slice(index, index + needle.length)}
      </span>
      {text.slice(index + needle.length)}
    </>
  );
}
