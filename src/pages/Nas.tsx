import { HardDriveDownload, Plus, Server } from "lucide-react";
import { PageHeader } from "@/components/layout";
import { Badge, Button, EmptyState, Panel, PanelHeader } from "@/components/ui";

export default function Nas() {
  return (
    <div className="space-y-3.5">
      <PageHeader
        title="NAS 设备"
        subtitle="远程存储设备、目录与传输任务。"
        actions={<Badge tone="warning">未接入</Badge>}
      />

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <Panel className="flex flex-col xl:col-span-12">
          <PanelHeader
            title={
              <span className="flex items-center gap-2">
                <Server className="size-3.5 text-ink-3" />
                设备列表
              </span>
            }
            subtitle="支持协议将在后续版本确定（SMB / WebDAV）"
            actions={<Badge tone="warning">未接入</Badge>}
          />
          <div className="flex-1 border-t border-line-soft">
            <EmptyState
              icon={<Server />}
              title="未检测到 NAS 设备"
              description="NAS 发现与远程连接能力将在后续版本接入；当前版本的磁盘能力仅覆盖本机卷枚举与只读目录扫描。"
              action={
                <Button variant="primary" icon={<Plus />} disabled>
                  添加 NAS 设备
                </Button>
              }
            />
          </div>
          <div className="border-t border-line-soft px-4 py-2.5 text-[10.5px] text-ink-3">
            添加设备需要网络发现或手动填写地址，并保存访问凭据；凭据不会明文写入配置。
          </div>
        </Panel>

        <Panel className="flex flex-col xl:col-span-12">
          <PanelHeader
            title={
              <span className="flex items-center gap-2">
                <HardDriveDownload className="size-3.5 text-ink-3" />
                传输任务
              </span>
            }
            subtitle="上传与下载队列"
            actions={<Badge tone="warning">未接入</Badge>}
          />
          <div className="flex-1 border-t border-line-soft">
            <EmptyState
              icon={<HardDriveDownload />}
              title="暂无传输任务"
              description="连接 NAS 设备后才能创建上传与下载任务，传输能力尚未接入。"
            />
          </div>
        </Panel>
      </div>
    </div>
  );
}
