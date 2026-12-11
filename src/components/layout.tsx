import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Command,
  Layers2,
  Minimize2,
  PanelLeft,
  RefreshCw,
  Search,
  Square,
  X,
} from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAppStore, toast } from "@/store/app";
import { useDeviceStore } from "@/store/devices";
import { cn } from "@/lib/utils";
import {
  buildAllNavItems,
  buildNavGroups,
  footerItems,
  getRouteMeta,
  type NavItem,
  type RouteId,
} from "@/navigation";
import { APP_VERSION } from "@/lib/appInfo";
import { Badge } from "@/components/ui";
import {
  animateFromTo,
  animateTo,
  motionDistance,
  motionDuration,
  motionEasing,
  motionScale,
  useLayerMotion,
  type MotionHandle,
  type PresenceMotion,
} from "@/motion";
import {
  closeWindow,
  minimizeWindow,
  toggleMaximizeWindow,
} from "@/services/window";

/* ------------------------------------------------------------------ */
/* Title bar                                                           */
/* ------------------------------------------------------------------ */

export function TitleBar() {
  const goBack = useAppStore((state) => state.goBack);
  const history = useAppStore((state) => state.history);

  const handle = async (action: () => Promise<boolean>, fallback: string) => {
    const ok = await action();
    if (!ok) toast("浏览器预览模式", fallback);
  };

  return (
    <header
      data-tauri-drag-region
      className="app-drag relative z-40 flex h-10 shrink-0 items-center border-b border-line bg-sidebar pl-2 select-none"
    >
      <div className="flex items-center gap-1.5 pr-1">
        <div className="flex size-[21px] items-center justify-center rounded-[5px] bg-ink text-panel">
          <Layers2 className="size-3.5" strokeWidth={2} />
        </div>
        <span className="text-[12.5px] font-semibold tracking-[-0.01em] text-ink">FileMind</span>
        <span className="ml-0.5 rounded-[3px] border border-line-strong px-1 py-px text-[9px] font-medium leading-none text-ink-3">
          BETA
        </span>
      </div>

      <div className="mx-1.5 h-4 w-px bg-line" />

      <div className="no-drag flex items-center gap-0.5">
        <button
          type="button"
          onClick={goBack}
          disabled={!history.length}
          aria-label="后退"
          className="flex size-7 items-center justify-center rounded-[5px] text-ink-3 transition-colors hover:bg-hover hover:text-ink disabled:pointer-events-none disabled:opacity-35"
        >
          <ChevronLeft className="size-4" />
        </button>
      </div>

      <div className="pointer-events-none flex flex-1 items-center justify-center">
        <span className="text-[11px] text-ink-3">
          本机工作区 · <span className="text-ink-2">本地设备</span>
        </span>
      </div>

      <div className="no-drag flex items-center gap-2">
        <span className="hidden items-center gap-1.5 rounded-full border border-line px-2 py-[3px] text-[10px] text-ink-3 lg:inline-flex">
          <span className="size-1.5 rounded-full bg-success" />
          本地模式
        </span>
        <div className="flex h-10 items-center">
          <button
            type="button"
            aria-label="最小化"
            onClick={() => handle(minimizeWindow, "窗口最小化仅在桌面版可用。")}
            className="flex h-10 w-11 items-center justify-center text-ink-2 transition-colors hover:bg-hover"
          >
            <Minimize2 className="size-[13px]" strokeWidth={1.8} />
          </button>
          <button
            type="button"
            aria-label="最大化"
            onClick={() => handle(toggleMaximizeWindow, "窗口最大化仅在桌面版可用。")}
            className="flex h-10 w-11 items-center justify-center text-ink-2 transition-colors hover:bg-hover"
          >
            <Square className="size-[11px]" strokeWidth={1.8} />
          </button>
          <button
            type="button"
            aria-label="关闭"
            onClick={() => handle(closeWindow, "浏览器预览模式无法关闭应用窗口。")}
            className="flex h-10 w-11 items-center justify-center text-ink-2 transition-colors hover:bg-[#e81123] hover:text-white"
          >
            <X className="size-[14px]" strokeWidth={1.8} />
          </button>
        </div>
      </div>
    </header>
  );
}

/* ------------------------------------------------------------------ */
/* Sidebar                                                             */
/* ------------------------------------------------------------------ */

