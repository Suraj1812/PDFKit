import fontkit from "@pdf-lib/fontkit";
import { boundsOfBoxes } from "./coordinates";
import {
  PDFArray,
  PDFCheckBox,
  PDFDict,
  PDFDocument,
  PDFDropdown,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFOptionList,
  PDFPage,
  PDFRadioGroup,
  PDFRef,
  PDFTextField,
  StandardFonts,
  TextRenderingMode,
  degrees,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setTextRenderingMode,
  type PDFFont,
} from "pdf-lib";
import type {
  Box,
  Command,
  DocumentInfo,
  ExportOptions,
  FormField,
  Mark,
  PdfLink,
} from "./model";
import { safeLink, validatePdfSignature } from "./security";

export async function loadDocument(bytes: Uint8Array) {
  validatePdfSignature(bytes);
  return PDFDocument.load(bytes, { updateMetadata: false });
}

const ink = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map(
    (offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255,
  );
  return rgb(r, g, b);
};

function availablePage(doc: PDFDocument, number: number) {
  const page = doc.getPages()[number];
  if (!page) throw new Error("The requested page does not exist.");
  return page;
}

function attachAnnotation(
  doc: PDFDocument,
  page: PDFPage,
  values: Record<string, unknown>,
  box: Box,
) {
  const annotation = doc.context.obj({
    Type: "Annot",
    Rect: [box.x, box.y, box.x + box.width, box.y + box.height],
    P: page.ref,
    ...values,
  } as Parameters<typeof doc.context.obj>[0]);
  page.node.addAnnot(doc.context.register(annotation));
}

