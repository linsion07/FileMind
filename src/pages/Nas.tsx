import { useMemo, useState } from "react";
import {
  ChevronRight,
  CloudOff,
  Folder,
  FolderOpen,
  HardDriveDownload,
  HardDriveUpload,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Server,
  Wifi,
} from "lucide-react";
import { PageHeader } from "@/components/layout";
import {
  Badge,
  Button,
  IconButton,
  Panel,
  PanelHeader,
  Progress,
  TextInput,
} from "@/components/ui";
import {
  nasDevices,
  nasTree,
  transferTasks,
  type FolderNode,
  type NasDevice,
  type TransferTask,
} from "@/data/mock";
import { cn } from "@/lib/utils";
import { toast } from "@/store/app";

const statusMeta: Record<NasDevice["status"], { label: string; tone: "success" | "brand" | "danger" }> = {
  online: { label: "在线", tone: "success" },
  syncing: { label: "同步中", tone: "brand" },
  offline: { label: "离线", tone: "danger" },
};

export default function Nas() {
  const [devices] = useState<NasDevice[]>(nasDevices);
  const [activeId, setActiveId] = useState(nasDevices[0].id);
  const [tasks, setTasks] = useState<TransferTask[]>(transferTasks);
  const [expanded, setExpanded] = useState<Set<string>>(new Set(["nas-root", "nas-media", "nas-projects"]));
  const [selectedFolder, setSelectedFolder] = useState("项目归档");
  const [address, setAddress] = useState("");

  const active = devices.find((device) => device.id === activeId) ?? devices[0];
  const online = devices.filter((device) => device.status !== "offline");
  const totalGB = devices.reduce((sum, device) => sum + device.totalGB, 0);
  const usedGB = devices.reduce((sum, device) => sum + device.usedGB, 0);

  const running = useMemo(() => tasks.filter((task) => task.status === "running"), [tasks]);

  const toggleFolder = (id: string) => {
    const next = new Set(expanded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExpanded(next);
  };

  const toggleTask = (id: string) => {
    setTasks((prev) =>
      prev.map((task) =>
        task.id === id
          ? { ...task, status: task.status === "running" ? "paused" : "running" }
          : task,
      ),
    );
  };

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="NAS 设备"
        subtitle="远程存储设备、目录与传输任务。"
        actions={
          <>
            <IconButton
              label="刷新设备状态"
              icon={<RefreshCw />}
              onClick={() => toast("设备状态已刷新", "3 台 NAS 设备的演示状态已更新。", "success")}
            />
            <Button
              variant="primary"
              icon={<Plus />}
              onClick={() => toast("演示模式", "添加 NAS 设备的向导在此演示中不可用。")}
            >
              添加 NAS 设备
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat label="已连接设备" value={String(online.length)} unit={`/ ${devices.length}`} note="1 台离线" />
        <Stat label="总容量" value={(totalGB / 1024).toFixed(1)} unit="TB" note="合计可用容量" />
        <Stat label="已使用" value={(usedGB / 1024).toFixed(1)} unit="TB" note={`${((usedGB / totalGB) * 100).toFixed(0)}% 占用`} />
        <Stat label="活动传输" value={String(running.length)} unit="个任务" note={`${running.reduce((sum, task) => sum + task.sizeGB, 0).toFixed(1)} GB 待传输`} />
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <Panel className="xl:col-span-4">
          <PanelHeader
            title="设备列表"
            subtitle={`${devices.length} 台已保存的 NAS`}
            actions={<Badge tone="neutral">SMB / WebDAV</Badge>}
          />
          <div className="divide-y divide-line-soft border-t border-line-soft">
            {devices.map((device) => {
              const percent = (device.usedGB / device.totalGB) * 100;
              const meta = statusMeta[device.status];
              return (
                <button
                  key={device.id}
                  type="button"
                  onClick={() => setActiveId(device.id)}
                  className={cn(
                    "w-full px-3 py-2.5 text-left transition-colors duration-150",
                    device.id === activeId ? "bg-active" : "hover:bg-hover",
                  )}
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={cn(
                        "flex size-8 shrink-0 items-center justify-center rounded-[7px] border",
                        device.status === "offline"
                          ? "border-line bg-panel-alt text-ink-3"
                          : "border-line bg-panel-alt text-ink-2",
                      )}
                    >
                      {device.status === "offline" ? <CloudOff className="size-4" /> : <Server className="size-4" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[12.5px] font-medium text-ink">{device.name}</span>
                        <Badge tone={meta.tone} dot className="h-[18px] text-[10px]">
                          {meta.label}
                        </Badge>
                      </div>
                      <div className="truncate text-[10.5px] text-ink-3">
                        {device.model} · {device.address}
                      </div>
                    </div>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <Progress
                      value={percent}
                      height={4}
                      tone={device.status === "offline" ? "neutral" : percent > 80 ? "warning" : "brand"}
                    />
                    <span className="num w-[74px] shrink-0 text-right text-[10px] text-ink-3">
                      {device.usedGB.toFixed(0)} / {device.totalGB >= 1024 ? `${(device.totalGB / 1024).toFixed(0)} TB` : `${device.totalGB} GB`}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2 border-t border-line-soft px-3 py-2.5">
            <TextInput
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              placeholder="输入 IP 或主机名快速连接"
              aria-label="快速连接 NAS"
              className="h-7 min-w-0 flex-1 text-[11.5px]"
            />
            <Button
              size="sm"
              variant="outline"
              className="shrink-0 whitespace-nowrap"
              onClick={() => {
                if (!address.trim()) {
                  toast("请输入设备地址", "例如 192.168.1.40。", "warning");
                  return;
                }
                toast("模拟连接请求", `正在尝试连接 ${address.trim()}（演示）。`);
                setAddress("");
              }}
            >
              连接
            </Button>
          </div>
        </Panel>

        <Panel className="flex flex-col xl:col-span-8">
          <PanelHeader
            title={
              <span className="flex items-center gap-2">
                <Server className="size-3.5 text-ink-3" />
                {active.name}
              </span>
            }
            subtitle={`${active.model} · ${active.protocol} · ${active.speed}`}
            actions={
              <>
                <Badge tone={statusMeta[active.status].tone} dot>
                  {statusMeta[active.status].label}
                </Badge>
                <Badge tone="neutral">{active.address}</Badge>
              </>
            }
          />
          <div className="grid grid-cols-2 gap-3 px-4 pb-3 sm:grid-cols-4">
            <Mini label="总容量" value={`${(active.totalGB / 1024).toFixed(1)} TB`} />
            <Mini label="已使用" value={`${(active.usedGB / 1024).toFixed(2)} TB`} />
            <Mini label="可用" value={`${((active.totalGB - active.usedGB) / 1024).toFixed(2)} TB`} />
            <Mini label="当前速度" value={active.status === "offline" ? "—" : active.speed} />
          </div>
          <div className="flex min-h-0 flex-1 border-t border-line-soft">
            <div className="w-[210px] shrink-0 border-r border-line-soft py-1.5">
              {nasTree.map((node) => (
                <TreeNode
                  key={node.id}
                  node={node}
                  depth={0}
                  expanded={expanded}
                  selected={selectedFolder}
                  onToggle={toggleFolder}
                  onSelect={setSelectedFolder}
                />
              ))}
            </div>
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex items-center gap-1 border-b border-line-soft px-3 py-1.5 text-[10.5px] text-ink-3">
                <FolderOpen className="size-3" />
                <span className="truncate">FileMind NAS / {selectedFolder}</span>
              </div>
              <div className="flex flex-1 flex-col items-center justify-center px-4 py-10 text-center">
                <span className="mb-2 flex size-9 items-center justify-center rounded-[9px] border border-line bg-panel-alt text-ink-3">
                  <Folder className="size-4" />
                </span>
                <div className="text-[12px] font-medium text-ink">{selectedFolder}</div>
                <div className="mt-1 max-w-[260px] text-[11px] leading-relaxed text-ink-3">
                  远程目录内容为演示占位。正式版本将读取 {active.address} 的实时目录列表。
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-3"
                  icon={<Wifi />}
                  onClick={() => toast("演示模式", "远程目录挂载在正式版本中可用。")}
                >
                  重新挂载目录
                </Button>
              </div>
            </div>
          </div>
        </Panel>
      </div>

      <Panel>
        <PanelHeader
          title="传输任务"
          subtitle="上传与下载队列，演示进度不会产生真实网络请求"
          actions={<Badge tone="neutral">{running.length} 个进行中</Badge>}
        />
        <div className="overflow-x-auto border-t border-line-soft">
          <table className="w-full min-w-[720px] border-collapse">
            <thead>
              <tr className="border-b border-line-soft bg-panel-alt/60 text-[10.5px] text-ink-3">
                <th className="px-4 py-1.5 text-left font-medium">任务</th>
                <th className="px-3 py-1.5 text-left font-medium">方向</th>
                <th className="px-3 py-1.5 text-left font-medium">目标</th>
                <th className="px-3 py-1.5 text-right font-medium">大小</th>
                <th className="w-[180px] px-3 py-1.5 text-left font-medium">进度</th>
                <th className="px-3 py-1.5 text-right font-medium">速度</th>
                <th className="w-[70px] px-4 py-1.5 text-right font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((task) => (
                <tr key={task.id} className="hover-row border-b border-line-soft last:border-0">
                  <td className="px-4 py-2">
                    <div className="flex items-center gap-2">
                      <span className="flex size-6 items-center justify-center rounded-[5px] border border-line bg-panel-alt text-ink-3">
                        {task.direction === "上传" ? <HardDriveUpload className="size-3" /> : <HardDriveDownload className="size-3" />}
                      </span>
                      <span className="text-[12px] text-ink">{task.name}</span>
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <Badge tone={task.direction === "上传" ? "brand" : "neutral"} className="h-[18px] text-[10px]">
                      {task.direction}
                    </Badge>
                  </td>
                  <td className="max-w-[200px] truncate px-3 py-2 text-[10.5px] text-ink-3">{task.target}</td>
                  <td className="num px-3 py-2 text-right text-[11.5px] text-ink-2">{task.sizeGB.toFixed(1)} GB</td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <Progress
                        value={task.progress}
                        height={4}
                        tone={task.status === "done" ? "success" : task.status === "paused" ? "warning" : "brand"}
                      />
                      <span className="num w-8 text-right text-[10px] text-ink-3">{task.progress}%</span>
                    </div>
                  </td>
                  <td className="num px-3 py-2 text-right text-[10.5px] text-ink-3">{task.speed}</td>
                  <td className="px-4 py-2 text-right">
                    {task.status === "done" ? (
                      <span className="text-[10.5px] text-success">已完成</span>
                    ) : (
                      <IconButton
                        label={task.status === "running" ? "暂停任务" : "继续任务"}
                        icon={task.status === "running" ? <Pause /> : <Play />}
                        onClick={() => toggleTask(task.id)}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

function TreeNode({
  node,
  depth,
  expanded,
  selected,
  onToggle,
  onSelect,
}: {
  node: FolderNode;
  depth: number;
  expanded: Set<string>;
  selected: string;
  onToggle: (id: string) => void;
  onSelect: (name: string) => void;
}) {
  const hasChildren = Boolean(node.children?.length);
  const open = expanded.has(node.id);
  const active = selected === node.name;
  return (
    <div>
      <div
        className={cn(
          "group flex h-7 items-center gap-1 pr-2 text-[11.5px] transition-colors",
          active ? "bg-active text-ink" : "text-ink-2 hover:bg-hover",
        )}
        style={{ paddingLeft: 8 + depth * 12 }}
      >
        <button
          type="button"
          aria-label={open ? "折叠目录" : "展开目录"}
          onClick={() => (hasChildren ? onToggle(node.id) : onSelect(node.name))}
          className="flex size-4 shrink-0 items-center justify-center text-ink-3"
        >
          {hasChildren ? (
            <ChevronRight className={cn("size-3 transition-transform duration-150", open && "rotate-90")} />
          ) : null}
        </button>
        <button
          type="button"
          onClick={() => onSelect(node.name)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          {open && hasChildren ? (
            <FolderOpen className="size-3.5 shrink-0 text-ink-3" />
          ) : (
            <Folder className="size-3.5 shrink-0 text-ink-3" />
          )}
          <span className="truncate">{node.name}</span>
        </button>
      </div>
      {hasChildren && open
        ? node.children?.map((child) => (
            <TreeNode
              key={child.id}
              node={child}
              depth={depth + 1}
              expanded={expanded}
              selected={selected}
              onToggle={onToggle}
              onSelect={onSelect}
            />
          ))
        : null}
    </div>
  );
}

function Stat({ label, value, unit, note }: { label: string; value: string; unit: string; note: string }) {
  return (
    <Panel className="px-4 py-3">
      <div className="text-[11.5px] text-ink-2">{label}</div>
      <div className="mt-1.5 flex items-baseline gap-1">
        <span className="num text-[24px] font-semibold leading-7 tracking-[-0.02em] text-ink">{value}</span>
        <span className="text-[11px] text-ink-3">{unit}</span>
      </div>
      <div className="mt-0.5 text-[10.5px] text-ink-3">{note}</div>
    </Panel>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[7px] border border-line bg-panel-alt px-2.5 py-1.5">
      <div className="text-[10px] text-ink-3">{label}</div>
      <div className="num mt-0.5 text-[12.5px] font-medium text-ink">{value}</div>
    </div>
  );
}
