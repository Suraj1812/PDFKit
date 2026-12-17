"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowDownToLine,
  FileText,
  FolderOpen,
  Layers3,
  Search,
  Trash2,
} from "lucide-react";
import type {
  Box,
  Command,
  DocumentInfo,
  FormField,
  OcrWord,
  PdfLink,
} from "@/lib/pdf/model";
import { paperSizes } from "@/lib/pdf/model";
import { safeLink } from "@/lib/pdf/security";
import type { Recent } from "@/lib/storage/recent";
import type { EditorDocument } from "@/stores/editor";
import type { Placement, Tool } from "./page-surface";
import { ActionRow, IconButton, Modal } from "./ui";

export type DialogName =
  | "new"
  | "addPage"
  | "export"
  | "organize"
  | "tools"
  | "forms"
  | "metadata"
  | "ocr"
  | "ocrReview"
  | "recent"
  | "palette"
  | "password"
  | "place"
  | "editLink"
  | "resize"
  | "findReplace"
  | "decorate"
  | "redactExport"
  | "help";
export type DialogState = {
  name: DialogName;
  placement?: Placement;
  tool?: Tool;
  description?: string;
  link?: { page: number; target: PdfLink; expandedRegions?: Box[] };
  linkSelectedText?: boolean;
};
export type Output = {
  format: string;
  name: string;
  range: string;
  quality: number;
  flatten: boolean;
};
export type Action = {
  label: string;
  run: () => void;
  icon?: ReactNode;
  terms?: string;
  disabled?: boolean;
};

type DialogProps = {
  state: DialogState;
  doc?: EditorDocument;
  page: number;
  busy: boolean;
  chosen: number[];
  recent: Recent[];
  ocr: { page: number; words: OcrWord[] }[];
  actions: Action[];
  organize: Action[];
  tools: Action[];
  close: () => void;
  openFile: () => void;
  notify: (message: string) => void;
  blank: (width: number, height: number, append: boolean) => void;
  exportFile: (options: Output) => void;
  command: (command: Command) => void;
  place: (
    tool: Tool,
    placement: Placement,
    values: { text: string; url: string },
  ) => void;
  password: (value: string) => void;
  runOcr: (language: "eng" | "hin" | "eng+hin", all: boolean) => void;
  applyOcr: (result: { page: number; words: OcrWord[] }[]) => void;
  openRecent: (file: Recent) => void;
  deleteRecent: (file: Recent) => void;
  remember: () => void;
  replace: (find: string, replacement: string, font: string) => void;
  sanitized: (fileName: string) => void;
};

function DialogForm({
  children,
  confirm,
  close,
  onSubmit,
  busy,
  disabled,
}: {
  children: ReactNode;
  confirm: string;
  close: () => void;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  busy: boolean;
  disabled?: boolean;
}) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(e);
      }}
    >
      <div className="dialog-body">{children}</div>
      <div className="dialog-actions">
        <button type="button" className="button secondary" onClick={close}>
          Cancel
        </button>
        <button
          type="submit"
          className="button primary"
          disabled={busy || disabled}
        >
          {confirm}
        </button>
      </div>
    </form>
  );
}

function read(event: FormEvent<HTMLFormElement>, key: string) {
  return String(new FormData(event.currentTarget).get(key) ?? "");
}
function checked(event: FormEvent<HTMLFormElement>, key: string) {
  return new FormData(event.currentTarget).has(key);
}
function wrapAction(action: Action, close: () => void) {
  return () => {
    close();
    action.run();
  };
}

