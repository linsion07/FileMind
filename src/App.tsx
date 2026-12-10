import { useEffect, useRef } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useAppStore } from "@/store/app";
import { useResolvedTheme } from "@/hooks/useResolvedTheme";
import { CommandPalette, Sidebar, TitleBar, Toolbar } from "@/components/layout";
import { ToastViewport } from "@/components/ui";
import Overview from "@/pages/Overview";
import Files from "@/pages/Files";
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
    case "disk-c":
      return <Disk deviceId="disk-c" />;
    case "disk-d":
      return <Disk deviceId="disk-d" />;
    case "external":
      return <Disk deviceId="external" />;
    case "nas":
      return <Nas />;
    case "settings":
      return <Settings />;
    case "help":
      return <Help />;
    default:
      return <Overview />;
  }
}

export default function App() {
  const route = useAppStore((state) => state.route);
  const resolvedTheme = useResolvedTheme();
  const reducedMotion = useAppStore((state) => state.reducedMotion);
  const setCommandOpen = useAppStore((state) => state.setCommandOpen);
  const reduce = useReducedMotion();
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
    document.documentElement.style.colorScheme = resolvedTheme;
  }, [resolvedTheme]);

  useEffect(() => {
    document.documentElement.dataset.reducedMotion = String(reducedMotion);
  }, [reducedMotion]);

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

  return (
    <div className="flex h-full min-h-0 flex-col bg-app">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <Toolbar />
          <main ref={scrollRef} className="scroll-thin min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-[1480px] px-5 py-5 xl:px-6">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={route}
                  initial={reduce ? false : { opacity: 0, y: 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduce ? undefined : { opacity: 0, y: -3 }}
                  transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
                >
                  <Page route={route} />
                </motion.div>
              </AnimatePresence>
            </div>
          </main>
        </div>
      </div>
      <CommandPalette />
      <ToastViewport />
    </div>
  );
}
