import { MonitorX } from "lucide-react";
import { PageHeader } from "@/components/layout";
import { RealFilesBrowser } from "@/components/RealFilesBrowser";
import { Badge, Panel } from "@/components/ui";
import { isDesktop } from "@/services/system";

export default function Files() {
  if (isDesktop) return <RealFilesBrowser />;

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="文件管理"
        subtitle="只读浏览真实磁盘目录；不会修改、移动或删除任何文件。"
        demo={false}
        actions={<Badge tone="warning">未接入</Badge>}
      />
      <Panel>
        <div className="flex items-start gap-2.5 px-4 py-5">
          <MonitorX className="mt-0.5 size-4 shrink-0 text-ink-3" />
          <div className="text-[12px] leading-relaxed text-ink-3">
            真实的文件浏览依赖 Rust 后端的 Windows 文件系统接口，需要在 FileMind 桌面端运行。
            当前为浏览器预览环境，没有提供演示文件或模拟目录。
          </div>
        </div>
      </Panel>
    </div>
  );
}
