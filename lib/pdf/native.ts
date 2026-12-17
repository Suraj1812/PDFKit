import { init, type WrappedPdfiumModule } from "@embedpdf/pdfium";
import { StandardFonts, StandardFontEmbedder } from "pdf-lib";
import type { Matrix, NativeChange, NativeObject } from "./model";
import { validatePdfSignature } from "./security";

type Engine = WrappedPdfiumModule & {
  pdfium: WrappedPdfiumModule["pdfium"] & {
    readonly HEAPU8: Uint8Array;
    readonly HEAPU16: Uint16Array;
    readonly HEAPU32: Uint32Array;
    readonly HEAPF32: Float32Array;
  };
};
const utf16 = new TextDecoder("utf-16le");
const utf8 = new TextDecoder();
export const comparableText = (text: string) =>
  text.normalize("NFC").replace(/ +/g, " ").trim();

export type TextReplacement = {
  index: number;
  text: string;
  originalFont: boolean;
};
export const textTargetMark = "PDFKitTextTarget";

export function replacementError(originalFont: boolean) {
  return new Error(
    originalFont
      ? "The original font could not render this replacement. Upload the full version of the same font to keep its appearance."
      : "The selected font could not render this replacement.",
  );
}

export async function createNativeEngine(wasmBinary: ArrayBuffer) {
  const api = await init({ wasmBinary });
  api.PDFiumExt_Init();
  return api as Engine;
}

export class NativeDocument {
  private constructor(
    readonly api: Engine,
    private readonly ptr: number,
    readonly handle: number,
  ) {}

  static open(api: Engine, bytes: Uint8Array, password = "") {
    validatePdfSignature(bytes);
    const ptr = api.pdfium.wasmExports.malloc(bytes.length);
    if (!ptr)
      throw new Error("PDFium could not allocate memory for this document.");
    api.pdfium.HEAPU8.set(bytes, ptr);
    const handle = api.FPDF_LoadMemDocument(ptr, bytes.length, password);
    if (handle) return new NativeDocument(api, ptr, handle);
    const code = api.FPDF_GetLastError();
    api.pdfium.wasmExports.free(ptr);
    throw new Error(
      code === 4
        ? "The PDF is encrypted or the password was rejected."
        : "PDFium could not open this document.",
    );
  }

  get count() {
    return this.api.FPDF_GetPageCount(this.handle);
  }
  get signed() {
    return this.api.FPDF_GetSignatureCount(this.handle) > 0;
  }

  close() {
    this.api.FPDF_CloseDocument(this.handle);
    this.api.pdfium.wasmExports.free(this.ptr);
  }

  private memory<T>(size: number, callback: (ptr: number) => T): T {
    const ptr = this.api.pdfium.wasmExports.malloc(size);
    if (!ptr) throw new Error("PDFium ran out of memory.");
    try {
      return callback(ptr);
    } finally {
      this.api.pdfium.wasmExports.free(ptr);
    }
  }

  private page<T>(index: number, callback: (page: number) => T): T {
    const page = this.api.FPDF_LoadPage(this.handle, index);
    if (!page) throw new Error("This page could not be opened.");
    try {
      return callback(page);
    } finally {
      this.api.FPDF_ClosePage(page);
    }
  }

  private string(
    size: number,
    read: (ptr: number) => number,
    decoder: TextDecoder,
  ): string {
    if (size <= 0 || size > 4 * 1024 * 1024) return "";
    return this.memory(size, (ptr) => {
      if (!read(ptr)) return "";
      return decoder
        .decode(this.api.pdfium.HEAPU8.subarray(ptr, ptr + size))
        .replace(/\0+$/, "");
    });
  }

