import { useMemo, useState } from "react";
import { Copy, Fingerprint, FolderOpen, Trash2, TriangleAlert } from "lucide-react";
import { PageHeader } from "@/components/layout";
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  Panel,
  PanelHeader,
  Segmented,
} from "@/components/ui";
import { FileGlyph } from "@/components/fileIcons";
import {
  duplicateGroups,
  duplicateTotalGB,
  type DuplicateFile,
  type DuplicateGroup,
} from "@/data/mock";
import { cn } from "@/lib/utils";
import { toast } from "@/store/app";

export default function Duplicates() {
  const [groups, setGroups] = useState<DuplicateGroup[]>(duplicateGroups);
  const [activeId, setActiveId] = useState(duplicateGroups[0]?.id ?? "");
  const [filter, setFilter] = useState<"all" | "big" | "many">("all");
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);

  const visibleGroups = useMemo(() => {
    if (filter === "big") return groups.filter((group) => group.reclaimGB >= 0.9);
    if (filter === "many") return groups.filter((group) => group.files.length >= 3);
    return groups;
  }, [groups, filter]);

  const active = groups.find((group) => group.id === activeId) ?? groups[0];
  const keepFile = active?.files.find((file) => file.keep) ?? active?.files[0];
  const removable = active ? active.files.filter((file) => file.id !== keepFile?.id) : [];

  const setKeep = (fileId: string) => {
    setGroups((prev) =>
      prev.map((group) =>
        group.id === activeId
          ? { ...group, files: group.files.map((file) => ({ ...file, keep: file.id === fileId })) }
          : group,
      ),
    );
  };

  const toggleFile = (fileId: string, checked: boolean) => {
    const next = new Set(selectedFiles);
    if (checked) next.add(fileId);
    else next.delete(fileId);
    setSelectedFiles(next);
  };

  const removeFiles = (fileIds: string[]) => {
    if (!active) return;
    const nextFiles = active.files.filter((file) => !fileIds.includes(file.id));
    const removedGB = active.files
      .filter((file) => fileIds.includes(file.id))
      .reduce((sum, file) => sum + file.sizeGB, 0);
    setGroups((prev) =>
      nextFiles.length <= 1
        ? prev.filter((group) => group.id !== active.id)
        : prev.map((group) => (group.id === active.id ? { ...group, files: nextFiles } : group)),
    );
    setSelectedFiles(new Set());
    if (nextFiles.length <= 1) setActiveId(groups.find((group) => group.id !== active.id)?.id ?? "");
    toast("已模拟移除副本", `释放 ${removedGB.toFixed(2)} GB（演示环境未删除真实文件）。`, "success");
  };

  const reclaimTotal = groups.reduce((sum, group) => sum + group.reclaimGB, 0);

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="重复文件"
        subtitle="按内容指纹比对文件，保留一份，释放多余副本。"
        actions={
          <>
            <Segmented
              value={filter}
              onChange={setFilter}
              options={[
                { value: "all", label: "全部" },
                { value: "big", label: "大于 900 MB" },
                { value: "many", label: "3 份以上" },
              ]}
              size="sm"
            />
            <Button
              variant="primary"
              icon={<Trash2 />}
              disabled={!active || removable.length === 0}
              onClick={() => setConfirmOpen(true)}
            >
              清理当前组副本
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat label="重复组" value={String(groups.length)} unit="组" note="按内容哈希识别" />
        <Stat label="涉及文件" value={String(groups.reduce((sum, g) => sum + g.files.length, 0))} unit="个" note="含保留项" />
        <Stat label="可释放空间" value={reclaimTotal.toFixed(1)} unit="GB" note={`初始扫描 ${duplicateTotalGB.toFixed(1)} GB`} />
        <Stat label="内容一致度" value="100%" unit="" note="SHA-256 完全一致" />
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <Panel className="flex flex-col xl:col-span-4">
          <PanelHeader
            title="重复文件组"
            subtitle={`${visibleGroups.length} 组待处理`}
            actions={<Badge tone="neutral">按可释放空间排序</Badge>}
          />
          <div className="max-h-[520px] flex-1 divide-y divide-line-soft overflow-y-auto scroll-thin border-t border-line-soft">
            {visibleGroups.map((group) => {
              const isActive = group.id === active?.id;
              return (
                <button
                  key={group.id}
                  type="button"
                  onClick={() => {
                    setActiveId(group.id);
                    setSelectedFiles(new Set());
                  }}
                  className={cn(
                    "flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors duration-150",
                    isActive ? "bg-active" : "hover:bg-hover",
                  )}
                >
                  <FileGlyph kind={group.kind} size={28} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12.5px] font-medium text-ink">{group.name}</div>
                    <div className="mt-0.5 text-[10.5px] text-ink-3">
                      {group.files.length} 份副本 · 相似度 {group.similarity}%
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="num text-[11.5px] font-medium text-ink">{group.reclaimGB.toFixed(1)} GB</div>
                    <div className="text-[10px] text-ink-3">可释放</div>
                  </div>
                </button>
              );
            })}
            {visibleGroups.length === 0 ? (
              <div className="px-4 py-12 text-center text-[12px] text-ink-3">当前筛选下没有重复文件组。</div>
            ) : null}
          </div>
        </Panel>

        <Panel className="flex flex-col xl:col-span-8">
          {active ? (
            <>
              <PanelHeader
                title={
                  <span className="flex items-center gap-2">
                    <FileGlyph kind={active.kind} size={22} />
                    {active.name}
                  </span>
                }
                subtitle={`共 ${active.files.length} 个内容完全一致的文件，选择要保留的那一份`}
                actions={
                  <Badge tone="brand" className="gap-1">
                    <Fingerprint className="size-3" />
                    SHA-256 一致
                  </Badge>
                }
              />
              <div className="flex-1 divide-y divide-line-soft border-t border-line-soft">
                {active.files.map((file) => (
                  <FileRow
                    key={file.id}
                    file={file}
                    keep={file.id === keepFile?.id}
                    checked={selectedFiles.has(file.id)}
                    onKeep={() => setKeep(file.id)}
                    onToggle={(checked) => toggleFile(file.id, checked)}
                  />
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft px-4 py-2.5">
                <div className="flex items-center gap-2 text-[11px] text-ink-3">
                  <TriangleAlert className="size-3.5 text-warning" />
                  建议保留最早修改且位于项目目录中的文件。
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    icon={<FolderOpen />}
                    onClick={() => toast("演示模式", "在正式版本中将打开文件所在位置。")}
                  >
                    打开位置
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    icon={<Trash2 />}
                    disabled={selectedFiles.size === 0}
                    onClick={() => removeFiles([...selectedFiles])}
                  >
                    移除所选副本
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center py-20 text-center">
              <span className="mb-3 flex size-10 items-center justify-center rounded-[10px] border border-line bg-panel-alt text-success">
                <Copy className="size-[18px]" />
              </span>
              <div className="text-[13px] font-medium text-ink">没有待处理的重复文件</div>
              <div className="mt-1 text-xs text-ink-3">所有重复组均已处理完成（演示）。</div>
            </div>
          )}
        </Panel>
      </div>

      <Dialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="确认移除副本"
        description={`将保留「${keepFile?.name ?? ""}」，移除其余 ${removable.length} 个副本，预计释放 ${(active?.reclaimGB ?? 0).toFixed(1)} GB。此操作仅在演示中生效。`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              icon={<Trash2 />}
              onClick={() => {
                setConfirmOpen(false);
                removeFiles(removable.map((file) => file.id));
              }}
            >
              确认移除
            </Button>
          </>
        }
      >
        <div className="space-y-1 rounded-[7px] border border-line bg-panel-alt p-2">
          {removable.map((file) => (
            <div key={file.id} className="flex items-center justify-between gap-3 px-1 py-1 text-[11.5px]">
              <span className="truncate text-ink-2">{file.path}</span>
              <span className="num shrink-0 text-ink-3">{file.sizeGB.toFixed(2)} GB</span>
            </div>
          ))}
        </div>
      </Dialog>
    </div>
  );
}

function FileRow({
  file,
  keep,
  checked,
  onKeep,
  onToggle,
}: {
  file: DuplicateFile;
  keep: boolean;
  checked: boolean;
  onKeep: () => void;
  onToggle: (checked: boolean) => void;
}) {
  return (
    <div className={cn("flex items-center gap-3 px-4 py-2.5", keep && "bg-success-soft/40")}>
      <div onClick={(event) => event.stopPropagation()}>
        <Checkbox checked={checked} onChange={onToggle} label={`选择副本 ${file.name}`} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-[12.5px] text-ink">{file.name}</span>
          {keep ? (
            <Badge tone="success" className="h-[18px] text-[10px]">
              保留
            </Badge>
          ) : null}
        </div>
        <div className="truncate text-[10.5px] text-ink-3">{file.path}</div>
      </div>
      <div className="num hidden w-[70px] shrink-0 text-right text-[11.5px] text-ink-2 sm:block">
        {file.sizeGB < 1 ? `${(file.sizeGB * 1024).toFixed(0)} MB` : `${file.sizeGB.toFixed(1)} GB`}
      </div>
      <div className="hidden w-[92px] shrink-0 text-right text-[10.5px] text-ink-3 md:block">{file.modified}</div>
      <Button size="sm" variant={keep ? "primary" : "outline"} onClick={onKeep} disabled={keep}>
        {keep ? "已选保留" : "保留此项"}
      </Button>
    </div>
  );
}

function Stat({ label, value, unit, note }: { label: string; value: string; unit: string; note: string }) {
  return (
    <Panel className="px-4 py-3">
      <div className="text-[11.5px] text-ink-2">{label}</div>
      <div className="mt-1.5 flex items-baseline gap-1">
        <span className="num text-[24px] font-semibold leading-7 tracking-[-0.02em] text-ink">{value}</span>
        {unit ? <span className="text-[11px] text-ink-3">{unit}</span> : null}
      </div>
      <div className="mt-0.5 text-[10.5px] text-ink-3">{note}</div>
    </Panel>
  );
}
