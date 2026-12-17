"use client";

import {
  ArrowDownToLine,
  ArrowUpRight,
  ChevronDown,
  Circle,
  ClipboardPenLine,
  Crop,
  FileCheck2,
  FilePlus2,
  FileText,
  FolderOpen,
  Hand,
  Highlighter,
  Image as ImageIcon,
  Layers3,
  Link2,
  Maximize,
  MessageSquare,
  Minus,
  Moon,
  MousePointer2,
  PenLine,
  Plus,
  Redo2,
  RotateCw,
  ScanText,
  ShieldCheck,
  Square,
  Sun,
  Type,
  Undo2,
  X,
  Eraser,
  SquareDashed,
  Search,
  Command,
  BookOpen,
  Files,
  PanelLeft,
  PanelRight,
  SlidersHorizontal,
  Scissors,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Rows3,
} from "lucide-react";
import type { ReactNode } from "react";
import type { EditorDocument } from "@/stores/editor";
import type { Tool } from "./page-surface";
import { Brand, IconButton, Menu } from "./ui";
import type { SidePanel } from "./sidebar";

export type Ribbon =
  | "View"
  | "Edit"
  | "Annotate"
  | "Organize"
  | "Forms"
  | "Tools";
export type ViewMode = "continuous" | "single" | "spread";
export type ZoomMode = "fitWidth" | "fitPage" | number;

type ToolItem = {
  tool?: Tool;
  action?: string;
  label: string;
  icon: ReactNode;
  extra?: boolean;
  group?: boolean;
};
const toolItems: Record<Ribbon, ToolItem[]> = {
  View: [
    { tool: "select", label: "Select", icon: <MousePointer2 /> },
    { tool: "hand", label: "Hand", icon: <Hand /> },
    { action: "find", label: "Find text", icon: <Search />, group: true },
    { action: "outline", label: "Bookmarks", icon: <BookOpen /> },
    { action: "continuous", label: "Continuous", icon: <Rows3 />, group: true },
    { action: "single", label: "Single page", icon: <FileText /> },
    { action: "spread", label: "Two pages", icon: <Columns2 /> },
    { action: "fullscreen", label: "Full screen", icon: <Maximize /> },
  ],
  Edit: [
    { tool: "select", label: "Select", icon: <MousePointer2 /> },
    { tool: "hand", label: "Hand", icon: <Hand /> },
    {
      tool: "editText",
      label: "Edit text",
      icon: <ClipboardPenLine />,
      group: true,
    },
    { tool: "text", label: "Add text", icon: <Type /> },
    { tool: "image", label: "Image", icon: <ImageIcon /> },
    { tool: "editObject", label: "Objects", icon: <Layers3 /> },
    {
      tool: "rectangle",
      label: "Shapes",
      icon: <Square />,
      extra: true,
      group: true,
    },
    { tool: "highlight", label: "Highlight", icon: <Highlighter /> },
    { tool: "ink", label: "Draw", icon: <PenLine /> },
    { tool: "whiteout", label: "Whiteout", icon: <Eraser /> },
  ],
  Annotate: [
    { tool: "highlight", label: "Highlight", icon: <Highlighter /> },
    { tool: "ink", label: "Draw", icon: <PenLine /> },
    { tool: "rectangle", label: "Shapes", icon: <Square />, extra: true },
    { tool: "note", label: "Comment", icon: <MessageSquare /> },
    { tool: "link", label: "Link", icon: <Link2 /> },
    {
      tool: "signature",
      label: "Draw signature",
      icon: <PenLine />,
      group: true,
    },
    { action: "typeSignature", label: "Type signature", icon: <Type /> },
    { action: "signImage", label: "Signature image", icon: <ImageIcon /> },
  ],
  Organize: [
    { action: "addPage", label: "Add page", icon: <FilePlus2 /> },
    { action: "merge", label: "Insert PDF", icon: <Files /> },
    { action: "rotate", label: "Rotate", icon: <RotateCw /> },
    { tool: "crop", label: "Crop", icon: <Crop /> },
    {
      action: "organize",
      label: "Page actions",
      icon: <Layers3 />,
      group: true,
    },
    { action: "export", label: "Extract / split", icon: <Scissors /> },
  ],
  Forms: [
    { action: "forms", label: "Fill form", icon: <FileCheck2 /> },
    { tool: "field", label: "Add field", icon: <SquareDashed /> },
    { action: "export", label: "Flatten form", icon: <ArrowDownToLine /> },
  ],
  Tools: [
    { action: "ocr", label: "Recognize text", icon: <ScanText /> },
    { action: "findReplace", label: "Find & replace", icon: <Search /> },
    { action: "decorate", label: "Page decoration", icon: <Layers3 /> },
    {
      tool: "redact",
      label: "Mark redactions",
      icon: <SquareDashed />,
      group: true,
    },
    {
      action: "redactExport",
      label: "Sanitized export",
      icon: <ShieldCheck />,
    },
    { action: "tools", label: "All tools", icon: <SlidersHorizontal /> },
  ],
};

