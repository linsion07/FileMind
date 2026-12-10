import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Cable,
  CircleCheck,
  Eraser,
  FolderOpen,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Usb,
} from "lucide-react";
import { PageHeader } from "@/components/layout";
import {
  Badge,
  Button,
  IconButton,
  Panel,
  PanelHeader,
  Progress,
  Segmented,
} from "@/components/ui";
import { SegmentedBar } from "@/components/charts";
import { FileGlyph } from "@/components/fileIcons";
import {
  categories,
  deviceFiles,
  deviceFolders,
  devices,
  recentChanges,
} from "@/data/mock";
import { cn } from "@/lib/utils";
import { AnimatedNumber } from "@/motion";
import { isDesktop, listVolumes, type VolumeInfo } from "@/services/system";
import { toast, useAppStore } from "@/store/app";

const BYTES_PER_GB = 1024 ** 3;

export default function Disk({ deviceId }: { deviceId: string }) {
  const navigate = useAppStore((state) => state.navigate);
  const device = devices.find((entry) => entry.id === deviceId) ?? devices[0];
  const [tab, setTab] = useState<"folders" | "files" | "changes">("folders");
  const [refreshing, setRefreshing] = useState(false);
  const [volumes, setVolumes] = useState<VolumeInfo[]>([]);

  useEffect(() => {
    if (!isDesktop) return;
    let alive = true;
    listVolumes()
      .then((next) => {
        if (alive) setVolumes(next);
      })
      .catch(() => {
        if (alive) setVolumes([]);
      });
    return () => {
      alive = false;
    };
  }, []);

  const real = useMemo(
    () =>
      volumes.find(
        (volume) =>
          volume.mount.toUpperCase() === device.mount.toUpperCase() && volume.totalBytes > 0,
      ) ?? null,
    [volumes, device.mount],
  );

  const totalGB = real ? real.totalBytes / BYTES_PER_GB : device.totalGB;
  const usedGB = real ? real.usedBytes / BYTES_PER_GB : device.usedGB;
  const freeGB = real ? real.freeBytes / BYTES_PER_GB : device.totalGB - device.usedGB;
  const percent = totalGB > 0 ? (usedGB / totalGB) * 100 : 0;
  const isExternal = real ? real.kind === "external" : device.kind === "external";
  const isNas = !real && device.kind === "nas";

  const segments = useMemo(
    () =>
      categories.slice(0, 6).map((category) => ({
        label: category.name,
        value: Number((category.sizeGB * (usedGB / 1020.4)).toFixed(1)),
        color: category.color,
      })),
    [usedGB],
  );

  const refresh = () => {
    if (!isDesktop) {
      setRefreshing(true);
      window.setTimeout(() => {
        setRefreshing(false);
        toast("容量信息已刷新", `${device.name} 的演示快照已更新。`, "success");
      }, 700);
      return;
    }
    setRefreshing(true);
    listVolumes()
      .then((next) => {
        setVolumes(next);
        const matched = next.find(
          (volume) => volume.mount.toUpperCase() === device.mount.toUpperCase(),
        );
        toast(
          "容量信息已刷新",
          matched
            ? `${matched.name} 已读取真实容量数据。`
            : `${device.mount} 未检测到真实卷，当前展示演示数据。`,
          matched ? "success" : "warning",
        );
      })
      .catch((error: unknown) => {
        toast("刷新失败", error instanceof Error ? error.message : String(error), "danger");
      })
      .finally(() => setRefreshing(false));
  };

  const folders = useMemo(() => deviceFolders[device.id] ?? [], [device.id]);
  const files = useMemo(() => deviceFiles[device.id] ?? [], [device.id]);
  const changes = useMemo(
    () => recentChanges.filter((change) => change.path.startsWith(device.mount)),
    [device.mount],
  );

  return (
    <div className="space-y-3.5">
      <PageHeader
        title={device.name}
        subtitle={device.note}
        actions={
          <>
            <IconButton label="刷新容量信息" icon={<RefreshCw className={refreshing ? "animate-spin" : undefined} />} onClick={refresh} />
            <Button variant="outline" icon={<FolderOpen />} onClick={() => navigate("files")}>
              浏览文件
            </Button>
            <Button
              variant="primary"
              icon={<Eraser />}
              onClick={() => navigate("cache")}
            >
              清理空间
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <Panel className="xl:col-span-8">
          <div className="flex flex-wrap items-start justify-between gap-3 px-4 pt-3.5">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-[9px] border border-line bg-panel-alt text-ink-2">
                {isExternal ? <Usb className="size-[18px]" /> : <HardDrive className="size-[18px]" />}
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[13px] font-semibold text-ink">{device.mount}</span>
                  <Badge tone={real ? "success" : "neutral"} dot>
                    {real ? "真实数据" : "演示数据"}
                  </Badge>
                </div>
                <div className="mt-0.5 text-[11px] text-ink-3">
                  {real ? real.fileSystem || "未知文件系统" : device.fileSystem} · {totalGB.toFixed(1)} GB
                  {isExternal ? " · 可移动设备" : isNas ? " · 网络位置（演示）" : real ? " · 本机" : " · 演示设备"}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 text-[10.5px] text-ink-3">
              <CircleCheck className="size-3" />
              {real ? "只读读取 · 未修改任何文件" : "演示数据 · 非真实容量"}
            </div>
          </div>

          <div className="px-4 pt-4">
            <div className="flex items-baseline justify-between">
              <div className="flex items-baseline gap-1.5">
                <span className="num text-[32px] font-semibold leading-9 tracking-[-0.03em] text-ink">
                  <AnimatedNumber value={usedGB} format={(next) => next.toFixed(1)} />
                </span>
                <span className="text-xs text-ink-3">GB / {totalGB.toFixed(1)} GB</span>
              </div>
              <span className="text-[11px] text-ink-2">
                可用 <AnimatedNumber value={freeGB} format={(next) => next.toFixed(1)} /> GB
              </span>
            </div>
            <Progress value={percent} height={8} className="mt-2.5" tone={percent > 85 ? "warning" : "brand"} />
            <div className="mt-4 mb-2 flex items-center justify-between">
              <span className="text-[11px] font-medium text-ink-2">文件类型分布（演示 · 尚未接入真实扫描）</span>
              <span className="text-[10.5px] text-ink-3">
                已用 <AnimatedNumber value={percent} format={(next) => next.toFixed(1)} />%
              </span>
            </div>
            <SegmentedBar height={7} segments={segments} className="mb-3" />
          </div>

          <div className="mt-2 grid grid-cols-2 border-t border-line-soft sm:grid-cols-4">
            <Cell label="健康状态" value="尚未接入" note="需接入 SMART 只读接口" />
            <Cell label="碎片化" value="—" note="尚未接入" divider />
            <Cell label="本月写入" value="—" note="尚未接入" divider />
            <Cell label="温度 / 状态" value="—" note="尚未接入" divider />
          </div>
        </Panel>

        <Panel className="flex flex-col xl:col-span-4">
          <PanelHeader
            title="快捷操作"
            subtitle="针对该设备的常用维护任务"
            actions={<Badge tone="neutral">演示</Badge>}
          />
          <div className="flex-1 space-y-1 px-2 pb-2">
            <QuickAction
              icon={isNas ? <Cable /> : <ShieldCheck />}
              title={isNas ? "检查连接与协议" : "设备健康检查"}
              description="尚未接入真实 SMART 读取"
              onClick={() => toast("尚未接入", "设备健康检查需后续接入 SMART 只读接口。", "warning")}
            />
            <QuickAction
              icon={<Eraser />}
              title="清理该设备缓存"
              description="前往缓存清理页（演示数据）"
              onClick={() => navigate("cache")}
            />
            <QuickAction
              icon={<FolderOpen />}
              title="浏览目录结构"
              description="打开文件管理器并定位根目录"
              onClick={() => navigate("files")}
            />
          </div>
          <div className="border-t border-line-soft px-4 py-2.5">
            <div className="flex items-center justify-between text-[10.5px] text-ink-3">
              <span>挂载路径</span>
              <span className="truncate pl-3 font-medium text-ink-2">{device.mount}</span>
            </div>
          </div>
        </Panel>
      </div>

      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft px-4 py-2.5">
          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              { value: "folders", label: "占用目录" },
              { value: "files", label: "大文件" },
              { value: "changes", label: "最近变化" },
            ]}
            size="sm"
          />
          <span className="text-[10.5px] text-ink-3">以下目录 / 大文件 / 变化为演示数据 · 尚未接入真实索引</span>
        </div>

        {tab === "folders" ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse">
              <thead>
                <tr className="border-b border-line-soft bg-panel-alt/60 text-[10.5px] text-ink-3">
                  <th className="px-4 py-1.5 text-left font-medium">目录</th>
                  <th className="px-3 py-1.5 text-right font-medium">文件数</th>
                  <th className="px-3 py-1.5 text-right font-medium">大小</th>
                  <th className="px-3 py-1.5 text-right font-medium">变化</th>
                  <th className="w-[120px] px-4 py-1.5 text-left font-medium">占比</th>
                </tr>
              </thead>
              <tbody>
                {folders.map((folder) => (
                  <tr key={folder.path} className="hover-row border-b border-line-soft last:border-0">
                    <td className="px-4 py-1.5">
                      <div className="text-[12px] text-ink">{folder.name}</div>
                      <div className="truncate text-[10px] text-ink-3">{folder.path}</div>
                    </td>
                    <td className="num px-3 py-1.5 text-right text-[11px] text-ink-2">{folder.files.toLocaleString("en-US")}</td>
                    <td className="num px-3 py-1.5 text-right text-[11.5px] text-ink">{folder.sizeGB.toFixed(1)} GB</td>
                    <td className="num px-3 py-1.5 text-right text-[11px] text-ink-3">{folder.delta}</td>
                    <td className="px-4 py-1.5">
                      <div className="flex items-center gap-2">
                        <Progress value={totalGB > 0 ? (folder.sizeGB / totalGB) * 100 : 0} height={4} tone="neutral" />
                        <span className="num w-9 text-right text-[10px] text-ink-3">
                          {totalGB > 0 ? ((folder.sizeGB / totalGB) * 100).toFixed(1) : "0.0"}%
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {tab === "files" ? (
          <div className="divide-y divide-line-soft">
            {files.map((file) => (
              <div key={file.id} className="flex items-center gap-2.5 px-4 py-2">
                <FileGlyph kind={file.kind} size={26} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12px] text-ink">{file.name}</div>
                  <div className="truncate text-[10px] text-ink-3">{file.path}</div>
                </div>
                <div className="num w-[70px] text-right text-[11.5px] text-ink">{file.sizeGB.toFixed(2)} GB</div>
                <div className="hidden w-[86px] text-right text-[10.5px] text-ink-3 sm:block">{file.lastUsed}</div>
                <Button size="sm" variant="ghost" onClick={() => navigate("duplicates")}>
                  <ArrowRight className="size-3" />
                </Button>
              </div>
            ))}
            {files.length === 0 ? (
              <div className="px-4 py-10 text-center text-[11.5px] text-ink-3">该设备暂无大文件记录。</div>
            ) : null}
          </div>
        ) : null}

        {tab === "changes" ? (
          <div className="divide-y divide-line-soft">
            {changes.slice(0, 6).map((change) => (
              <div key={change.id} className="flex items-center gap-2.5 px-4 py-2">
                <FileGlyph kind={change.kind} size={26} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12px] text-ink">{change.name}</div>
                  <div className="truncate text-[10px] text-ink-3">{change.path}</div>
                </div>
                <Badge
                  tone={change.type === "删除" ? "danger" : change.type === "新增" ? "success" : "neutral"}
                  className="h-[18px] text-[10px]"
                >
                  {change.type}
                </Badge>
                <div className="w-[86px] text-right text-[10.5px] text-ink-3">{change.time}</div>
              </div>
            ))}
            {changes.length === 0 ? (
              <div className="px-4 py-10 text-center text-[11.5px] text-ink-3">该设备最近没有文件变化记录。</div>
            ) : null}
          </div>
        ) : null}
      </Panel>
    </div>
  );
}

function Cell({ label, value, note, divider }: { label: string; value: string; note: string; divider?: boolean }) {
  return (
    <div className={cn("px-4 py-2.5", divider && "border-l border-line-soft")}>
      <div className="text-[10px] text-ink-3">{label}</div>
      <div className="num mt-0.5 text-[13px] font-medium text-ink">{value}</div>
      <div className="text-[10px] text-ink-3">{note}</div>
    </div>
  );
}

function QuickAction({
  icon,
  title,
  description,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-2.5 rounded-[6px] px-2 py-2 text-left transition-colors duration-150 hover:bg-hover"
    >
      <span className="flex size-7 shrink-0 items-center justify-center rounded-[6px] border border-line bg-panel-alt text-ink-2 [&>svg]:size-3.5">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12px] font-medium text-ink">{title}</span>
        <span className="block truncate text-[10.5px] text-ink-3">{description}</span>
      </span>
      <ArrowRight className="size-3 text-ink-3" />
    </button>
  );
}
