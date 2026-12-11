import { useState } from "react";
import { FolderTree, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/layout";
import { Badge, EmptyState, Panel, PanelHeader, Segmented } from "@/components/ui";

export default function Categories() {
  const [view, setView] = useState<"queue" | "rules">("queue");

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="智能分类"
        subtitle="按规则与文件特征识别用途，保持目录整洁。"
        actions={
          <>
            <Segmented
              value={view}
              onChange={setView}
              options={[
                { value: "queue", label: "待归类" },
                { value: "rules", label: "分类规则" },
              ]}
              size="sm"
            />
            <Badge tone="warning">未接入</Badge>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        {view === "rules" ? (
          <Panel className="flex flex-col xl:col-span-12">
            <PanelHeader
              title={
                <span className="flex items-center gap-2">
                  <FolderTree className="size-3.5 text-ink-3" />
                  分类规则
                </span>
              }
              subtitle="规则按顺序执行，可在本机启用或停用"
              actions={<Badge tone="warning">未接入</Badge>}
            />
            <div className="flex-1 border-t border-line-soft">
              <EmptyState
                icon={<FolderTree />}
                title="尚未创建分类规则"
                description="本地分类规则引擎将在后续版本接入，届时可按扩展名、路径或关键词建立规则并在本机执行，不上传文件内容。"
              />
            </div>
          </Panel>
        ) : (
          <Panel className="flex flex-col xl:col-span-12">
            <PanelHeader
              title={
                <span className="flex items-center gap-2">
                  <Sparkles className="size-3.5 text-ink-3" />
                  待确认归类
                </span>
              }
              subtitle="根据文件名、路径与内容特征给出建议目录"
              actions={<Badge tone="warning">等待扫描</Badge>}
            />
            <div className="flex-1 border-t border-line-soft">
              <EmptyState
                icon={<Sparkles />}
                title="暂无待归类文件"
                description="归类建议需要扫描产出的文件元数据，分类能力与人工确认流程将在后续版本接入。"
              />
            </div>
            <div className="border-t border-line-soft px-4 py-2 text-[10.5px] text-ink-3">
              归类建议仅在本机计算，不会上传文件内容。
            </div>
          </Panel>
        )}
      </div>
    </div>
  );
}
