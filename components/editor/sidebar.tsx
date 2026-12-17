"use client";

import { useEffect, useRef, useState } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  BookOpen,
  Check,
  ChevronRight,
  Ellipsis,
  FilePlus2,
  GripVertical,
  Layers3,
  ListTree,
  PanelLeftClose,
  Plus,
  Search,
} from "lucide-react";
import type { PDFDocumentProxy } from "@/lib/pdf/renderer";
import { useNearPage } from "./page-surface";
import { IconButton, Menu } from "./ui";

export type SidePanel = "pages" | "outline" | "search";
export type SearchResult = { page: number; count: number; excerpt: string };
type Outline = Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>;

function ThumbCanvas({ pdf, index }: { pdf: PDFDocumentProxy; index: number }) {
  const { ref, near } = useNearPage<HTMLDivElement>("120px");
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!near || !canvas.current) return;
    const target = canvas.current;
    let cancelled = false;
    let task:
      | ReturnType<Awaited<ReturnType<PDFDocumentProxy["getPage"]>>["render"]>
      | undefined;
    void pdf
      .getPage(index + 1)
      .then((page) => {
        if (cancelled) return;
        const view = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({
          scale: Math.min(360 / view.width, 312 / view.height),
        });
        target.width = Math.ceil(viewport.width);
        target.height = Math.ceil(viewport.height);
        task = page.render({ canvas: target, viewport, background: "#fff" });
        return task.promise;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      task?.cancel();
      target.width = target.height = 0;
    };
  }, [index, near, pdf]);
  return (
    <div ref={ref} className="thumb-art">
      <canvas ref={canvas} aria-hidden="true" />
    </div>
  );
}

function Thumbnail({
  id,
  index,
  title,
  pdf,
  active,
  checked,
  go,
  toggle,
  rotate,
  duplicate,
  remove,
  canEdit,
}: {
  id: string;
  index: number;
  title: string;
  pdf: PDFDocumentProxy;
  active: boolean;
  checked: boolean;
  go: () => void;
  toggle: () => void;
  rotate: () => void;
  duplicate: () => void;
  remove: () => void;
  canEdit: boolean;
}) {
  const {
    setNodeRef,
    isDragging,
    transform,
    transition,
    attributes,
    listeners,
  } = useSortable({ id, disabled: !canEdit });
  return (
    <div
      ref={setNodeRef}
      className={`thumb-card ${active ? "active" : ""} ${isDragging ? "dragging" : ""}`}
      style={{
        transform: CSS.Transform.toString(transform),
        transition: transition,
      }}
    >
      <button
        className="thumb-open"
        onClick={go}
        aria-label={`Go to page ${index + 1}`}
        aria-current={active ? "page" : undefined}
      >
        <ThumbCanvas pdf={pdf} index={index} />
        <span className="thumb-caption">
          <span className="thumb-index">{index + 1}</span>
          <span>{title}</span>
        </span>
      </button>
      <button
        className={`thumb-check ${checked ? "checked" : ""}`}
        onClick={toggle}
        aria-label={`Select page ${index + 1}`}
        aria-pressed={checked}
      >
        {checked && <Check size={12} />}
      </button>
      <div className="thumb-options">
        <Menu
          label={`Page ${index + 1} actions`}
          align="end"
          trigger={
            <IconButton name={`Page ${index + 1} actions`}>
              <Ellipsis size={15} />
            </IconButton>
          }
          entries={[
            { label: "Rotate right", action: rotate, disabled: !canEdit },
            { label: "Duplicate page", action: duplicate, disabled: !canEdit },
            {
              label: "Delete page",
              action: remove,
              disabled: !canEdit || pdf.numPages === 1,
            },
          ]}
        />
        {canEdit && (
          <button
            className="icon-button thumb-grip"
            aria-label={`Reorder page ${index + 1}`}
            {...attributes}
            {...listeners}
          >
            <GripVertical size={15} />
          </button>
        )}
      </div>
    </div>
  );
}

