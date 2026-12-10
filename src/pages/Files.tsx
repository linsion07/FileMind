import { useMemo, useRef, useState } from "react";
import {
  ArrowRightLeft,
  ChevronDown,
  ChevronRight,
  CornerUpLeft,
  Folder,
  FolderPlus,
  FolderSearch,
  HardDrive,
  LayoutGrid,
  List,
  MoreHorizontal,
  Pencil,
  Search,
  Server,
  Sparkles,
  Trash2,
} from "lucide-react";
import { PageHeader } from "@/components/layout";
import {
  Badge,
  Button,
  ContextMenu,
  CustomSelect,
  IconButton,
  Panel,
  Segmented,
  TextInput,
  useContextMenu,
} from "@/components/ui";
import { FileGlyph, fileKindMeta } from "@/components/fileIcons";
import { RealFilesBrowser } from "@/components/RealFilesBrowser";
import {
  fileTree,
  files,
  folderNames,
  type FileItem,
  type FolderNode,
} from "@/data/mock";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";
import { motionDuration, useLayoutTransition } from "@/motion";
import { isDesktop } from "@/services/system";
import { toast, useAppStore } from "@/store/app";

const folderScopes: Record<string, string[]> = {
  all: [],
  projects: ["filemind", "client"],
  filemind: ["filemind"],
  client: ["client"],
  design: ["design", "brand", "icons"],
  brand: ["brand"],
  icons: ["icons"],
  docs: ["docs"],
  media: ["media"],
  videos: ["videos"],
  downloads: ["downloads"],
};

type SortKey = "default" | "name" | "size";

export default function Files() {
  return isDesktop ? <RealFilesBrowser /> : <DemoFiles />;
}

