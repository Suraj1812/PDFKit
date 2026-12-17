"use client";

import { useState } from "react";
import {
  ArrowRight,
  Crop,
  FileCheck2,
  FileText,
  ImagePlus,
  Link2,
  MousePointer2,
  PanelRightClose,
  RotateCw,
  ScanText,
  SquareDashedMousePointer,
  Trash2,
  Type,
  Upload,
} from "lucide-react";
import type { DocumentInfo, NativeObject } from "@/lib/pdf/model";
import type { PageLink } from "@/lib/pdf/annotations";
import { readFont } from "@/lib/pdf/renderer";
import type { TextRow } from "@/lib/pdf/text-selection";
import { ActionRow, IconButton } from "./ui";
import type { Tool } from "./page-surface";

export type Styling = {
  color: string;
  opacity: number;
  size: number;
  thickness: number;
  bold: boolean;
  italic: boolean;
  font?: Uint8Array;
  fontName?: string;
};

export const toolHints: Partial<Record<Tool, string>> = {
  editText:
    "Click a text run, double-click a row, or drag over several rows to edit them together.",
  editObject: "Click a top-level image or graphic to view its properties.",
  text: "Click or drag on a page to create a text box.",
  image: "Click or drag on a page to place an image.",
  rectangle: "Drag on a page to draw a rectangle.",
  ellipse: "Drag on a page to draw an ellipse.",
  line: "Drag from the start to the end of the line.",
  arrow: "Drag from the tail to the arrow tip.",
  highlight: "Drag over the part of the page you want to highlight.",
  ink: "Draw directly on the page.",
  note: "Click where you want to leave a comment.",
  link: "Drag over text or an area to add a link. Click an existing highlighted link to edit it.",
  whiteout: "Drag to cover an area. The original content remains recoverable.",
  crop: "Drag over the area of the page you want to keep.",
  signature: "Draw your electronic signature directly on the page.",
  redact:
    "Mark regions, then export a sanitized copy to remove them permanently.",
  field: "Drag a box for a new interactive form field.",
};

