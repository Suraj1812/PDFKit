import {
  PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFObjectParser, PDFRawStream, PDFRef, PDFString,
  decodePDFRawStream, type PDFContext, type PDFDocument, type PDFObject, type PDFPage,
} from "pdf-lib";
import { loadDocument } from "./document";
import type { Command } from "./model";
import { comparableText, NativeDocument, textTargetMark, type createNativeEngine } from "./native";

type Token = { start: number; end: number; value: PDFObject };
type TextOperator = { start: number; end: number; operand: Token; font: PDFDict };
type Change = { start: number; end: number; bytes: Uint8Array };
type ContentStream = { ref: PDFRef; start: number; end: number; bytes: Uint8Array };
type EditablePage = { page: PDFPage; contents: Uint8Array; streams: ContentStream[]; operators: TextOperator[] };
const asName = PDFName.of;
const ascii = new TextEncoder();
const hex = (value: number) => value.toString(16).padStart(2, "0");

function editBytes(bytes: Uint8Array, changes: Change[]) {
  const sorted = changes.sort((a, b) => a.start - b.start);
  const output = new Uint8Array(bytes.length + sorted.reduce((size, edit) => size + edit.bytes.length - edit.end + edit.start, 0));
  let source = 0;
  let dest = 0;
  for (const edit of sorted) {
    output.set(bytes.subarray(source, edit.start), dest);
    dest += edit.start - source;
    output.set(edit.bytes, dest);
    dest += edit.bytes.length;
    source = edit.end;
  }
  output.set(bytes.subarray(source), dest);
  return output;
}

class ContentParser extends PDFObjectParser {
  constructor(bytes: Uint8Array, context: PDFContext) {
    const parser = PDFObjectParser.forBytes(bytes, context) as ContentParser;
    super(parser.bytes, context);
  }

  textOperators(fonts: PDFDict) {
    const result: TextOperator[] = [];
    const stack: (PDFDict | undefined)[] = [];
    let operands: Token[] = [];
    let font: PDFDict | undefined;
    while (true) {
      this.skipWhitespaceAndComments();
      if (this.bytes.done()) return result;
      const start = this.bytes.offset();
      if ("/[(<+-.0123456789".includes(String.fromCharCode(this.bytes.peek()))) {
        const value = this.parseObject();
        operands.push({ start, end: this.bytes.offset(), value });
        continue;
      }
      let operator = "";
      while (!this.bytes.done() && !"\0\t\n\f\r ()<>[]{}/%".includes(String.fromCharCode(this.bytes.peek()))) {
        operator += String.fromCharCode(this.bytes.next());
      }
      // Inline images contain arbitrary bytes. Leave those streams to PDFium.
      if (!operator || operator === "BI") return;
      if (operator === "q") stack.push(font);
      if (operator === "Q") font = stack.pop();
      if (operator === "Tf") {
        const name = operands[0]?.value;
        font = name instanceof PDFName ? fonts.lookupMaybe(name, PDFDict) : undefined;
      }
      if (font?.get(asName("Subtype")) === asName("Type3") && ["Tj", "TJ", "'", '"'].includes(operator)) {
        const operand = operands.at(-1);
        const value = operand?.value;
        const strings = value instanceof PDFArray ? value.asArray().filter((part) => part instanceof PDFString || part instanceof PDFHexString) : [value];
        const string = strings[0];
        if (operand && strings.length === 1 && (string instanceof PDFString || string instanceof PDFHexString)) {
          result.push({ start: operands[0].start, end: this.bytes.offset(), operand, font });
        }
      }
      operands = [];
    }
  }
}

function contentReferences(page: PDFPage) {
  const raw = page.node.get(asName("Contents"));
  const resolved = page.node.Contents();
  return resolved instanceof PDFArray ? resolved.asArray() : raw ? [raw] : [];
}

function readPage(page: PDFPage): EditablePage | undefined {
  const fonts = page.node.Resources()?.lookupMaybe(asName("Font"), PDFDict);
  if (!fonts?.entries().some(([key]) => fonts.lookupMaybe(key, PDFDict)?.get(asName("Subtype")) === asName("Type3"))) return;
  const refs = contentReferences(page);
  if (!refs.every((ref) => ref instanceof PDFRef)) return;
  let offset = 0;
  const streams: ContentStream[] = [];
  for (const ref of refs) {
    const stream = page.doc.context.lookup(ref);
    if (!(stream instanceof PDFRawStream)) return;
    const bytes = decodePDFRawStream(stream).decode();
    streams.push({ ref, start: offset, end: offset + bytes.length, bytes });
    offset += bytes.length + 1;
  }
  const contents = new Uint8Array(offset);
  for (const stream of streams) {
    contents.set(stream.bytes, stream.start);
    contents[stream.end] = 10;
  }
  const operators = new ContentParser(contents, page.doc.context).textOperators(fonts);
  if (operators?.length) return { page, contents, streams, operators };
}

function writePage(page: PDFPage, bytes: Uint8Array) {
  const { context } = page.doc;
  page.node.set(asName("Contents"), context.register(context.flateStream(bytes)));
}

function probeFont(page: PDFPage, font: PDFDict) {
  page.node.set(asName("Resources"), page.doc.context.obj({ Font: { Probe: font } }));
  // Place the glyphs far enough apart to read their mappings independently.
  const samples = Array.from({ length: 256 }, (_, i) =>
    `BT /Probe 12 Tf 1 0 0 1 ${40 + 80 * (i % 16)} ${40 + 80 * Math.floor(i / 16)} Tm <${hex(i)}> Tj ET`);
  writePage(page, ascii.encode(samples.join("\n")));
}

