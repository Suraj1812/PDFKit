"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowDownToLine,
  ArrowRight,
  Check,
  CircleAlert,
  FilePlus2,
  Files,
  FolderOpen,
  ImagePlus,
  ScanText,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";
import { zipSync } from "fflate";
import { engine } from "@/lib/pdf/engine";
import { boundsOfBoxes, objectTransform } from "@/lib/pdf/coordinates";
import {
  expandLinkRegions,
  linksInSelection,
  readPageAnnotations,
  type PageLink,
} from "@/lib/pdf/annotations";
import { download, sanitizedExport } from "@/lib/pdf/download";
import {
  canvasBlob,
  isPasswordError,
  normalizeImage,
  openPdf,
  pageText,
  renderPage,
  searchDocument,
  verifyPdf,
  type PDFDocumentProxy,
} from "@/lib/pdf/renderer";
import type {
  Box,
  Command as PdfCommand,
  Mark,
  NativeChange,
  NativeObject,
  OcrWord,
  PdfLink,
  Point,
} from "@/lib/pdf/model";
import { parsePageRanges } from "@/lib/pdf/security";
import { replaceRows, textRows } from "@/lib/pdf/text-selection";
import { warmOfflineAssets } from "@/lib/storage/offline";
import {
  readActiveCopy,
  readPreferences,
  saveActiveCopy,
  savePreferences,
} from "@/lib/storage/preferences";
import { listRecent, readRecent, type Recent } from "@/lib/storage/recent";
import { useEditor } from "@/stores/editor";
import {
  EditorDialog,
  type Action,
  type DialogName,
  type DialogState,
  type Output,
} from "./dialogs";
import { Inspector, type Styling } from "./inspector";
import {
  objectAtPoint,
  PageSurface,
  type Placement,
  type Tool,
} from "./page-surface";
import { Sidebar, type SearchResult, type SidePanel } from "./sidebar";
import {
  Header,
  Rail,
  StatusBar,
  Toolbar,
  type Ribbon,
  type ViewMode,
  type ZoomMode,
} from "./toolbar";
import { IconButton } from "./ui";

type InputMode = "pdf" | "merge" | "image" | "replaceImage" | "imagePages";
type Message = { text: string; error: boolean; key: number };
type RevisionPdf = {
  id: string;
  bytes: Uint8Array<ArrayBuffer>;
  pdf: PDFDocumentProxy;
};

const SAMPLE_ID = "pdfkit-atrium";
let sampleBytes: Promise<Uint8Array<ArrayBuffer>> | undefined;
const initialStyle: Styling = {
  color: "#5948db",
  opacity: 1,
  size: 16,
  thickness: 2.4,
  bold: false,
  italic: false,
};
const basename = (name: string) =>
  name.replace(/\.(pdf|zip|png|jpg|txt)$/i, "");
const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
const formatBytes = (size: number) =>
  size >= 1024 * 1024
    ? `${(size / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(size / 1024))} KB`;