function PageSizeDialog({
  append,
  resize,
  props,
}: {
  append?: boolean;
  resize?: boolean;
  props: DialogProps;
}) {
  const [preset, setPreset] = useState<keyof typeof paperSizes | "custom">(
    "A4",
  );
  const { close, busy } = props;
  const [landscape, setLandscape] = useState(false);
  const title = resize
    ? "Resize current page"
    : append
      ? "Add a page"
      : "Create a blank PDF";
  return (
    <Modal
      title={title}
      description="Set the paper dimensions in PDF points."
      close={close}
    >
      <DialogForm
        close={close}
        busy={busy}
        confirm={
          resize ? "Resize page" : append ? "Add blank page" : "Create PDF"
        }
        onSubmit={(event) => {
          const dimensions =
            preset === "custom"
              ? [Number(read(event, "width")), Number(read(event, "height"))]
              : [...paperSizes[preset]];
          const [width, height] = landscape ? dimensions.reverse() : dimensions;
          close();
          if (resize)
            props.command({ type: "resize", page: props.page, width, height });
          else props.blank(width, height, !!append);
        }}
      >
        <label className="field-label">
          Paper size
          <select
            value={preset}
            onChange={(event) => setPreset(event.target.value as typeof preset)}
          >
            {Object.keys(paperSizes).map((size) => (
              <option key={size}>{size}</option>
            ))}
            <option value="custom">Custom dimensions</option>
          </select>
        </label>
        {preset === "custom" && (
          <div className="form-grid">
            <label className="field-label">
              Width (pt)
              <input
                type="number"
                name="width"
                defaultValue={612}
                min={36}
                max={5000}
                required
              />
            </label>
            <label className="field-label">
              Height (pt)
              <input
                type="number"
                name="height"
                defaultValue={792}
                min={36}
                max={5000}
                required
              />
            </label>
          </div>
        )}
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={landscape}
            onChange={(event) => setLandscape(event.target.checked)}
          />{" "}
          Landscape
        </label>
      </DialogForm>
    </Modal>
  );
}

function ExportDialog(props: DialogProps) {
  const [format, setFormat] = useState("pdf");
  const [range, setRange] = useState(
    props.chosen.length ? props.chosen.map((page) => page + 1).join(", ") : "",
  );
  const { close, doc, busy } = props;
  const readOnly = !!doc?.password;
  return (
    <Modal
      title="Export document"
      description="Choose a format and save the file to your device."
      close={close}
    >
      <DialogForm
        close={close}
        busy={busy}
        confirm="Download"
        onSubmit={(event) => {
          props.exportFile({
            format,
            name: read(event, "name"),
            range,
            quality: Number(read(event, "quality") || 0.9),
            flatten: checked(event, "flatten"),
          });
        }}
      >
        <label className="field-label">
          File name
          <input
            name="name"
            required
            defaultValue={doc?.name.replace(/\.pdf$/i, "") || "document"}
          />
        </label>
        <label className="field-label">
          Format
          <select
            value={format}
            onChange={(event) => setFormat(event.target.value)}
          >
            {!readOnly && (
              <>
                <option value="pdf">PDF document (.pdf)</option>
                <option value="split">One PDF per page (.zip)</option>
                <option value="compressed">Lossless repackage (.pdf)</option>
                <option value="raster">Smaller image-based PDF (.pdf)</option>
              </>
            )}
            <option value="original">Original file (.pdf)</option>
            <option value="png">Page images (.png / .zip)</option>
            <option value="jpg">Page images (.jpg / .zip)</option>
            <option value="text">Plain text (.txt)</option>
          </select>
        </label>
        {format !== "original" && (
          <label className="field-label">
            Pages
            <input
              name="range"
              placeholder="All pages (or 1, 3-5)"
              value={range}
              onChange={(e) => setRange(e.target.value)}
            />
          </label>
        )}
        {(format === "pdf" ||
          format === "split" ||
          format === "compressed") && (
          <label className="checkbox-row">
            <input name="flatten" type="checkbox" /> Flatten AcroForm fields
          </label>
        )}
        {["jpg", "raster"].includes(format) && (
          <label className="field-label">
            Image quality
            <select name="quality">
              <option value=".92">High</option>
              <option value=".72">Balanced</option>
              <option value=".48">Compact</option>
            </select>
          </label>
        )}
        {format === "raster" && (
          <p className="notice">
            Pages become images. Searchable text, forms, bookmarks and links are
            removed.
          </p>
        )}
        {format === "compressed" && (
          <p className="notice">
            Lossless repackaging can reduce structure overhead. Already
            optimized PDFs may grow.
          </p>
        )}
      </DialogForm>
    </Modal>
  );
}

