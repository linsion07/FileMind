import { useEffect, useState } from "react";
import { useAppStore } from "@/store/app";

export function useResolvedTheme(): "light" | "dark" {
  const theme = useAppStore((state) => state.theme);
  const [systemDark, setSystemDark] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches,
  );

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  if (theme === "system") return systemDark ? "dark" : "light";
  return theme;
}

export function useChartColors() {
  const resolved = useResolvedTheme();
  const dark = resolved === "dark";
  return {
    dark,
    brand: dark ? "#6B86FF" : "#315CFD",
    brandSoft: dark ? "#26325A" : "#DDE5FF",
    text: dark ? "#A1A1AA" : "#71717A",
    muted: dark ? "#6F6F76" : "#A1A1AA",
    grid: dark ? "#242423" : "#EFEFEE",
    panel: dark ? "#1A1A19" : "#FFFFFF",
    series: dark
      ? ["#6B86FF", "#5B7CFF", "#8FA4FF", "#B4C2FF", "#8A8A93", "#C7C7CC"]
      : ["#315CFD", "#7C93F8", "#9AAAF3", "#B8C2E8", "#8A8A93", "#C7C7CC"],
  };
}
