import { useState } from "react";
import {
  BookOpen,
  ChevronDown,
  Command,
  Keyboard,
  LifeBuoy,
  Mail,
  MessageSquare,
  ShieldCheck,
} from "lucide-react";
import { PageHeader } from "@/components/layout";
import { Badge, Button, Panel, PanelHeader, TextInput } from "@/components/ui";
import { APP_VERSION } from "@/data/mock";
import { cn } from "@/lib/utils";
import { toast } from "@/store/app";

const faqs = [
  {
    question: "FileMind 会读取我的文件内容吗？",
    answer:
      "默认不会。索引仅记录文件名、大小、路径与时间等元数据。若在设置中显式开启「读取文件内容」，分析也只在本机完成，不会上传到任何服务器。",
  },
  {
    question: "清理缓存或删除重复文件会真的执行吗？",
    answer:
      "当前版本为前端演示，所有清理、删除与归档操作只会在界面上模拟并给出提示，不会修改磁盘。正式版本会在执行前展示影响范围并要求二次确认。",
  },
  {
    question: "AI 建议的数据来源是什么？",
    answer:
      "演示环境使用本地模拟数据与规则生成建议，不调用任何大模型 API。你可以在设置的大模型连接中查看演示配置。",
  },
  {
    question: "如何把旧项目归档到 NAS？",
    answer:
      "在「空间分析」中查看归档建议，或在「NAS 设备」中创建传输任务。演示环境不会发起真实网络传输。",
  },
];

const shortcuts = [
  { keys: ["Ctrl", "K"], label: "打开命令面板" },
  { keys: ["Ctrl", ","], label: "打开设置" },
  { keys: ["Esc"], label: "关闭弹窗或菜单" },
  { keys: ["Ctrl", "B"], label: "折叠 / 展开侧边栏" },
  { keys: ["Alt", "←"], label: "返回上一页" },
];

export default function Help() {
  const [open, setOpen] = useState(0);
  const [feedback, setFeedback] = useState("");
  const [email, setEmail] = useState("");

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="帮助与反馈"
        subtitle="常见问题、快捷键与功能反馈。"
        actions={
          <Button
            variant="outline"
            icon={<BookOpen />}
            onClick={() => toast("演示模式", "完整帮助中心将在正式版本中提供。")}
          >
            打开帮助中心
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <Panel className="xl:col-span-7">
          <PanelHeader
            title="常见问题"
            subtitle="关于索引、隐私与清理行为的说明"
            actions={<Badge tone="neutral">{faqs.length} 个问题</Badge>}
          />
          <div className="divide-y divide-line-soft border-t border-line-soft">
            {faqs.map((faq, index) => {
              const expanded = open === index;
              return (
                <div key={faq.question}>
                  <button
                    type="button"
                    onClick={() => setOpen(expanded ? -1 : index)}
                    aria-expanded={expanded}
                    className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors duration-150 hover:bg-hover"
                  >
                    <span className="text-[12.5px] font-medium text-ink">{faq.question}</span>
                    <ChevronDown
                      className={cn(
                        "size-3.5 shrink-0 text-ink-3 transition-transform duration-200",
                        expanded && "rotate-180",
                      )}
                    />
                  </button>
                  {expanded ? (
                    <div className="px-4 pb-3 text-[11.5px] leading-[1.7] text-ink-2">{faq.answer}</div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </Panel>

        <div className="space-y-3 xl:col-span-5">
          <Panel>
            <PanelHeader
              title={
                <span className="flex items-center gap-2">
                  <Keyboard className="size-3.5 text-ink-3" />
                  快捷键
                </span>
              }
              subtitle="Windows 桌面端"
            />
            <div className="divide-y divide-line-soft border-t border-line-soft">
              {shortcuts.map((shortcut) => (
                <div key={shortcut.label} className="flex items-center justify-between px-4 py-[7px]">
                  <span className="text-[11.5px] text-ink-2">{shortcut.label}</span>
                  <span className="flex items-center gap-1">
                    {shortcut.keys.map((key) => (
                      <kbd
                        key={key}
                        className="inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-[4px] border border-line bg-panel-alt px-1 font-sans text-[10px] text-ink-2"
                      >
                        {key}
                      </kbd>
                    ))}
                  </span>
                </div>
              ))}
            </div>
            <div className="flex items-center gap-1.5 border-t border-line-soft px-4 py-2 text-[10px] text-ink-3">
              <Command className="size-3" />
              命令面板支持搜索页面与文件
            </div>
          </Panel>

          <Panel>
            <PanelHeader
              title={
                <span className="flex items-center gap-2">
                  <LifeBuoy className="size-3.5 text-ink-3" />
                  版本信息
                </span>
              }
              subtitle="桌面预览版"
            />
            <div className="divide-y divide-line-soft border-t border-line-soft text-[11.5px]">
              <InfoRow label="版本" value={`FileMind ${APP_VERSION}`} />
              <InfoRow label="构建" value="Tauri 2 · React 19" />
              <InfoRow label="数据模式" value="本地演示快照" />
              <div className="flex items-center justify-between px-4 py-2">
                <span className="flex items-center gap-1.5 text-ink-3">
                  <ShieldCheck className="size-3" />
                  隐私
                </span>
                <span className="text-ink-2">不上传文件内容</span>
              </div>
            </div>
          </Panel>
        </div>
      </div>

      <Panel>
        <PanelHeader
          title={
            <span className="flex items-center gap-2">
              <MessageSquare className="size-3.5 text-ink-3" />
              功能反馈
            </span>
          }
          subtitle="告诉我们你的使用场景或遇到的问题"
        />
        <div className="grid grid-cols-1 gap-3 border-t border-line-soft px-4 py-3 sm:grid-cols-[220px_1fr]">
          <div className="space-y-1.5">
            <label className="text-[11px] text-ink-2" htmlFor="feedback-email">
              联系方式（可选）
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
              <TextInput
                id="feedback-email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                className="pl-8"
              />
            </div>
            <p className="text-[10px] leading-relaxed text-ink-3">
              演示环境不会发送或保存反馈内容。
            </p>
          </div>
          <div className="space-y-1.5">
            <label className="text-[11px] text-ink-2" htmlFor="feedback-body">
              反馈内容
            </label>
            <textarea
              id="feedback-body"
              value={feedback}
              onChange={(event) => setFeedback(event.target.value)}
              placeholder="例如：希望空间分析支持按项目维度筛选…"
              className="h-[92px] w-full resize-none rounded-[7px] border border-line bg-panel px-2.5 py-2 text-[12.5px] text-ink placeholder:text-ink-3 transition-colors hover:border-line-strong focus:border-brand/60 focus:outline-none"
            />
            <div className="flex items-center justify-between">
              <span className="text-[10px] text-ink-3">{feedback.length} / 500</span>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  if (!feedback.trim()) {
                    toast("请填写反馈内容", "反馈内容不能为空。", "warning");
                    return;
                  }
                  setFeedback("");
                  setEmail("");
                  toast("反馈已记录（演示）", "感谢你的建议，演示环境不会发送数据。", "success");
                }}
              >
                提交反馈
              </Button>
            </div>
          </div>
        </div>
      </Panel>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between px-4 py-2">
      <span className="text-ink-3">{label}</span>
      <span className="num text-ink-2">{value}</span>
    </div>
  );
}