function SelectionEditor({
  selected,
  update,
  remove,
  replaceImage,
  transform,
  report,
  selectLine,
}: {
  selected: NativeObject;
  update: (text: string, font?: string, fontData?: Uint8Array) => void;
  remove: () => void;
  replaceImage: () => void;
  transform: (dx: number, dy: number, scale: number, degrees: number) => void;
  report: (text: string) => void;
  selectLine?: () => void;
}) {
  const [text, setText] = useState(selected.text ?? "");
  const [font, setFont] = useState("");
  const [fontData, setFontData] = useState<Uint8Array>();
  const [fontName, setFontName] = useState("");
  const [dx, setDx] = useState("0");
  const [dy, setDy] = useState("0");
  const [resize, setResize] = useState("100");
  const [rotation, setRotation] = useState("0");
  const type =
    selected.kind === "text"
      ? "Text object"
      : selected.kind === "image"
        ? "Image object"
        : "Graphic object";
  return (
    <>
      <div className="inspector-section">
        <h3>{type}</h3>
        {selected.kind === "text" && (
          <>
            <label className="field-label">
              Replacement text
              <textarea
                aria-label="Replacement text"
                rows={3}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </label>
            {selectLine && (
              <button className="button secondary full" onClick={selectLine}>
                Select whole line
              </button>
            )}
            <label className="field-label">
              Font
              <select value={font} onChange={(e) => setFont(e.target.value)}>
                <option value="">
                  Original · {selected.font || "Embedded font"}
                </option>
                <option value="Helvetica">Helvetica</option>
                <option value="Helvetica-Bold">Helvetica Bold</option>
                <option value="Helvetica-Oblique">Helvetica Italic</option>
                <option value="Times-Roman">Times Roman</option>
                <option value="Times-BoldItalic">Times Bold Italic</option>
                <option value="Courier">Courier</option>
                {fontData && <option value="upload">{fontName}</option>}
              </select>
            </label>
            <label className="button secondary file-label">
              <Upload size={14} /> Upload TrueType font
              <input
                type="file"
                accept=".ttf,.otf"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  try {
                    setFontData(await readFont(file));
                    setFontName(file.name);
                    setFont("upload");
                  } catch (error) {
                    report((error as Error).message);
                  }
                }}
              />
            </label>
            <div className="small-property">
              <span>Original size</span>
              <strong>{selected.size?.toFixed(1) ?? "—"} pt</strong>
            </div>
            <div className="small-property">
              <span>Original color</span>
              <strong>
                <i style={{ background: selected.color }} /> {selected.color}
              </strong>
            </div>
            <button
              className="button primary full"
              disabled={!text.trim() || (text === selected.text && !font)}
              onClick={() =>
                update(
                  text,
                  font === "upload" ? undefined : font || undefined,
                  font === "upload" ? fontData : undefined,
                )
              }
            >
              Apply replacement
            </button>
          </>
        )}
        {selected.kind === "image" && (
          <button className="button secondary full" onClick={replaceImage}>
            <ImagePlus size={15} /> Replace image
          </button>
        )}
      </div>
      <div className="inspector-section">
        <h3>Transform</h3>
        <div className="form-grid">
          <label className="field-label">
            Move X (pt)
            <input
              type="number"
              value={dx}
              onChange={(e) => setDx(e.target.value)}
            />
          </label>
          <label className="field-label">
            Move Y (pt)
            <input
              type="number"
              value={dy}
              onChange={(e) => setDy(e.target.value)}
            />
          </label>
          <label className="field-label">
            Scale (%)
            <input
              type="number"
              min="1"
              max="500"
              value={resize}
              onChange={(e) => setResize(e.target.value)}
            />
          </label>
          <label className="field-label">
            Rotate (°)
            <input
              type="number"
              value={rotation}
              onChange={(e) => setRotation(e.target.value)}
            />
          </label>
        </div>
        <button
          className="button secondary full"
          disabled={
            +resize < 1 ||
            +resize > 500 ||
            (+dx === 0 && +dy === 0 && +resize === 100 && +rotation === 0)
          }
          onClick={() => transform(+dx, +dy, +resize / 100, +rotation)}
        >
          Apply transform
        </button>
      </div>
      <div className="inspector-section">
        <button className="button danger full" onClick={remove}>
          <Trash2 size={15} /> Delete object
        </button>
      </div>
    </>
  );
}

function TextBlockEditor({
  rows,
  update,
}: {
  rows: TextRow[];
  update: (text: string) => void;
}) {
  const initial = rows.map(({ text }) => text).join("\n");
  const [text, setText] = useState(initial);
  return (
    <div className="inspector-section">
      <h3>{rows.length === 1 ? "Selected line" : "Selected text"}</h3>
      <label className="field-label">
        Replacement text
        <textarea
          aria-label="Replacement text"
          rows={Math.min(12, Math.max(4, rows.length + 2))}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      <button
        className="button primary full"
        disabled={!text.trim() || text === initial}
        onClick={() => update(text)}
      >
        Apply replacement
      </button>
    </div>
  );
}

function SelectionLinks({
  links,
  failed,
  add,
  edit,
}: {
  links?: PageLink[];
  failed: boolean;
  add: () => void;
  edit: (link: PageLink) => void;
}) {
  return (
    <section className="inspector-section" aria-label="Selection links">
      <h3>Link</h3>
      {links?.length ? (
        links.map((link) => (
          <div className="selection-link" key={link.id}>
            {link.url ? (
              <a href={link.url} target="_blank" rel="noopener noreferrer">
                {link.url}
              </a>
            ) : (
              <span>
                {typeof link.dest === "string"
                  ? link.dest
                  : link.dest
                    ? "Page in this PDF"
                    : "Destination unavailable"}
              </span>
            )}
            <button
              className="button secondary full"
              onClick={() => edit(link)}
            >
              <Link2 size={15} /> Edit link
            </button>
          </div>
        ))
      ) : links ? (
        <button className="button secondary full" onClick={add}>
          <Link2 size={15} /> Add link
        </button>
      ) : (
        <p className="side-note">
          {failed ? "Link details unavailable." : "Checking for links…"}
        </p>
      )}
    </section>
  );
}