function DemoFiles() {
  const navigate = useAppStore((state) => state.navigate);
  const [folder, setFolder] = useState("all");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ projects: true, design: true });
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"list" | "grid">("list");
  const [sort, setSort] = useState<SortKey>("default");
  const [selectedId, setSelectedId] = useState<string | null>("f-1");
  const [detailOpen, setDetailOpen] = useState(true);
  const menu = useContextMenu<FileItem>();
  const listRef = useRef<HTMLDivElement>(null);

  // 排序 / 过滤后的列表重排过渡（仅视口内元素，最多 40 个）
  useLayoutTransition(listRef, { duration: motionDuration.normal });

  const selected = files.find((file) => file.id === selectedId) ?? null;

  const visibleFiles = useMemo(() => {
    const scope = folderScopes[folder] ?? [];
    const q = query.trim().toLowerCase();
    let list = files.filter((file) => {
      const inScope =
        scope.length === 0 ||
        scope.includes(file.folderId) ||
        (folder === "design" && file.folderId === "design");
      const matches = !q || file.name.toLowerCase().includes(q) || file.path.toLowerCase().includes(q);
      return inScope && matches;
    });
    if (sort === "name") list = [...list].sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
    if (sort === "size") list = [...list].sort((a, b) => b.sizeMB - a.sizeMB);
    return list;
  }, [folder, query, sort]);

  const toggleExpand = (id: string) => {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const select = (file: FileItem) => {
    setSelectedId(file.id);
    setDetailOpen(true);
  };

  const menuItems = (file: FileItem) => [
    {
      label: "打开",
      icon: <Folder />,
      onSelect: () => toast("演示模式", `将使用默认应用打开「${file.name}」。`),
    },
    {
      label: "在资源管理器中显示",
      icon: <FolderSearch />,
      onSelect: () => toast("演示模式", "不会访问真实的资源管理器。"),
    },
    {
      label: "重命名",
      icon: <Pencil />,
      onSelect: () => toast("演示操作", `已进入「${file.name}」的重命名状态。`),
    },
    {
      label: "移动到…",
      icon: <ArrowRightLeft />,
      hint: "⌘M",
      onSelect: () => toast("演示操作", "移动目标选择器尚未连接真实文件系统。"),
    },
    {
      label: "使用 AI 分类",
      icon: <Sparkles />,
      onSelect: () => {
        navigate("categories");
        toast("已发送至智能分类", `「${file.name}」等待确认分类建议。`, "success");
      },
    },
    {
      label: "删除",
      icon: <Trash2 />,
      danger: true,
      onSelect: () => toast("演示模式", "未执行真实删除，仅记录了一条模拟操作。", "warning"),
    },
  ];

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="文件管理"
        subtitle="浏览、检索并整理本机与远程存储中的文件。"
        actions={
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
              <TextInput
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="在当前目录中搜索"
                className="w-[200px] pl-8"
                aria-label="搜索文件"
              />
            </div>
            <Button
              variant="outline"
              icon={<FolderPlus />}
              onClick={() => toast("演示操作", "未创建真实文件夹。")}
            >
              新建文件夹
            </Button>
          </>
        }
      />

      <div className="flex h-[calc(100vh-208px)] min-h-[520px] gap-3">
        {/* Tree */}
        <Panel className="hidden w-[208px] shrink-0 flex-col overflow-hidden lg:flex">
          <div className="flex h-10 items-center justify-between border-b border-line px-3">
            <span className="text-[11px] font-medium text-ink-2">位置</span>
            <IconButton label="刷新目录" icon={<FolderSearch />} onClick={() => toast("目录已刷新", "演示数据保持稳定。")} className="size-6" />
          </div>
          <div className="scroll-thin flex-1 overflow-y-auto p-1.5">
            <TreeRow
              node={fileTree[0]}
              level={0}
              current={folder}
              expanded={expanded}
              onToggle={toggleExpand}
              onSelect={(id) => {
                setFolder(id);
                setQuery("");
              }}
            />
            <div className="my-2 h-px bg-line-soft" />
            {fileTree.slice(1).map((node) => (
              <TreeRow
                key={node.id}
                node={node}
                level={0}
                current={folder}
                expanded={expanded}
                onToggle={toggleExpand}
                onSelect={(id) => {
                  setFolder(id);
                  setQuery("");
                }}
              />
            ))}
          </div>
          <div className="border-t border-line p-1.5">
            <div className="px-2 py-1 text-[10px] font-medium tracking-wide text-ink-3">存储设备</div>
            {[
              { id: "disk-c" as const, label: "本地磁盘 C:", icon: HardDrive, meta: "386 GB" },
              { id: "disk-d" as const, label: "本地磁盘 D:", icon: HardDrive, meta: "634 GB" },
              { id: "nas" as const, label: "FileMind NAS", icon: Server, meta: "4.6 TB" },
            ].map((device) => {
              const Icon = device.icon;
              return (
                <button
                  key={device.id}
                  type="button"
                  onClick={() => navigate(device.id)}
                  className="flex h-8 w-full items-center gap-2 rounded-[5px] px-2 text-[12px] text-ink-2 transition-colors hover:bg-hover hover:text-ink"
                >
                  <Icon className="size-3.5 text-ink-3" />
                  <span className="flex-1 truncate text-left">{device.label}</span>
                  <span className="num text-[10px] text-ink-3">{device.meta}</span>
                </button>
              );
            })}
          </div>
        </Panel>

        {/* List */}
        <Panel className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-line px-3">
            <div className="flex min-w-0 items-center gap-1 text-[11.5px]">
              {folder !== "all" ? (
                <button
                  type="button"
                  onClick={() => setFolder("all")}
                  className="mr-0.5 flex size-6 items-center justify-center rounded-[5px] text-ink-3 hover:bg-hover hover:text-ink"
                  aria-label="返回全部文件"
                >
                  <CornerUpLeft className="size-3.5" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setFolder("all")}
                className="rounded-[4px] px-1 py-0.5 text-ink-3 transition-colors hover:bg-hover hover:text-ink"
              >
                全部文件
              </button>
              {folder !== "all" ? (
                <>
                  <ChevronRight className="size-3 text-ink-3/70" />
                  <span className="truncate font-medium text-ink">{folderNames[folder]}</span>
                </>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <span className="mr-1 hidden text-[10.5px] text-ink-3 sm:block">{visibleFiles.length} 个项目</span>
              <CustomSelect<SortKey>
                value={sort}
                onChange={(next) => setSort(next)}
                ariaLabel="排序方式"
                size="sm"
                variant="ghost"
                minMenuWidth={128}
                options={[
                  { value: "default", label: "最近修改" },
                  { value: "name", label: "名称" },
                  { value: "size", label: "大小" },
                ]}
              />
              <Segmented
                size="sm"
                value={view}
                onChange={setView}
                options={[
                  { value: "list", label: <List className="size-3.5" /> },
                  { value: "grid", label: <LayoutGrid className="size-3.5" /> },
                ]}
              />
            </div>
          </div>

          <div ref={listRef} className="scroll-thin flex-1 overflow-auto">
            {view === "list" ? (
              <table className="w-full min-w-[500px] border-collapse">
                <thead className="sticky top-0 z-10 bg-panel">
                  <tr className="border-b border-line-soft text-[10.5px] text-ink-3">
                    <th className="px-3 py-1.5 text-left font-medium">名称</th>
                    <th className="hidden w-[58px] whitespace-nowrap px-3 py-1.5 text-left font-medium md:table-cell">类型</th>
                    <th className="w-[72px] whitespace-nowrap px-3 py-1.5 text-right font-medium">大小</th>
                    <th className="hidden w-[82px] whitespace-nowrap px-3 py-1.5 text-right font-medium sm:table-cell">修改时间</th>
                    <th className="hidden px-3 py-1.5 text-left font-medium 2xl:table-cell">标签</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleFiles.map((file) => (
                    <tr
                      key={file.id}
                      data-motion-key={`list-${file.id}`}
                      onClick={() => select(file)}
                      onDoubleClick={() => toast("演示模式", `将打开「${file.name}」。`)}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        menu.setState({ x: event.clientX, y: event.clientY, target: file });
                        setSelectedId(file.id);
                      }}
                      className={cn(
                        "hover-row cursor-default border-b border-line-soft last:border-0",
                        selectedId === file.id && "bg-active",
                      )}
                    >
                      <td className="px-3 py-1.5">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <FileGlyph kind={file.kind} size={26} />
                          <div className="min-w-0">
                            <div className="truncate text-[12.5px] text-ink">{file.name}</div>
                            <div className="truncate text-[10px] text-ink-3">{file.path}</div>
                          </div>
                        </div>
                      </td>
                      <td className="hidden whitespace-nowrap px-3 py-1.5 text-[11.5px] text-ink-2 md:table-cell">
                        {fileKindMeta[file.kind].label}
                      </td>
                      <td className="num whitespace-nowrap px-3 py-1.5 text-right text-[11.5px] text-ink-2">
                        {formatBytes(file.sizeMB * 1024 * 1024)}
                      </td>
                      <td className="hidden whitespace-nowrap px-3 py-1.5 text-right text-[11px] text-ink-3 sm:table-cell">
                        {file.modified}
                      </td>
                      <td className="hidden px-3 py-1.5 2xl:table-cell">
                        <TagBadge tag={file.tag} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2 p-3">
                {visibleFiles.map((file) => (
                  <button
                    key={file.id}
                    data-motion-key={`grid-${file.id}`}
                    type="button"
                    onClick={() => select(file)}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      menu.setState({ x: event.clientX, y: event.clientY, target: file });
                      setSelectedId(file.id);
                    }}
                    className={cn(
                      "group flex flex-col items-start gap-2 rounded-[8px] border p-2.5 text-left transition-colors duration-150",
                      selectedId === file.id
                        ? "border-line-strong bg-active"
                        : "border-line bg-panel hover:border-line-strong hover:bg-panel-alt",
                    )}
                  >
                    <div className="flex w-full items-start justify-between">
                      <FileGlyph kind={file.kind} size={32} />
                      <MoreHorizontal className="size-3.5 text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" />
                    </div>
                    <div className="w-full">
                      <div className="line-clamp-2 text-[12px] font-medium leading-[1.4] text-ink">{file.name}</div>
                      <div className="mt-1 flex items-center justify-between text-[10px] text-ink-3">
                        <span>{formatBytes(file.sizeMB * 1024 * 1024)}</span>
                        <span>{file.modified}</span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {visibleFiles.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <div className="mb-2 flex size-9 items-center justify-center rounded-[9px] border border-line bg-panel-alt text-ink-3">
                  <Search className="size-4" />
                </div>
                <div className="text-[12.5px] font-medium text-ink">没有匹配的文件</div>
                <div className="mt-1 text-[11px] text-ink-3">尝试更换关键词或切换目录。</div>
              </div>
            ) : null}
          </div>

          <div className="flex h-9 shrink-0 items-center justify-between border-t border-line px-3 text-[10.5px] text-ink-3">
            <span>共 {visibleFiles.length} 个文件 · 已选择 {selected ? 1 : 0} 个</span>
            <span className="hidden sm:block">双击打开 · 右键查看更多操作</span>
          </div>
        </Panel>

        {/* Detail */}
        {detailOpen && selected ? (
          <Panel className="hidden w-[236px] shrink-0 flex-col overflow-hidden xl:flex 2xl:w-[276px]">
            <div className="flex h-10 items-center justify-between border-b border-line px-3">
              <span className="text-[11px] font-medium text-ink-2">文件详情</span>
              <button
                type="button"
                onClick={() => setDetailOpen(false)}
                className="flex size-6 items-center justify-center rounded-[5px] text-ink-3 hover:bg-hover hover:text-ink"
                aria-label="关闭详情"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>
            <div className="scroll-thin flex-1 overflow-y-auto">
              <div className="flex flex-col items-center px-4 pb-4 pt-5 text-center">
                <FileGlyph kind={selected.kind} size={46} />
                <div className="mt-3 line-clamp-2 text-[12.5px] font-medium leading-snug text-ink">
                  {selected.name}
                </div>
                <div className="mt-1 text-[10.5px] text-ink-3">{selected.modified}</div>
                <div className="mt-3 flex gap-1.5">
                  <Badge tone="neutral">{fileKindMeta[selected.kind].label}</Badge>
                  <TagBadge tag={selected.tag} />
                </div>
              </div>

              <div className="border-t border-line-soft px-4 py-3">
                <div className="mb-2 text-[10px] font-medium tracking-wide text-ink-3">属性</div>
                {[
                  ["大小", formatBytes(selected.sizeMB * 1024 * 1024)],
                  ["修改时间", selected.modifiedFull],
                  ["所属目录", folderNames[selected.folderId] ?? "—"],
                  ["所有者", selected.owner],
                ].map(([label, value]) => (
                  <div key={label} className="flex items-start justify-between gap-3 py-[3px] text-[11px]">
                    <span className="text-ink-3">{label}</span>
                    <span className="num max-w-[170px] text-right text-ink-2">{value}</span>
                  </div>
                ))}
                <div className="mt-2 break-all rounded-[6px] border border-line bg-panel-alt px-2 py-1.5 font-mono text-[10px] leading-relaxed text-ink-3">
                  {selected.path}
                </div>
              </div>

              <div className="mx-3 mb-3 rounded-[7px] border border-line bg-panel-alt p-2.5">
                <div className="flex items-center gap-1.5 text-[10.5px] font-medium text-ink">
                  <Sparkles className="size-3 text-brand" />
                  AI 分类建议
                  <span className="ml-auto text-[10px] text-ink-3">92%</span>
                </div>
                <p className="mt-1.5 text-[10.5px] leading-relaxed text-ink-2">{selected.aiNote}</p>
                <button
                  type="button"
                  onClick={() => toast("已应用建议", "演示中仅更新界面状态，未移动文件。", "success")}
                  className="mt-2 text-[10.5px] font-medium text-brand hover:underline"
                >
                  应用建议分类
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1.5 border-t border-line p-2">
              <Button size="sm" variant="outline" onClick={() => toast("演示模式", "未调用系统默认应用。")}>
                打开文件
              </Button>
              <Button size="sm" variant="primary" onClick={() => toast("演示模式", "未访问资源管理器。")}>
                显示位置
              </Button>
            </div>
          </Panel>
        ) : null}
      </div>

      <ContextMenu
        open={menu.open}
        x={menu.last?.x ?? 0}
        y={menu.last?.y ?? 0}
        items={menu.last ? menuItems(menu.last.target) : []}
        onClose={() => menu.setState(null)}
      />

      {!detailOpen && selected ? (
        <button
          type="button"
          onClick={() => setDetailOpen(true)}
          className="fixed bottom-4 left-1/2 z-30 hidden -translate-x-1/2 items-center gap-1.5 rounded-full border border-line bg-panel px-3 py-1.5 text-[11px] text-ink-2 shadow-pop xl:flex"
        >
          <FileGlyph kind={selected.kind} size={18} />
          显示文件详情
          <ChevronRight className="size-3" />
        </button>
      ) : null}
    </div>
  );
}

function TreeRow({
  node,
  level,
  current,
  expanded,
  onToggle,
  onSelect,
}: {
  node: FolderNode;
  level: number;
  current: string;
  expanded: Record<string, boolean>;
  onToggle: (id: string) => void;
  onSelect: (id: string) => void;
}) {
  const hasChildren = Boolean(node.children?.length);
  const open = expanded[node.id] ?? false;

  return (
    <>
      <div
        className={cn(
          "group flex h-8 items-center gap-1 rounded-[5px] pr-2 text-[12px] transition-colors",
          current === node.id ? "bg-active font-medium text-ink" : "text-ink-2 hover:bg-hover",
        )}
        style={{ paddingLeft: 6 + level * 12 }}
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={() => onToggle(node.id)}
            className="flex size-4 shrink-0 items-center justify-center text-ink-3 hover:text-ink"
            aria-label={open ? "折叠目录" : "展开目录"}
          >
            {open ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
          </button>
        ) : (
          <span className="w-4 shrink-0" />
        )}
        <button
          type="button"
          onClick={() => onSelect(node.id)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          <Folder
            className="size-3.5 shrink-0 text-ink-3"
            strokeWidth={1.7}
            fill={current === node.id ? "color-mix(in srgb, var(--c-ink-3) 18%, transparent)" : "none"}
          />
          <span className="truncate">{node.name}</span>
        </button>
      </div>
      {hasChildren && open
        ? node.children?.map((child) => (
            <TreeRow
              key={child.id}
              node={child}
              level={level + 1}
              current={current}
              expanded={expanded}
              onToggle={onToggle}
              onSelect={onSelect}
            />
          ))
        : null}
    </>
  );
}

function TagBadge({ tag }: { tag: string }) {
  const tone =
    tag === "重要" ? "brand" : tag === "待整理" ? "warning" : tag === "归档" ? "success" : "neutral";
  return (
    <Badge tone={tone} className="h-[18px] text-[10px]">
      {tag}
    </Badge>
  );
}