function FormDialog(props: DialogProps) {
  const fields = props.doc?.info?.fields ?? [];
  const [values, setValues] = useState<Record<string, FormField["value"]>>({});
  const assign = (name: string, value: FormField["value"]) =>
    setValues((current) => ({ ...current, [name]: value }));
  if (props.doc?.info?.xfa)
    return (
      <Modal
        title="AcroForm fields"
        close={props.close}
        description="Dynamic XFA form fields cannot be edited in this browser."
      />
    );
  return (
    <Modal
      title="Fill form"
      close={props.close}
      description={
        fields.length
          ? "Changes are saved to the PDF’s interactive form fields."
          : "This PDF contains no supported interactive fields."
      }
    >
      {!!fields.length && (
        <DialogForm
          close={props.close}
          confirm="Apply form values"
          busy={props.busy}
          disabled={!Object.keys(values).length}
          onSubmit={() => {
            props.close();
            props.command({ type: "formValues", values });
          }}
        >
          <button
            type="button"
            className="button secondary"
            onClick={() =>
              setValues(
                Object.fromEntries(
                  fields
                    .filter((f) => f.kind !== "unsupported")
                    .map((f) => [
                      f.name,
                      f.kind === "checkbox"
                        ? false
                        : f.kind === "list"
                          ? []
                          : "",
                    ]),
                ),
              )
            }
          >
            Clear form values
          </button>
          {fields.map((field) => {
            const value = values[field.name] ?? field.value;
            const label = field.name + (field.required ? " *" : "");
            if (field.kind === "checkbox")
              return (
                <label className="checkbox-row" key={field.name}>
                  <input
                    type="checkbox"
                    checked={value === true}
                    onChange={(e) => assign(field.name, e.target.checked)}
                  />{" "}
                  {label}
                </label>
              );
            if (field.kind === "text")
              return (
                <label key={field.name} className="field-label">
                  {label}
                  <textarea
                    rows={2}
                    value={String(value)}
                    onChange={(e) => assign(field.name, e.target.value)}
                  />
                </label>
              );
            if (field.kind === "unsupported")
              return (
                <p className="side-note" key={field.name}>
                  {label} · read only
                </p>
              );
            return (
              <label key={field.name} className="field-label">
                {label}
                <select
                  multiple={field.kind === "list"}
                  value={
                    field.kind === "list"
                      ? Array.isArray(value)
                        ? value
                        : []
                      : Array.isArray(value)
                        ? (value[0] ?? "")
                        : String(value)
                  }
                  onChange={(e) =>
                    assign(
                      field.name,
                      field.kind === "list"
                        ? [...e.target.selectedOptions].map((o) => o.value)
                        : e.target.value,
                    )
                  }
                >
                  {field.kind !== "list" && (
                    <option value="">Unselected</option>
                  )}
                  {field.options.map((option) => (
                    <option key={option}>{option}</option>
                  ))}
                </select>
              </label>
            );
          })}
        </DialogForm>
      )}
    </Modal>
  );
}

