import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
  PDFDict,
  PDFDocument,
  PDFName,
  StandardFonts,
  degrees,
  rgb,
} from "pdf-lib";
import {
  applyDocumentCommand,
  describeDocument,
  exportDocument,
  loadDocument,
} from "../lib/pdf/document";
import { createNativeEngine, NativeDocument } from "../lib/pdf/native";

async function fixture() {
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.setTitle("Field studies");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([340, 500]).drawText("Original line from PDFKit", {
    x: 35,
    y: 450,
    font,
    size: 16,
    color: rgb(0.2, 0.15, 0.5),
  });
  const second = doc.addPage([500, 200]);
  second.setCropBox(20, 15, 460, 175);
  second.setRotation(degrees(90));
  second.drawText("Unrelated second page", { x: 30, y: 70, font, size: 11 });
  return doc.save();
}

const bits = async () =>
  Uint8Array.from(
    await readFile("node_modules/@embedpdf/pdfium/dist/pdfium.wasm"),
  ).buffer;

describe("native PDFium engine", () => {
  it("replaces text in the original object and reopens without the old value", async () => {
    const api = await createNativeEngine(await bits());
    const before = NativeDocument.open(api, await fixture());
    const source = before
      .objects(0)
      .find((item) => item.text?.startsWith("Original"));
    expect(source).toMatchObject({ kind: "text", font: "Helvetica", size: 16 });
    before.edit(0, [
      {
        kind: "replaceText",
        index: source!.index,
        text: "Revised PDFKit text",
      },
    ]);
    const edited = before.save();
    before.close();
    const reopened = NativeDocument.open(api, edited);
    const after = reopened.objects(0);
    expect(after.some((item) => item.text === "Revised PDFKit text")).toBe(
      true,
    );
    expect(after.some((item) => item.text?.includes("Original line"))).toBe(
      false,
    );
    expect(
      after.find((item) => item.text === "Revised PDFKit text")?.matrix,
    ).toEqual(source?.matrix);
    expect(
      reopened.objects(1).some((item) => item.text === "Unrelated second page"),
    ).toBe(true);
    reopened.close();
    const doc = await loadDocument(edited);
    expect(doc.getPage(1).getRotation().angle).toBe(90);
    expect(doc.getPage(1).getCropBox()).toMatchObject({
      x: 20,
      y: 15,
      width: 460,
      height: 175,
    });
  });

  it("replaces one occurrence of a shared image and preserves its transform", async () => {
    const api = await createNativeEngine(await bits());
    const fixture = await PDFDocument.create();
    const image = await fixture.embedJpg(
      await readFile("public/samples/atrium-courtyard.jpg"),
    );
    const view = fixture.addPage([300, 400]);
    view.drawImage(image, { x: 18, y: 130, width: 40, height: 25 });
    view.drawImage(image, { x: 100, y: 200, width: 80, height: 50 });
    const source = NativeDocument.open(api, await fixture.save());
    const images = source
      .objects(0)
      .filter((object) => object.kind === "image");
    expect(images).toHaveLength(2);
    const pixel = Uint8Array.from([231, 31, 55, 255]);
    source.edit(0, [
      {
        kind: "replaceImage",
        index: images[0].index,
        width: 1,
        height: 1,
        pixels: pixel,
      },
    ]);
    const bytes = source.save();
    source.close();
    const result = NativeDocument.open(api, bytes);
    const content = result
      .objects(0)
      .filter((object) => object.kind === "image");
    expect(content.map(({ matrix }) => matrix).sort()).toEqual(
      images.map(({ matrix }) => matrix).sort(),
    );
    result.close();
    const pdf = await loadDocument(bytes);
    const streams = pdf
      .getPage(0)
      .node.Resources()
      ?.lookup(PDFName.of("XObject"), PDFDict);
    expect(streams?.keys().length).toBeGreaterThanOrEqual(2);
  });

  it("rejects characters outside the original standard font", async () => {
    const api = await createNativeEngine(await bits());
    const doc = NativeDocument.open(api, await fixture());
    const text = doc.objects(0).find((item) => item.kind === "text")!;
    expect(() =>
      doc.edit(0, [{ kind: "replaceText", index: text.index, text: "नमस्ते" }]),
    ).toThrow("lacks some characters");
    doc.close();
  });
});

describe("PDF document commands", () => {
  it("preserves page object references, rotation, crop boxes and metadata on reorder", async () => {
    const original = await fixture();
    const first = await loadDocument(original);
    const result = await loadDocument(
      await applyDocumentCommand(original, { type: "reorder", order: [1, 0] }),
    );
    expect(result.getPage(0).ref.toString()).toEqual(
      first.getPage(1).ref.toString(),
    );
    expect(result.getPage(0).getRotation().angle).toBe(90);
    expect(result.getPage(0).getCropBox()).toEqual(
      first.getPage(1).getCropBox(),
    );
    expect(result.getTitle()).toBe("Field studies");
    expect(await exportDocument(original, {})).toEqual(original);
  });

  it("fills a field, preserves its value, and removes widgets on explicit flatten", async () => {
    const bytes = await applyDocumentCommand(await fixture(), {
      type: "createField",
      page: 0,
      name: "Project name",
      kind: "text",
      options: [],
      required: true,
      multiline: true,
      box: { x: 36, y: 250, width: 158, height: 35 },
    });
    const edited = await applyDocumentCommand(bytes, {
      type: "formValues",
      values: { "Project name": "Atrium" },
    });
    const original = await loadDocument(edited);
    expect(describeDocument(original, false).fields).toMatchObject([
      { value: "Atrium", required: true },
    ]);
    expect(original.getPage(0).node.Annots()?.size()).toBe(1);
    await expect(exportDocument(edited, { pages: [0] })).rejects.toThrow(
      "detach",
    );
    const flat = await loadDocument(
      await exportDocument(edited, { flatten: true }),
    );
    expect(flat.getForm().getFields()).toHaveLength(0);
    expect(flat.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
  });

  it("removes document metadata in the explicit cleanup mode", async () => {
    const edit = await applyDocumentCommand(await fixture(), {
      type: "metadata",
      clearDetails: true,
      values: { title: "", author: "", subject: "", keywords: "" },
    });
    const result = await loadDocument(edit);
    expect(result.getTitle()).toBeUndefined();
    expect(result.catalog.has(PDFName.of("Metadata"))).toBe(false);
  });
});