  private describeOne(
    obj: number,
    textPage: number,
    index: number,
    includeWhitespace: boolean,
  ): NativeObject | undefined {
    const api = this.api;
    const type = api.FPDFPageObj_GetType(obj);
    if (![1, 2, 3].includes(type)) return;
    return this.memory(64, (ptr) => {
      if (
        !api.FPDFPageObj_GetBounds(obj, ptr, ptr + 4, ptr + 8, ptr + 12) ||
        !api.FPDFPageObj_GetMatrix(obj, ptr + 16)
      )
        return;
      const floats = () => api.pdfium.HEAPF32.subarray(ptr / 4, ptr / 4 + 16);
      const [x, y, right, top] = floats();
      const matrix = Array.from(floats().subarray(4, 10)) as Matrix;
      if (![x, y, right, top, ...matrix].every(Number.isFinite)) return;
      const box = { x, y, width: right - x, height: top - y };
      const emptyBounds = box.width <= 0 || box.height <= 0;
      if (emptyBounds && (type !== 1 || !includeWhitespace)) return;
      if (type !== 1)
        return { index, kind: type === 3 ? "image" : "path", box, matrix };
      if (api.FPDFTextObj_GetTextRenderMode(obj) >= 3) return;
      const text = this.string(
        api.FPDFTextObj_GetText(obj, textPage, 0, 0),
        (mem) =>
          api.FPDFTextObj_GetText(
            obj,
            textPage,
            mem,
            api.FPDFTextObj_GetText(obj, textPage, 0, 0),
          ),
        utf16,
      );
      if (
        !text ||
        text.includes("\uFFFD") ||
        (text.trim() ? emptyBounds : !includeWhitespace)
      )
        return;
      const font = api.FPDFTextObj_GetFont(obj);
      const length = font ? api.FPDFFont_GetBaseFontName(font, 0, 0) : 0;
      const fontName = this.string(
        length,
        (mem) => api.FPDFFont_GetBaseFontName(font, mem, length),
        utf8,
      );
      const size = api.FPDFTextObj_GetFontSize(obj, ptr) ? floats()[0] : 0;
      let color = "#000000";
      if (api.FPDFPageObj_GetFillColor(obj, ptr, ptr + 4, ptr + 8, ptr + 12)) {
        const rgba = api.pdfium.HEAPU32.subarray(ptr / 4, ptr / 4 + 3);
        color =
          "#" +
          Array.from(rgba, (value) => value.toString(16).padStart(2, "0")).join(
            "",
          );
      }
      return {
        index,
        kind: "text",
        box,
        matrix,
        text,
        font: fontName,
        size,
        color,
        embedded: !!font && api.FPDFFont_GetIsEmbedded(font) === 1,
        weight: font ? api.FPDFFont_GetWeight(font) : undefined,
      };
    });
  }

  objects(index: number, includeWhitespace = false): NativeObject[] {
    return this.page(index, (page) => {
      const api = this.api;
      const textPage = api.FPDFText_LoadPage(page);
      try {
        const objects: NativeObject[] = [];
        const count = api.FPDFPage_CountObjects(page);
        for (let i = 0; i < count; i++) {
          const item = this.describeOne(
            api.FPDFPage_GetObject(page, i),
            textPage,
            i,
            includeWhitespace,
          );
          if (item) objects.push(item);
        }
        return objects;
      } finally {
        if (textPage) api.FPDFText_ClosePage(textPage);
      }
    });
  }

  textTargets(pageIndex: number, indexes: number[]) {
    return this.page(pageIndex, (page) =>
      this.memory(4, (ptr) =>
        indexes.map((index) => {
          const api = this.api;
          const obj = api.FPDFPage_GetObject(page, index);
          if (api.FPDFPageObj_GetType(obj) !== 1) return undefined;
          for (let i = api.FPDFPageObj_CountMarks(obj) - 1; i >= 0; i--) {
            const mark = api.FPDFPageObj_GetMark(obj, i);
            if (
              api.FPDFPageObjMark_GetParamIntValue(mark, textTargetMark, ptr)
            ) {
              return api.pdfium.HEAPU32[ptr / 4];
            }
          }
          return undefined;
        }),
      ),
    );
  }

  edit(index: number, changes: NativeChange[]) {
    return this.page(index, (page) => {
      const api = this.api;
      const replacements = new Map<number, Omit<TextReplacement, "index">>();
      if (
        new Set(changes.map((change) => change.index)).size !== changes.length
      ) {
        throw new Error(
          "The same object cannot be edited twice in one operation.",
        );
      }
      const targets = changes.map((change) => ({
        change,
        obj: api.FPDFPage_GetObject(page, change.index),
      }));
      for (const { change, obj } of targets) {
        if (!obj) throw new Error("The selected object could not be found.");
        if (change.kind === "remove") {
          if (
            api.FPDFPageObj_GetType(obj) === 1 &&
            this.isDrawnFont(api.FPDFTextObj_GetFont(obj))
          ) {
            throw new Error(
              "The text must be removed from its original page stream.",
            );
          }
          if (!api.FPDFPage_RemoveObject(page, obj))
            throw new Error("The original object could not be removed.");
          api.FPDFPageObj_Destroy(obj);
        } else if (change.kind === "transform") {
          this.setMatrix(obj, change.matrix);
        } else if (change.kind === "replaceImage") {
          this.replaceImage(page, obj, change);
        } else {
          const replacement = this.replaceText(page, obj, change);
          replacements.set(replacement, {
            text: change.text,
            originalFont: !change.font && !change.fontData,
          });
        }
      }
      const expected: TextReplacement[] = [];
      if (replacements.size) {
        const count = api.FPDFPage_CountObjects(page);
        for (let i = 0; i < count; i++) {
          const match = replacements.get(api.FPDFPage_GetObject(page, i));
          if (match) expected.push({ index: i, ...match });
        }
      }
      if (!api.FPDFPage_GenerateContent(page))
        throw new Error("The modified page could not be saved.");
      return expected;
    });
  }