function linkAction(doc: PDFDocument, value: string) {
  const url = safeLink(value.trim());
  if (!url) throw new Error("Enter a valid HTTP, HTTPS, mailto or tel link.");
  const hex = Array.from(new TextEncoder().encode(url), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return doc.context.obj({ S: "URI", URI: PDFHexString.of(hex) });
}

function linkQuadPoints(regions: Box[]) {
  return regions.flatMap(({ x, y, width, height }) => [
    x,
    y + height,
    x + width,
    y + height,
    x,
    y,
    x + width,
    y,
  ]);
}

function editLink(
  doc: PDFDocument,
  page: PDFPage,
  link: PdfLink,
  url?: string,
  regions?: Box[],
) {
  const annots = page.node.Annots();
  const matching =
    annots?.asArray().flatMap((ref, index) => {
      const annotation = doc.context.lookup(ref);
      if (
        !(annotation instanceof PDFDict) ||
        annotation.get(PDFName.of("Subtype")) !== PDFName.of("Link")
      )
        return [];
      if (ref instanceof PDFRef) {
        const id = `${ref.objectNumber}R${ref.generationNumber || ""}`;
        return id === link.id ? [{ annotation, index }] : [];
      }
      const rect = annotation.lookupMaybe(PDFName.of("Rect"), PDFArray);
      if (rect?.size() !== 4 || /^\d+R/.test(link.id)) return [];
      const [x, y, right, top] = rect
        .asArray()
        .map((number) =>
          number instanceof PDFNumber ? number.asNumber() : NaN,
        );
      const { box } = link;
      const delta = [
        Math.min(x, right) - box.x,
        Math.min(y, top) - box.y,
        Math.abs(right - x) - box.width,
        Math.abs(top - y) - box.height,
      ];
      return delta.every((value) => Math.abs(value) < 0.01)
        ? [{ annotation, index }]
        : [];
    }) ?? [];
  if (!annots || matching.length !== 1)
    throw new Error("The selected link could not be located on this page.");
  const [{ annotation, index }] = matching;
  if (url === undefined) annots.remove(index);
  else {
    const action = linkAction(doc, url);
    annotation.delete(PDFName.of("Dest"));
    annotation.set(PDFName.of("A"), action);
    if (regions?.length) {
      const { x, y, width, height } = boundsOfBoxes(regions);
      annotation.set(
        PDFName.of("Rect"),
        doc.context.obj([x, y, x + width, y + height]),
      );
      annotation.set(
        PDFName.of("QuadPoints"),
        doc.context.obj(linkQuadPoints(regions)),
      );
    }
  }
}

function drawLines(
  page: PDFPage,
  text: string,
  font: PDFFont,
  box: Box,
  size: number,
  color = ink("#20202d"),
  opacity = 1,
) {
  const lineHeight = size * 1.24;
  const lines = text.split(/\r?\n/).flatMap((line) => {
    const rows = [""];
    for (const word of line.split(/\s+/)) {
      const current = rows.at(-1) ?? "";
      const next = current ? current + " " + word : word;
      if (current && font.widthOfTextAtSize(next, size) > box.width)
        rows.push(word);
      else rows[rows.length - 1] = next;
    }
    return rows;
  });
  if ((lines.length - 1) * lineHeight + size > box.height + 1)
    throw new Error("The text does not fit. Use a larger box or smaller type.");
  for (const [line, value] of lines.entries()) {
    page.drawText(value, {
      x: box.x,
      y: box.y + box.height - size - line * lineHeight,
      size,
      font,
      color,
      opacity,
    });
  }
}

async function embedFont(
  doc: PDFDocument,
  data?: Uint8Array,
  standard = StandardFonts.Helvetica,
) {
  if (!data) return doc.embedFont(standard);
  doc.registerFontkit(fontkit);
  return doc.embedFont(data, { subset: true });
}

async function addMark(doc: PDFDocument, page: PDFPage, mark: Mark) {
  const { opacity } = mark;
  const color = ink(mark.color);
  switch (mark.kind) {
    case "image": {
      const image = await (mark.format === "png"
        ? doc.embedPng(mark.bytes)
        : doc.embedJpg(mark.bytes));
      page.drawImage(image, { ...mark.box, opacity });
      return;
    }
    case "text": {
      const name =
        mark.bold && mark.italic
          ? StandardFonts.HelveticaBoldOblique
          : mark.bold
            ? StandardFonts.HelveticaBold
            : mark.italic
              ? StandardFonts.HelveticaOblique
              : StandardFonts.Helvetica;
      drawLines(
        page,
        mark.text,
        await embedFont(doc, mark.font, name),
        mark.box,
        mark.size,
        color,
        opacity,
      );
      return;
    }
    case "note":
      attachAnnotation(
        doc,
        page,
        {
          Subtype: "Text",
          Name: "Comment",
          Contents: PDFHexString.fromText(mark.text),
          C: [1, 0.77, 0.26],
          F: 4,
        },
        mark.box,
      );
      return;
    case "link": {
      const action = linkAction(doc, mark.url ?? "");
      if (mark.text)
        drawLines(
          page,
          mark.text,
          await embedFont(doc, mark.font),
          mark.box,
          mark.size,
          color,
          opacity,
        );
      attachAnnotation(
        doc,
        page,
        {
          Subtype: "Link",
          Border: [0, 0, 0],
          A: action,
          ...(mark.linkRegions && {
            QuadPoints: linkQuadPoints(mark.linkRegions),
          }),
        },
        mark.box,
      );
      return;
    }
    case "rectangle":
      page.drawRectangle({
        ...mark.box,
        borderColor: color,
        borderWidth: mark.thickness,
        borderOpacity: opacity,
      });
      return;
    case "ellipse":
      page.drawEllipse({
        x: mark.box.x + mark.box.width / 2,
        y: mark.box.y + mark.box.height / 2,
        xScale: mark.box.width / 2,
        yScale: mark.box.height / 2,
        borderColor: color,
        borderWidth: mark.thickness,
        borderOpacity: opacity,
      });
      return;
    case "highlight":
    case "whiteout":
      page.drawRectangle({ ...mark.box, color, opacity });
      return;
    case "ink":
    case "line":
    case "arrow": {
      const draw = (start: (typeof mark.points)[number], end: typeof start) =>
        page.drawLine({
          start,
          end,
          color,
          opacity,
          thickness: mark.thickness,
        });
      for (let i = 1; i < mark.points.length; i++)
        draw(mark.points[i - 1], mark.points[i]);
      if (mark.kind === "arrow" && mark.points.length >= 2) {
        const [start, end] = mark.points;
        const direction = Math.atan2(end.y - start.y, end.x - start.x);
        const length = Math.max(9, mark.thickness * 4);
        for (const angle of [direction - 0.48, direction + 0.48]) {
          draw(
            {
              x: end.x - Math.cos(angle) * length,
              y: end.y - Math.sin(angle) * length,
            },
            end,
          );
        }
      }
    }
  }
}

function reorder(doc: PDFDocument, order: number[]) {
  const pages = doc.getPages();
  if (
    order.length !== pages.length ||
    new Set(order).size !== order.length ||
    order.some((i) => !pages[i])
  ) {
    throw new Error("Page order must include every page exactly once.");
  }
  const root = doc.catalog.Pages();
  const rootRef = doc.catalog.get(PDFName.of("Pages"));
  for (const { node } of pages) {
    const inherited = [
      ["MediaBox", node.MediaBox()],
      ["CropBox", node.CropBox()],
      ["Rotate", node.Rotate()],
      ["Resources", node.Resources()],
    ] as const;
    for (const [key, value] of inherited)
      if (value) node.set(PDFName.of(key), value);
    if (rootRef) node.set(PDFName.of("Parent"), rootRef);
  }
  root.set(PDFName.of("Kids"), doc.context.obj(order.map((i) => pages[i].ref)));
  root.set(PDFName.of("Count"), doc.context.obj(order.length));
}

function metadata(doc: PDFDocument): DocumentInfo["metadata"] {
  return {
    title: doc.getTitle() ?? "",
    author: doc.getAuthor() ?? "",
    subject: doc.getSubject() ?? "",
    keywords: doc.getKeywords() ?? "",
  };
}

export function describeDocument(
  doc: PDFDocument,
  signed: boolean,
): DocumentInfo {
  const acro = doc.catalog.AcroForm();
  const xfa = acro?.has(PDFName.of("XFA")) ?? false;
  const fields: FormField[] = [];
  if (acro && !xfa) {
    for (const field of doc.getForm().getFields()) {
      const base = {
        name: field.getName(),
        required: field.isRequired(),
        options: [] as string[],
      };
      if (field instanceof PDFTextField)
        fields.push({ ...base, kind: "text", value: field.getText() ?? "" });
      else if (field instanceof PDFCheckBox)
        fields.push({ ...base, kind: "checkbox", value: field.isChecked() });
      else if (field instanceof PDFRadioGroup)
        fields.push({
          ...base,
          kind: "radio",
          value: field.getSelected() ?? "",
          options: field.getOptions(),
        });
      else if (field instanceof PDFDropdown)
        fields.push({
          ...base,
          kind: "dropdown",
          value: field.getSelected(),
          options: field.getOptions(),
        });
      else if (field instanceof PDFOptionList)
        fields.push({
          ...base,
          kind: "list",
          value: field.getSelected(),
          options: field.getOptions(),
        });
      else fields.push({ ...base, kind: "unsupported", value: "" });
    }
  }
  return { encrypted: false, signed, fields, xfa, metadata: metadata(doc) };
}

function getAcroForm(doc: PDFDocument) {
  if (doc.catalog.AcroForm()?.has(PDFName.of("XFA")))
    throw new Error("XFA forms cannot be edited in PDFKit.");
  return doc.getForm();
}

function writeFormValues(
  doc: PDFDocument,
  values: Record<string, FormField["value"]>,
) {
  const form = getAcroForm(doc);
  for (const [name, value] of Object.entries(values)) {
    const field = form.getField(name);
    if (field instanceof PDFTextField && typeof value === "string")
      field.setText(value);
    else if (field instanceof PDFCheckBox) {
      if (value) field.check();
      else field.uncheck();
    } else if (field instanceof PDFRadioGroup && typeof value === "string") {
      if (value) field.select(value);
      else field.clear();
    } else if (field instanceof PDFDropdown || field instanceof PDFOptionList) {
      if (Array.isArray(value) && value.length) field.select(value);
      else if (typeof value === "string" && value) field.select(value);
      else field.clear();
    }
  }
  form.updateFieldAppearances();
}

function addField(
  doc: PDFDocument,
  operation: Extract<Command, { type: "createField" }>,
) {
  const page = availablePage(doc, operation.page);
  const form = getAcroForm(doc);
  const { name, box } = operation;
  let field;
  if (operation.kind === "text") {
    field = form.createTextField(name);
    if (operation.multiline) field.enableMultiline();
    field.addToPage(page, box);
  } else if (operation.kind === "checkbox") {
    field = form.createCheckBox(name);
    field.addToPage(page, box);
  } else if (operation.kind === "dropdown" || operation.kind === "list") {
    field =
      operation.kind === "dropdown"
        ? form.createDropdown(name)
        : form.createOptionList(name);
    field.setOptions(operation.options);
    field.addToPage(page, box);
  } else if (operation.kind === "radio") {
    field = form.createRadioGroup(name);
    const width = Math.min(box.height, box.width / operation.options.length);
    for (const [index, option] of operation.options.entries()) {
      field.addOptionToPage(option, page, {
        ...box,
        x: box.x + index * width,
        width,
      });
    }
  } else throw new Error("Choose a supported field type.");
  if (operation.required) field.enableRequired();
  form.updateFieldAppearances();
}

function requireImportable(doc: PDFDocument) {
  const acro = doc.catalog.AcroForm();
  const fields = acro?.lookupMaybe(PDFName.of("Fields"), PDFArray);
  if (acro?.has(PDFName.of("XFA")) || (fields?.size() ?? 0) > 0) {
    throw new Error(
      "Importing interactive pages would detach their form fields. Flatten the source form first.",
    );
  }
}

function checkCrop(page: PDFPage, box: Box) {
  const media = page.getMediaBox();
  if (
    box.width < 1 ||
    box.height < 1 ||
    box.x < media.x - 0.1 ||
    box.y < media.y - 0.1 ||
    box.x + box.width > media.x + media.width + 0.1 ||
    box.y + box.height > media.y + media.height + 0.1
  ) {
    throw new Error("The crop must fit inside the current page.");
  }
}

export async function applyDocumentCommand(
  bytes: Uint8Array,
  operation: Exclude<Command, { type: "native" }>,
) {
  const doc = await loadDocument(bytes);
  switch (operation.type) {
    case "mark":
      await addMark(doc, availablePage(doc, operation.page), operation.mark);
      break;
    case "editLink":
      editLink(
        doc,
        availablePage(doc, operation.page),
        operation.link,
        operation.url,
        operation.regions,
      );
      break;
    case "reorder":
      reorder(doc, operation.order);
      break;
    case "delete": {
      if (operation.pages.length >= doc.getPageCount())
        throw new Error("A PDF needs at least one page.");
      const acro = doc.catalog.AcroForm();
      if (acro) requireImportable(doc);
      for (const index of [...new Set(operation.pages)].sort((a, b) => b - a))
        doc.removePage(index);
      break;
    }
    case "duplicate": {
      const page = availablePage(doc, operation.page);
      if (page.node.Annots()?.size())
        throw new Error(
          "Duplicate is unavailable for pages with annotations or form widgets.",
        );
      const [copy] = await doc.copyPages(doc, [operation.page]);
      doc.insertPage(operation.page + 1, copy);
      break;
    }
    case "rotate":
      for (const index of operation.pages) {
        const page = availablePage(doc, index);
        page.setRotation(
          degrees(
            (((page.getRotation().angle + operation.degrees) % 360) + 360) %
              360,
          ),
        );
      }
      break;
    case "crop":
      checkCrop(availablePage(doc, operation.page), operation.box);
      availablePage(doc, operation.page).setCropBox(
        operation.box.x,
        operation.box.y,
        operation.box.width,
        operation.box.height,
      );
      break;
    case "resize": {
      const page = availablePage(doc, operation.page);
      const size = page.getSize();
      page.scale(operation.width / size.width, operation.height / size.height);
      break;
    }
    case "blank":
      doc.addPage([operation.width, operation.height]);
      break;
    case "append":
      for (const sourceBytes of operation.sources) {
        const source = await loadDocument(sourceBytes);
        requireImportable(source);
        for (const copied of await doc.copyPages(
          source,
          source.getPageIndices(),
        ))
          doc.addPage(copied);
      }
      break;
    case "imagePages":
      for (const input of operation.images) {
        const image = await (input.format === "png"
          ? doc.embedPng(input.bytes)
          : doc.embedJpg(input.bytes));
        const size = image.scale(
          Math.min(1, 1600 / Math.max(image.width, image.height)),
        );
        doc
          .addPage([size.width, size.height])
          .drawImage(image, { x: 0, y: 0, ...size });
      }
      break;
    case "ocr": {
      const font = await embedFont(doc, operation.font);
      const supported = new Set(font.getCharacterSet());
      for (const { page: index, words } of operation.pages) {
        const page = availablePage(doc, index);
        page.pushOperators(
          pushGraphicsState(),
          setTextRenderingMode(TextRenderingMode.Invisible),
        );
        for (const { box, text } of words) {
          if (!text.trim()) continue;
          if ([...text].some((char) => !supported.has(char.codePointAt(0)!))) {
            throw new Error(
              "The OCR layer needs an uploaded Unicode font that covers the recognized characters.",
            );
          }
          const fit =
            box.width / Math.max(0.01, font.widthOfTextAtSize(text, 1));
          page.drawText(text, {
            x: box.x,
            y: box.y + box.height * 0.16,
            font,
            size: Math.min(fit, box.height * 0.9),
          });
        }
        page.pushOperators(popGraphicsState());
      }
      break;
    }
    case "metadata": {
      const { title, author, subject, keywords } = operation.values;
      if (operation.clearDetails) {
        const info = doc.context.trailerInfo.Info;
        if (info instanceof PDFRef) doc.context.delete(info);
        delete doc.context.trailerInfo.Info;
        const xmp = doc.catalog.get(PDFName.of("Metadata"));
        doc.catalog.delete(PDFName.of("Metadata"));
        if (xmp) {
          for (const [ref] of doc.context.enumerateIndirectObjects())
            if (ref === xmp) doc.context.delete(ref);
        }
      } else {
        doc.setTitle(title);
        doc.setAuthor(author);
        doc.setSubject(subject);
        doc.setKeywords([keywords]);
      }
      break;
    }
    case "decorate": {
      const font = await embedFont(doc);
      for (const [index, page] of doc.getPages().entries()) {
        const box = page.getCropBox();
        const text =
          operation.mode === "number"
            ? `${index + 1} / ${doc.getPageCount()}`
            : operation.text;
        const large = operation.mode === "watermark";
        const size = large
          ? Math.min(
              50,
              (box.width / Math.max(1, font.widthOfTextAtSize(text, 1))) * 0.75,
            )
          : 10;
        const width = font.widthOfTextAtSize(text, size);
        page.drawText(text, {
          x: box.x + (box.width - width) / 2,
          y:
            box.y +
            (large
              ? box.height * 0.5
              : operation.mode === "header"
                ? box.height - 24
                : 22),
          font,
          size,
          opacity: large ? 0.25 : 1,
          color: ink("#303048"),
        });
      }
      break;
    }
    case "formValues":
      writeFormValues(doc, operation.values);
      break;
    case "createField":
      addField(doc, operation);
      break;
  }
  return Uint8Array.from(await doc.save({ updateFieldAppearances: false }));
}

function flattenForm(doc: PDFDocument) {
  const form = getAcroForm(doc);
  const widgets = new Set(
    form
      .getFields()
      .flatMap((field) =>
        field.acroField.getWidgets().map((widget) => widget.dict),
      ),
  );
  const widgetRefs = new Set();
  for (const page of doc.getPages()) {
    const annotations = page.node.Annots();
    if (!annotations) continue;
    for (const ref of annotations.asArray()) {
      const annotation = doc.context.lookup(ref);
      if (
        annotation instanceof PDFDict &&
        annotation.get(PDFName.of("Subtype")) === PDFName.of("Widget")
      ) {
        if (!widgets.has(annotation))
          throw new Error(
            "The document has orphaned form widgets that could not be flattened safely.",
          );
        widgetRefs.add(ref);
      }
    }
  }
  form.flatten();
  for (const page of doc.getPages()) {
    const annotations = page.node.Annots();
    if (!annotations) continue;
    for (let i = annotations.size() - 1; i >= 0; i--) {
      if (widgetRefs.has(annotations.get(i))) annotations.remove(i);
    }
  }
  doc.catalog.delete(PDFName.of("AcroForm"));
}

export async function exportDocument(
  bytes: Uint8Array,
  options: ExportOptions,
) {
  if (!options.pages && !options.flatten && !options.compression)
    return Uint8Array.from(bytes);
  let doc = await loadDocument(bytes);
  if (options.flatten && doc.catalog.AcroForm()) {
    flattenForm(doc);
  }
  if (options.pages) {
    requireImportable(doc);
    const result = await PDFDocument.create({ updateMetadata: false });
    const pages = await result.copyPages(doc, options.pages);
    for (const page of pages) result.addPage(page);
    doc = result;
  }
  return Uint8Array.from(
    await doc.save({ updateFieldAppearances: false, useObjectStreams: true }),
  );
}

export function hasActions(doc: PDFDocument) {
  return (
    doc.catalog.has(PDFName.of("OpenAction")) ||
    doc.catalog.has(PDFName.of("AA")) ||
    !!doc.catalog
      .lookupMaybe(PDFName.of("Names"), PDFDict)
      ?.has(PDFName.of("JavaScript"))
  );
}
