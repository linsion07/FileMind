export function formatBytes(bytes: number, digits = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, i);
  const fixed = i === 0 ? value.toFixed(0) : value.toFixed(value >= 100 ? 0 : digits);
  return `${fixed} ${units[i]}`;
}

/** Storage sizes in the mock layer are expressed in GB. */
export function formatGB(gb: number, digits = 1): string {
  if (gb >= 1024) {
    const tb = gb / 1024;
    return `${tb.toFixed(tb >= 100 ? 0 : digits)} TB`;
  }
  return `${gb.toFixed(gb >= 100 ? 0 : digits)} GB`;
}

export function splitSize(gb: number): { value: string; unit: string } {
  if (gb >= 1024) {
    const tb = gb / 1024;
    return { value: tb.toFixed(tb >= 100 ? 0 : 2), unit: "TB" };
  }
  return { value: gb.toFixed(gb >= 100 ? 0 : 1), unit: "GB" };
}

export function formatNumber(n: number): string {
  return new Intl.NumberFormat("zh-CN").format(n);
}

export function formatPercent(value: number, digits = 1): string {
  return `${value.toFixed(digits)}%`;
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}