export function Workspace() {
  const state = useEditor();
  const doc = state.documents.find(({ id }) => id === state.activeId);
  const [rendered, setRendered] = useState<RevisionPdf>();
  const pdf = rendered?.id === doc?.id ? rendered?.pdf : undefined;
  const [tool, setTool] = useState<Tool>("select");
  const [ribbon, setRibbon] = useState<Ribbon>("Edit");
  const [style, setStyle] = useState<Styling>(initialStyle);
  const [side, setSide] = useState<SidePanel>("pages");
  const [left, setLeft] = useState(true);
  const [right, setRight] = useState(true);
  const [leftWidth, setLeftWidth] = useState(214);
  const [rightWidth, setRightWidth] = useState(280);
  const [dark, setDark] = useState(false);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [pageId, setPageId] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [selection, setSelection] = useState<{
    page: number;
    point: Point;
    range?: Box | "line";
    bytes: Uint8Array;
  }>();
  const [inspectedPage, setInspectedPage] = useState<{
    page: number;
    bytes: Uint8Array;
    objects: NativeObject[];
  }>();
  const [annotationPage, setAnnotationPage] = useState<{
    pdf: PDFDocumentProxy;
    page: number;
    links?: PageLink[];
  }>();
  const [view, setView] = useState<ViewMode>("continuous");
  const [zoom, setZoom] = useState<ZoomMode>("fitPage");
  const [limits, setLimits] = useState({ width: 800, height: 680 });
  const [paper, setPaper] = useState({ width: 612, height: 792 });
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [dialog, setDialog] = useState<DialogState>();
  const [busy, setBusy] = useState("");
  const running = useRef(false);
  const [cancelable, setCancelable] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const [flash, setFlash] = useState<Message>();
  const [recent, setRecent] = useState<Recent[]>([]);
  const [redactions, setRedactions] = useState<Record<string, Box[]>>({});
  const [ocrResult, setOcrResult] = useState<
    { page: number; words: OcrWord[] }[]
  >([]);
  const [ocrLanguage, setOcrLanguage] = useState("eng");
  const [dragging, setDragging] = useState(false);
  const [status, setStatus] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const intent = useRef<InputMode>("pdf");
  const pendingFile = useRef<{
    name: string;
    bytes: Uint8Array<ArrayBuffer>;
  } | null>(null);
  const pendingPlacement = useRef<Placement | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const workspace = useRef<HTMLDivElement>(null);
  const pointer = useRef<{
    x: number;
    y: number;
    scrollX: number;
    scrollY: number;
  } | null>(null);
  const page = Math.max(0, doc?.pageIds.indexOf(pageId) ?? 0);
  const count = pdf?.numPages ?? doc?.pageIds.length ?? 0;
  const currentIds = doc?.pageIds ?? [];
  const chosen = currentIds.flatMap((id, i) =>
    picked.includes(id) ? [i] : [],
  );
  const viewOnly = !!doc?.password;
  const editable = !!doc && !!pdf && !viewOnly && !busy;
  const configuredWidth = Math.max(
    180,
    limits.width - (limits.width < 700 ? 44 : 112),
  );
  const spreadWidth =
    view === "spread" ? (configuredWidth - 18) / 2 : configuredWidth;
  const scale =
    typeof zoom === "number"
      ? zoom
      : zoom === "fitPage"
        ? Math.min(
            spreadWidth / paper.width,
            Math.max(180, limits.height - 60) / paper.height,
          )
        : Math.min(1.02, spreadWidth / paper.width);
  const sampleTitles = doc?.sample
    ? Object.fromEntries(
        doc.originalIds.map((id, index) => [
          id,
          ["Cover", "Material palette", "Design notes"][index],
        ]),
      )
    : undefined;
  const currentId = doc?.id;
  const currentBytes = doc?.bytes;
  const password = doc?.password;
  const pageObjects =
    inspectedPage?.page === page && inspectedPage.bytes === rendered?.bytes
      ? inspectedPage.objects
      : [];
  const activeSelection =
    selection?.page === page &&
    selection.bytes === currentBytes &&
    rendered?.bytes === currentBytes
      ? selection
      : undefined;
  const clicked =
    activeSelection && objectAtPoint(pageObjects, activeSelection.point, tool);
  const range = activeSelection?.range;
  const wholeLine =
    clicked?.kind === "text"
      ? textRows(pageObjects).find((row) => row.runs.includes(clicked))
      : undefined;
  const rows =
    range === "line"
      ? wholeLine
        ? [wholeLine]
        : []
      : range
        ? textRows(
            pageObjects.filter(({ box }) => {
              const x = box.x + box.width / 2;
              const y = box.y + box.height / 2;
              return (
                x >= range.x &&
                x <= range.x + range.width &&
                y >= range.y &&
                y <= range.y + range.height
              );
            }),
          )
        : [];
  const runs = rows.flatMap((row) => row.runs);
  const group = runs.length > 1;
  const object = runs[0] ?? clicked;
  const selectionBoxes = object
    ? group
      ? rows.map(({ box }) => box)
      : [object.box]
    : [];
  const currentAnnotations =
    annotationPage?.page === page && annotationPage.pdf === pdf
      ? annotationPage
      : undefined;
  const selectionLinks = currentAnnotations?.links
    ? linksInSelection(currentAnnotations.links, selectionBoxes)
    : undefined;

  useEffect(() => {
    if (!pdf || tool !== "editText") return;
    let cancelled = false;
    void pdf
      .getPage(page + 1)
      .then(readPageAnnotations)
      .then((annotations) => {
        if (!cancelled)
          setAnnotationPage({
            pdf,
            page,
            links: annotations.filter(
              (annotation) => annotation.kind === "link",
            ),
          });
      })
      .catch(() => {
        if (!cancelled) setAnnotationPage({ pdf, page });
      });
    return () => {
      cancelled = true;
    };
  }, [pdf, page, tool]);

  const notify = useCallback(
    (text: string, error = false) => setFlash({ text, error, key: Date.now() }),
    [setFlash],
  );
  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(
      () => setFlash(undefined),
      flash.error ? 8500 : 4800,
    );
    return () => clearTimeout(timer);
  }, [flash]);

  const run = useCallback(
    async (label: string, workflow: () => Promise<void>) => {
      if (running.current) return;
      running.current = true;
      setBusy(label);
      try {
        await workflow();
      } catch (error) {
        if (
          abort.current?.signal.aborted ||
          (error instanceof Error && error.name === "AbortError")
        )
          notify("Operation canceled.");
        else notify(messageOf(error), true);
      } finally {
        running.current = false;
        setBusy("");
        abort.current = null;
        setCancelable(false);
      }
    },
    [notify, setBusy, setCancelable],
  );

  const updateRecent = useCallback(() => {
    void listRecent()
      .then(setRecent)
      .catch(() =>
        notify("Local document storage is unavailable in this browser.", true),
      );
  }, [notify]);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams(location.search);
    const showSample = params.has("sample");
    if (showSample) {
      queueMicrotask(() => {
        if (!cancelled) setStatus("Opening sample…");
      });
      sampleBytes ??= fetch("/samples/atrium.pdf")
        .then(async (response) => {
          if (!response.ok) throw new Error("The sample could not be loaded.");
          return new Uint8Array(await response.arrayBuffer());
        })
        .catch((error) => {
          sampleBytes = undefined;
          throw error;
        });
      void sampleBytes
        .then(async (bytes) => {
          if (!cancelled)
            await useEditor.getState().open({
              name: "The Atrium Project.pdf",
              bytes,
              id: SAMPLE_ID,
              sample: true,
            });
        })
        .catch((error) => {
          if (!cancelled) notify(messageOf(error), true);
        })
        .finally(() => {
          if (!cancelled) setStatus("");
        });
    } else if (!params.has("open")) {
      const id = readActiveCopy();
      if (id) {
        queueMicrotask(() => {
          if (!cancelled) setStatus("Restoring saved PDF…");
        });
        void readRecent(id)
          .then(async (saved) => {
            if (cancelled || useEditor.getState().activeId) return;
            if (saved)
              await useEditor
                .getState()
                .open({ id, name: saved.name, bytes: saved.bytes, saved });
            else saveActiveCopy();
          })
          .catch((error) => {
            if (!cancelled) notify(messageOf(error), true);
          })
          .finally(() => {
            if (!cancelled) setStatus("");
          });
      }
    }
    const preferences = readPreferences();
    queueMicrotask(() => {
      if (cancelled) return;
      setDark(!!preferences.dark);
      if (preferences.view) setView(preferences.view);
      if (preferences.zoom) setZoom(preferences.zoom);
      setPreferencesReady(true);
      if (window.matchMedia("(max-width: 860px)").matches) setRight(false);
      if (window.matchMedia("(max-width: 640px)").matches) setLeft(false);
    });
    updateRecent();
    void warmOfflineAssets();
    return () => {
      cancelled = true;
    };
  }, [notify, updateRecent]);

  useEffect(() => {
    if (preferencesReady) savePreferences({ dark, view, zoom });
  }, [dark, preferencesReady, view, zoom]);

  useEffect(() => {
    if (!currentId || !currentBytes) return;
    let stale = false;
    let proxy: PDFDocumentProxy | undefined;
    void openPdf(currentBytes, password)
      .then((next) => {
        proxy = next;
        if (stale) void next.loadingTask.destroy();
        else setRendered({ id: currentId, bytes: currentBytes, pdf: next });
      })
      .catch((error) => {
        if (!stale) notify(messageOf(error), true);
      });
    return () => {
      stale = true;
      if (proxy) {
        const previous = proxy;
        window.setTimeout(() => {
          void previous.loadingTask.destroy();
        }, 400);
      }
    };
  }, [currentId, currentBytes, notify, password]);

  useEffect(() => {
    if (dialog?.name === "recent") updateRecent();
  }, [dialog?.name, updateRecent]);

  useEffect(() => {
    let stale = false;
    if (pdf && page < pdf.numPages)
      void pdf
        .getPage(page + 1)
        .then((item) => {
          const dimensions = item.getViewport({ scale: 1 });
          if (!stale)
            setPaper({ width: dimensions.width, height: dimensions.height });
        })
        .catch(() => {});
    return () => {
      stale = true;
    };
  }, [page, pdf]);

  useEffect(() => {
    if (!currentBytes || viewOnly || !["editText", "editObject"].includes(tool))
      return;
    let stale = false;
    void engine
      .run("objects", { bytes: currentBytes, page })
      .then((objects) => {
        if (!stale) setInspectedPage({ page, bytes: currentBytes, objects });
      })
      .catch((error) => {
        if (!stale) notify(messageOf(error), true);
      });
    return () => {
      stale = true;
    };
  }, [currentBytes, page, tool, viewOnly, notify]);

  useEffect(() => {
    if (!pdf || !query.trim()) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      setSearching(true);
      void searchDocument(pdf, query.trim(), controller.signal)
        .then((next) => {
          if (!controller.signal.aborted) {
            setResults(next);
            setSearching(false);
          }
        })
        .catch((error) => {
          if (!controller.signal.aborted) {
            notify(messageOf(error), true);
            setSearching(false);
          }
        });
    }, 180);
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [notify, pdf, query]);

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) =>
      setLimits({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    let pinchStart = 0;
    const currentScale = () => Number(el.dataset.scale) || 1;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      setZoom(
        Math.max(
          0.25,
          Math.min(4, currentScale() * Math.exp(-event.deltaY / 320)),
        ),
      );
    };
    const touch = (event: TouchEvent) => {
      if (event.touches.length !== 2) {
        pinchStart = 0;
        return;
      }
      const delta = Math.hypot(
        event.touches[0].clientX - event.touches[1].clientX,
        event.touches[0].clientY - event.touches[1].clientY,
      );
      if (pinchStart > 0) {
        if (event.cancelable) event.preventDefault();
        setZoom(
          Math.max(0.25, Math.min(4, (currentScale() * delta) / pinchStart)),
        );
      }
      pinchStart = delta;
    };
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("touchstart", touch, { passive: false });
    el.addEventListener("touchmove", touch, { passive: false });
    el.addEventListener("touchend", touch);
    return () => {
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("touchstart", touch);
      el.removeEventListener("touchmove", touch);
      el.removeEventListener("touchend", touch);
    };
  }, []);

  useEffect(() => {
    const unload = (event: BeforeUnloadEvent) => {
      if (
        running.current ||
        useEditor
          .getState()
          .documents.some(
            (item) =>
              item.cursor !== item.savedCursor &&
              (!item.remember || item.storageError),
          )
      ) {
        event.preventDefault();
      }
    };
    window.addEventListener("beforeunload", unload);
    return () => window.removeEventListener("beforeunload", unload);
  }, []);

  function openDialog(name: DialogName) {
    setDialog({ name });
  }
  function closeDialog() {
    setDialog(undefined);
  }
  function launch(mode: InputMode) {
    if (!file.current) return;
    intent.current = mode;
    file.current.accept = ["pdf", "merge"].includes(mode)
      ? ".pdf,application/pdf"
      : ".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp";
    file.current.multiple = ["pdf", "merge", "imagePages"].includes(mode);
    file.current.value = "";
    file.current.click();
  }
  function resetView() {
    setPageId("");
    setPicked([]);
    setSelection(undefined);
    setQuery("");
    setResults([]);
    setSearching(false);
    setRedactions({});
    setTool("select");
    if (stage.current) stage.current.scrollTop = 0;
  }
  function choose(tool: Tool) {
    if (!["select", "hand"].includes(tool) && !editable) return;
    setTool(tool);
    setSelection(undefined);
    if (!["select", "hand"].includes(tool)) setRight(true);
    if (tool === "highlight")
      setStyle({ ...style, color: "#ffd34f", opacity: 0.42 });
    else if (style.color === "#ffd34f") setStyle(initialStyle);
  }
  function pickPage(index: number) {
    if (index === page) return;
    setPageId(currentIds[index] || "");
    setSelection(undefined);
  }
  function go(index: number) {
    if (index < 0 || index >= count) return;
    pickPage(index);
    if (view !== "single") {
      const target = stage.current?.querySelector<HTMLElement>(
        `[data-page="${index + 1}"]`,
      );
      if (target && stage.current) {
        const frame = stage.current.getBoundingClientRect();
        stage.current.scrollTop +=
          target.getBoundingClientRect().top - frame.top - 26;
      }
    } else if (stage.current) stage.current.scrollTop = 0;
  }
  async function goDestination(value: unknown) {
    if (!pdf || !value) return;
    try {
      const resolved =
        typeof value === "string" ? await pdf.getDestination(value) : value;
      if (!Array.isArray(resolved) || !resolved.length) return;
      const target = resolved[0];
      go(typeof target === "number" ? target : await pdf.getPageIndex(target));
    } catch (error) {
      notify(messageOf(error), true);
    }
  }
  function scrolled() {
    if (view === "single" || !stage.current) return;
    const bounds = stage.current.getBoundingClientRect();
    const offset = bounds.top + Math.min(bounds.height * 0.36, 150);
    const candidate = Array.from(
      stage.current.querySelectorAll<HTMLElement>("[data-page]"),
    ).find((item) => {
      const rect = item.getBoundingClientRect();
      return rect.top <= offset && rect.bottom > offset;
    });
    if (candidate) pickPage(Number(candidate.dataset.page) - 1);
  }
  function signedOkay() {
    return (
      !doc?.info?.signed ||
      window.confirm(
        "Saving changes may invalidate cryptographic signatures. Continue?",
      )
    );
  }
  async function apply(operation: PdfCommand, success = "Changes applied.") {
    if (!doc) return;
    await state.commit(doc.id, operation);
    const updated = useEditor
      .getState()
      .documents.find(({ id }) => id === doc.id);
    const storageError = updated?.storageError;
    const changesLink =
      operation.type === "editLink" ||
      (operation.type === "mark" && operation.mark.kind === "link");
    setSelection((previous) =>
      changesLink &&
      updated &&
      previous?.bytes === doc.bytes &&
      previous.page === operation.page
        ? { ...previous, bytes: updated.bytes }
        : undefined,
    );
    if (
      operation.type !== "native" &&
      operation.type !== "mark" &&
      operation.type !== "editLink" &&
      operation.type !== "formValues"
    )
      setRedactions({});
    if (storageError) notify(storageError, true);
    else if (success) notify(success);
  }
  function command(operation: PdfCommand, success?: string) {
    if (!editable || !signedOkay()) return;
    void run("Applying changes…", () => apply(operation, success));
  }
  function native(change: NativeChange) {
    command({ type: "native", pages: [{ page, changes: [change] }] });
  }

  function openLinkEditor(
    linkPage: number,
    { id, box, url }: PdfLink,
    expandedRegions?: Box[],
  ) {
    if (!editable || currentBytes !== rendered?.bytes) return;
    pickPage(linkPage);
    setDialog({
      name: "editLink",
      link: { page: linkPage, target: { id, box, url }, expandedRegions },
    });
  }

  async function openFiles(files: File[], mode: InputMode) {
    if (!files.length) return;
    if (mode !== "pdf" && !editable) return;
    await run(
      mode === "pdf" ? "Opening document…" : "Processing local files…",
      async () => {
        if (mode === "pdf") {
          for (const item of files) {
            if (item.size > 75 * 1024 * 1024)
              notify(
                "Large document. Rendering may use significant browser memory.",
              );
            const input = {
              name: item.name,
              bytes: new Uint8Array(await item.arrayBuffer()),
            };
            try {
              await state.open(input);
              resetView();
            } catch (error) {
              if (!isPasswordError(error)) throw error;
              pendingFile.current = input;
              openDialog("password");
              break;
            }
          }
        } else if (mode === "merge") {
          if (signedOkay())
            await apply(
              {
                type: "append",
                sources: await Promise.all(
                  files.map(
                    async (item) => new Uint8Array(await item.arrayBuffer()),
                  ),
                ),
              },
              "PDF pages inserted.",
            );
        } else if (mode === "imagePages") {
          if (signedOkay()) {
            const images = [];
            for (const item of files) images.push(await normalizeImage(item));
            await apply(
              {
                type: "imagePages",
                images: images.map(({ bytes, format }) => ({ bytes, format })),
              },
              "Image pages inserted.",
            );
          }
        } else if (signedOkay()) {
          const image = await normalizeImage(files[0]);
          if (mode === "replaceImage" && object?.kind === "image") {
            await apply(
              {
                type: "native",
                pages: [
                  {
                    page,
                    changes: [
                      {
                        kind: "replaceImage",
                        index: object.index,
                        width: image.width,
                        height: image.height,
                        pixels: image.pixels(),
                      },
                    ],
                  },
                ],
              },
              "Original image replaced.",
            );
          } else if (pendingPlacement.current) {
            const where = pendingPlacement.current;
            pendingPlacement.current = null;
            const ratio = Math.min(
              where.box.width / image.width,
              where.box.height / image.height,
            );
            const box = {
              ...where.box,
              width: image.width * ratio,
              height: image.height * ratio,
            };
            box.y += where.box.height - box.height;
            await apply(
              {
                type: "mark",
                page: where.page,
                mark: {
                  kind: "image",
                  color: style.color,
                  opacity: style.opacity,
                  box,
                  bytes: image.bytes,
                  format: image.format,
                },
              },
              "Image added.",
            );
          }
        }
      },
    );
  }

  function placeInput(
    kind: Tool,
    placement: Placement,
    values: { text: string; url: string },
  ) {
    if (!["text", "link", "note"].includes(kind)) return;
    const mark = {
      kind: kind as "text" | "link" | "note",
      color: style.color,
      opacity: style.opacity,
      size: style.size,
      text: values.text.trim(),
      url: values.url,
      box: placement.box,
      linkRegions: placement.linkRegions,
      bold: style.bold,
      italic: style.italic,
      font: style.font,
    };
    command(
      { type: "mark", page: placement.page, mark },
      kind === "note"
        ? "Comment added."
        : kind === "link"
          ? "Link added."
          : "Page updated.",
    );
  }

  function place(placement: Placement) {
    if (!editable) return;
    const { box, points } = placement;
    if (tool === "image") {
      pendingPlacement.current = placement;
      launch("image");
      return;
    }
    if (["text", "note", "link", "field"].includes(tool)) {
      setDialog({ name: "place", tool, placement });
      return;
    }
    if (tool === "crop") {
      command({ type: "crop", page: placement.page, box }, "Crop applied.");
      choose("select");
      return;
    }
    if (tool === "redact") {
      const id = currentIds[placement.page];
      setRedactions((now) => ({ ...now, [id]: [...(now[id] ?? []), box] }));
      notify(
        "Redaction marked. Use Sanitized export to remove the region from the copy.",
      );
      return;
    }
    const { color, opacity, thickness } = style;
    let mark: Mark | undefined;
    if (
      tool === "ink" ||
      tool === "signature" ||
      tool === "line" ||
      tool === "arrow"
    ) {
      mark = {
        kind: tool === "signature" ? "ink" : tool,
        color,
        opacity,
        points,
        thickness,
      };
    } else if (
      tool === "rectangle" ||
      tool === "ellipse" ||
      tool === "highlight" ||
      tool === "whiteout"
    ) {
      mark = {
        kind: tool,
        color: tool === "whiteout" ? "#ffffff" : color,
        opacity: tool === "whiteout" ? 1 : opacity,
        box,
        thickness,
      };
    }
    if (mark)
      command(
        { type: "mark", page: placement.page, mark },
        tool === "signature" ? "Electronic signature added." : "Page updated.",
      );
  }

  function saveOriginal() {
    if (!doc) return;
    download(doc.original, doc.name);
    notify("Original PDF downloaded.");
  }

  function exportFile(options: Output) {
    if (!doc || !pdf) return;
    const { format, range, quality, flatten } = options;
    const name = basename(options.name) || "document";
    if (format === "original") {
      download(doc.original, name + ".pdf");
      closeDialog();
      return;
    }
    let pages: number[];
    try {
      pages = range.trim()
        ? parsePageRanges(range, count)
        : Array.from({ length: count }, (_, i) => i);
    } catch (error) {
      notify(messageOf(error), true);
      return;
    }
    closeDialog();
    void run("Preparing export…", async () => {
      const controller = new AbortController();
      abort.current = controller;
      setCancelable(true);
      const signal = controller.signal;
      if (format === "text") {
        const texts = [];
        for (const index of pages) {
          signal.throwIfAborted();
          texts.push(await pageText(await pdf.getPage(index + 1)));
        }
        signal.throwIfAborted();
        download(
          new Blob([texts.join("\n\n")], { type: "text/plain;charset=utf-8" }),
          name + ".txt",
        );
      } else if (["png", "jpg", "raster"].includes(format)) {
        const raster =
          format === "raster"
            ? await (
                await import("pdf-lib")
              ).PDFDocument.create({ updateMetadata: false })
            : undefined;
        const outputs: Record<string, Uint8Array<ArrayBuffer>> = {};
        for (const [i, index] of pages.entries()) {
          setBusy(`Rendering page ${i + 1} of ${pages.length}…`);
          const source = await pdf.getPage(index + 1);
          const { canvas } = await renderPage(
            source,
            format === "raster" ? 1.25 : 2,
            signal,
          );
          try {
            const blob = await canvasBlob(
              canvas,
              format === "png" ? "image/png" : "image/jpeg",
              quality,
            );
            const bytes = new Uint8Array(await blob.arrayBuffer());
            if (raster) {
              const view = source.getViewport({ scale: 1 });
              const image = await raster.embedJpg(bytes);
              raster.addPage([view.width, view.height]).drawImage(image, {
                x: 0,
                y: 0,
                width: view.width,
                height: view.height,
              });
            } else
              outputs[
                pages.length === 1
                  ? `${name}.${format}`
                  : `${name}-page-${index + 1}.${format}`
              ] = bytes;
          } finally {
            canvas.width = canvas.height = 0;
          }
        }
        signal.throwIfAborted();
        if (raster) {
          const bytes = Uint8Array.from(await raster.save());
          await verifyPdf(bytes, pages.length);
          signal.throwIfAborted();
          download(bytes, name + ".pdf");
          notify(
            `Image-based PDF downloaded. ${formatBytes(doc.bytes.length)} → ${formatBytes(bytes.length)}.`,
          );
          return;
        }
        if (pages.length === 1)
          download(
            Object.values(outputs)[0],
            Object.keys(outputs)[0],
            format === "png" ? "image/png" : "image/jpeg",
          );
        else
          download(
            Uint8Array.from(zipSync(outputs, { level: 0 })),
            name + ".zip",
            "application/zip",
          );
      } else if (format === "split") {
        const outputs: Record<string, Uint8Array<ArrayBuffer>> = {};
        for (const [i, index] of pages.entries()) {
          setBusy(`Splitting page ${i + 1} of ${pages.length}…`);
          signal.throwIfAborted();
          const bytes = await engine.run("export", {
            bytes: doc.bytes,
            options: { pages: [index], flatten },
          });
          await verifyPdf(bytes, 1);
          outputs[`${name}-page-${index + 1}.pdf`] = bytes;
        }
        signal.throwIfAborted();
        download(
          Uint8Array.from(zipSync(outputs, { level: 0 })),
          name + ".zip",
          "application/zip",
        );
      } else {
        if ((flatten || format === "compressed" || range) && !signedOkay())
          return;
        const output = await engine.run("export", {
          bytes: doc.bytes,
          options: {
            pages: range.trim() ? pages : undefined,
            flatten,
            compression: format === "compressed",
          },
        });
        await verifyPdf(output, pages.length);
        signal.throwIfAborted();
        download(output, name + ".pdf");
        if (!range && !flatten && format === "pdf")
          await state.setSaved(doc.id, doc.cursor);
        notify(
          format === "compressed"
            ? `Repackaged PDF downloaded. ${formatBytes(doc.bytes.length)} → ${formatBytes(output.length)}.`
            : "PDF verified and downloaded.",
        );
        return;
      }
      notify("Export downloaded.");
    });
  }

  function runOcr(language: "eng" | "hin" | "eng+hin", all: boolean) {
    if (!pdf || !editable) return;
    void run("Loading local OCR…", async () => {
      const controller = new AbortController();
      abort.current = controller;
      setCancelable(true);
      const service = await import("@/lib/ocr/recognize");
      const pages = all
        ? Array.from({ length: pdf.numPages }, (_, i) => i)
        : chosen.length
          ? chosen
          : [page];
      const result = await service.recognizePages(
        pdf,
        pages,
        language,
        controller.signal,
        (progress) =>
          setBusy(`Recognizing text · ${Math.round(progress * 100)}%`),
      );
      setOcrLanguage(language);
      setOcrResult(result);
      openDialog("ocrReview");
    });
  }

  function selectSide(next: SidePanel, toggle = false) {
    if (toggle && left && next === side) setLeft(false);
    else {
      setSide(next);
      setLeft(true);
    }
  }

  function closeDocument(id: string) {
    const item = state.documents.find((file) => file.id === id);
    if (
      item &&
      item.cursor !== item.savedCursor &&
      (!item.remember || item.storageError) &&
      !window.confirm("Close this PDF and discard unsaved changes?")
    )
      return;
    state.close(id);
    if (id === currentId) resetView();
  }

  function action(id: string) {
    switch (id) {
      case "open":
        launch("pdf");
        break;
      case "new":
        openDialog("new");
        break;
      case "original":
        saveOriginal();
        break;
      case "pages":
        selectSide("pages", true);
        break;
      case "outline":
        selectSide("outline", true);
        break;
      case "find":
        selectSide("search");
        break;
      case "left":
        setLeft(!left);
        break;
      case "right":
        setRight(!right);
        break;
      case "undo":
      case "redo":
        if (doc)
          void run(
            id === "undo"
              ? "Restoring previous revision…"
              : "Restoring next revision…",
            async () => {
              await state.travel(doc.id, id === "undo" ? -1 : 1);
              const storageError = useEditor
                .getState()
                .documents.find(({ id }) => id === doc.id)?.storageError;
              if (storageError) notify(storageError, true);
              setSelection(undefined);
              setRedactions({});
            },
          );
        break;
      case "theme":
        setDark(!dark);
        break;
      case "fullscreen":
        if (document.fullscreenElement)
          void document
            .exitFullscreen()
            .catch((error) => notify(messageOf(error), true));
        else if (workspace.current?.requestFullscreen)
          void workspace.current
            .requestFullscreen()
            .catch((error) => notify(messageOf(error), true));
        else notify("Full screen is unavailable in this browser.", true);
        break;
      case "single":
      case "continuous":
      case "spread":
        setView(id);
        break;
      case "rotate":
        command(
          {
            type: "rotate",
            pages: chosen.length ? chosen : [page],
            degrees: 90,
          },
          "Pages rotated.",
        );
        break;
      case "merge":
        launch("merge");
        break;
      case "typeSignature":
        choose("text");
        notify("Place a text box for your electronic signature.");
        break;
      case "signImage":
        choose("image");
        notify("Place the signature image on a page.");
        break;
      default:
        openDialog(id as DialogName);
    }
  }

  const keyboard = useRef<(event: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keyboard.current = (event) => {
      const modifier = event.metaKey || event.ctrlKey;
      const typing =
        event.target instanceof HTMLElement &&
        !!event.target.closest(
          "input, textarea, select, [contenteditable=true]",
        );
      if (event.key === "Escape") {
        if (!dialog) {
          setSelection(undefined);
          setTool("select");
        }
        return;
      }
      if (modifier && event.key.toLowerCase() === "o") {
        event.preventDefault();
        action("open");
        return;
      }
      if (modifier && event.key.toLowerCase() === "s" && doc) {
        event.preventDefault();
        action("export");
        return;
      }
      if (modifier && event.key.toLowerCase() === "k") {
        event.preventDefault();
        action("palette");
        return;
      }
      if (typing || dialog) return;
      if (modifier && event.key.toLowerCase() === "f") {
        event.preventDefault();
        action("find");
        return;
      }
      if (modifier && ["z", "y"].includes(event.key.toLowerCase())) {
        event.preventDefault();
        action(
          event.shiftKey || event.key.toLowerCase() === "y" ? "redo" : "undo",
        );
        return;
      }
      if (modifier || event.altKey) return;
      if (event.key.toLowerCase() === "e") choose("editText");
      else if (event.key.toLowerCase() === "t") choose("text");
      else if (event.key.toLowerCase() === "v") choose("select");
      else if (
        object &&
        ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)
      ) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        const matrix = [...object.matrix] as NativeObject["matrix"];
        if (event.key === "ArrowUp") matrix[5] += step;
        if (event.key === "ArrowDown") matrix[5] -= step;
        if (event.key === "ArrowLeft") matrix[4] -= step;
        if (event.key === "ArrowRight") matrix[4] += step;
        native({ kind: "transform", index: object.index, matrix });
      }
    };
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => keyboard.current(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  const organize: Action[] = [
    {
      label: "Add blank page",
      run: () => openDialog("addPage"),
      disabled: !editable,
    },
    {
      label: "Insert pages from PDF",
      run: () => launch("merge"),
      disabled: !editable,
    },
    {
      label: "Insert images as pages",
      run: () => launch("imagePages"),
      icon: <ImagePlus size={16} />,
      disabled: !editable,
    },
    {
      label: "Rotate selected pages right",
      run: () => action("rotate"),
      disabled: !editable,
    },
    {
      label: "Rotate selected pages left",
      run: () =>
        command({
          type: "rotate",
          pages: chosen.length ? chosen : [page],
          degrees: -90,
        }),
      disabled: !editable,
    },
    {
      label: "Duplicate current page",
      run: () => command({ type: "duplicate", page }, "Page duplicated."),
      disabled: !editable,
    },
    {
      label: "Delete selected pages",
      run: () =>
        command(
          { type: "delete", pages: chosen.length ? chosen : [page] },
          "Pages removed.",
        ),
      disabled: !editable || count <= 1,
    },
    {
      label: "Reverse page order",
      run: () =>
        command(
          { type: "reorder", order: currentIds.map((_, i) => i).reverse() },
          "Page order reversed.",
        ),
      disabled: !editable || count <= 1,
    },
    {
      label: "Resize current page",
      run: () => openDialog("resize"),
      disabled: !editable,
    },
    {
      label: "Crop current page",
      run: () => choose("crop"),
      disabled: !editable,
    },
    {
      label: "Extract or split pages",
      run: () => openDialog("export"),
      disabled: !pdf,
    },
  ];
  const tools: Action[] = [
    {
      label: "Recognize scanned text",
      run: () => openDialog("ocr"),
      icon: <ScanText size={16} />,
      disabled: !editable,
    },
    {
      label: "Find and replace text",
      run: () => openDialog("findReplace"),
      disabled: !editable,
    },
    {
      label: "Fill form fields",
      run: () => openDialog("forms"),
      disabled: !editable,
    },
    {
      label: "Stamp, number or watermark pages",
      run: () => openDialog("decorate"),
      disabled: !editable,
    },
    {
      label: "Basic metadata",
      run: () => openDialog("metadata"),
      disabled: !editable,
    },
    {
      label: "Mark redaction regions",
      run: () => choose("redact"),
      disabled: !editable,
    },
    {
      label: "Clear redaction marks",
      run: () => {
        setRedactions({});
        notify("Redaction marks cleared.");
      },
      disabled: !Object.keys(redactions).length,
    },
    {
      label: "Export sanitized copy",
      run: () => openDialog("redactExport"),
      icon: <ShieldCheck size={16} />,
      disabled: !pdf,
    },
    {
      label: "Convert or compress PDF",
      run: () => openDialog("export"),
      icon: <ArrowDownToLine size={16} />,
      disabled: !pdf,
    },
  ];
  const actions: Action[] = [
    {
      label: "Open PDF",
      run: () => launch("pdf"),
      icon: <FolderOpen size={16} />,
    },
    {
      label: "Create blank PDF",
      run: () => openDialog("new"),
      icon: <FilePlus2 size={16} />,
    },
    {
      label: "Recent files",
      run: () => openDialog("recent"),
      icon: <Files size={16} />,
    },
    {
      label: "Export PDF",
      run: () => openDialog("export"),
      icon: <ArrowDownToLine size={16} />,
      disabled: !pdf,
    },
    {
      label: "Edit existing text",
      run: () => choose("editText"),
      disabled: !editable,
    },
    { label: "Add text box", run: () => choose("text"), disabled: !editable },
    { label: "Find text", run: () => action("find"), disabled: !pdf },
    ...organize,
    ...tools,
  ];

  function resizePanel(
    event: PointerEvent<HTMLDivElement>,
    panel: "left" | "right",
  ) {
    const el = event.currentTarget;
    el.setPointerCapture(event.pointerId);
    const start = event.clientX;
    const original = panel === "left" ? leftWidth : rightWidth;
    const update = (next: globalThis.PointerEvent) => {
      const width =
        original + (next.clientX - start) * (panel === "left" ? 1 : -1);
      (panel === "left" ? setLeftWidth : setRightWidth)(
        Math.max(165, Math.min(385, width)),
      );
    };
    const stop = () => {
      el.removeEventListener("pointermove", update);
      el.removeEventListener("pointerup", stop);
      el.removeEventListener("pointercancel", stop);
    };
    el.addEventListener("pointermove", update);
    el.addEventListener("pointerup", stop);
    el.addEventListener("pointercancel", stop);
  }

  const visible =
    view === "single" ? [page] : Array.from({ length: count }, (_, i) => i);
  return (
    <div ref={workspace} className={`workspace ${dark ? "dark" : ""}`}>
      <input
        hidden
        ref={file}
        type="file"
        aria-label="Open local files"
        onChange={(event) =>
          void openFiles([...(event.target.files ?? [])], intent.current)
        }
      />
      <Header
        docs={state.documents}
        current={doc}
        busy={!!busy}
        onOpen={() => launch("pdf")}
        onSwitch={(id) => {
          if (id !== currentId && !busy) {
            state.activate(id);
            resetView();
          }
        }}
        onClose={closeDocument}
        onAction={action}
        onDrop={(files) => void openFiles([...files], "pdf")}
      />
      <Toolbar
        ribbon={ribbon}
        tool={tool}
        busy={!!busy}
        loaded={!!pdf}
        readOnly={viewOnly}
        canUndo={!!doc?.cursor}
        canRedo={!!doc && doc.cursor < doc.history.length}
        onRibbon={setRibbon}
        onTool={choose}
        onAction={action}
      />
      <div
        className={`work-area ${left ? "left-open" : ""} ${right ? "right-open" : ""}`}
        style={
          {
            "--sidebar-width": `${leftWidth}px`,
            "--inspector-width": `${rightWidth}px`,
          } as React.CSSProperties
        }
      >
        <Rail panel={side} visible={left} dark={dark} action={action} />
        {left && (
          <div className="sidebar-frame">
            <Sidebar
              panel={side}
              pdf={pdf}
              ids={currentIds.slice(0, pdf?.numPages ?? 0)}
              current={page}
              chosen={picked.filter((id) => currentIds.includes(id))}
              titles={sampleTitles}
              query={query}
              results={query.trim() ? results : []}
              searching={searching}
              canEdit={editable}
              close={() => setLeft(false)}
              onGo={go}
              onToggle={(id) =>
                setPicked((old) =>
                  old.includes(id)
                    ? old.filter((item) => item !== id)
                    : [...old, id],
                )
              }
              onReorder={(order) =>
                command({ type: "reorder", order }, "Page order updated.")
              }
              onAdd={() => openDialog("addPage")}
              onRotate={(index) =>
                command(
                  { type: "rotate", pages: [index], degrees: 90 },
                  "Page rotated.",
                )
              }
              onDuplicate={(index) =>
                command({ type: "duplicate", page: index }, "Page duplicated.")
              }
              onDelete={(index) =>
                command({ type: "delete", pages: [index] }, "Page removed.")
              }
              onQuery={(value) => {
                setQuery(value);
                if (!value.trim()) {
                  setResults([]);
                  setSearching(false);
                }
              }}
              onDestination={(value) => void goDestination(value)}
              onTools={() => openDialog("organize")}
            />
            <div
              className="resize-handle left-handle"
              onPointerDown={(event) => resizePanel(event, "left")}
              aria-hidden="true"
            />
          </div>
        )}
        <main
          ref={stage}
          data-scale={scale}
          className={`stage ${dragging ? "stage-drag" : ""} ${tool === "hand" ? "hand-stage" : ""}`}
          onScroll={scrolled}
          onDragEnter={(event) => {
            if (event.dataTransfer.types.includes("Files")) {
              event.preventDefault();
              setDragging(true);
            }
          }}
          onDragOver={(event) => {
            if (event.dataTransfer.types.includes("Files"))
              event.preventDefault();
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node))
              setDragging(false);
          }}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            void openFiles([...event.dataTransfer.files], "pdf");
          }}
          onPointerDown={(event) => {
            if (tool !== "hand" || event.button !== 0) return;
            pointer.current = {
              x: event.clientX,
              y: event.clientY,
              scrollX: event.currentTarget.scrollLeft,
              scrollY: event.currentTarget.scrollTop,
            };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (!pointer.current) return;
            event.currentTarget.scrollLeft =
              pointer.current.scrollX + pointer.current.x - event.clientX;
            event.currentTarget.scrollTop =
              pointer.current.scrollY + pointer.current.y - event.clientY;
          }}
          onPointerUp={() => {
            pointer.current = null;
          }}
          onPointerCancel={() => {
            pointer.current = null;
          }}
        >
          {pdf && doc ? (
            <div
              className={`page-stack ${view === "spread" ? "page-spread" : ""}`}
            >
              {visible
                .filter((index) => index < pdf.numPages)
                .map((index) => (
                  <PageSurface
                    key={currentIds[index] ?? index}
                    pdf={pdf}
                    index={index}
                    scale={scale}
                    active={index === page}
                    tool={tool}
                    objects={index === page ? pageObjects : []}
                    selected={index === page ? selectionBoxes : []}
                    query={query.trim()}
                    redactions={redactions[currentIds[index]] ?? []}
                    onPage={pickPage}
                    onInspect={(selectedPage, point, range) => {
                      if (
                        editable &&
                        currentBytes === rendered?.bytes &&
                        currentBytes
                      ) {
                        setSelection({
                          page: selectedPage,
                          point,
                          range,
                          bytes: currentBytes,
                        });
                        setRight(true);
                      }
                    }}
                    onEditLink={openLinkEditor}
                    onPlace={place}
                    onDestination={(value) => void goDestination(value)}
                    onNote={(description) =>
                      setDialog({
                        name: "place",
                        tool: "note",
                        description,
                        placement: {
                          page,
                          box: { x: 0, y: 0, width: 0, height: 0 },
                          points: [],
                        },
                      })
                    }
                  />
                ))}
            </div>
          ) : (
            <div className="empty-stage">
              <div className="empty-stage-card">
                {status || doc ? (
                  <>
                    <span className="spinner" />
                    <h1>{status || "Opening document…"}</h1>
                  </>
                ) : (
                  <>
                    <div className="drop-icon">
                      <Upload size={29} />
                    </div>
                    <h1>Open a PDF</h1>
                    <p>
                      Drop your document here or choose a file from this device.
                    </p>
                    <div className="empty-actions">
                      <button
                        className="button primary"
                        onClick={() => launch("pdf")}
                      >
                        <FolderOpen size={17} /> Choose PDF
                      </button>
                      <button
                        className="button secondary"
                        onClick={() => openDialog("new")}
                      >
                        <FilePlus2 size={17} /> Create blank PDF
                      </button>
                    </div>
                    <button
                      className="text-button"
                      onClick={() =>
                        void run("Opening sample…", async () => {
                          const response = await fetch("/samples/atrium.pdf");
                          if (!response.ok)
                            throw new Error("The sample could not be loaded.");
                          await state.open({
                            name: "The Atrium Project.pdf",
                            bytes: new Uint8Array(await response.arrayBuffer()),
                            id: SAMPLE_ID,
                            sample: true,
                          });
                        })
                      }
                    >
                      Try sample PDF <ArrowRight size={15} />
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
          {dragging && (
            <div className="drop-overlay">
              <Upload size={26} /> Drop PDFs to open locally
            </div>
          )}
        </main>
        {right && (
          <div className="inspector-frame">
            <div
              className="resize-handle right-handle"
              onPointerDown={(event) => resizePanel(event, "right")}
              aria-hidden="true"
            />
            <Inspector
              tool={tool}
              selected={object}
              rows={group ? rows : undefined}
              style={style}
              info={doc?.info}
              page={page}
              count={count}
              viewOnly={viewOnly}
              revision={doc?.cursor ?? 0}
              onStyle={setStyle}
              close={() => setRight(false)}
              choose={choose}
              onQuickAction={action}
              onSelectLine={
                wholeLine &&
                wholeLine.runs.length > 1 &&
                activeSelection &&
                !group
                  ? () => setSelection({ ...activeSelection, range: "line" })
                  : undefined
              }
              onReplaceRows={(text) => {
                try {
                  const changes = replaceRows(rows, text);
                  if (changes.length)
                    command(
                      { type: "native", pages: [{ page, changes }] },
                      "Selected text updated.",
                    );
                } catch (error) {
                  notify(messageOf(error), true);
                }
              }}
              onText={(text, font, fontData) => {
                if (object)
                  native({
                    kind: "replaceText",
                    index: object.index,
                    text,
                    font,
                    fontData,
                  });
              }}
              links={selectionLinks}
              linkLookupFailed={
                !!currentAnnotations && !currentAnnotations.links
              }
              onEditLink={(link) => {
                const expandedRegions =
                  selectionLinks?.length === 1
                    ? expandLinkRegions(link, selectionBoxes)
                    : undefined;
                openLinkEditor(page, link, expandedRegions);
              }}
              onAddLink={() => {
                if (
                  editable &&
                  object?.kind === "text" &&
                  selectionLinks?.length === 0
                )
                  setDialog({
                    name: "place",
                    tool: "link",
                    linkSelectedText: true,
                    placement: {
                      page,
                      box: boundsOfBoxes(selectionBoxes),
                      points: [],
                      linkRegions:
                        selectionBoxes.length > 1 ? selectionBoxes : undefined,
                    },
                  });
              }}
              onDelete={() => {
                if (object) native({ kind: "remove", index: object.index });
              }}
              onReplaceImage={() => launch("replaceImage")}
              onTransform={(x, y, ratio, angle) => {
                if (object)
                  native({
                    kind: "transform",
                    index: object.index,
                    matrix: objectTransform(
                      object.matrix,
                      {
                        x: object.box.x + object.box.width / 2,
                        y: object.box.y + object.box.height / 2,
                      },
                      { x, y },
                      ratio,
                      angle,
                    ),
                  });
              }}
              report={(value) => notify(value, true)}
            />
          </div>
        )}
      </div>
      <StatusBar
        page={page}
        count={count}
        scale={scale}
        mode={zoom}
        busy={busy}
        dirty={!!doc && doc.cursor !== doc.savedCursor}
        storage={
          doc?.storageError ? "error" : doc?.remember ? "saved" : undefined
        }
        locked={viewOnly}
        onGo={go}
        onZoom={setZoom}
        onAction={action}
        onCancel={cancelable ? () => abort.current?.abort() : undefined}
      />
      <AnimatePresence>
        {flash && (
          <motion.div
            className={`toast ${flash.error ? "error" : ""}`}
            role={flash.error ? "alert" : "status"}
            initial={{ opacity: 0, y: 9 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            key={flash.key}
          >
            {flash.error ? <CircleAlert size={18} /> : <Check size={18} />}
            <span>{flash.text}</span>
            <IconButton
              name="Dismiss message"
              onClick={() => setFlash(undefined)}
            >
              <X size={15} />
            </IconButton>
          </motion.div>
        )}
      </AnimatePresence>
      {dialog && (
        <EditorDialog
          key={dialog.name}
          state={dialog}
          doc={doc}
          page={page}
          chosen={chosen}
          busy={!!busy}
          recent={recent}
          ocr={ocrResult}
          actions={actions}
          organize={organize}
          tools={tools}
          close={closeDialog}
          openFile={() => launch("pdf")}
          notify={(text) => notify(text, true)}
          command={command}
          exportFile={exportFile}
          place={placeInput}
          blank={(width, height, append) => {
            if (append)
              command({ type: "blank", width, height }, "Blank page added.");
            else
              void run("Creating PDF…", async () => {
                const bytes = await engine.run("blank", { width, height });
                await state.open({ name: "Untitled.pdf", bytes });
                resetView();
                notify("Blank PDF created.");
              });
          }}
          password={(value) =>
            void run("Unlocking PDF…", async () => {
              if (!pendingFile.current) return;
              try {
                await state.open({ ...pendingFile.current, password: value });
                resetView();
                closeDialog();
                pendingFile.current = null;
              } catch (error) {
                if (isPasswordError(error))
                  setDialog({
                    name: "password",
                    description:
                      "That password did not unlock the PDF. Try again.",
                  });
                else throw error;
              }
            })
          }
          openRecent={(item) =>
            void run("Opening saved PDF…", async () => {
              const saved = await readRecent(item.id);
              if (!saved) {
                updateRecent();
                throw new Error("This copy was removed from the device.");
              }
              await state.open({
                name: saved.name,
                id: saved.id,
                bytes: saved.bytes,
                saved,
              });
              resetView();
              closeDialog();
            })
          }
          deleteRecent={(item) =>
            void run("Deleting saved copy…", async () => {
              await state.forget(item.id);
              updateRecent();
              notify("Local copy removed.");
            })
          }
          remember={() => {
            if (doc)
              void run("Saving on this device…", async () => {
                await state.remember(doc.id);
                updateRecent();
                notify("Saved on this device.");
              });
          }}
          runOcr={runOcr}
          applyOcr={(result) => {
            if (!editable || !signedOkay()) return;
            closeDialog();
            void run("Writing searchable layer…", async () => {
              const { ocrFont } = await import("@/lib/ocr/recognize");
              await apply(
                {
                  type: "ocr",
                  pages: result,
                  font: await ocrFont(ocrLanguage),
                },
                "Searchable text layer added.",
              );
            });
          }}
          replace={(find, replacement, font) => {
            if (!doc || !pdf || !find || !editable || !signedOkay()) return;
            void run("Finding editable text…", async () => {
              const changes = [];
              for (let i = 0; i < pdf.numPages; i++) {
                const objects = await engine.run("objects", {
                  bytes: doc.bytes,
                  page: i,
                });
                const edits: NativeChange[] = objects.flatMap(
                  (item): NativeChange[] => {
                    if (item.kind !== "text" || !item.text?.includes(find))
                      return [];
                    const text = item.text.replaceAll(find, replacement);
                    return text
                      ? [
                          {
                            kind: "replaceText",
                            index: item.index,
                            text,
                            font: font || undefined,
                          },
                        ]
                      : [{ kind: "remove", index: item.index }];
                  },
                );
                if (edits.length) changes.push({ page: i, changes: edits });
              }
              if (!changes.length) {
                notify("No matching editable text runs found.");
                return;
              }
              await apply(
                { type: "native", pages: changes },
                `Text replaced on ${changes.length} page${changes.length === 1 ? "" : "s"}.`,
              );
            });
          }}
          sanitized={(name) => {
            if (!pdf) return;
            void run("Rendering sanitized pages…", async () => {
              const controller = new AbortController();
              abort.current = controller;
              setCancelable(true);
              const masks = Object.fromEntries(
                currentIds.map((id, index) => [index, redactions[id] ?? []]),
              );
              const bytes = await sanitizedExport(
                pdf,
                masks,
                controller.signal,
                (done) => setBusy(`Sanitizing · ${done} / ${pdf.numPages}`),
              );
              controller.signal.throwIfAborted();
              download(bytes, basename(name) + ".pdf");
              notify("Sanitized PDF verified and downloaded.");
            });
          }}
        />
      )}
    </div>
  );
}
