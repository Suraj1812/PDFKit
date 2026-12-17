import type { PDFPageProxy } from "pdfjs-dist";
import { boundsOfBoxes, containsBox } from "./coordinates";
import type { Box, PdfLink } from "./model";
import { safeLink } from "./security";

export type PageLink = PdfLink & {
  kind: "link";
  regions: Box[];
  dest?: unknown;
};
export type PageAnnotation =
  | PageLink
  | { kind: "note"; id: string; box: Box; contents: string };

function rect(left: number, bottom: number, right: number, top: number) {
  if (![left, bottom, right, top].every(Number.isFinite)) return;
  const width = right - left;
  const height = top - bottom;
  if (width > 0 && height > 0) return { x: left, y: bottom, width, height };
}

export async function readPageAnnotations(page: PDFPageProxy) {
  return (await page.getAnnotations({ intent: "display" })).flatMap(
    (item): PageAnnotation[] => {
      const box = rect(
        item.rect?.[0],
        item.rect?.[1],
        item.rect?.[2],
        item.rect?.[3],
      );
      if (!box) return [];
      if (item.subtype === "Text" && item.contentsObj?.str)
        return [
          { kind: "note", id: item.id, box, contents: item.contentsObj.str },
        ];
      if (item.subtype !== "Link") return [];
      const rawUrl: unknown = item.unsafeUrl;
      const legacy =
        typeof rawUrl === "string" && rawUrl.startsWith("\xfe\xff")
          ? new TextDecoder("utf-16be").decode(
              Uint8Array.from(rawUrl, (char) => char.charCodeAt(0)),
            )
          : undefined;
      const quads = item.quadPoints;
      const regions: Box[] = [];
      for (let i = 0; i + 7 < (quads?.length ?? 0); i += 8) {
        const region = rect(quads[i], quads[i + 5], quads[i + 2], quads[i + 1]);
        if (region) regions.push(region);
      }
      return [
        {
          kind: "link",
          id: item.id,
          box,
          url: safeLink(item.url ?? legacy ?? ""),
          dest: item.dest,
          regions: regions.length ? regions : [box],
        },
      ];
    },
  );
}

export function linksInSelection(links: PageLink[], selection: Box[]) {
  return links.filter(({ regions }) =>
    regions.some((region) =>
      selection.some((box) => overlaps(region, box, 0.01)),
    ),
  );
}

function overlaps(a: Box, b: Box, height: number) {
  return (
    Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0.01 &&
    Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > height
  );
}

export function expandLinkRegions(link: PageLink, selection: Box[]) {
  let regions = link.regions;
  for (const box of selection) {
    if (regions.some((region) => containsBox(region, box))) continue;
    const matching = regions.filter((region) =>
      overlaps(region, box, Math.min(region.height, box.height) / 2),
    );
    regions = [
      ...regions.filter((region) => !matching.includes(region)),
      boundsOfBoxes([box, ...matching]),
    ];
  }
  if (regions !== link.regions) return regions;
}
