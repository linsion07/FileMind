import { ShieldAlert } from "lucide-react";
import { PageHeader } from "@/components/layout";
import { Panel } from "@/components/ui";
import { RealCleanup } from "@/components/RealCleanup";
import { isDesktop } from "@/services/system";

/**
 * 缓存清理页：唯一实现是真实 Rust 隔离清理链路
 * （扫描 → 预览 → 逐项选择 → 隔离 → 恢复 / 永久删除）。
 * 浏览器预览没有磁盘访问能力，只给出桌面端说明，不提供任何演示替代。
 */
export default function Cache() {
  if (isDesktop) return <RealCleanup />;

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="缓存清理"
        subtitle="识别应用缓存与临时文件，安全回收磁盘空间。"
        demo={false}
      />
      <Panel className="flex items-start gap-3 px-4 py-3.5">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-warning/25 bg-warning-soft text-warning">
          <ShieldAlert className="size-3.5" />
        </span>
        <div>
          <div className="text-[12.5px] font-medium text-ink">
            真实清理能力需要在 FileMind 桌面端运行
          </div>
          <div className="mt-0.5 text-[11px] leading-relaxed text-ink-3">
            缓存扫描、清理预览、隔离移动与恢复都由本机进程执行，浏览器预览无法访问磁盘，因此这里不会展示任何模拟的清理容量或进度。
          </div>
        </div>
      </Panel>
    </div>
  );
}