export function Header({
  docs,
  current,
  busy,
  onOpen,
  onSwitch,
  onClose,
  onAction,
  onDrop,
}: {
  docs: EditorDocument[];
  current?: EditorDocument;
  busy: boolean;
  onOpen: () => void;
  onSwitch: (id: string) => void;
  onClose: (id: string) => void;
  onAction: (id: string) => void;
  onDrop: (files: FileList) => void;
}) {
  return (
    <header className="workspace-header">
      <Brand />
      <button className="button open-file" onClick={onOpen} disabled={busy}>
        <FolderOpen size={17} /> <span>Open file</span>
      </button>
      <div
        className="document-tabs"
        aria-label="Open documents"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          onDrop(e.dataTransfer.files);
        }}
      >
        {docs.map((doc) => (
          <div
            className={`document-tab ${current?.id === doc.id ? "current" : ""}`}
            key={doc.id}
          >
            <button
              className="tab-name"
              onClick={() => onSwitch(doc.id)}
              aria-current={current?.id === doc.id ? "page" : undefined}
            >
              <FileText size={16} />
              <span>{doc.name}</span>
              {doc.cursor !== doc.savedCursor && (
                <i className="dirty-dot" title="Unsaved changes" />
              )}
            </button>
            <IconButton
              name={`Close ${doc.name}`}
              onClick={() => onClose(doc.id)}
              disabled={busy}
            >
              <X size={14} />
            </IconButton>
          </div>
        ))}
        <Menu
          label="New document"
          trigger={
            <IconButton name="New document" className="new-tab">
              <Plus size={19} />
            </IconButton>
          }
          entries={[
            {
              label: "Open PDF",
              action: onOpen,
              icon: <FolderOpen size={16} />,
            },
            {
              label: "Create blank PDF",
              action: () => onAction("new"),
              icon: <FilePlus2 size={16} />,
            },
            {
              label: "Recent files",
              action: () => onAction("recent"),
              icon: <Files size={16} />,
            },
          ]}
        />
      </div>
      <div className="header-right">
        <span className="privacy-label">
          <ShieldCheck size={16} /> Local only
        </span>
        <IconButton
          name="Command palette"
          className="palette-trigger"
          onClick={() => onAction("palette")}
        >
          <Command size={17} />
        </IconButton>
        <button
          className="button primary export-button"
          onClick={() => onAction("export")}
          disabled={!current || busy}
        >
          <ArrowDownToLine size={17} />
          <span>Export PDF</span>
          <ChevronDown size={14} />
        </button>
      </div>
    </header>
  );
}

