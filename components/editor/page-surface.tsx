"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { PageViewport } from "pdfjs-dist";
import {
  boxFromPoints,
  cssPointer,
  inverse,
  transformBox,
  transformPoint,
} from "@/lib/pdf/coordinates";
import type {
  Box,
  Matrix,
  NativeObject,
  PdfLink,
  Point,
} from "@/lib/pdf/model";
import {
  canvasScale,
  loadRenderer,
  type PDFDocumentProxy,
} from "@/lib/pdf/renderer";
import { safeLink } from "@/lib/pdf/security";

export type Tool =
  | "select"
  | "hand"
  | "editText"
  | "editObject"
  | "text"
  | "image"
  | "rectangle"
  | "ellipse"
  | "line"
  | "arrow"
  | "highlight"
  | "ink"
  | "note"
  | "link"
  | "whiteout"
  | "crop"
  | "signature"
  | "redact"
  | "field";
export type Placement = { page: number; box: Box; points: Point[] };
type PageAnnotation = PdfLink & {
  dest?: unknown;
  contents?: string;
  isLink?: boolean;
};

export function objectAtPoint(
  objects: NativeObject[],
  point: Point,
  tool: Tool,
) {
  return objects
    .filter(({ kind }) =>
      tool === "editText" ? kind === "text" : kind !== "text",
    )
    .map((object) => {
      const { x, y, width, height } = object.box;
      const dx = Math.max(x - point.x, 0, point.x - x - width);
      const dy = Math.max(y - point.y, 0, point.y - y - height);
      return { object, distance: Math.hypot(dx, dy), area: width * height };
    })
    .filter(({ distance }) => distance <= 2)
    .sort((a, b) => a.distance - b.distance || a.area - b.area)[0]?.object;
}

export function useNearPage<T extends HTMLElement>(margin = "360px") {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const target = ref.current;
    if (!target) return;
    const observer = new IntersectionObserver(
      ([item]) => setNear(item.isIntersecting),
      { rootMargin: margin },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [margin]);
  return { ref, near };
}

function highlightText(container: HTMLDivElement, query: string) {
  for (const span of container.querySelectorAll<HTMLElement>(
    "span[data-studio-text]",
  )) {
    const value = span.dataset.studioText ?? "";
    const i = query
      ? value.toLocaleLowerCase().indexOf(query.toLocaleLowerCase())
      : -1;
    span.replaceChildren();
    if (i === -1) span.textContent = value;
    else {
      const marker = document.createElement("mark");
      marker.textContent = value.slice(i, i + query.length);
      span.append(value.slice(0, i), marker, value.slice(i + query.length));
    }
  }
}