  private setMatrix(obj: number, matrix: Matrix) {
    this.memory(24, (ptr) => {
      this.api.pdfium.HEAPF32.set(matrix, ptr / 4);
      if (!this.api.FPDFPageObj_SetMatrix(obj, ptr))
        throw new Error("The object transform could not be written.");
    });
  }

  private isDrawnFont(font: number) {
    const api = this.api;
    return (
      api.FPDFFont_GetIsEmbedded(font) === 1 &&
      this.memory(
        4,
        (ptr) =>
          api.FPDFFont_GetFontData(font, 0, 0, ptr) &&
          !api.pdfium.HEAPU32[ptr / 4],
      )
    );
  }

  private replaceText(
    page: number,
    obj: number,
    change: Extract<NativeChange, { kind: "replaceText" }>,
  ) {
    const api = this.api;
    if (!change.text || /[\u0000-\u001F\u007F\u2028\u2029]/.test(change.text))
      throw new Error("Enter a single line of printable text.");
    if (api.FPDFPageObj_GetType(obj) !== 1)
      throw new Error("The selected object is not text.");
    const originalFont = api.FPDFTextObj_GetFont(obj);
    if (!change.font && !change.fontData && this.isDrawnFont(originalFont)) {
      throw replacementError(true);
    }
    const length = api.FPDFFont_GetBaseFontName(originalFont, 0, 0);
    const name = this.string(
      length,
      (mem) => api.FPDFFont_GetBaseFontName(originalFont, mem, length),
      utf8,
    );
    const font = change.font || name;
    const known = Object.values(StandardFonts).find((value) => value === font);
    if (!change.fontData && change.font && !known)
      throw new Error("Select a supported replacement font.");
    if (
      !change.fontData &&
      known &&
      (change.font || api.FPDFFont_GetIsEmbedded(originalFont) !== 1)
    ) {
      try {
        StandardFontEmbedder.for(
          known as unknown as Parameters<typeof StandardFontEmbedder.for>[0],
        ).encodeText(change.text);
      } catch {
        throw new Error(
          "This font lacks some characters. Choose a compatible uploaded TrueType font.",
        );
      }
    }

    let replacement = 0;
    let fontHandle = 0;
    try {
      if (change.font || change.fontData) {
        const size = this.memory(4, (p) =>
          api.FPDFTextObj_GetFontSize(obj, p) ? api.pdfium.HEAPF32[p / 4] : 12,
        );
        if (change.fontData) {
          const bytes = change.fontData;
          fontHandle = this.memory(bytes.length, (p) => {
            api.pdfium.HEAPU8.set(bytes, p);
            return api.FPDFText_LoadFont(this.handle, p, bytes.length, 2, true);
          });
          if (!fontHandle)
            throw new Error("PDFium could not load this TrueType font.");
          replacement = api.FPDFPageObj_CreateTextObj(
            this.handle,
            fontHandle,
            size,
          );
        } else {
          replacement = api.FPDFPageObj_NewTextObj(this.handle, font, size);
        }
        if (!replacement)
          throw new Error(
            "PDFium could not create the replacement text object.",
          );
        this.memory(40, (ptr) => {
          if (
            !api.FPDFPageObj_GetMatrix(obj, ptr) ||
            !api.FPDFPageObj_SetMatrix(replacement, ptr)
          ) {
            throw new Error(
              "PDFium could not preserve the original text position.",
            );
          }
          const offsets = [ptr + 24, ptr + 28, ptr + 32, ptr + 36] as const;
          if (api.FPDFPageObj_GetFillColor(obj, ...offsets)) {
            const [r, g, b, a] = offsets.map((i) => api.pdfium.HEAPU32[i / 4]);
            api.FPDFPageObj_SetFillColor(replacement, r, g, b, a);
          }
          if (api.FPDFPageObj_GetStrokeColor(obj, ...offsets)) {
            const [r, g, b, a] = offsets.map((i) => api.pdfium.HEAPU32[i / 4]);
            api.FPDFPageObj_SetStrokeColor(replacement, r, g, b, a);
          }
          if (api.FPDFPageObj_GetStrokeWidth(obj, ptr)) {
            api.FPDFPageObj_SetStrokeWidth(
              replacement,
              api.pdfium.HEAPF32[ptr / 4],
            );
          }
          api.FPDFTextObj_SetTextRenderMode(
            replacement,
            api.FPDFTextObj_GetTextRenderMode(obj),
          );
        });
      }

      this.memory((change.text.length + 1) * 2, (ptr) => {
        const words = api.pdfium.HEAPU16;
        for (let i = 0; i < change.text.length; i++)
          words[ptr / 2 + i] = change.text.charCodeAt(i);
        words[ptr / 2 + change.text.length] = 0;
        if (!api.FPDFText_SetText(replacement || obj, ptr))
          throw new Error("The font could not encode this replacement.");
      });
      if (replacement) {
        const count = api.FPDFPage_CountObjects(page);
        let position = 0;
        while (
          position < count &&
          api.FPDFPage_GetObject(page, position) !== obj
        )
          position++;
        if (
          position === count ||
          !api.FPDFPage_InsertObjectAtIndex(page, replacement, position)
        ) {
          throw new Error(
            "The replacement could not be placed at the original text position.",
          );
        }
        const inserted = replacement;
        replacement = 0;
        if (!api.FPDFPage_RemoveObject(page, obj))
          throw new Error("The original text could not be removed.");
        api.FPDFPageObj_Destroy(obj);
        return inserted;
      }
      return obj;
    } finally {
      if (replacement) api.FPDFPageObj_Destroy(replacement);
      if (fontHandle) api.FPDFFont_Close(fontHandle);
    }
  }

