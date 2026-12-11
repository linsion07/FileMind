import { Copy, Fingerprint } from "lucide-react";
import { PageHeader } from "@/components/layout";
import { Badge, EmptyState, Panel, PanelHeader } from "@/components/ui";

export default function Duplicates() {
  return (
    <div className="space-y-3.5">
      <PageHeader
        title="重复文件"
        subtitle="按内容指纹比对文件，保留一份，释放多余副本。"
        actions={<Badge tone="warning">未接入</Badge>}
      />

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <Panel className="flex flex-col xl:col-span-12">
          <PanelHeader
            title={
              <span className="flex items-center gap-2">
                <Copy className="size-3.5 text-ink-3" />
                重复文件组
              </span>
            }
            subtitle="按内容哈希识别，相同内容仅保留一份"
            actions={<Badge tone="warning">等待扫描</Badge>}
          />
          <div className="flex-1 border-t border-line-soft">
            <EmptyState
              icon={<Copy />}
              title="尚未识别到重复文件"
              description="重复文件识别需要先完成目录扫描并计算每个文件的内容指纹（SHA-256），该能力将在后续版本接入。"
            />
          </div>
          <div className="flex items-center gap-2 border-t border-line-soft px-4 py-2.5 text-[10.5px] text-ink-3">
            <Fingerprint className="size-3" />
            后续接入后，移除副本仍会先移入隔离区，可随时恢复。
          </div>
        </Panel>
      </div>
    </div>
  );
}