function FieldDialog({
  props,
  placement,
}: {
  props: DialogProps;
  placement: Placement;
}) {
  const [kind, setKind] = useState<FormField["kind"]>("text");
  return (
    <Modal title="Create form field" close={props.close}>
      <DialogForm
        close={props.close}
        busy={props.busy}
        confirm="Add field"
        onSubmit={(event) => {
          const name = read(event, "name").trim();
          if (!name) return;
          const options = read(event, "options")
            .split("\n")
            .map((value) => value.trim())
            .filter(Boolean);
          props.close();
          props.command({
            type: "createField",
            page: placement.page,
            box: placement.box,
            kind,
            name,
            options,
            multiline: checked(event, "multiline"),
            required: checked(event, "required"),
          });
        }}
      >
        <label className="field-label">
          Field name
          <input name="name" required />
        </label>
        <label className="field-label">
          Type
          <select
            value={kind}
            onChange={(event) =>
              setKind(event.target.value as FormField["kind"])
            }
          >
            <option value="text">Text field</option>
            <option value="checkbox">Checkbox</option>
            <option value="radio">Radio group</option>
            <option value="dropdown">Dropdown</option>
            <option value="list">List box</option>
          </select>
        </label>
        {["radio", "dropdown", "list"].includes(kind) && (
          <label className="field-label">
            One choice per line
            <textarea rows={3} name="options" required />
          </label>
        )}
        <div className="checkbox-row">
          <label>
            <input type="checkbox" name="required" /> Required
          </label>
          {kind === "text" && (
            <label>
              <input type="checkbox" name="multiline" /> Multiline
            </label>
          )}
        </div>
      </DialogForm>
    </Modal>
  );
}

function MetadataDialog(props: DialogProps) {
  const values = props.doc?.info?.metadata;
  const keys: (keyof DocumentInfo["metadata"])[] = [
    "title",
    "author",
    "subject",
    "keywords",
  ];
  return (
    <Modal
      title="Document metadata"
      close={props.close}
      description="Edit basic properties or remove the document information dictionary and catalog XMP."
    >
      <DialogForm
        close={props.close}
        busy={props.busy}
        confirm="Apply metadata"
        onSubmit={(event) => {
          const values = Object.fromEntries(
            keys.map((key) => [key, read(event, key)]),
          ) as DocumentInfo["metadata"];
          props.close();
          props.command({
            type: "metadata",
            values,
            clearDetails: checked(event, "clear"),
          });
        }}
      >
        {keys.map((key) => (
          <label className="field-label capitalize" key={key}>
            {key}
            <input name={key} defaultValue={values?.[key]} />
          </label>
        ))}
        <label className="checkbox-row">
          <input type="checkbox" name="clear" /> Remove basic metadata and
          catalog XMP
        </label>
        <p className="notice">
          Use sanitized export for a fresh PDF without embedded attachments,
          hidden text or source metadata.
        </p>
      </DialogForm>
    </Modal>
  );
}

function OcrReview(props: DialogProps) {
  const [result, setResult] = useState(props.ocr);
  return (
    <Modal
      title="Review recognized text"
      description="Correct individual words before adding the searchable text layer. Percentages are OCR confidence scores."
      close={props.close}
      wide
    >
      <DialogForm
        close={props.close}
        busy={props.busy}
        confirm="Add searchable layer"
        disabled={!result.some((page) => page.words.length)}
        onSubmit={() => props.applyOcr(result)}
      >
        {!result.some((page) => page.words.length) && (
          <p className="notice">
            No words were recognized on the selected pages.
          </p>
        )}
        {result.map((page, i) => (
          <section className="ocr-page" key={page.page}>
            <h3>Page {page.page + 1}</h3>
            <div className="ocr-words">
              {page.words.map((word, j) => (
                <label className="ocr-word" key={j}>
                  <input
                    aria-label={`Page ${page.page + 1} word ${j + 1}`}
                    value={word.text}
                    onChange={(event) =>
                      setResult((current) =>
                        current.map((entry, a) =>
                          a === i
                            ? {
                                ...entry,
                                words: entry.words.map((item, b) =>
                                  b === j
                                    ? { ...item, text: event.target.value }
                                    : item,
                                ),
                              }
                            : entry,
                        ),
                      )
                    }
                  />
                  <span>{Math.round(word.confidence)}%</span>
                </label>
              ))}
            </div>
          </section>
        ))}
      </DialogForm>
    </Modal>
  );
}

