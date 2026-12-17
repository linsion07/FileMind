import { useEffect, useLayoutEffect, useRef } from "react";
import { toast, useAppStore } from "@/store/app";
import { useDeviceStore } from "@/store/devices";
import { useResolvedTheme } from "@/hooks/useResolvedTheme";
import { formatBytes } from "@/lib/format";
import { onCacheGrowth } from "@/services/cleanup";
import { CommandPalette, Sidebar, TitleBar, Toolbar } from "@/components/layout";
import { ToastViewport } from "@/components/ui";
import {
  animateFromTo,
  animateTo,
  motionDistance,
  motionDuration,
  type MotionHandle,
} from "@/motion";
import Overview from "@/pages/Overview";
import Files from "@/pages/Files";
import SearchPage from "@/pages/Search";
import AIAssistant from "@/pages/AIAssistant";
import ActivityPage from "@/pages/Activity";
import Categories from "@/pages/Categories";
import Cache from "@/pages/Cache";
import Duplicates from "@/pages/Duplicates";
import Space from "@/pages/Space";
import Disk from "@/pages/Disk";
import Nas from "@/pages/Nas";
import Settings from "@/pages/Settings";
import Help from "@/pages/Help";

function Page({ route }: { route: string }) {
  switch (route) {
    case "overview":
      return <Overview />;
    case "assistant":
      return <AIAssistant />;
    case "files":
      return <Files />;
    case "search":
      return <SearchPage />;
    case "activity":
      return <ActivityPage />;
    case "categories":
      return <Categories />;
    case "cache":
      return <Cache />;
    case "duplicates":
      return <Duplicates />;
    case "space":
      return <Space />;
    case "nas":
      return <Nas />;
    case "settings":
      return <Settings />;
    case "help":
      return <Help />;
    default:
      if (route.startsWith("device:")) {
        return <Disk deviceId={route.slice("device:".length)} />;
      }
      return <Overview />;
  }
}

export default function App() {
  const route = useAppStore((state) => state.route);
  const resolvedTheme = useResolvedTheme();
  const reducedMotion = useAppStore((state) => state.reducedMotion);
  const motionEnabled = useAppStore((state) => state.motionEnabled);
  const setCommandOpen = useAppStore((state) => state.setCommandOpen);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const handle = useRef<MotionHandle | null>(null);
  const sequence = useRef(0);
  const previousRoute = useRef(route);

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
    document.documentElement.style.colorScheme = resolvedTheme;
  }, [resolvedTheme]);

  useEffect(() => {
    document.documentElement.dataset.reducedMotion = String(reducedMotion);
  }, [reducedMotion]);

  useEffect(() => {
    document.documentElement.dataset.motion = motionEnabled ? "on" : "off";
  }, [motionEnabled]);

  useEffect(() => {
    let active = true;
    let notified = false;
    let unlisten: (() => void) | undefined;
    void onCacheGrowth(({ scanning, report, error }) => {
      if (!active || scanning || !report || error) return;
      const bytes = report.changes.newBytes + report.changes.grownBytes;
      if (bytes < 512 * 1024 * 1024) {
        notified = false;
      } else if (!notified && document.visibilityState === "visible") {
        notified = true;
        toast("C 盘缓存增长", `已观察到 ${formatBytes(bytes)} 的近期增长，可在「缓存清理」查看来源。`);
      }
    }).then((dispose) => {
      if (active) unlisten = dispose;
      else dispose();
    }).catch(() => {});
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandOpen(!useAppStore.getState().commandOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setCommandOpen]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [route]);

  // 设备轮询：窗口可见时每 10s 刷新真实卷列表，最小化/隐藏时暂停
  useEffect(() => {
    const refresh = () => void useDeviceStore.getState().refresh();
    refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, 10000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  // 页面过渡：轻微位移 + 透明度 + 弹簧；连续切换时从当前值继续，不阻塞操作
  useLayoutEffect(() => {
    const element = pageRef.current;
    const changed = previousRoute.current !== route;
    previousRoute.current = route;
    if (!element || !changed) return;

    const token = ++sequence.current;
    const previous = handle.current;
    previous?.cancel();
    const clear = () => {
      if (sequence.current === token) handle.current = null;
    };

    if (previous) {
      handle.current = animateTo(
        element,
        { opacity: 1, translateY: 0 },
        { duration: motionDuration.normal },
        { onFinish: clear, onCancel: clear },
      );
      return;
    }

    void animateFromTo(
      element,
      { opacity: 0, translateY: motionDistance.md },
      { opacity: 1, translateY: 0 },
      { type: "spring", preset: "page" },
      { onFinish: clear, onCancel: clear },
    ).then((result) => {
      if (sequence.current === token) handle.current = result;
    });
  }, [route]);

  useEffect(
    () => () => {
      handle.current?.cancel();
    },
    [],
  );

  return (
    <div className="flex h-full min-h-0 flex-col bg-app">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <Toolbar />
          <main ref={scrollRef} className="scroll-thin min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
            <div className="mx-auto w-full max-w-[1480px] px-5 py-5 xl:px-6">
              <div ref={pageRef}>
                <Page route={route} />
              </div>
            </div>
          </main>
        </div>
      </div>
      <CommandPalette />
      <ToastViewport />
    </div>
  );
}