  private replaceImage(
    page: number,
    obj: number,
    change: Extract<NativeChange, { kind: "replaceImage" }>,
  ) {
    const api = this.api;
    if (api.FPDFPageObj_GetType(obj) !== 3)
      throw new Error("The selected object is not an image.");
    const { width, height, pixels } = change;
    if (width * height * 4 !== pixels.length || width <= 0 || height <= 0)
      throw new Error("Invalid replacement pixels.");
    const bitmap = api.FPDFBitmap_Create(width, height, 1);
    if (!bitmap) throw new Error("PDFium could not allocate an image bitmap.");
    const next = api.FPDFPageObj_NewImageObj(this.handle);
    let adopted = false;
    try {
      if (!next) throw new Error("PDFium could not create an image.");
      const data = api.FPDFBitmap_GetBuffer(bitmap);
      const stride = api.FPDFBitmap_GetStride(bitmap);
      const heap = api.pdfium.HEAPU8;
      for (let row = 0; row < height; row++) {
        for (let col = 0; col < width; col++) {
          const src = (row * width + col) * 4;
          const dest = data + row * stride + col * 4;
          heap[dest] = pixels[src + 2];
          heap[dest + 1] = pixels[src + 1];
          heap[dest + 2] = pixels[src];
          heap[dest + 3] = pixels[src + 3];
        }
      }
      this.memory(28, (ptr) => {
        api.pdfium.HEAPU32[ptr / 4 + 6] = page;
        if (
          !api.FPDFPageObj_GetMatrix(obj, ptr) ||
          !api.FPDFPageObj_SetMatrix(next, ptr) ||
          !api.FPDFImageObj_SetBitmap(ptr + 24, 1, next, bitmap) ||
          !api.FPDFPage_RemoveObject(page, obj)
        )
          throw new Error("This image could not be replaced.");
      });
      api.FPDFPageObj_Destroy(obj);
      api.FPDFPage_InsertObject(page, next);
      adopted = true;
    } finally {
      if (next && !adopted) api.FPDFPageObj_Destroy(next);
      api.FPDFBitmap_Destroy(bitmap);
    }
  }

  save(): Uint8Array<ArrayBuffer> {
    const api = this.api;
    const writer = api.PDFiumExt_OpenFileWriter();
    if (!writer) throw new Error("PDFium could not allocate a PDF writer.");
    try {
      api.PDFiumExt_SaveAsCopy(this.handle, writer);
      const length = api.PDFiumExt_GetFileWriterSize(writer);
      if (!length) throw new Error("PDFium did not produce an output file.");
      return this.memory(length, (ptr) => {
        api.PDFiumExt_GetFileWriterData(writer, ptr, length);
        return Uint8Array.from(api.pdfium.HEAPU8.subarray(ptr, ptr + length));
      });
    } finally {
      api.PDFiumExt_CloseFileWriter(writer);
    }
  }
}
