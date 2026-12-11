import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  CircleCheck,
  Eraser,
  FolderOpen,
  FolderSearch,
  HardDrive,
  History,
  LoaderCircle,
  RefreshCw,
  ShieldCheck,
  Unplug,
  Usb,
} from "lucide-react";
import { PageHeader } from "@/components/layout";
import { RealFilesBrowser } from "@/components/RealFilesBrowser";
import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  Panel,
  PanelHeader,
  Progress,
  Segmented,
} from "@/components/ui";
import { cn } from "@/lib/utils";
import { AnimatedNumber } from "@/motion";
import { isDesktop, listVolumes, type VolumeInfo } from "@/services/system";
import { toast, useAppStore } from "@/store/app";

const BYTES_PER_GB = 1024 ** 3;

type TabKey = "folders" | "files" | "changes";

export default function Disk({ deviceId }: { deviceId: string }) {
  const navigate = useAppStore((state) => state.navigate);
  const [tab, setTab] = useState<TabKey>("folders");
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(isDesktop);
  const [volumes, setVolumes] = useState<VolumeInfo[]>([]);

  useEffect(() => {
    if (!isDesktop) {
      setLoading(false);
      return;
    }
    let alive = true;
    listVolumes()
      .then((next) => {
        if (alive) setVolumes(next);
      })
      .catch((error: unknown) => {
        if (!alive) return;
        setVolumes([]);
        toast("读取磁盘失败", error instanceof Error ? error.message : String(error), "danger");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const volume = useMemo(() => {
    if (volumes.length === 0) return null;
    if (deviceId === "external") {
      return (
        volumes.find((entry) => entry.kind === "external" || entry.removable) ?? volumes[0]
      );
    }
    const letter = deviceId === "disk-c" ? "C" : deviceId === "disk-d" ? "D" : null;
    if (!letter) return volumes[0];
    return (
      volumes.find((entry) => entry.id.toUpperCase() === deviceId.toUpperCase()) ??
      volumes.find(
        (entry) =>
          entry.id.toUpperCase() === `${letter}:` ||
          entry.mount.toUpperCase().startsWith(`${letter}:`),
      ) ??
      volumes[0]
    );
  }, [volumes, deviceId]);

  const totalGB = volume ? volume.totalBytes / BYTES_PER_GB : 0;
  const usedGB = volume ? volume.usedBytes / BYTES_PER_GB : 0;
  const freeGB = volume ? volume.freeBytes / BYTES_PER_GB : 0;
  const percent = totalGB > 0 ? Math.min(100, (usedGB / totalGB) * 100) : 0;
  const isExternal = volume ? volume.kind === "external" || volume.removable : false;

  const refresh = () => {
    if (refreshing) return;
    if (!isDesktop) {
      toast("浏览器预览模式", "真实磁盘信息仅在桌面版可读取，请使用 npm run tauri dev。", "warning");
      return;
    }
    setRefreshing(true);
    listVolumes()
      .then((next) => {
        setVolumes(next);
        toast("设备信息已刷新", "已重新读取真实卷的容量与文件系统信息。", "success");
      })
      .catch((error: unknown) => {
        toast("刷新失败", error instanceof Error ? error.message : String(error), "danger");
      })
      .finally(() => setRefreshing(false));
  };

  if (loading) {
    return (
      <div className="space-y-3.5">
        <PageHeader
          title="设备详情"
          subtitle="正在读取本机磁盘卷信息…"
          demo={false}
          actions={
            <>
              <Badge tone="warning" dot>
                读取中
              </Badge>
              <IconButton
                label="刷新容量信息"
                icon={<RefreshCw className={refreshing ? "animate-spin" : undefined} />}
                onClick={refresh}
              />
            </>
          }
        />
        <Panel className="flex items-center justify-center gap-2 py-16 text-[12px] text-ink-3">
          <LoaderCircle className="size-4 animate-spin" />
          正在读取磁盘卷…
        </Panel>
      </div>
    );
  }

  if (!volume) {
    return (
      <div className="space-y-3.5">
        <PageHeader
          title="设备未连接"
          subtitle="未检测到可用的磁盘卷，无法展示设备详情。"
          demo={false}
          actions={
            <>
              <Badge tone="warning" dot>
                未接入
              </Badge>
              <IconButton
                label="重新读取磁盘"
                icon={<RefreshCw className={refreshing ? "animate-spin" : undefined} />}
                onClick={refresh}
              />
              <Button variant="outline" icon={<FolderOpen />} onClick={() => navigate("files")}>
                打开文件管理
              </Button>
            </>
          }
        />
        <Panel>
          <EmptyState
            icon={<Unplug />}
            title="设备未连接"
            description="请确认磁盘已接入且可访问；浏览器预览下无法读取真实卷，请使用桌面版运行。"
            action={
              <Button variant="outline" onClick={refresh}>
                重新读取
              </Button>
            }
          />
        </Panel>
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      <PageHeader
        title={volume.name || volume.mount}
        subtitle={`${volume.mount} · ${volume.fileSystem || "未知文件系统"} · 只读读取真实卷信息`}
        demo={false}
        actions={
          <>
            <Badge tone="success" dot>
              真实数据
            </Badge>
            <IconButton
              label="刷新容量信息"
              icon={<RefreshCw className={refreshing ? "animate-spin" : undefined} />}
              onClick={refresh}
            />
            <Button variant="outline" icon={<FolderOpen />} onClick={() => navigate("files")}>
              浏览文件
            </Button>
            <Button variant="primary" icon={<Eraser />} onClick={() => navigate("cache")}>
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
                  <span className="text-[13px] font-semibold text-ink">{volume.mount}</span>
                  <Badge tone="success" dot>
                    真实数据
                  </Badge>
                </div>
                <div className="mt-0.5 text-[11px] text-ink-3">
                  {volume.fileSystem || "未知文件系统"} · {totalGB.toFixed(1)} GB
                  {isExternal ? " · 可移动设备" : " · 本机卷"} · {volume.ready ? "已就绪" : "未就绪"}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 text-[10.5px] text-ink-3">
              <CircleCheck className="size-3" />
              只读读取 · 未修改任何文件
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
              <span className="text-[11px] font-medium text-ink-2">文件类型分布</span>
              <Badge tone="warning">未接入</Badge>
            </div>
            <div className="mb-3 rounded-[7px] border border-line bg-panel-alt px-3 py-4 text-center text-[11px] leading-relaxed text-ink-3">
              尚未接入真实索引
              <div className="mt-1 text-[10.5px]">
                在空间分析页完成只读扫描后，可按扩展名统计该卷的占用分布。
              </div>
            </div>
          </div>

          <div className="mt-2 grid grid-cols-2 border-t border-line-soft sm:grid-cols-4">
            <Cell
              label="文件系统"
              value={volume.fileSystem || "未知"}
              note={volume.kind === "external" ? "可移动卷" : "本机卷"}
            />
            <Cell
              label="就绪状态"
              value={volume.ready ? "已就绪" : "未就绪"}
              note={volume.ready ? "可读取根目录" : "卷当前不可访问"}
              divider
            />
            <Cell label="健康状态" value="尚未接入" note="需接入 SMART 只读接口" divider />
            <Cell label="本月写入" value="—" note="尚未接入" divider />
          </div>
        </Panel>

        <Panel className="flex flex-col xl:col-span-4">
          <PanelHeader
            title="快捷操作"
            subtitle="针对该设备的常用维护任务"
            actions={<Badge tone="neutral">只读</Badge>}
          />
          <div className="flex-1 space-y-1 px-2 pb-2">
            <QuickAction
              icon={<ShieldCheck />}
              title="设备健康检查"
              description="尚未接入真实 SMART 读取"
              onClick={() => toast("尚未接入", "设备健康检查需后续接入 SMART 只读接口。", "warning")}
            />
            <QuickAction
              icon={<Eraser />}
              title="清理该设备缓存"
              description="前往缓存清理页（预览后隔离）"
              onClick={() => navigate("cache")}
            />
            <QuickAction
              icon={<FolderOpen />}
              title="浏览目录结构"
              description="打开文件管理并只读浏览真实目录"
              onClick={() => navigate("files")}
            />
          </div>
          <div className="border-t border-line-soft px-4 py-2.5">
            <div className="flex items-center justify-between text-[10.5px] text-ink-3">
              <span>挂载路径</span>
              <span className="truncate pl-3 font-medium text-ink-2">{volume.mount}</span>
            </div>
          </div>
        </Panel>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: "folders", label: "占用目录" },
            { value: "files", label: "目录浏览" },
            { value: "changes", label: "最近变化" },
          ]}
          size="sm"
        />
        <span className="text-[10.5px] text-ink-3">
          目录占用与最近变化需本地索引；目录浏览为真实磁盘只读数据
        </span>
      </div>

      {tab === "folders" ? (
        <Panel>
          <PanelHeader title="占用目录" subtitle="按目录汇总文件数与大小" actions={<Badge tone="warning">未接入</Badge>} />
          <EmptyState
            icon={<FolderSearch />}
            title="尚未接入目录占用统计"
            description="对所选目录完成只读扫描后，才能按目录汇总文件数量、大小与占比。"
            action={
              <Button variant="outline" onClick={() => navigate("space")}>
                前往空间分析
              </Button>
            }
          />
        </Panel>
      ) : null}

      {tab === "files" ? (
        <RealFilesBrowser embedded rootPath={volume?.mount ?? undefined} />
      ) : null}

      {tab === "changes" ? (
        <Panel>
          <PanelHeader title="最近变化" subtitle="该设备的文件变更记录" actions={<Badge tone="warning">未接入</Badge>} />
          <EmptyState
            icon={<History />}
            title="尚未接入文件变化记录"
            description="本地索引建立后，这里会列出该设备近期新增、修改、移动与删除的文件。"
          />
        </Panel>
      ) : null}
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