export function Sidebar({
  panel,
  pdf,
  ids,
  current,
  chosen,
  titles,
  query,
  results,
  searching,
  canEdit,
  close,
  onGo,
  onToggle,
  onReorder,
  onAdd,
  onRotate,
  onDuplicate,
  onDelete,
  onQuery,
  onDestination,
  onTools,
}: {
  panel: SidePanel;
  pdf?: PDFDocumentProxy;
  ids: string[];
  current: number;
  chosen: string[];
  titles?: Record<string, string>;
  query: string;
  results: SearchResult[];
  searching: boolean;
  canEdit: boolean;
  close: () => void;
  onGo: (index: number) => void;
  onToggle: (id: string) => void;
  onReorder: (order: number[]) => void;
  onAdd: () => void;
  onRotate: (index: number) => void;
  onDuplicate: (index: number) => void;
  onDelete: (index: number) => void;
  onQuery: (query: string) => void;
  onDestination: (destination: unknown) => void;
  onTools: () => void;
}) {
  const [outline, setOutline] = useState<Outline | null>(null);
  useEffect(() => {
    let stale = false;
    if (pdf && panel === "outline")
      void pdf
        .getOutline()
        .then((items) => {
          if (!stale) setOutline(items);
        })
        .catch(() => {});
    return () => {
      stale = true;
    };
  }, [pdf, panel]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 7 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  const title =
    panel === "pages"
      ? "Pages"
      : panel === "outline"
        ? "Bookmarks"
        : "Find text";

  function listing(items: NonNullable<Outline>, depth = 0) {
    return items.map((item, index) => (
      <div key={`${item.title}-${index}`}>
        <button
          className="outline-link"
          style={{ paddingLeft: 6 + depth * 12 }}
          onClick={() => onDestination(item.dest)}
        >
          <ChevronRight size={14} />
          {item.title}
        </button>
        {item.items?.length ? listing(item.items, depth + 1) : null}
      </div>
    ));
  }

  return (
    <aside className="sidebar" aria-label={title}>
      <div className="panel-heading">
        <div>
          <h2>{title}</h2>
          {panel === "pages" && (
            <span>
              {chosen.length
                ? `${chosen.length} selected`
                : `${ids.length} ${ids.length === 1 ? "page" : "pages"}`}
            </span>
          )}
        </div>
        <div className="panel-heading-actions">
          {panel === "pages" && (
            <IconButton name="Add page" disabled={!canEdit} onClick={onAdd}>
              <Plus size={17} />
            </IconButton>
          )}
          <IconButton name="Hide navigation panel" onClick={close}>
            <PanelLeftClose size={16} />
          </IconButton>
        </div>
      </div>
      {panel === "pages" && pdf && (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={({ active, over }) => {
            if (over && active.id !== over.id)
              onReorder(
                arrayMove(
                  ids.map((_, i) => i),
                  ids.indexOf(String(active.id)),
                  ids.indexOf(String(over.id)),
                ),
              );
          }}
        >
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            <div className="thumb-scroll">
              {ids.map((id, index) => (
                <Thumbnail
                  key={id}
                  id={id}
                  index={index}
                  pdf={pdf}
                  title={titles?.[id] ?? `Page ${index + 1}`}
                  active={current === index}
                  checked={chosen.includes(id)}
                  go={() => onGo(index)}
                  toggle={() => onToggle(id)}
                  rotate={() => onRotate(index)}
                  duplicate={() => onDuplicate(index)}
                  remove={() => onDelete(index)}
                  canEdit={canEdit}
                />
              ))}
              {canEdit && (
                <button className="thumb-add" onClick={onAdd}>
                  <FilePlus2 size={15} /> Add page
                </button>
              )}
            </div>
          </SortableContext>
        </DndContext>
      )}
      {panel === "outline" && (
        <div className="side-content">
          {outline?.length ? (
            listing(outline)
          ) : (
            <div className="side-empty">
              <BookOpen size={21} /> No bookmarks in this document
            </div>
          )}
        </div>
      )}
      {panel === "search" && (
        <div className="side-content">
          <label className="search-field">
            <Search size={16} />
            <input
              autoFocus
              aria-label="Find in document"
              placeholder="Find in document"
              value={query}
              onChange={(e) => onQuery(e.target.value)}
            />
          </label>
          <p className="side-note" aria-live="polite">
            {searching
              ? "Searching…"
              : query
                ? `${results.reduce((sum, item) => sum + item.count, 0)} matches`
                : "Search all pages for a word or phrase."}
          </p>
          {results.map((item) => (
            <button
              key={item.page}
              className="search-result"
              onClick={() => onGo(item.page)}
            >
              <strong>Page {item.page + 1}</strong>
              <span>{item.excerpt}</span>
            </button>
          ))}
        </div>
      )}
      {panel === "pages" && (
        <button className="sidebar-footer" onClick={onTools}>
          <Layers3 size={16} /> Organize pages <ListTree size={15} />
        </button>
      )}
    </aside>
  );
}
