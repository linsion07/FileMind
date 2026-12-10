import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Bot,
  ChevronRight,
  Copy,
  Download,
  MessageSquarePlus,
  Paperclip,
  Settings2,
  Sparkles,
  SquarePen,
} from "lucide-react";
import { PageHeader } from "@/components/layout";
import { Badge, Button, IconButton, Panel } from "@/components/ui";
import { chatSessions, quickPrompts, type ChatMessage, type ChatSession } from "@/data/mock";
import { cn } from "@/lib/utils";
import { toast, useAppStore } from "@/store/app";

function uid() {
  return `msg-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export default function AIAssistant() {
  const navigate = useAppStore((state) => state.navigate);
  const pendingPrompt = useAppStore((state) => state.assistantPrompt);
  const clearPrompt = useAppStore((state) => state.clearAssistantPrompt);
  const [sessions, setSessions] = useState<ChatSession[]>(() =>
    chatSessions.map((session) => ({ ...session, messages: [...session.messages] })),
  );
  const [activeId, setActiveId] = useState("chat-1");
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);

  const active = sessions.find((session) => session.id === activeId) ?? sessions[0];

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [active?.messages.length, thinking, activeId]);

  const send = (raw?: string) => {
    const text = (raw ?? input).trim();
    if (!text || thinking) return;
    const userMessage: ChatMessage = {
      id: uid(),
      role: "user",
      content: text,
      time: new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" }),
    };
    setInput("");
    setThinking(true);
    setSessions((prev) =>
      prev.map((session) =>
        session.id === activeId
          ? {
              ...session,
              title: session.messages.length === 0 ? text.slice(0, 18) : session.title,
              preview: text,
              time: "刚刚",
              messages: [...session.messages, userMessage],
            }
          : session,
      ),
    );

    timerRef.current = window.setTimeout(() => {
      const reply: ChatMessage = {
        id: uid(),
        role: "assistant",
        content: mockAnswer(text),
        time: new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" }),
      };
      setSessions((prev) =>
        prev.map((session) =>
          session.id === activeId
            ? { ...session, messages: [...session.messages, reply], preview: reply.content.slice(0, 40) }
            : session,
        ),
      );
      setThinking(false);
      timerRef.current = null;
    }, 850);
  };

  useEffect(() => {
    if (!pendingPrompt) return;
    clearPrompt();
    send(pendingPrompt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPrompt]);

  const newChat = () => {
    const session: ChatSession = {
      id: `chat-${Date.now()}`,
      title: "新的分析",
      preview: "尚未开始对话",
      time: "刚刚",
      messages: [],
    };
    setSessions((prev) => [session, ...prev]);
    setActiveId(session.id);
    setInput("");
  };

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="AI 助手"
        subtitle="基于本地文件索引进行理解、检索与存储建议。"
        actions={
          <>
            <Button variant="ghost" icon={<Settings2 />} onClick={() => navigate("settings")}>
              模型设置
            </Button>
            <Button variant="primary" icon={<MessageSquarePlus />} onClick={newChat}>
              新建对话
            </Button>
          </>
        }
      />

      <div className="flex h-[calc(100vh-208px)] min-h-[540px] gap-3">
        {/* History */}
        <Panel className="hidden w-[228px] shrink-0 flex-col overflow-hidden md:flex">
          <div className="flex h-10 items-center justify-between border-b border-line px-3">
            <span className="text-[11px] font-medium text-ink-2">对话历史</span>
            <IconButton label="新建对话" icon={<SquarePen />} onClick={newChat} className="size-6" />
          </div>
          <div className="scroll-thin flex-1 overflow-y-auto p-1.5">
            {sessions.map((session) => (
              <button
                key={session.id}
                type="button"
                onClick={() => setActiveId(session.id)}
                className={cn(
                  "mb-0.5 flex w-full flex-col gap-0.5 rounded-[6px] px-2 py-2 text-left transition-colors duration-150",
                  session.id === activeId ? "bg-active" : "hover:bg-hover",
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-[12px] font-medium text-ink">{session.title}</span>
                  <span className="shrink-0 text-[9.5px] text-ink-3">{session.time.split(" ")[0]}</span>
                </span>
                <span className="truncate text-[10.5px] text-ink-3">{session.preview}</span>
              </button>
            ))}
          </div>
          <div className="border-t border-line p-2.5">
            <div className="flex items-center justify-between text-[10px] text-ink-3">
              <span className="flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-success" />
                本机索引已就绪
              </span>
              <span>208,426 项</span>
            </div>
            <div className="mt-1.5 text-[10px] leading-relaxed text-ink-3">
              当前连接为演示模型，回答基于模拟数据。
            </div>
          </div>
        </Panel>

        {/* Chat */}
        <Panel className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-line px-4">
            <div className="flex min-w-0 items-center gap-2">
              <span className="flex size-6 items-center justify-center rounded-[6px] bg-brand-soft text-brand">
                <Sparkles className="size-3.5" />
              </span>
              <span className="truncate text-[12.5px] font-medium text-ink">{active.title}</span>
              <Badge tone="neutral" className="hidden sm:inline-flex">演示模型</Badge>
            </div>
            <div className="flex items-center gap-0.5">
              <IconButton
                label="复制对话"
                icon={<Copy />}
                onClick={() => {
                  navigator.clipboard?.writeText(
                    active.messages.map((message) => `${message.role}: ${message.content}`).join("\n\n"),
                  ).catch(() => undefined);
                  toast("已复制对话", "内容已写入剪贴板。", "success");
                }}
              />
              <IconButton
                label="导出报告"
                icon={<Download />}
                onClick={() => toast("演示操作", "报告导出将在后续版本提供。")}
              />
            </div>
          </div>

          <div ref={scrollRef} className="scroll-thin flex-1 overflow-y-auto">
            {active.messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center px-6 py-10">
                <div className="flex size-10 items-center justify-center rounded-[10px] border border-line bg-panel-alt text-ink-2">
                  <Sparkles className="size-[18px]" />
                </div>
                <h2 className="mt-3 text-[16px] font-semibold tracking-[-0.01em] text-ink">
                  开始一次存储分析
                </h2>
                <p className="mt-1 max-w-[360px] text-center text-[11.5px] leading-relaxed text-ink-3">
                  FileMind 可以基于本地文件索引回答容量、重复文件、缓存与归档问题。
                </p>
                <div className="mt-5 grid w-full max-w-[460px] grid-cols-1 gap-2 sm:grid-cols-2">
                  {quickPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => send(prompt)}
                      className="flex items-center justify-between gap-2 rounded-[7px] border border-line bg-panel px-3 py-2.5 text-left text-[11.5px] text-ink-2 transition-colors hover:border-line-strong hover:bg-panel-alt hover:text-ink"
                    >
                      {prompt}
                      <ChevronRight className="size-3 shrink-0 text-ink-3" />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mx-auto max-w-[720px] space-y-5 px-5 py-5">
                {active.messages.map((message) =>
                  message.role === "user" ? (
                    <div key={message.id} className="flex justify-end">
                      <div className="max-w-[82%]">
                        <div className="rounded-[10px] rounded-br-[4px] bg-ink px-3.5 py-2.5 text-[12.5px] leading-relaxed text-panel">
                          {message.content}
                        </div>
                        <div className="mt-1 text-right text-[9.5px] text-ink-3">{message.time}</div>
                      </div>
                    </div>
                  ) : (
                    <div key={message.id} className="flex gap-2.5">
                      <div className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-[6px] border border-line bg-panel-alt text-ink-2">
                        <Bot className="size-3.5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="mb-1 flex items-center gap-2">
                          <span className="text-[11px] font-medium text-ink">FileMind</span>
                          <span className="text-[9.5px] text-ink-3">{message.time}</span>
                        </div>
                        <div className="markdown text-[12.5px] leading-[1.75] text-ink-2">
                          <Markdown content={message.content} />
                        </div>
                      </div>
                    </div>
                  ),
                )}

                {thinking ? (
                  <div className="flex gap-2.5">
                    <div className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-[6px] border border-line bg-panel-alt text-ink-2">
                      <Bot className="size-3.5" />
                    </div>
                    <div className="flex items-center gap-1 rounded-[7px] border border-line bg-panel-alt px-3 py-2">
                      {[0, 1, 2].map((dot) => (
                        <span
                          key={dot}
                          className="size-1.5 animate-pulse rounded-full bg-ink-3"
                          style={{ animationDelay: `${dot * 140}ms` }}
                        />
                      ))}
                      <span className="ml-1 text-[10.5px] text-ink-3">正在分析本地索引</span>
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </div>

          <div className="shrink-0 border-t border-line bg-panel px-4 py-3">
            {active.messages.length > 0 ? (
              <div className="scroll-thin mb-2 flex gap-1.5 overflow-x-auto pb-0.5">
                {quickPrompts.slice(0, 3).map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => send(prompt)}
                    className="shrink-0 rounded-full border border-line bg-panel px-2.5 py-1 text-[10.5px] text-ink-2 transition-colors hover:border-line-strong hover:bg-panel-alt hover:text-ink"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="rounded-[9px] border border-line bg-panel focus-within:border-brand/50">
              <textarea
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    send();
                  }
                }}
                rows={2}
                placeholder="询问关于存储、文件或清理建议的问题…"
                className="w-full resize-none bg-transparent px-3 pt-2.5 text-[12.5px] leading-relaxed text-ink placeholder:text-ink-3 focus:outline-none"
              />
              <div className="flex items-center justify-between px-2 pb-2">
                <div className="flex items-center gap-0.5">
                  <IconButton
                    label="添加附件"
                    icon={<Paperclip />}
                    onClick={() => toast("演示操作", "附件功能尚未连接真实文件。")}
                    className="size-6"
                  />
                  <span className="ml-1 text-[10px] text-ink-3">Enter 发送 · Shift+Enter 换行</span>
                </div>
                <button
                  type="button"
                  onClick={() => send()}
                  disabled={!input.trim() || thinking}
                  aria-label="发送"
                  className="flex size-7 items-center justify-center rounded-[6px] bg-ink text-panel transition-opacity disabled:opacity-35"
                >
                  <ArrowUp className="size-4" />
                </button>
              </div>
            </div>
            <div className="mt-1.5 text-center text-[9.5px] text-ink-3">
              演示模型仅基于模拟数据生成内容，不会请求真实大模型 API。
            </div>
          </div>
        </Panel>
      </div>
    </div>
  );
}

function mockAnswer(question: string): string {
  const q = question.toLowerCase();
  if (q.includes("缓存") || q.includes("清理")) {
    return "当前可安全清理的缓存主要集中在三处：\n\n- **Chrome 缓存**：3.8 GB，30 天内未访问的占 68%\n- **Figma 缩略图缓存**：2.9 GB，可自动重建\n- **Windows 更新残留**：2.4 GB，系统已安装完成\n\n此外 Premiere 媒体缓存占用 **5.6 GB**，清理后旧项目首次打开会变慢，建议保留最近 14 天的缓存。\n\n如果执行安全项清理，预计可释放 **9.1 GB**，C 盘占用率将从 75.4% 降至约 73.6%。";
  }
  if (q.includes("重复")) {
    return "共检测到 **38 组重复文件**，按优先级建议处理：\n\n| 文件 | 副本数 | 可释放 |\n| --- | --- | --- |\n| 品牌提案终版.fig | 3 | 4.0 GB |\n| 发布会背景-主视觉.mp4 | 4 | 2.7 GB |\n| FileMind 安装包 | 2 | 0.6 GB |\n\n建议保留位于项目目录、修改时间最早的一份；下载目录与备份目录中的副本可以安全移除。全部处理完成后约释放 **8.4 GB**。";
  }
  if (q.includes("归档") || q.includes("nas") || q.includes("旧")) {
    return "按照「180 天未修改 + 位于项目目录」的条件，可以归档以下内容：\n\n1. **2024 年项目资料**：76.3 GB，最近 90 天无访问\n2. **发布会历史素材**：12.8 GB，已有 NAS 副本\n3. **旧版设计稿**：5.4 GB，可保留最新两个版本\n\n建议先建立一条 7 天试运行规则，将文件复制到 `NAS / 项目归档 / 2026`，确认完整性后再删除本地副本。这样不会立即占用额外空间。";
  }
  if (q.includes("报告") || q.includes("体检")) {
    return "## 存储体检摘要\n\n**总体状态：良好**，本机 1,536 GB 中已使用 1,020.4 GB（66.4%），近 7 天增长 2.1%。\n\n### 关键发现\n\n- C 盘占用 75.4%，增长主要来自浏览器缓存与屏幕录制\n- 24.6 GB 可清理空间，其中安全项 18.2 GB\n- 38 组重复文件，可释放 8.4 GB\n- 1,214 个文件超过 180 天未使用，适合归档\n\n### 建议动作\n\n1. 清理安全缓存（9.1 GB）\n2. 合并重复副本（8.4 GB）\n3. 将 2024 年项目归档至 NAS（76.3 GB）\n\n预计执行后本机占用可降至 **65.3%**，并释放约 17.5 GB 的即时可用空间。";
  }
  if (q.includes("大文件") || q.includes("占空间")) {
    return "当前占用空间最多的单个文件与目录如下：\n\n- `客户资料备份.zip` — 4.8 GB，位于 D:\\Archive\n- `Premiere 媒体缓存` — 5.6 GB，位于 AppData\n- `产品演示-完整版.mov` — 3.4 GB，96 天未使用\n- `发布会背景-主视觉.mp4` — 2.7 GB，存在 4 份副本\n\n其中媒体缓存与大体积视频合计 **11.7 GB**，建议优先压缩或迁移至 NAS。";
  }
  return "根据当前本地索引（208,426 个文件），我整理出以下观察：\n\n- 本机磁盘已使用 **1,020.4 GB / 1,536 GB**，整体健康\n- 今日新增 **1,284 个文件**，主要来自设计素材与屏幕录制\n- 可清理空间 **24.6 GB**，重复文件 **8.4 GB**\n\n你可以继续问我「哪些缓存可以清理」「重复文件如何处理」或「生成存储体检报告」，我会给出更具体的操作步骤。";
}

/* ------------------------------------------------------------------ */
/* Lightweight markdown renderer (headings, lists, tables, bold)        */
/* ------------------------------------------------------------------ */

function inline(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean);
  return parts.map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={index} className="font-semibold text-ink">{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code key={index} className="rounded-[3px] border border-line bg-panel-alt px-1 py-px font-mono text-[11px] text-ink">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={index}>{part}</span>;
  });
}

function Markdown({ content }: { content: string }) {
  const lines = content.split("\n");
  const blocks: React.ReactNode[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];

    if (line.startsWith("## ")) {
      blocks.push(
        <h3 key={index} className="mb-1 mt-1 text-[13.5px] font-semibold text-ink">
          {line.slice(3)}
        </h3>,
      );
      index += 1;
      continue;
    }
    if (line.startsWith("### ")) {
      blocks.push(
        <h4 key={index} className="mb-1 mt-1 text-[12.5px] font-semibold text-ink">
          {line.slice(4)}
        </h4>,
      );
      index += 1;
      continue;
    }
    if (line.startsWith("|")) {
      const rows: string[][] = [];
      while (index < lines.length && lines[index].startsWith("|")) {
        const row = lines[index]
          .split("|")
          .slice(1, -1)
          .map((cell) => cell.trim());
        if (!row.every((cell) => /^-+$/.test(cell))) rows.push(row);
        index += 1;
      }
      const [head, ...body] = rows;
      blocks.push(
        <div key={`table-${index}`} className="my-2 overflow-hidden rounded-[6px] border border-line">
          <table className="w-full border-collapse text-[11.5px]">
            <thead className="bg-panel-alt text-ink-2">
              <tr>
                {head?.map((cell, cellIndex) => (
                  <th key={cellIndex} className="border-b border-line px-2.5 py-1.5 text-left font-medium">
                    {cell}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((row, rowIndex) => (
                <tr key={rowIndex} className="border-b border-line-soft last:border-0">
                  {row.map((cell, cellIndex) => (
                    <td key={cellIndex} className="px-2.5 py-1.5 text-ink-2">
                      {inline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (/^\d+\.\s/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^\d+\.\s/.test(lines[index])) {
        items.push(lines[index].replace(/^\d+\.\s/, ""));
        index += 1;
      }
      blocks.push(
        <ol key={index} className="my-1.5 list-decimal space-y-1 pl-4">
          {items.map((item, itemIndex) => (
            <li key={itemIndex}>{inline(item)}</li>
          ))}
        </ol>,
      );
      continue;
    }
    if (line.startsWith("- ")) {
      const items: string[] = [];
      while (index < lines.length && lines[index].startsWith("- ")) {
        items.push(lines[index].slice(2));
        index += 1;
      }
      blocks.push(
        <ul key={index} className="my-1.5 list-disc space-y-1 pl-4">
          {items.map((item, itemIndex) => (
            <li key={itemIndex}>{inline(item)}</li>
          ))}
        </ul>,
      );
      continue;
    }
    if (line.trim() === "") {
      index += 1;
      continue;
    }
    blocks.push(
      <p key={index} className="my-1">
        {inline(line)}
      </p>,
    );
    index += 1;
  }

  return <>{blocks}</>;
}