export function Sidebar() {
  const route = useAppStore((state) => state.route);
  const navigate = useAppStore((state) => state.navigate);
  const collapsed = useAppStore((state) => state.sidebarCollapsed);
  const groups = useAppStore((state) => state.groups);
  const toggleGroup = useAppStore((state) => state.toggleGroup);
  const volumes = useDeviceStore((state) => state.volumes);
  const loading = useDeviceStore((state) => state.loading);
  const refresh = useDeviceStore((state) => state.refresh);
  const navGroups = useMemo(() => buildNavGroups(volumes), [volumes]);

  return (
    <aside
      className={cn(
        "flex shrink-0 flex-col overflow-hidden border-r border-line bg-sidebar transition-[width] duration-[var(--motion-normal)] ease-[var(--motion-ease-standard)]",
        collapsed ? "w-16" : "w-56",
      )}
    >
      <nav className="scroll-thin flex-1 overflow-y-auto overflow-x-hidden px-2 py-2" aria-label="主导航">
        {navGroups.map((group, groupIndex) => {
          const open = groups[group.id] ?? true;
          return (
            <div key={group.id} className={cn(groupIndex > 0 && "mt-1")}>
              {collapsed ? (
                groupIndex > 0 ? <div className="mx-2 my-2 h-px bg-line" /> : null
              ) : (
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  className="group flex h-7 w-full items-center justify-between px-2 text-left"
                  aria-expanded={open}
                >
                  <span className="text-[10.5px] font-medium tracking-[0.02em] text-ink-3">
                    {group.label}
                  </span>
                  <ChevronDown
                    className={cn(
                      "size-3 text-ink-3 opacity-0 transition-transform duration-150 group-hover:opacity-100",
                      !open && "-rotate-90",
                    )}
                  />
                </button>
              )}
              <NavGroupBody open={open}>
                {group.items.map((item) => (
                  <NavRow
                    key={item.id}
                    item={item}
                    active={route === item.id}
                    collapsed={collapsed}
                    onSelect={() => navigate(item.id)}
                  />
                ))}
                {group.id === "devices" && !collapsed ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void refresh()}
                      disabled={loading}
                      className="flex h-7 w-full items-center gap-2 rounded-[5px] px-2 text-[11.5px] text-ink-3 transition-colors hover:bg-hover hover:text-ink-2 disabled:opacity-50"
                    >
                      <RefreshCw className={cn("size-3", loading && "animate-spin")} />
                      刷新设备
                    </button>
                    {!volumes.length && !loading ? (
                      <p className="px-2 pb-1 text-[10.5px] leading-relaxed text-ink-3">
                        未检测到可用卷，请确认设备已连接。
                      </p>
                    ) : null}
                  </>
                ) : null}
              </NavGroupBody>
            </div>
          );
        })}
      </nav>

      <div className="border-t border-line p-2">
        {footerItems.map((item) => (
          <NavRow
            key={item.id}
            item={item}
            active={route === item.id}
            collapsed={collapsed}
            onSelect={() => navigate(item.id)}
          />
        ))}
        <div
          className={cn(
            "mt-1 flex h-7 items-center text-[10.5px] text-ink-3",
            collapsed ? "justify-center" : "px-2",
          )}
          title={`FileMind v${APP_VERSION}`}
        >
          {collapsed ? (
            <span className="num">v{APP_VERSION.slice(0, 3)}</span>
          ) : (
            <span className="num">v{APP_VERSION} · 本地优先版</span>
          )}
        </div>
      </div>
    </aside>
  );
}

function NavGroupBody({ open, children }: { open: boolean; children: ReactNode }) {
  const [mounted, setMounted] = useState(open);
  const ref = useRef<HTMLDivElement>(null);
  const handle = useRef<MotionHandle | null>(null);
  const pendingEnter = useRef(false);
  const sequence = useRef(0);

  useLayoutEffect(() => {
    const element = ref.current;

    if (!mounted) {
      handle.current = null;
      if (open) {
        pendingEnter.current = true;
        setMounted(true);
      }
      return;
    }
    if (!element) return;

    if (open) {
      // 初始已展开（既无待播放进场也无进行中的动画）时不播放动画
      if (!pendingEnter.current && handle.current === null) return;

      const height = element.scrollHeight;
      const interrupting = !pendingEnter.current;
      const token = ++sequence.current;
      handle.current?.cancel();
      const clear = () => {
        if (sequence.current !== token) return;
        handle.current = null;
        element.style.height = "";
      };

      if (interrupting) {
        handle.current = animateTo(
          element,
          { height, opacity: 1 },
          { duration: motionDuration.normal },
          { onFinish: clear, onCancel: clear },
        );
      } else {
        pendingEnter.current = false;
        void animateFromTo(
          element,
          { height: 0, opacity: 0 },
          { height, opacity: 1 },
          { duration: motionDuration.normal },
          { onFinish: clear, onCancel: clear },
        ).then((result) => {
          if (sequence.current === token) handle.current = result;
        });
      }
      return;
    }

    const token = ++sequence.current;
    handle.current?.cancel();
    handle.current = animateTo(
      element,
      { height: 0, opacity: 0 },
      { duration: motionDuration.fast, easing: motionEasing.exit },
      {
        onFinish: () => {
          if (sequence.current === token) setMounted(false);
        },
        onCancel: () => {
          if (sequence.current === token) setMounted(false);
        },
      },
    );
  }, [open, mounted]);

  useEffect(
    () => () => {
      handle.current?.cancel();
    },
    [],
  );

  if (!mounted) return null;

  return (
    <div ref={ref} className="overflow-hidden">
      {children}
    </div>
  );
}

