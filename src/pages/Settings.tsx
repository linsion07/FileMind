import { useState } from "react";
import {
  Bell,
  Bot,
  BrainCircuit,
  Cpu,
  Eye,
  EyeOff,
  Fingerprint,
  Monitor,
  Moon,
  Palette,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Sun,
} from "lucide-react";
import { PageHeader } from "@/components/layout";
import {
  Badge,
  Button,
  CustomSelect,
  Panel,
  Switch,
  TextInput,
  type SelectOption,
} from "@/components/ui";
import { useAppStore, toast, type ThemeMode } from "@/store/app";
import { APP_VERSION } from "@/data/mock";
import { cn } from "@/lib/utils";

type SectionId = "appearance" | "scan" | "privacy" | "model" | "notifications";

const sections: { id: SectionId; label: string; icon: typeof Palette; hint: string }[] = [
  { id: "appearance", label: "外观", icon: Palette, hint: "主题与动效" },
  { id: "scan", label: "扫描规则", icon: ScanLine, hint: "索引与分类" },
  { id: "privacy", label: "隐私与安全", icon: Fingerprint, hint: "本地数据" },
  { id: "model", label: "大模型连接", icon: BrainCircuit, hint: "API 配置" },
  { id: "notifications", label: "通知", icon: Bell, hint: "提醒方式" },
];

function ModelGlyph({ children }: { children: React.ReactNode }) {
  return (
    <span className="flex size-5 shrink-0 items-center justify-center rounded-[5px] border border-line bg-panel-alt text-ink-2 [&>svg]:size-3">
      {children}
    </span>
  );
}

const frequencyOptions: SelectOption[] = [
  { value: "1h", label: "每 1 小时", subtitle: "索引最及时，资源占用略高" },
  { value: "6h", label: "每 6 小时", subtitle: "推荐 · 兼顾及时性与性能" },
  { value: "24h", label: "每天", subtitle: "适合大容量磁盘" },
  { value: "manual", label: "仅手动", subtitle: "不自动更新索引" },
];

const modelOptions: SelectOption[] = [
  {
    value: "claude-sonnet",
    label: "Claude Sonnet",
    subtitle: "Anthropic · 质量与速度均衡",
    keywords: ["anthropic", "claude"],
    icon: (
      <ModelGlyph>
        <Sparkles />
      </ModelGlyph>
    ),
  },
  {
    value: "gpt-4.1",
    label: "GPT-4.1",
    subtitle: "OpenAI · 通用文件分析",
    keywords: ["openai", "gpt"],
    icon: (
      <ModelGlyph>
        <Bot />
      </ModelGlyph>
    ),
  },
  {
    value: "qwen",
    label: "Qwen Max",
    subtitle: "通义千问 · 中文语境优化",
    keywords: ["qwen", "tongyi", "通义"],
    icon: (
      <ModelGlyph>
        <BrainCircuit />
      </ModelGlyph>
    ),
  },
  {
    value: "local",
    label: "Ollama 本地模型",
    subtitle: "离线运行 · 文件不出本机",
    keywords: ["ollama", "local", "本地"],
    icon: (
      <ModelGlyph>
        <Cpu />
      </ModelGlyph>
    ),
  },
];

const adviceOptions: SelectOption[] = [
  { value: "conservative", label: "保守", subtitle: "仅给出可安全执行的建议" },
  { value: "balanced", label: "均衡", subtitle: "默认 · 兼顾清理与归档" },
  { value: "aggressive", label: "积极", subtitle: "包含批量整理与归档计划" },
];