function Palette({ actions, close }: { actions: Action[]; close: () => void }) {
  const [query, setQuery] = useState("");
  const filtered = actions.filter(
    (action) =>
      !action.disabled &&
      (action.label + (action.terms ?? ""))
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return (
    <Modal title="Command palette" close={close}>
      <div className="dialog-body">
        <label className="search-field">
          <Search size={18} />
          <input
            autoFocus
            placeholder="Search actions"
            aria-label="Search actions"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && filtered[0])
                wrapAction(filtered[0], close)();
            }}
          />
        </label>
        <div className="dialog-action-list">
          {filtered.length ? (
            filtered.map((action) => (
              <ActionRow
                key={action.label}
                onClick={wrapAction(action, close)}
                icon={action.icon ?? <FileText size={16} />}
              >
                {action.label}
              </ActionRow>
            ))
          ) : (
            <p className="side-note">No matching commands.</p>
          )}
        </div>
      </div>
    </Modal>
  );
}

export function EditorDialog(props: DialogProps) {
  const { state, close, busy } = props;
  const focus = state.name;
  if (focus === "new" || focus === "addPage" || focus === "resize")
    return (
      <PageSizeDialog
        props={props}
        append={focus === "addPage"}
        resize={focus === "resize"}
      />
    );
  if (focus === "export") return <ExportDialog {...props} />;
  if (focus === "forms") return <FormDialog {...props} />;
  if (focus === "metadata") return <MetadataDialog {...props} />;
  if (focus === "ocrReview") return <OcrReview {...props} />;
  if (focus === "palette")
    return <Palette actions={props.actions} close={close} />;
  if (focus === "organize" || focus === "tools")
    return (
      <Modal
        title={focus === "tools" ? "PDF tools" : "Organize pages"}
        close={close}
      >
        <div className="dialog-body dialog-action-list">
          {(focus === "tools" ? props.tools : props.organize).map((action) => (
            <ActionRow
              key={action.label}
              disabled={action.disabled}
              icon={action.icon ?? <Layers3 size={16} />}
              onClick={wrapAction(action, close)}
            >
              {action.label}
            </ActionRow>
          ))}
        </div>
      </Modal>
    );
  if (focus === "recent")
    return (
      <Modal
        title="Recent files"
        description="Saved copies and their edit history stay in this browser."
        close={close}
      >
        <div className="dialog-body">
          {props.doc &&
            !props.doc.password &&
            !props.doc.sample &&
            !props.doc.remember && (
              <button
                className="button secondary"
                disabled={busy}
                onClick={props.remember}
              >
                <ArrowDownToLine size={16} /> Save this PDF on this device
              </button>
            )}
          {props.doc?.storageError && (
            <p className="notice">{props.doc.storageError}</p>
          )}
          {props.recent.length ? (
            props.recent.map((file) => (
              <div key={file.id} className="recent-row">
                <div className="recent-file">
                  <button
                    className="button ghost"
                    disabled={busy}
                    onClick={() => props.openRecent(file)}
                  >
                    <FileText size={17} /> {file.name}
                  </button>
                  <p className="side-note">
                    {new Intl.NumberFormat(undefined, {
                      style: "unit",
                      unit: "kilobyte",
                      maximumFractionDigits: 1,
                    }).format(file.size / 1024)}{" "}
                    · {new Date(file.saved).toLocaleString()}
                  </p>
                </div>
                <IconButton
                  name={`Remove local copy of ${file.name}`}
                  disabled={busy}
                  onClick={() => props.deleteRecent(file)}
                >
                  <Trash2 size={16} />
                </IconButton>
              </div>
            ))
          ) : (
            <p className="side-note">
              No documents are stored in this browser.
            </p>
          )}
          <button
            className="button ghost"
            onClick={() => {
              close();
              props.openFile();
            }}
          >
            <FolderOpen size={16} /> Open a PDF
          </button>
        </div>
      </Modal>
    );
  if (focus === "password")
    return (
      <Modal
        title="Unlock PDF for viewing"
        description={state.description ?? "Enter the document password."}
        close={close}
      >
        <DialogForm
          close={close}
          confirm="Open document"
          busy={busy}
          onSubmit={(event) => props.password(read(event, "password"))}
        >
          <label className="field-label">
            Password
            <input name="password" type="password" autoFocus required />
          </label>
        </DialogForm>
      </Modal>
    );
  if (focus === "ocr")
    return (
      <Modal
        title="Recognize text"
        description="OCR runs in your browser. Results depend on scan quality. Review the text before adding it to your PDF."
        close={close}
      >
        <DialogForm
          close={close}
          confirm="Run OCR"
          busy={busy}
          onSubmit={(event) => {
            const language = read(event, "language") as
              | "eng"
              | "hin"
              | "eng+hin";
            const all = checked(event, "all");
            close();
            props.runOcr(language, all);
          }}
        >
          <label className="field-label">
            Language
            <select name="language">
              <option value="eng">English</option>
              <option value="hin">Hindi</option>
              <option value="eng+hin">English and Hindi</option>
            </select>
          </label>
          <label className="checkbox-row">
            <input type="checkbox" name="all" /> Process all pages
          </label>
          <p className="notice">
            OCR keeps the original scanned image and adds searchable text.
            Changing a scan’s visible lettering requires editing the image.
          </p>
        </DialogForm>
      </Modal>
    );
  if (focus === "editLink" && state.link) {
    const { page, target, expandedRegions } = state.link;
    return (
      <Modal title="Edit link" close={close}>
        <DialogForm
          close={close}
          confirm="Save link"
          busy={busy}
          onSubmit={(event) => {
            const url = safeLink(read(event, "url").trim());
            if (!url) {
              props.notify("Enter a valid HTTP, HTTPS, mailto or tel link.");
              return;
            }
            close();
            props.command({
              type: "editLink",
              page,
              link: target,
              url,
              regions: checked(event, "expandLink")
                ? expandedRegions
                : undefined,
            });
          }}
        >
          <label className="field-label">
            Destination URL
            <input
              name="url"
              defaultValue={target.url}
              placeholder="https://example.com"
              autoFocus
              required
            />
          </label>
          {expandedRegions && (
            <label className="checkbox-row">
              <input type="checkbox" name="expandLink" />
              Apply link to all selected text
            </label>
          )}
          <button
            type="button"
            className="button danger"
            disabled={busy}
            onClick={() => {
              close();
              props.command({ type: "editLink", page, link: target });
            }}
          >
            <Trash2 size={15} /> Remove link
          </button>
        </DialogForm>
      </Modal>
    );
  }
  if (focus === "place" && state.placement && state.tool) {
    const placement = state.placement;
    const tool = state.tool;
    if (tool === "field")
      return <FieldDialog props={props} placement={placement} />;
    if (tool === "note" && state.description)
      return (
        <Modal title="PDF comment" close={close}>
          <p className="dialog-body">{state.description}</p>
        </Modal>
      );
    return (
      <Modal
        title={
          tool === "note"
            ? "Add comment"
            : tool === "link"
              ? "Insert link"
              : "Add text"
        }
        close={close}
      >
        <DialogForm
          close={close}
          confirm={tool === "link" ? "Add link" : "Place on page"}
          busy={busy}
          onSubmit={(event) => {
            const values = {
              text: read(event, "text"),
              url: read(event, "url").trim(),
            };
            if (tool === "link" && !safeLink(values.url)) {
              props.notify("Enter a valid HTTP, HTTPS, mailto or tel link.");
              return;
            }
            close();
            props.place(tool, placement, values);
          }}
        >
          {tool === "link" && (
            <label className="field-label">
              Destination URL
              <input
                name="url"
                placeholder="https://example.com"
                autoFocus
                required
              />
            </label>
          )}
          {!state.linkSelectedText && (
            <label className="field-label">
              {tool === "link" ? "Label (optional)" : "Text"}
              <textarea
                name="text"
                rows={4}
                autoFocus={tool !== "link"}
                required={tool !== "link"}
              />
            </label>
          )}
        </DialogForm>
      </Modal>
    );
  }
  if (focus === "findReplace")
    return (
      <Modal
        title="Find and replace"
        description="Replace matching strings within supported top-level text runs across all pages."
        close={close}
      >
        <DialogForm
          close={close}
          confirm="Replace all"
          busy={busy}
          onSubmit={(event) => {
            const find = read(event, "find");
            const replacement = read(event, "replacement");
            const font = read(event, "font");
            close();
            props.replace(find, replacement, font);
          }}
        >
          <label className="field-label">
            Find
            <input name="find" required autoFocus />
          </label>
          <label className="field-label">
            Replace with
            <input name="replacement" />
          </label>
          <label className="field-label">
            Font
            <select name="font">
              <option value="">Original font</option>
              <option value="Helvetica">Helvetica</option>
              <option value="Times-Roman">Times Roman</option>
              <option value="Courier">Courier</option>
            </select>
          </label>
        </DialogForm>
      </Modal>
    );
  if (focus === "decorate")
    return (
      <Modal
        title="Add page decoration"
        close={close}
        description="Apply a repeating element to each page."
      >
        <DialogForm
          close={close}
          confirm="Apply to all pages"
          busy={busy}
          onSubmit={(event) => {
            const mode = read(event, "mode") as
              | "watermark"
              | "number"
              | "header"
              | "footer";
            const text = read(event, "text");
            if (mode !== "number" && !text.trim()) {
              props.notify("Enter text for the page decoration.");
              return;
            }
            close();
            props.command({ type: "decorate", mode, text });
          }}
        >
          <label className="field-label">
            Element
            <select name="mode">
              <option value="number">Page numbers</option>
              <option value="watermark">Text watermark</option>
              <option value="header">Header</option>
              <option value="footer">Footer</option>
            </select>
          </label>
          <label className="field-label">
            Decoration text
            <input
              name="text"
              placeholder="Required for watermark, header or footer"
            />
          </label>
        </DialogForm>
      </Modal>
    );
  if (focus === "redactExport")
    return (
      <Modal
        title="Export sanitized PDF"
        close={close}
        description="PDFKit permanently covers marked regions in freshly rendered page images, then builds a new PDF. The result has no original text objects, attachments, forms, links, metadata or revision history."
      >
        <DialogForm
          close={close}
          confirm="Export sanitized copy"
          busy={busy}
          onSubmit={(event) => {
            const name = read(event, "name");
            close();
            props.sanitized(name);
          }}
        >
          <label className="field-label">
            File name
            <input
              name="name"
              required
              defaultValue={`${props.doc?.name.replace(/\.pdf$/i, "") || "document"}-sanitized`}
            />
          </label>
          <label className="checkbox-row">
            <input required type="checkbox" /> I understand pages will become
            images and lose searchable text.
          </label>
        </DialogForm>
      </Modal>
    );
  return (
    <Modal title="Keyboard shortcuts" close={close}>
      <div className="dialog-body shortcut-list">
        {[
          ["Open a PDF", "⌘ / Ctrl + O"],
          ["Save as PDF", "⌘ / Ctrl + S"],
          ["Find text", "⌘ / Ctrl + F"],
          ["Command palette", "⌘ / Ctrl + K"],
          ["Undo", "⌘ / Ctrl + Z"],
          ["Redo", "⌘ / Ctrl + Shift + Z"],
          ["Select tool", "V"],
          ["Edit existing text", "E"],
          ["Add text", "T"],
          ["Clear selection", "Esc"],
        ].map(([label, shortcut]) => (
          <div key={label}>
            <span>{label}</span>
            <kbd>{shortcut}</kbd>
          </div>
        ))}
      </div>
    </Modal>
  );
}
