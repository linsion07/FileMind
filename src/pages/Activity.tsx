import { useState } from "react";
import { Activity, Clock, Gauge, Search } from "lucide-react";
import { PageHeader } from "@/components/layout";
import { Badge, EmptyState, Panel, PanelHeader, Segmented, TextInput } from "@/components/ui";

const filters = ["全部", "新增", "修改", "移动", "删除", "下载"];

export default function ActivityPage() {
  const [range, setRange] = useState<"14d" | "30d">("14d");

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="文件动态"
        subtitle="追踪文件的创建、修改、移动与删除记录。"
        actions={
          <>
            <Segmented
              value={range}
              onChange={setRange}
              options={[
                { value: "14d", label: "14 天" },
                { value: "30d", label: "30 天" },
              ]}
            />
            <Badge tone="warning">未接入</Badge>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <Panel className="flex flex-col xl:col-span-8">
          <PanelHeader
            title="文件变更趋势"
            subtitle="按天统计文件变更次数"
            actions={<Badge tone="warning">近 {range === "14d" ? "14" : "30"} 天</Badge>}
          />
          <div className="flex-1 border-t border-line-soft">
            <EmptyState
              icon={<Activity />}
              title="暂无变更趋势数据"
              description="趋势图需要真实的文件变更监测数据，变更监听与索引能力将在后续版本接入。"
            />
          </div>
        </Panel>

        <Panel className="flex flex-col xl:col-span-4">
          <PanelHeader title="变更类型构成" subtitle="按新增 / 修改 / 移动 / 删除 / 下载分组" />
          <div className="flex-1 border-t border-line-soft">
            <EmptyState
              icon={<Gauge />}
              title="暂无类型统计"
              description="类型构成需要变更监测产出的记录，该能力尚未接入。"
            />
          </div>
        </Panel>
      </div>

      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
          <div className="flex flex-wrap items-center gap-1">
            {filters.map((item) => (
              <button
                key={item}
                type="button"
                disabled
                className="h-6 rounded-[5px] px-2 text-[11px] text-ink-3 transition-colors duration-150 disabled:cursor-not-allowed"
              >
                {item}
              </button>
            ))}
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
            <TextInput
              placeholder="搜索文件名或应用"
              aria-label="搜索文件动态"
              disabled
              className="h-7 w-[180px] pl-8 text-[11.5px]"
            />
          </div>
        </div>
        <EmptyState
          icon={<Clock />}
          title="尚未记录文件动态"
          description="文件活动监测需要后台变更监听与索引，接入后这里会列出文件的创建、修改、移动与删除记录。"
        />
        <div className="border-t border-line px-4 py-2 text-[10.5px] text-ink-3">
          筛选器为界面占位，当前没有可查询的真实记录。
        </div>
      </Panel>
    </div>
  );
}