export default function Settings() {
  const theme = useAppStore((state) => state.theme);
  const setTheme = useAppStore((state) => state.setTheme);
  const reducedMotion = useAppStore((state) => state.reducedMotion);
  const setReducedMotion = useAppStore((state) => state.setReducedMotion);
  const motionEnabled = useAppStore((state) => state.motionEnabled);
  const setMotionEnabled = useAppStore((state) => state.setMotionEnabled);

  const [section, setSection] = useState<SectionId>("appearance");
  const [autoScan, setAutoScan] = useState(true);
  const [indexContent, setIndexContent] = useState(false);
  const [autoClassify, setAutoClassify] = useState(true);
  const [showKey, setShowKey] = useState(false);
  const [apiKey, setApiKey] = useState("sk-demo-••••••••••••••••");
  const [model, setModel] = useState("claude-sonnet");
  const [baseUrl, setBaseUrl] = useState("https://api.anthropic.com");
  const [frequency, setFrequency] = useState("6h");
  const [adviceStyle, setAdviceStyle] = useState("balanced");
  const [desktopNotice, setDesktopNotice] = useState(true);
  const [weeklyReport, setWeeklyReport] = useState(true);

  const save = () => toast("设置已保存（演示）", "配置仅保存在本地浏览器存储中。", "success");

  const themeOptions: { value: ThemeMode; label: string; icon: typeof Sun }[] = [
    { value: "light", label: "浅色", icon: Sun },
    { value: "dark", label: "深色", icon: Moon },
    { value: "system", label: "跟随系统", icon: Monitor },
  ];

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="设置"
        subtitle="配置外观、扫描规则、隐私与大模型连接。"
        actions={
          <Button variant="primary" onClick={save}>
            保存更改
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <Panel className="h-fit lg:col-span-3">
          <nav className="p-1.5" aria-label="设置分类">
            {sections.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-[6px] px-2 py-1.5 text-left transition-colors duration-150",
                    active ? "bg-active text-ink" : "text-ink-2 hover:bg-hover hover:text-ink",
                  )}
                >
                  <Icon className={cn("size-4 shrink-0", active ? "text-ink" : "text-ink-3")} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12.5px] font-medium">{item.label}</span>
                    <span className="block text-[10px] text-ink-3">{item.hint}</span>
                  </span>
                </button>
              );
            })}
          </nav>
          <div className="border-t border-line-soft px-3 py-2 text-[10.5px] text-ink-3">
            FileMind {APP_VERSION} · 桌面预览
          </div>
        </Panel>

        <div className="space-y-3 lg:col-span-9">
          {section === "appearance" ? (
            <Panel>
              <SectionHeader title="外观" description="主题与动效设置会立即应用到整个应用。" />
              <Row label="主题" description="默认跟随 Windows 系统主题。">
                <div className="flex items-center gap-1">
                  {themeOptions.map((option) => {
                    const Icon = option.icon;
                    const active = theme === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setTheme(option.value)}
                        className={cn(
                          "flex h-8 items-center gap-1.5 rounded-[7px] border px-2.5 text-[11.5px] transition-colors duration-150",
                          active
                            ? "border-line-strong bg-active text-ink"
                            : "border-line bg-panel text-ink-2 hover:bg-hover",
                        )}
                      >
                        <Icon className="size-3.5" />
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </Row>
              <Row label="界面动画" description="关闭后页面过渡、组件动效与图表动画全部直接到位。">
                <Switch
                  checked={motionEnabled}
                  onChange={setMotionEnabled}
                  label="界面动画"
                />
              </Row>
              <Row label="减少动态效果" description="保留必要的淡入淡出，去掉位移、缩放与数字滚动。">
                <Switch
                  checked={reducedMotion}
                  onChange={setReducedMotion}
                  label="减少动态效果"
                />
              </Row>
              <Row label="界面密度" description="当前为桌面标准密度，导航项 36px、正文 13px。">
                <Badge tone="neutral">标准</Badge>
              </Row>
              <Row label="强调色" description="品牌色仅用于关键操作、图表与重要状态。">
                <div className="flex items-center gap-1.5">
                  <span className="size-5 rounded-[5px] border border-line bg-brand" />
                  <span className="text-[11.5px] text-ink-2">#315CFD</span>
                </div>
              </Row>
            </Panel>
          ) : null}

          {section === "scan" ? (
            <>
              <Panel>
                <SectionHeader title="扫描规则" description="控制 FileMind 读取哪些位置以及多久更新一次索引。" />
                <Row label="自动扫描" description="在后台定期更新文件索引，不读取文件内容。">
                  <Switch checked={autoScan} onChange={setAutoScan} label="自动扫描" />
                </Row>
                <Row label="扫描频率" description="索引仅在本机完成，不上传任何文件信息。">
                  <CustomSelect<string>
                    value={frequency}
                    onChange={setFrequency}
                    ariaLabel="扫描频率"
                    className="w-[150px]"
                    minMenuWidth={216}
                    options={frequencyOptions}
                  />
                </Row>
                <Row label="排除路径" description="以下目录不会被索引。">
                  <div className="flex flex-wrap justify-end gap-1">
                    {["C:\\Windows", "Program Files", "$Recycle.Bin"].map((path) => (
                      <Badge key={path} tone="neutral" className="h-[20px] font-mono text-[10px]">
                        {path}
                      </Badge>
                    ))}
                  </div>
                </Row>
              </Panel>
              <Panel>
                <SectionHeader title="智能分类" description="自动识别文件用途并给出归档建议。" />
                <Row label="自动生成分类建议" description="新文件会在扫描后进入待确认队列。">
                  <Switch checked={autoClassify} onChange={setAutoClassify} label="自动分类建议" />
                </Row>
                <Row label="读取文件内容" description="用于更准确的分类，仅本地处理。默认关闭。">
                  <Switch checked={indexContent} onChange={setIndexContent} label="读取文件内容" />
                </Row>
                <Row label="规则数量" description="已启用 3 条规则，覆盖设计、文档与截图。">
                  <Badge tone="brand">3 条启用</Badge>
                </Row>
              </Panel>
            </>
          ) : null}

          {section === "privacy" ? (
            <>
              <Panel>
                <SectionHeader title="隐私与安全" description="FileMind 默认在本地完成索引与分析。" />
                <Row label="本地文件索引" description="索引数据保存在本机，不出现在任何云端。">
                  <Badge tone="success" dot>
                    已启用
                  </Badge>
                </Row>
                <Row label="使用情况数据" description="发送匿名的性能与崩溃信息，帮助改进产品。">
                  <Switch checked={false} onChange={() => toast("演示模式", "使用情况数据默认关闭。")} label="使用情况数据" />
                </Row>
                <Row label="文件内容上传" description="当前版本不会向任何模型上传文件内容。">
                  <Switch checked={false} onChange={() => {}} label="文件内容上传" disabled />
                </Row>
              </Panel>
              <Panel>
                <SectionHeader title="数据存储" description="演示环境中所有设置保存在 localStorage。" />
                <div className="flex items-center justify-between px-4 py-2.5">
                  <div>
                    <div className="text-[12.5px] text-ink">清除本地索引缓存</div>
                    <div className="mt-0.5 text-[10.5px] text-ink-3">删除演示索引与扫描记录，不影响真实文件。</div>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => toast("已清除演示索引", "重新扫描后可恢复演示数据。", "success")}
                  >
                    清除
                  </Button>
                </div>
              </Panel>
            </>
          ) : null}

          {section === "model" ? (
            <>
              <Panel>
                <SectionHeader
                  title="大模型连接"
                  description="用于 AI 助手的分析建议。当前为演示配置，不会发起真实请求。"
                  badge={<Badge tone="warning">演示配置</Badge>}
                />
                <Row label="服务提供方" description="支持 Anthropic、OpenAI 兼容接口与本地模型。">
                  <CustomSelect<string>
                    value={model}
                    onChange={setModel}
                    ariaLabel="模型"
                    searchable
                    searchPlaceholder="搜索模型或提供方"
                    className="w-[210px]"
                    minMenuWidth={248}
                    options={modelOptions}
                  />
                </Row>
                <Row label="API 地址" description="兼容 OpenAI 格式的自定义端点。">
                  <TextInput
                    value={baseUrl}
                    onChange={(event) => setBaseUrl(event.target.value)}
                    className="w-[280px] font-mono text-[11.5px]"
                    aria-label="API 地址"
                  />
                </Row>
                <Row label="API 密钥" description="仅保存在本机钥匙串，演示中不会上传。">
                  <div className="flex items-center gap-1.5">
                    <div className="relative">
                      <TextInput
                        type={showKey ? "text" : "password"}
                        value={apiKey}
                        onChange={(event) => setApiKey(event.target.value)}
                        className="w-[220px] pr-8 font-mono text-[11.5px]"
                        aria-label="API 密钥"
                      />
                      <button
                        type="button"
                        aria-label={showKey ? "隐藏密钥" : "显示密钥"}
                        onClick={() => setShowKey(!showKey)}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 text-ink-3 hover:text-ink"
                      >
                        {showKey ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                      </button>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        toast("演示连接成功", "已模拟校验 API 配置，未发起真实网络请求。", "success")
                      }
                    >
                      测试连接
                    </Button>
                  </div>
                </Row>
              </Panel>
              <Panel>
                <SectionHeader title="分析偏好" description="控制 AI 建议的保守程度与输出语言。" />
                <Row label="建议风格" description="保守模式只给出可安全执行的建议。">
                  <CustomSelect<string>
                    value={adviceStyle}
                    onChange={setAdviceStyle}
                    ariaLabel="建议风格"
                    className="w-[150px]"
                    minMenuWidth={216}
                    options={adviceOptions}
                  />
                </Row>
                <Row label="上下文范围" description="允许 AI 参考最近 90 天的文件动态。">
                  <Badge tone="neutral">90 天</Badge>
                </Row>
              </Panel>
            </>
          ) : null}

          {section === "notifications" ? (
            <Panel>
              <SectionHeader title="通知" description="控制哪些事件会触发桌面提醒。" />
              <Row label="桌面通知" description="在 Windows 通知中心显示扫描与清理结果。">
                <Switch checked={desktopNotice} onChange={setDesktopNotice} label="桌面通知" />
              </Row>
              <Row label="每周存储报告" description="每周一生成存储变化摘要。">
                <Switch checked={weeklyReport} onChange={setWeeklyReport} label="每周存储报告" />
              </Row>
              <Row label="高风险操作确认" description="删除、清理与归档任务执行前二次确认。">
                <Badge tone="success" dot>
                  始终启用
                </Badge>
              </Row>
            </Panel>
          ) : null}

          <div className="flex items-center justify-between rounded-[9px] border border-line bg-panel-alt px-4 py-2.5 text-[10.5px] text-ink-3">
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="size-3.5" />
              所有演示数据仅保存在本地，不执行真实文件操作。
            </span>
            <Button variant="outline" size="sm" onClick={save}>
              保存
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function SectionHeader({
  title,
  description,
  badge,
}: {
  title: string;
  description: string;
  badge?: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 px-4 pt-3.5 pb-2">
      <div>
        <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
          {title}
          {badge}
        </div>
        <div className="mt-0.5 text-[11px] text-ink-3">{description}</div>
      </div>
    </div>
  );
}

function Row({
  label,
  description,
  children,
}: {
  label: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft px-4 py-2.5">
      <div className="min-w-0 max-w-[420px]">
        <div className="text-[12.5px] text-ink">{label}</div>
        <div className="mt-0.5 text-[10.5px] text-ink-3">{description}</div>
      </div>
      <div className="ml-auto">{children}</div>
    </div>
  );
}