export function Toolbar({
  ribbon,
  tool,
  busy,
  loaded,
  readOnly,
  canUndo,
  canRedo,
  onRibbon,
  onTool,
  onAction,
}: {
  ribbon: Ribbon;
  tool: Tool;
  busy: boolean;
  loaded: boolean;
  readOnly: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onRibbon: (ribbon: Ribbon) => void;
  onTool: (tool: Tool) => void;
  onAction: (id: string) => void;
}) {
  return (
    <div className="workspace-toolbar">
      <div className="ribbon-tabs">
        <div className="ribbon-left">
          <Menu
            label="File"
            trigger={
              <button type="button" className="ribbon-file">
                File <ChevronDown size={13} />
              </button>
            }
            entries={[
              {
                label: "Open PDF",
                action: () => onAction("open"),
                shortcut: "Ctrl / ⌘ O",
              },
              { label: "Create blank PDF", action: () => onAction("new") },
              { label: "Recent files", action: () => onAction("recent") },
              {
                label: "Export PDF",
                action: () => onAction("export"),
                disabled: !loaded,
                separator: true,
              },
              {
                label: "Download original",
                action: () => onAction("original"),
                disabled: !loaded,
              },
            ]}
          />
          <span className="ribbon-divider" />
          {(Object.keys(toolItems) as Ribbon[]).map((label) => (
            <button
              className={`ribbon-tab ${ribbon === label ? "active" : ""}`}
              key={label}
              onClick={() => onRibbon(label)}
              aria-pressed={ribbon === label}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="ribbon-right">
          <IconButton
            name="Undo"
            disabled={busy || !canUndo}
            onClick={() => onAction("undo")}
          >
            <Undo2 size={18} />
          </IconButton>
          <IconButton
            name="Redo"
            disabled={busy || !canRedo}
            onClick={() => onAction("redo")}
          >
            <Redo2 size={18} />
          </IconButton>
          <span className="ribbon-divider" />
          <IconButton
            name="Find text"
            onClick={() => onAction("find")}
            disabled={!loaded}
          >
            <Search size={17} />
          </IconButton>
        </div>
      </div>
      <div className="toolstrip" aria-label={`${ribbon} tools`}>
        {toolItems[ribbon].map((item) => {
          const navigation =
            item.tool === "select" ||
            item.tool === "hand" ||
            ribbon === "View" ||
            item.action === "export";
          const disabled = !loaded || busy || (readOnly && !navigation);
          const button = (
            <button
              className={`tool-button ${item.tool === tool ? "active" : ""}`}
              title={item.label}
              disabled={disabled}
              onClick={
                item.extra
                  ? undefined
                  : () =>
                      item.tool ? onTool(item.tool) : onAction(item.action!)
              }
              aria-pressed={item.tool ? item.tool === tool : undefined}
            >
              {item.icon}
              <span>{item.label}</span>
              {item.extra && <ChevronDown className="shape-dropdown" />}
            </button>
          );
          return (
            <div
              key={item.label}
              className={`tool-slot ${item.group ? "group-start" : ""}`}
            >
              {item.extra ? (
                <Menu
                  label="Shape tools"
                  trigger={button}
                  entries={[
                    {
                      label: "Rectangle",
                      icon: <Square size={16} />,
                      action: () => onTool("rectangle"),
                    },
                    {
                      label: "Ellipse",
                      icon: <Circle size={16} />,
                      action: () => onTool("ellipse"),
                    },
                    {
                      label: "Line",
                      icon: <Minus size={16} />,
                      action: () => onTool("line"),
                    },
                    {
                      label: "Arrow",
                      icon: <ArrowUpRight size={16} />,
                      action: () => onTool("arrow"),
                    },
                  ]}
                />
              ) : (
                button
              )}
            </div>
          );
        })}
        <span className="toolstrip-spacer" />
        <IconButton
          name="Toggle navigation panel"
          onClick={() => onAction("left")}
        >
          <PanelLeft size={18} />
        </IconButton>
        <IconButton name="Toggle inspector" onClick={() => onAction("right")}>
          <PanelRight size={18} />
        </IconButton>
      </div>
    </div>
  );
}

export function Rail({
  panel,
  visible,
  dark,
  action,
}: {
  panel: SidePanel;
  visible: boolean;
  dark: boolean;
  action: (id: string) => void;
}) {
  return (
    <nav className="rail" aria-label="Workspace panels">
      <IconButton
        name="Pages panel"
        pressed={visible && panel === "pages"}
        onClick={() => action("pages")}
      >
        <Layers3 size={20} />
      </IconButton>
      <IconButton
        name="Bookmarks panel"
        pressed={visible && panel === "outline"}
        onClick={() => action("outline")}
      >
        <BookOpen size={19} />
      </IconButton>
      <IconButton
        name="Search panel"
        pressed={visible && panel === "search"}
        onClick={() => action("find")}
      >
        <Search size={19} />
      </IconButton>
      <div className="rail-divider" />
      <IconButton name="PDF tools" onClick={() => action("tools")}>
        <SlidersHorizontal size={19} />
      </IconButton>
      <div className="rail-spacer" />
      <IconButton
        name={dark ? "Use light theme" : "Use dark theme"}
        onClick={() => action("theme")}
      >
        {dark ? <Sun size={19} /> : <Moon size={19} />}
      </IconButton>
      <IconButton name="Keyboard shortcuts" onClick={() => action("help")}>
        <Command size={18} />
      </IconButton>
    </nav>
  );
}

export function StatusBar({
  page,
  count,
  scale,
  mode,
  busy,
  dirty,
  locked,
  storage,
  onGo,
  onZoom,
  onAction,
  onCancel,
}: {
  page: number;
  count: number;
  scale: number;
  mode: ZoomMode;
  busy: string;
  dirty: boolean;
  locked: boolean;
  storage?: "saved" | "error";
  onGo: (page: number) => void;
  onZoom: (mode: ZoomMode) => void;
  onAction: (action: string) => void;
  onCancel?: () => void;
}) {
  return (
    <footer className="status-bar">
      <div className="status-left">
        {busy ? (
          <>
            <span className="spinner small" />
            <span role="status">{busy}</span>
            {onCancel && (
              <button className="text-button" onClick={onCancel}>
                Cancel
              </button>
            )}
          </>
        ) : (
          <>
            <span
              className={`status-dot ${storage === "error" || (dirty && !storage) ? "unsaved" : ""}`}
            />
            <span>
              {locked
                ? "Read only"
                : storage === "error"
                  ? "Local save failed"
                  : storage === "saved"
                    ? "Saved on this device"
                    : dirty
                      ? "Unsaved changes"
                      : count
                        ? "Ready"
                        : "No document open"}
            </span>
          </>
        )}
      </div>
      <div className="status-pagination">
        <IconButton
          name="Previous page"
          disabled={page <= 0}
          onClick={() => onGo(page - 1)}
        >
          <ChevronLeft size={17} />
        </IconButton>
        <span>
          Page <strong>{count ? page + 1 : "—"}</strong> of {count}
        </span>
        <IconButton
          name="Next page"
          disabled={!count || page >= count - 1}
          onClick={() => onGo(page + 1)}
        >
          <ChevronRight size={17} />
        </IconButton>
      </div>
      <div className="status-view">
        <IconButton
          name="Zoom out"
          disabled={!count || scale <= 0.25}
          onClick={() =>
            onZoom(Math.max(0.25, Math.round((scale - 0.1) * 10) / 10))
          }
        >
          <Minus size={16} />
        </IconButton>
        <Menu
          label="Zoom settings"
          align="end"
          trigger={
            <button className="zoom-value" disabled={!count}>
              {Math.round(scale * 100)}% <ChevronDown size={13} />
            </button>
          }
          entries={[
            {
              label: mode === "fitWidth" ? "Fit width ✓" : "Fit width",
              action: () => onZoom("fitWidth"),
            },
            {
              label: mode === "fitPage" ? "Fit page ✓" : "Fit page",
              action: () => onZoom("fitPage"),
            },
            ...[0.5, 0.75, 1, 1.25, 1.5, 2, 3].map((value) => ({
              label: `${value * 100}%`,
              action: () => onZoom(value),
            })),
          ]}
        />
        <IconButton
          name="Zoom in"
          disabled={!count || scale >= 4}
          onClick={() =>
            onZoom(Math.min(4, Math.round((scale + 0.1) * 10) / 10))
          }
        >
          <Plus size={16} />
        </IconButton>
        <span className="ribbon-divider" />
        <IconButton
          name="Fit width"
          disabled={!count}
          onClick={() => onZoom("fitWidth")}
        >
          <ArrowLeft size={16} className="fit-icon" />
        </IconButton>
        <IconButton name="Full screen" onClick={() => onAction("fullscreen")}>
          <Maximize size={16} />
        </IconButton>
      </div>
    </footer>
  );
}