export function PageSurface({
  pdf,
  index,
  scale,
  active,
  tool,
  objects,
  selected,
  query,
  redactions,
  onPage,
  onInspect,
  onPlace,
  onDestination,
  onNote,
  onEditLink,
}: {
  pdf: PDFDocumentProxy;
  index: number;
  scale: number;
  active: boolean;
  tool: Tool;
  objects: NativeObject[];
  selected: Box[];
  query: string;
  redactions: Box[];
  onPage: (i: number) => void;
  onInspect: (index: number, point: Point, range?: Box | "line") => void;
  onPlace: (placement: Placement) => void;
  onDestination: (destination: unknown) => void;
  onNote: (text: string) => void;
  onEditLink: (page: number, link: PdfLink) => void;
}) {
  const { ref, near } = useNearPage<HTMLElement>();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const pointer = useRef<{ id: number; points: Point[] } | null>(null);
  const [draft, setDraft] = useState<Point[]>([]);
  const [size, setSize] = useState({ width: 612, height: 792 });
  const [viewport, setViewport] = useState<PageViewport>();
  const [links, setLinks] = useState<PageAnnotation[]>([]);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [imageOnly, setImageOnly] = useState(false);
  const [hover, setHover] = useState<NativeObject>();
  const queryRef = useRef(query);

  useEffect(() => {
    queryRef.current = query;
    if (textRef.current) highlightText(textRef.current, query);
  }, [query]);

  useEffect(() => {
    const targetCanvas = canvasRef.current;
    const textContainer = textRef.current;
    if (!near || !targetCanvas || !textContainer) return;
    let cancelled = false;
    let render:
      | ReturnType<Awaited<ReturnType<PDFDocumentProxy["getPage"]>>["render"]>
      | undefined;
    let textLayer:
      | InstanceType<Awaited<ReturnType<typeof loadRenderer>>["TextLayer"]>
      | undefined;
    async function work(canvas: HTMLCanvasElement, container: HTMLDivElement) {
      setReady(false);
      setError("");
      try {
        const page = await pdf.getPage(index + 1);
        if (cancelled) return;
        const view = page.getViewport({ scale });
        const base = page.getViewport({ scale: 1 });
        setSize({ width: base.width, height: base.height });
        setViewport(view);
        const dpr = canvasScale(
          view.width,
          view.height,
          window.devicePixelRatio || 1,
        );
        canvas.width = Math.ceil(view.width * dpr);
        canvas.height = Math.ceil(view.height * dpr);
        render = page.render({
          canvas,
          viewport: view,
          transform: [dpr, 0, 0, dpr, 0, 0],
          background: "#fff",
        });
        await render.promise;
        if (cancelled) return;
        setReady(true);
        const [annotations, textContent, { TextLayer }] = await Promise.all([
          page.getAnnotations({ intent: "display" }),
          page.getTextContent(),
          loadRenderer(),
        ]);
        if (cancelled) return;
        setImageOnly(
          !textContent.items.some((item) => "str" in item && item.str.trim()),
        );
        setLinks(
          annotations.flatMap((item): PageAnnotation[] => {
            const [left, bottom, right, top] = item.rect ?? [];
            if (![left, bottom, right, top].every(Number.isFinite)) return [];
            const box = {
              x: left,
              y: bottom,
              width: right - left,
              height: top - bottom,
            };
            if (item.subtype === "Link") {
              const rawUrl: unknown = item.unsafeUrl;
              const legacy =
                typeof rawUrl === "string" && rawUrl.startsWith("\xfe\xff")
                  ? new TextDecoder("utf-16be").decode(
                      Uint8Array.from(rawUrl, (char) => char.charCodeAt(0)),
                    )
                  : undefined;
              const url = safeLink(item.url ?? legacy ?? "");
              return [{ id: item.id, box, url, dest: item.dest, isLink: true }];
            }
            if (item.subtype === "Text" && item.contentsObj?.str)
              return [{ id: item.id, box, contents: item.contentsObj.str }];
            return [];
          }),
        );
        container.replaceChildren();
        textLayer = new TextLayer({
          textContentSource: textContent,
          container,
          viewport: view,
        });
        await textLayer.render();
        if (cancelled) return;
        for (const span of textLayer.textDivs)
          span.dataset.studioText = span.textContent ?? "";
        highlightText(container, queryRef.current);
      } catch (failure) {
        if (!cancelled)
          setError(
            failure instanceof Error
              ? failure.message
              : "The page could not be displayed.",
          );
      }
    }
    void work(targetCanvas, textContainer);
    return () => {
      cancelled = true;
      render?.cancel();
      textLayer?.cancel();
      textContainer.replaceChildren();
      targetCanvas.width = targetCanvas.height = 0;
    };
  }, [index, near, pdf, scale]);

  const matrix = viewport?.transform as Matrix | undefined;
  const inspect = tool === "editText" || tool === "editObject";
  const drawing = tool !== "select" && tool !== "hand" && !inspect;
  const coords = (event: PointerEvent<HTMLDivElement>) =>
    cssPointer(event.currentTarget, event.clientX, event.clientY);

  function down(event: PointerEvent<HTMLDivElement>) {
    if (!matrix || event.button !== 0) return;
    onPage(index);
    if (tool === "editObject") {
      onInspect(index, transformPoint(inverse(matrix), coords(event)));
      return;
    }
    if (!drawing && tool !== "editText") return;
    event.preventDefault();
    const point = coords(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    pointer.current = { id: event.pointerId, points: [point] };
    setDraft([point, point]);
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const next = coords(event);
    if (inspect && matrix)
      setHover(
        objectAtPoint(objects, transformPoint(inverse(matrix), next), tool),
      );
    const start = pointer.current;
    if (!start || start.id !== event.pointerId) return;
    if (tool === "ink" || tool === "signature") {
      if (start.points.length < 2500) start.points.push(next);
    } else start.points[1] = next;
    setDraft([...start.points]);
  }

  function up(event: PointerEvent<HTMLDivElement>) {
    const start = pointer.current;
    if (!start || !matrix) return;
    pointer.current = null;
    setDraft([]);
    const end = coords(event);
    const points =
      tool === "ink" || tool === "signature"
        ? [...start.points, end]
        : [start.points[0], end];
    const box = boxFromPoints(points);
    const invert = inverse(matrix);
    if (tool === "editText") {
      const range =
        box.width >= 4 || box.height >= 4
          ? transformBox(invert, {
              x: box.x - 2,
              y: box.y - 6,
              width: box.width + 4,
              height: box.height + 12,
            })
          : undefined;
      onInspect(index, transformPoint(invert, end), range);
      return;
    }
    if (box.width < 4 && box.height < 4) {
      if (["image", "text", "note", "link", "field"].includes(tool)) {
        box.width =
          tool === "note" ? 22 : Math.min(220, size.width * scale - box.x);
        box.height =
          tool === "note" ? 22 : Math.min(52, size.height * scale - box.y);
      } else return;
    }
    onPlace({
      page: index,
      box: transformBox(invert, box),
      points: points.map((point) => transformPoint(invert, point)),
    });
  }

  function overlayBox(box: Box, css: string, key: string) {
    if (!matrix) return null;
    const b = transformBox(matrix, box);
    return (
      <rect
        key={key}
        className={css}
        x={b.x}
        y={b.y}
        width={b.width}
        height={b.height}
      />
    );
  }

  const dragBox = draft.length > 1 ? boxFromPoints(draft) : undefined;
  const width = size.width * scale;
  const height = size.height * scale;

  return (
    <article
      className="page-item"
      ref={ref}
      data-page={index + 1}
      aria-label={`Page ${index + 1}`}
      tabIndex={-1}
    >
      <div
        className={`pdf-sheet tool-${tool}`}
        style={
          {
            width,
            height,
            "--scale-factor": scale,
            "--total-scale-factor": scale,
          } as React.CSSProperties
        }
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerLeave={() => setHover(undefined)}
        onDoubleClick={(event) => {
          if (tool !== "editText" || !matrix) return;
          onPage(index);
          onInspect(
            index,
            transformPoint(
              inverse(matrix),
              cssPointer(event.currentTarget, event.clientX, event.clientY),
            ),
            "line",
          );
        }}
        onPointerCancel={() => {
          pointer.current = null;
          setDraft([]);
        }}
        onContextMenu={(event) => {
          if (!inspect || !matrix) return;
          event.preventDefault();
          onPage(index);
          onInspect(
            index,
            transformPoint(
              inverse(matrix),
              cssPointer(event.currentTarget, event.clientX, event.clientY),
            ),
          );
        }}
      >
        {near && (
          <>
            <canvas ref={canvasRef} aria-hidden="true" />
            <div
              className={`textLayer ${inspect || drawing ? "inert-layer" : ""}`}
              ref={textRef}
            />
            {(tool === "select" || tool === "link") &&
              matrix &&
              links.map((link) => {
                const box = transformBox(matrix, link.box);
                const style = {
                  left: box.x,
                  top: box.y,
                  width: box.width,
                  height: box.height,
                };
                if (tool === "link")
                  return link.isLink ? (
                    <button
                      key={link.id}
                      type="button"
                      className="document-link edit-link"
                      title={link.url ?? "PDF link"}
                      aria-label={
                        link.url ? `Edit link to ${link.url}` : "Edit PDF link"
                      }
                      style={style}
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={() => onEditLink(index, link)}
                    />
                  ) : null;
                if (!link.url && !link.dest && !link.contents) return null;
                return link.url ? (
                  <a
                    key={link.id}
                    className="document-link"
                    href={link.url}
                    aria-label="Open external PDF link"
                    target="_blank"
                    rel="noopener noreferrer"
                    style={style}
                  />
                ) : (
                  <button
                    key={link.id}
                    className="document-link"
                    style={style}
                    aria-label={
                      link.contents ? "Read PDF comment" : "Follow PDF link"
                    }
                    onClick={() =>
                      link.contents
                        ? onNote(link.contents)
                        : onDestination(link.dest)
                    }
                  />
                );
              })}
            <svg
              className="page-overlay"
              width={width}
              height={height}
              aria-hidden="true"
            >
              {active &&
                inspect &&
                hover &&
                overlayBox(hover.box, "object-hover", "hover")}
              {active &&
                selected.map((box, i) =>
                  overlayBox(box, "object-selected", `selected-${i}`),
                )}
              {redactions.map((box, i) =>
                overlayBox(box, "redaction-box", String(i)),
              )}
              {dragBox &&
                (["ink", "signature", "line", "arrow"].includes(tool) ? (
                  <polyline
                    className="draw-line"
                    points={draft.map(({ x, y }) => `${x},${y}`).join(" ")}
                  />
                ) : (
                  <rect
                    className="draw-box"
                    x={dragBox.x}
                    y={dragBox.y}
                    width={dragBox.width}
                    height={dragBox.height}
                  />
                ))}
            </svg>
            {error && (
              <p className="page-error" role="status">
                {error}
              </p>
            )}
            {!ready && !error && (
              <div className="page-loading">
                <span className="spinner" />
              </div>
            )}
          </>
        )}
      </div>
      <div className="sheet-caption">
        Page {index + 1}
        {near && ready && imageOnly ? " · No text layer" : ""}
      </div>
    </article>
  );
}