function rewriteStreams(doc: PDFDocument, page: PDFPage, streams: ContentStream[], changes: Change[]) {
  const uses = doc.getPages().flatMap(contentReferences);
  const refs = streams.map(({ ref, start, end, bytes }) => {
    const edits = changes.filter((edit) => edit.start >= start && edit.end <= end)
      .map((edit) => ({ ...edit, start: edit.start - start, end: edit.end - start }));
    if (!edits.length) return ref;
    const stream = doc.context.flateStream(editBytes(bytes, edits));
    if (uses.indexOf(ref) !== uses.lastIndexOf(ref)) return doc.context.register(stream);
    doc.context.assign(ref, stream);
    return ref;
  });
  page.node.set(asName("Contents"), refs.length === 1 ? refs[0] : doc.context.obj(refs));
}

type NativeCommand = Extract<Command, { type: "native" }>;

// PDFium can read Type 3 text, but its page writer skips Type 3 font objects.
// Locate the original operand on a temporary copy and keep the real page's text and graphics state.
export async function replaceType3Text(api: Awaited<ReturnType<typeof createNativeEngine>>, bytes: Uint8Array, command: NativeCommand) {
  if (command.pages.some(({ changes }) => changes.some((change) =>
    change.kind !== "replaceText" || change.font || change.fontData))) return;
  const doc = await loadDocument(bytes);
  const pages = command.pages.map(({ page }) => readPage(doc.getPage(page)));
  if (!pages.every((page) => page !== undefined)) return;
  const probes = new Map<PDFDict, number>();
  for (const { page, contents, operators } of pages) {
    const markers = operators.flatMap(({ start, end, font }, id) => {
      if (!probes.has(font)) {
        probes.set(font, doc.getPageCount());
        probeFont(doc.addPage([1320, 1320]), font);
      }
      return [
        { start, end: start, bytes: ascii.encode(` /PDFKit << /${textTargetMark} ${id} >> BDC `) },
        { start: end, end, bytes: ascii.encode(" EMC ") },
      ];
    });
    writePage(page, editBytes(contents, markers));
  }
  const tagged = NativeDocument.open(api, await doc.save({ updateFieldAppearances: false }));
  const editsByPage = new Map<number, Change[]>();
  try {
    const maps = new Map<PDFDict, Map<string, number>>();
    for (const [font, probe] of probes) {
      const glyphs = new Map<string, number>();
      const first = font.lookupMaybe(asName("FirstChar"), PDFNumber)?.asNumber() ?? 0;
      const last = font.lookupMaybe(asName("LastChar"), PDFNumber)?.asNumber() ?? 255;
      for (const { matrix, text } of tagged.objects(probe)) {
        const col = (matrix[4] - 40) / 80;
        const row = (matrix[5] - 40) / 80;
        const code = row * 16 + col;
        if (text && code >= first && code <= last) glyphs.set(comparableText(text), code);
      }
      maps.set(font, glyphs);
    }
    for (const [i, { page, changes }] of command.pages.entries()) {
      const source = pages[i];
      const targets = tagged.textTargets(page, changes.map(({ index }) => index));
      const edits: Change[] = [];
      for (const [j, change] of changes.entries()) {
        const target = targets[j];
        const found = target === undefined ? undefined : source.operators[target];
        if (change.kind !== "replaceText" || !found) return;
        const mapping = maps.get(found.font);
        const mapped = [...change.text].map((char) => mapping?.get(char));
        if (!mapped.every((code) => code !== undefined)) return;
        const { start, end, value } = found.operand;
        if (!source.streams.some((stream) => start >= stream.start && end <= stream.end)) return;
        const replacement = PDFHexString.of(mapped.map(hex).join(""));
        let operand: PDFObject = replacement;
        if (value instanceof PDFArray) {
          const array = value.clone();
          const position = array.asArray().findIndex((part) => part instanceof PDFString || part instanceof PDFHexString);
          array.set(position, replacement);
          operand = array;
        }
        edits.push({ start, end, bytes: ascii.encode(operand.toString()) });
      }
      editsByPage.set(page, edits);
    }
  } finally { tagged.close(); }
  const output = await loadDocument(bytes);
  for (const [i, { page }] of command.pages.entries()) {
    const edits = editsByPage.get(page);
    if (edits) rewriteStreams(output, output.getPage(page), pages[i].streams, edits);
  }
  const result = Uint8Array.from(await output.save({ updateFieldAppearances: false }));
  const original = NativeDocument.open(api, bytes);
  const verified = NativeDocument.open(api, result);
  try {
    for (const { page, changes } of command.pages) {
      const before = original.objects(page);
      const after = new Map(verified.objects(page).map((object) => [object.index, object]));
      const replacements = new Map(changes.map((change) => [change.index, change]));
      if (before.length !== after.size) return;
      for (const object of before) {
        const next = after.get(object.index);
        const change = replacements.get(object.index);
        if (change?.kind === "replaceText") {
          if (!next || comparableText(next.text ?? "") !== comparableText(change.text)
            || object.matrix.some((value, i) => value !== next.matrix[i])) return;
        } else if (JSON.stringify(next) !== JSON.stringify(object)) return;
      }
    }
    return result;
  } finally {
    verified.close();
    original.close();
  }
}