function NavRow({
  item,
  active,
  collapsed,
  onSelect,
}: {
  item: NavItem;
  active: boolean;
  collapsed: boolean;
  onSelect: () => void;
}) {
  const Icon = item.icon;
  return (
    <button
      type="button"
      onClick={onSelect}
      title={collapsed ? item.label : undefined}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex h-9 w-full items-center rounded-[6px] text-[13px] transition-colors duration-150",
        collapsed ? "justify-center px-0" : "gap-2.5 px-2",
        active ? "bg-active font-medium text-ink" : "text-ink-2 hover:bg-hover hover:text-ink",
      )}
    >
      <Icon
        className={cn("size-4 shrink-0", active ? "text-ink" : "text-ink-3 group-hover:text-ink-2")}
        strokeWidth={1.7}
      />
      {!collapsed ? (
        <>
          <span className="flex-1 truncate text-left">{item.label}</span>
          {item.badge ? (
            <span className="num text-[10px] font-medium text-ink-3">{item.badge}</span>
          ) : null}
          {item.meta ? (
            <span className="num text-[10px] text-ink-3">{item.meta}</span>
          ) : null}
        </>
      ) : null}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Toolbar                                                             */
/* ------------------------------------------------------------------ */

export function Toolbar() {
  const route = useAppStore((state) => state.route);
  const navigate = useAppStore((state) => state.navigate);
  const toggleSidebar = useAppStore((state) => state.toggleSidebar);
  const setCommandOpen = useAppStore((state) => state.setCommandOpen);
  const volumes = useDeviceStore((state) => state.volumes);
  const meta = getRouteMeta(route, volumes);

  return (
    <div className="flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-line bg-panel px-4">
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label="折叠侧边栏"
          data-tip="折叠侧边栏"
          className="tip no-drag flex size-7 items-center justify-center rounded-[6px] text-ink-3 transition-colors hover:bg-hover hover:text-ink"
        >
          <PanelLeft className="size-4" strokeWidth={1.7} />
        </button>
        <div className="h-4 w-px bg-line" />
        <div className="flex min-w-0 items-center gap-1.5 text-[12px]">
          <span className="text-ink-3">{meta.group}</span>
          <ChevronRight className="size-3 shrink-0 text-ink-3/70" />
          <span className="truncate font-medium text-ink">{meta.title}</span>
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setCommandOpen(true)}
          className="group flex h-7 w-[220px] items-center gap-2 rounded-[6px] border border-line bg-panel-alt px-2.5 text-left text-[12px] text-ink-3 transition-colors duration-150 hover:border-line-strong hover:text-ink-2"
        >
          <Search className="size-3.5" strokeWidth={1.8} />
          <span className="flex-1">搜索页面与功能</span>
          <span className="flex items-center gap-0.5 rounded-[4px] border border-line bg-panel px-1 py-px text-[10px] text-ink-3">
            <Command className="size-2.5" />K
          </span>
        </button>
        <div className="h-4 w-px bg-line" />
        <button
          type="button"
          onClick={() => navigate("settings")}
          className="flex size-7 items-center justify-center rounded-full border border-line bg-panel-alt text-[11px] font-semibold text-ink-2 transition-colors hover:bg-hover hover:text-ink"
          aria-label="打开设置"
          title="本地账户"
        >
          A
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Command palette                                                     */
/* ------------------------------------------------------------------ */

const paletteMotion: PresenceMotion = {
  enter: {
    from: { opacity: 0, translateY: -motionDistance.md, scale: motionScale.enter },
    to: { opacity: 1, translateY: 0, scale: 1 },
    transition: { duration: motionDuration.normal },
  },
  exit: {
    to: { opacity: 0, translateY: -motionDistance.sm, scale: motionScale.exit },
    transition: { duration: motionDuration.fast, easing: motionEasing.exit },
  },
};

export function CommandPalette() {
  const open = useAppStore((state) => state.commandOpen);
  const setOpen = useAppStore((state) => state.setCommandOpen);
  const navigate = useAppStore((state) => state.navigate);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const volumes = useDeviceStore((state) => state.volumes);
  const allNavItems = useMemo(() => buildAllNavItems(volumes), [volumes]);
  const { mounted, panelRef, backdropRef } = useLayerMotion<HTMLDivElement, HTMLButtonElement>(
    open,
    { panel: paletteMotion },
  );

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allNavItems;
    return allNavItems.filter((item) => {
      const meta = getRouteMeta(item.id, volumes);
      return (
        item.label.toLowerCase().includes(q) ||
        meta.group.toLowerCase().includes(q) ||
        meta.subtitle.toLowerCase().includes(q)
      );
    });
  }, [query, allNavItems, volumes]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  useEffect(() => {
    setIndex(0);
  }, [query]);

  if (!mounted) return null;

  const choose = (id: RouteId) => {
    navigate(id);
    setOpen(false);
  };

  return (
    <div className="fixed inset-0 z-[75] flex items-start justify-center pt-[12vh]">
      <button
        ref={backdropRef}
        type="button"
        aria-label="关闭搜索"
        className="absolute inset-0 bg-[var(--overlay)] opacity-0"
        onClick={() => setOpen(false)}
      />
      <div
        ref={panelRef}
        className="relative z-10 w-[520px] overflow-hidden rounded-[11px] border border-line bg-panel shadow-pop"
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setIndex((i) => Math.min(i + 1, results.length - 1));
          }
          if (event.key === "ArrowUp") {
            event.preventDefault();
            setIndex((i) => Math.max(i - 1, 0));
          }
          if (event.key === "Enter" && results[index]) {
            choose(results[index].id);
          }
        }}
      >
        <div className="flex items-center gap-2.5 border-b border-line px-3.5">
          <Search className="size-4 text-ink-3" strokeWidth={1.8} />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索页面、功能或设置…"
            className="h-11 flex-1 bg-transparent text-[13px] text-ink placeholder:text-ink-3 focus:outline-none"
          />
          <kbd className="rounded-[4px] border border-line bg-panel-alt px-1.5 py-0.5 text-[10px] text-ink-3">
            Esc
          </kbd>
        </div>
        <div className="scroll-thin max-h-[320px] overflow-y-auto p-1.5">
          {results.length === 0 ? (
            <div className="px-3 py-8 text-center text-xs text-ink-3">没有匹配的结果</div>
          ) : (
            results.map((item, i) => {
              const Icon = item.icon;
              const meta = getRouteMeta(item.id, volumes);
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setIndex(i)}
                  onClick={() => choose(item.id)}
                  className={cn(
                    "flex h-10 w-full items-center gap-3 rounded-[6px] px-2.5 text-left transition-colors duration-100",
                    i === index ? "bg-hover" : "hover:bg-hover/60",
                  )}
                >
                  <span className="flex size-6 items-center justify-center rounded-[5px] border border-line bg-panel-alt text-ink-2">
                    <Icon className="size-3.5" strokeWidth={1.7} />
                  </span>
                  <span className="flex-1">
                    <span className="block text-[12.5px] font-medium text-ink">{item.label}</span>
                    <span className="block text-[10.5px] text-ink-3">{meta.group} · {meta.subtitle}</span>
                  </span>
                  {i === index ? <span className="text-[10px] text-ink-3">↵</span> : null}
                </button>
              );
            })
          )}
        </div>
        <div className="flex items-center justify-between border-t border-line bg-panel-alt px-3 py-2 text-[10.5px] text-ink-3">
          <span>↑↓ 选择 · ↵ 打开</span>
          <span>{results.length} 个结果</span>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page header                                                         */
/* ------------------------------------------------------------------ */

export function PageHeader({
  title,
  subtitle,
  actions,
  demo = false,
}: {
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
  demo?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[26px] font-semibold leading-8 tracking-[-0.02em] text-ink">{title}</h1>
          {demo ? (
            <Badge tone="neutral" className="translate-y-[1px]">
              演示数据
            </Badge>
          ) : null}
        </div>
        <p className="mt-1 text-[12.5px] text-ink-2">{subtitle}</p>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-1.5">{actions}</div> : null}
    </div>
  );
}
