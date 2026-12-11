import { Files, FolderOpen, HardDrive, LayoutGrid, Shapes } from "lucide-react";
import { PageHeader } from "@/components/layout";
import { RealStoragePanel } from "@/components/RealStoragePanel";
import { Badge, EmptyState, Panel, PanelHeader } from "@/components/ui";

export default function Space() {
  return (
    <div className="space-y-3.5">
      <PageHeader
        title="空间分析"
        subtitle="查看空间占用结构，定位占用最大的目录与大文件。"
        actions={<Badge tone="warning">未接入</Badge>}
      />

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <Panel className="flex flex-col xl:col-span-8">
          <PanelHeader
            title={
              <span className="flex items-center gap-2">
                <LayoutGrid className="size-3.5 text-ink-3" />
                磁盘空间矩形树图
              </span>
            }
            subtitle="面积代表占用空间 · 需基于真实扫描结果"
            actions={<Badge tone="warning">等待扫描</Badge>}
          />
          <div className="flex-1 border-t border-line-soft">
            <EmptyState
              icon={<LayoutGrid />}
              title="暂无空间结构数据"
              description="空间分析需要先完成目录扫描，扫描结果聚合与树图渲染将在后续版本接入。"
            />
          </div>
        </Panel>

        <Panel className="flex flex-col xl:col-span-4">
          <PanelHeader
            title={
              <span className="flex items-center gap-2">
                <Shapes className="size-3.5 text-ink-3" />
                分类明细
              </span>
            }
            subtitle="按文件类型汇总占用"
            actions={<Badge tone="warning">等待扫描</Badge>}
          />
          <div className="flex-1 border-t border-line-soft">
            <EmptyState
              icon={<Shapes />}
              title="暂无分类统计"
              description="分类明细需要扫描产出的文件元数据，分类与聚合能力将在后续版本接入。"
            />
          </div>
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <Panel className="xl:col-span-7">
          <PanelHeader
            title={
              <span className="flex items-center gap-2">
                <FolderOpen className="size-3.5 text-ink-3" />
                占用最大的目录
              </span>
            }
            subtitle="按目录汇总大小与文件数"
            actions={<Badge tone="warning">等待扫描</Badge>}
          />
          <div className="border-t border-line-soft">
            <EmptyState
              icon={<FolderOpen />}
              title="暂无目录排行"
              description="目录排行需要扫描完成后按目录汇总，当前版本仅支持只读目录扫描，尚未提供聚合排行。"
            />
          </div>
        </Panel>

        <Panel className="xl:col-span-5">
          <PanelHeader
            title={
              <span className="flex items-center gap-2">
                <HardDrive className="size-3.5 text-ink-3" />
                最大的单个文件
              </span>
            }
            subtitle="超过 500 MB 且长期未访问的文件优先显示"
            actions={<Badge tone="warning">等待扫描</Badge>}
          />
          <div className="border-t border-line-soft">
            <EmptyState
              icon={<Files />}
              title="暂无大文件记录"
              description="大文件榜单需要扫描结果中的文件大小与访问时间，该项能力将在后续版本接入。"
            />
          </div>
        </Panel>
      </div>

      <RealStoragePanel />
    </div>
  );
}