export function Inspector({
  tool,
  selected,
  rows,
  style,
  info,
  page,
  count,
  viewOnly,
  revision,
  onStyle,
  close,
  choose,
  onQuickAction,
  onText,
  onSelectLine,
  onReplaceRows,
  links,
  linkLookupFailed,
  onAddLink,
  onEditLink,
  onDelete,
  onReplaceImage,
  onTransform,
  report,
}: {
  tool: Tool;
  selected?: NativeObject;
  rows?: TextRow[];
  style: Styling;
  info?: DocumentInfo;
  page: number;
  count: number;
  viewOnly: boolean;
  revision: number;
  onStyle: (style: Styling) => void;
  close: () => void;
  choose: (tool: Tool) => void;
  onQuickAction: (key: string) => void;
  onText: (text: string, font?: string, fontData?: Uint8Array) => void;
  onAddLink: () => void;
  onEditLink: (link: PageLink) => void;
  links?: PageLink[];
  linkLookupFailed: boolean;
  onDelete: () => void;
  onReplaceImage: () => void;
  onSelectLine?: () => void;
  onReplaceRows: (text: string) => void;
  onTransform: (dx: number, dy: number, scale: number, degrees: number) => void;
  report: (message: string) => void;
}) {
  const [panel, setTab] = useState({ tab: "properties", selected });
  const tab =
    selected && selected !== panel.selected ? "properties" : panel.tab;
  const hint = toolHints[tool];
  const styled = [
    "rectangle",
    "ellipse",
    "line",
    "arrow",
    "ink",
    "highlight",
    "text",
    "signature",
  ].includes(tool);
  return (
    <aside className="inspector" aria-label="Properties panel">
      <div className="panel-heading">
        <div>
          <h2>Inspector</h2>
        </div>
        <IconButton name="Hide inspector" onClick={close}>
          <PanelRightClose size={17} />
        </IconButton>
      </div>
      <div
        className="inspector-tabs"
        role="tablist"
        aria-label="Inspector tabs"
      >
        <button
          role="tab"
          aria-selected={tab === "properties"}
          onClick={() => setTab({ tab: "properties", selected })}
        >
          Properties
        </button>
        <button
          role="tab"
          aria-selected={tab === "document"}
          onClick={() => setTab({ tab: "document", selected })}
        >
          Document
        </button>
      </div>
      <div className="inspector-scroll">
        {tab === "properties" && selected?.kind === "text" && !viewOnly && (
          <SelectionLinks
            links={links}
            failed={linkLookupFailed}
            add={onAddLink}
            edit={onEditLink}
          />
        )}
        {tab === "document" ? (
          <>
            <div className="inspector-section">
              <h3>Document information</h3>
              <div className="small-property">
                <span>Pages</span>
                <strong>{count}</strong>
              </div>
              <div className="small-property">
                <span>Current page</span>
                <strong>{page + 1}</strong>
              </div>
              <div className="small-property">
                <span>Title</span>
                <strong>{info?.metadata.title || "Untitled"}</strong>
              </div>
              <div className="small-property">
                <span>Author</span>
                <strong>{info?.metadata.author || "—"}</strong>
              </div>
              <div className="small-property">
                <span>Form fields</span>
                <strong>{info?.fields.length ?? "—"}</strong>
              </div>
              <div className="small-property">
                <span>Access</span>
                <strong>{viewOnly ? "Read only" : "Editable"}</strong>
              </div>
              {info?.signed && (
                <p className="notice">
                  Changes may invalidate the document’s cryptographic
                  signatures.
                </p>
              )}
              {info?.xfa && (
                <p className="notice">
                  This document contains XFA forms. XFA field editing is
                  unavailable.
                </p>
              )}
            </div>
            <div className="inspector-section">
              <ActionRow
                icon={<FileText size={16} />}
                onClick={() => onQuickAction("metadata")}
                disabled={viewOnly}
              >
                Edit metadata
              </ActionRow>
              <ActionRow
                icon={<FileCheck2 size={16} />}
                onClick={() => onQuickAction("recent")}
              >
                Local files
              </ActionRow>
            </div>
          </>
        ) : rows && !viewOnly ? (
          <TextBlockEditor
            key={`${page}-${revision}-${rows.flatMap(({ runs }) => runs.map(({ index }) => index)).join(",")}`}
            rows={rows}
            update={onReplaceRows}
          />
        ) : selected && !viewOnly ? (
          <SelectionEditor
            key={`${page}-${selected.index}-${revision}`}
            selected={selected}
            update={onText}
            selectLine={onSelectLine}
            remove={onDelete}
            replaceImage={onReplaceImage}
            transform={onTransform}
            report={report}
          />
        ) : (
          <>
            <div className="inspector-empty">
              <div className="selection-icon">
                {hint ? (
                  <MousePointer2 size={25} strokeWidth={1.6} />
                ) : (
                  <SquareDashedMousePointer size={27} strokeWidth={1.5} />
                )}
              </div>
              <h3>{hint ? "Tool ready" : "No selection"}</h3>
              <p>
                {hint ??
                  "Select text or an object on the page to see its properties here."}
              </p>
              {!hint && !viewOnly && count > 0 && (
                <button
                  className="text-button"
                  onClick={() => choose("editText")}
                >
                  Edit existing text <ArrowRight size={14} />
                </button>
              )}
            </div>
            {styled && (
              <div className="inspector-section">
                <h3>Tool appearance</h3>
                <div className="form-grid">
                  <label className="field-label">
                    Color
                    <input
                      type="color"
                      value={style.color}
                      onChange={(e) =>
                        onStyle({ ...style, color: e.target.value })
                      }
                    />
                  </label>
                  <label className="field-label">
                    Opacity (%)
                    <input
                      type="number"
                      min="5"
                      max="100"
                      value={Math.round(style.opacity * 100)}
                      onChange={(e) =>
                        onStyle({
                          ...style,
                          opacity: Math.min(
                            1,
                            Math.max(0.05, +e.target.value / 100),
                          ),
                        })
                      }
                    />
                  </label>
                  {tool === "text" ? (
                    <label className="field-label">
                      Size (pt)
                      <input
                        type="number"
                        min="6"
                        max="120"
                        value={style.size}
                        onChange={(e) =>
                          onStyle({
                            ...style,
                            size: Math.min(120, Math.max(6, +e.target.value)),
                          })
                        }
                      />
                    </label>
                  ) : (
                    <label className="field-label">
                      Stroke (pt)
                      <input
                        type="number"
                        min="1"
                        max="30"
                        value={style.thickness}
                        onChange={(e) =>
                          onStyle({
                            ...style,
                            thickness: Math.min(
                              30,
                              Math.max(1, +e.target.value),
                            ),
                          })
                        }
                      />
                    </label>
                  )}
                </div>
                {tool === "text" && (
                  <div className="checkbox-row">
                    <label>
                      <input
                        type="checkbox"
                        checked={style.bold}
                        onChange={(e) =>
                          onStyle({ ...style, bold: e.target.checked })
                        }
                      />{" "}
                      Bold
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={style.italic}
                        onChange={(e) =>
                          onStyle({ ...style, italic: e.target.checked })
                        }
                      />{" "}
                      Italic
                    </label>
                  </div>
                )}
              </div>
            )}
            <div className="inspector-section quick-actions">
              <h3>Quick actions</h3>
              <ActionRow
                icon={<Type size={16} />}
                disabled={viewOnly || !count}
                onClick={() => choose("text")}
              >
                Add text
              </ActionRow>
              <ActionRow
                icon={<ImagePlus size={16} />}
                disabled={viewOnly || !count}
                onClick={() => choose("image")}
              >
                Add image
              </ActionRow>
              <ActionRow
                icon={<RotateCw size={16} />}
                disabled={viewOnly || !count}
                onClick={() => onQuickAction("rotate")}
              >
                Rotate page
              </ActionRow>
              <ActionRow
                icon={<Crop size={16} />}
                disabled={viewOnly || !count}
                onClick={() => choose("crop")}
              >
                Crop page
              </ActionRow>
              <ActionRow
                icon={<ScanText size={16} />}
                disabled={viewOnly || !count}
                onClick={() => onQuickAction("ocr")}
              >
                Recognize text
              </ActionRow>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
