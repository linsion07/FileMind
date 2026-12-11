import {
  AppWindow,
  Archive,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo2,
  Folder,
  Music4,
  PenTool,
  Presentation,
  type LucideIcon,
} from "lucide-react";
import type { FileKind } from "@/data/types";
import { cn } from "@/lib/utils";

export const fileKindMeta: Record<FileKind, { icon: LucideIcon; color: string; label: string }> = {
  folder: { icon: Folder, color: "#8A8A93", label: "文件夹" },
  doc: { icon: FileText, color: "#315CFD", label: "文档" },
  sheet: { icon: FileSpreadsheet, color: "#16A34A", label: "表格" },
  slide: { icon: Presentation, color: "#EA580C", label: "演示文稿" },
  image: { icon: FileImage, color: "#0891B2", label: "图片" },
  video: { icon: FileVideo2, color: "#6366F1", label: "视频" },
  audio: { icon: Music4, color: "#DB2777", label: "音频" },
  archive: { icon: Archive, color: "#CA8A04", label: "压缩包" },
  code: { icon: FileCode2, color: "#475569", label: "代码" },
  design: { icon: PenTool, color: "#315CFD", label: "设计文件" },
  app: { icon: AppWindow, color: "#71717A", label: "应用" },
};

const extensionKinds: Record<string, FileKind> = {
  txt: "doc", md: "doc", pdf: "doc", doc: "doc", docx: "doc", rtf: "doc",
  xls: "sheet", xlsx: "sheet", csv: "sheet",
  ppt: "slide", pptx: "slide",
  png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", svg: "image",
  mp4: "video", mov: "video", avi: "video", mkv: "video", webm: "video",
  mp3: "audio", wav: "audio", flac: "audio", aac: "audio", m4a: "audio",
  zip: "archive", rar: "archive", "7z": "archive", tar: "archive", gz: "archive",
  ts: "code", tsx: "code", js: "code", jsx: "code", json: "code", html: "code", css: "code",
  psd: "design", ai: "design", sketch: "design", fig: "design",
  exe: "app", msi: "app", dll: "app",
};

/** 扩展名 → 展示用文件大类；未知扩展名按文档处理 */
export function kindOfExtension(ext: string, isDir = false): FileKind {
  if (isDir) return "folder";
  return extensionKinds[ext.toLowerCase()] ?? "doc";
}

export function FileGlyph({
  kind,
  size = 28,
  className,
}: {
  kind: FileKind;
  size?: number;
  className?: string;
}) {
  const meta = fileKindMeta[kind];
  const Icon = meta.icon;
  return (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center rounded-[6px]", className)}
      style={{
        width: size,
        height: size,
        background: `color-mix(in srgb, ${meta.color} 11%, transparent)`,
        color: meta.color,
      }}
    >
      <Icon style={{ width: size * 0.52, height: size * 0.52 }} strokeWidth={1.7} />
    </span>
  );
}
