/** 分类展示元数据：分类本身由 Rust 后端按扩展名白名单判定，这里只负责文案与展示。 */
export interface CategoryMeta {
  label: string;
  description: string;
}

export const CATEGORY_META: Record<string, CategoryMeta> = {
  image: { label: "图片", description: "照片、截图与设计稿" },
  video: { label: "视频", description: "影视、录屏与剪辑素材" },
  audio: { label: "音频", description: "音乐、录音与音效" },
  document: { label: "文档", description: "办公文档、电子书与纯文本" },
  archive: { label: "压缩包", description: "压缩包、镜像与打包归档" },
  code: { label: "代码", description: "源码、配置与脚本" },
  installer: { label: "安装包", description: "可执行安装程序与移动应用包" },
  font: { label: "字体", description: "字体文件" },
  database: { label: "数据库", description: "数据库与数据表文件" },
  binary: { label: "二进制", description: "动态库、驱动与编译产物" },
  other: { label: "未识别", description: "没有命中本地扩展名规则的文件" },
};

export function categoryMeta(id: string): CategoryMeta {
  return CATEGORY_META[id] ?? { label: id, description: "未知类别" };
}

/** 分类在界面中的固定展示顺序（也用于规则说明）。 */
export const CATEGORY_ORDER = [
  "document",
  "image",
  "video",
  "audio",
  "archive",
  "code",
  "installer",
  "font",
  "database",
  "binary",
  "other",
];
