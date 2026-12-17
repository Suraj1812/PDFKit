import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFObjectParser,
  PDFRawStream,
  PDFRef,
  PDFString,
  decodePDFRawStream,
  type PDFContext,
  type PDFDocument,
  type PDFObject,
  type PDFPage,
} from "pdf-lib";
import { loadDocument } from "./document";
import type { Command, NativeChange } from "./model";
import {
  comparableText,
  NativeDocument,
  textTargetMark,
  type createNativeEngine,
} from "./native";

type Token = { start: number; end: number; value: PDFObject };
type Font = { name: PDFName; dict: PDFDict };
type FontUse = Font & { size: PDFNumber };
type InlinePosition = { start: number; end: number; x: number };
type TextLine = { positions: InlinePosition[]; resets: boolean };
type TextOperator = {
  start: number;
  end: number;
  operand: Token;
  font: FontUse;
  line: TextLine;
  string: PDFString | PDFHexString;
};
type Change = { start: number; end: number; bytes: Uint8Array };
type ContentStream = {
  ref: PDFRef;
  start: number;
  end: number;
  bytes: Uint8Array;
};
type EditablePage = {
  page: PDFPage;
  contents: Uint8Array;
  streams: ContentStream[];
  operators: TextOperator[];
  fonts: Font[];
};
const asName = PDFName.of;
const ascii = new TextEncoder();
const hex = (value: number) => value.toString(16).padStart(2, "0");

function editBytes(bytes: Uint8Array, changes: Change[]) {
  const sorted = changes.sort((a, b) => a.start - b.start || a.end - b.end);
  const output = new Uint8Array(
    bytes.length +
      sorted.reduce(
        (size, edit) => size + edit.bytes.length - edit.end + edit.start,
        0,
      ),
  );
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
    const stack: (FontUse | undefined)[] = [];
    let operands: Token[] = [];
    let font: FontUse | undefined;
    let line: TextLine = { positions: [], resets: false };
    while (true) {
      this.skipWhitespaceAndComments();
      if (this.bytes.done()) return result;
      const start = this.bytes.offset();
      if (
        "/[(<+-.0123456789".includes(String.fromCharCode(this.bytes.peek()))
      ) {
        const value = this.parseObject();
        operands.push({ start, end: this.bytes.offset(), value });
        continue;
      }
      let operator = "";
      while (
        !this.bytes.done() &&
        !"\0\t\n\f\r ()<>[]{}/%".includes(
          String.fromCharCode(this.bytes.peek()),
        )
      ) {
        operator += String.fromCharCode(this.bytes.next());
      }
      if (!operator || operator === "BI") return;
      if (operator === "q") stack.push(font);
      if (operator === "Q") font = stack.pop();
      if (["BT", "ET", "Tm"].includes(operator)) {
        line.resets = true;
        line = { positions: [], resets: false };
      }
      if (operator === "Td" || operator === "TD") {
        const [x, y] = operands;
        if (
          x?.value instanceof PDFNumber &&
          y?.value instanceof PDFNumber &&
          y.value.asNumber() === 0
        ) {
          line.positions.push({
            start: x.start,
            end: x.end,
            x: x.value.asNumber(),
          });
        } else {
          line = { positions: [], resets: false };
        }
      }
      if (["T*", "'", '"'].includes(operator))
        line = { positions: [], resets: false };
      if (operator === "Tf") {
        const name = operands[0]?.value;
        const size = operands[1]?.value;
        const dict =
          name instanceof PDFName
            ? fonts.lookupMaybe(name, PDFDict)
            : undefined;
        font =
          name instanceof PDFName && size instanceof PDFNumber && dict
            ? { name, size, dict }
            : undefined;
      }
      if (
        font?.dict.get(asName("Subtype")) === asName("Type3") &&
        ["Tj", "TJ", "'", '"'].includes(operator)
      ) {
        const operand = operands.at(-1);
        const value = operand?.value;
        const strings =
          value instanceof PDFArray
            ? value
                .asArray()
                .filter(
                  (part) =>
                    part instanceof PDFString || part instanceof PDFHexString,
                )
            : [value];
        const string = strings[0];
        if (
          operand &&
          strings.length === 1 &&
          (string instanceof PDFString || string instanceof PDFHexString)
        ) {
          result.push({
            start: operands[0].start,
            end: this.bytes.offset(),
            operand,
            font,
            line,
            string,
          });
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
  if (!fonts) return;
  const type3 = fonts.keys().flatMap((name) => {
    const dict = fonts.lookupMaybe(name, PDFDict);
    return dict?.get(asName("Subtype")) === asName("Type3")
      ? [{ name, dict }]
      : [];
  });
  if (!type3.length) return;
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
  const operators = new ContentParser(contents, page.doc.context).textOperators(
    fonts,
  );
  if (operators?.length)
    return { page, contents, streams, operators, fonts: type3 };
}

function writePage(page: PDFPage, bytes: Uint8Array) {
  const { context } = page.doc;
  page.node.set(
    asName("Contents"),
    context.register(context.flateStream(bytes)),
  );
}

function glyphPrograms(font: PDFDict) {
  const encoding = font.lookup(asName("Encoding"));
  const differences =
    encoding instanceof PDFDict
      ? encoding.lookupMaybe(asName("Differences"), PDFArray)
      : undefined;
  const programs = font.lookupMaybe(asName("CharProcs"), PDFDict);
  const glyphs = new Map<number, { name: PDFName; program: PDFRawStream }>();
  let code = 0;
  for (const entry of differences?.asArray() ?? []) {
    if (entry instanceof PDFNumber) {
      code = entry.asNumber();
    } else if (entry instanceof PDFName) {
      const program = programs?.lookup(entry);
      if (
        program instanceof PDFRawStream &&
        code >= 0 &&
        code <= 255 &&
        entry !== asName(".notdef") &&
        entry !== asName("g0")
      ) {
        glyphs.set(code, { name: entry, program });
      }
      code++;
    }
  }
  return glyphs;
}

function matchingSubsets(original: PDFDict, candidate: PDFDict) {
  if (original === candidate) return true;
  if (
    String(original.get(asName("FontMatrix"))) !==
      String(candidate.get(asName("FontMatrix"))) ||
    String(original.get(asName("Resources"))) !==
      String(candidate.get(asName("Resources")))
  )
    return false;
  const descriptor = original.get(asName("FontDescriptor"));
  if (
    descriptor instanceof PDFRef &&
    descriptor === candidate.get(asName("FontDescriptor"))
  )
    return true;
  const source = new Map(
    Array.from(glyphPrograms(original).values(), ({ name, program }) => [
      name,
      program,
    ]),
  );
  let common = 0;
  for (const { name, program } of glyphPrograms(candidate).values()) {
    const previous = source.get(name);
    if (!previous) continue;
    const a = decodePDFRawStream(previous).decode();
    const b = decodePDFRawStream(program).decode();
    if (a.length !== b.length || a.some((byte, i) => byte !== b[i]))
      return false;
    if (a.length > 32) common++;
  }
  return common >= 2;
}

function probeFont(page: PDFPage, font: PDFDict, codes: number[]) {
  page.node.set(
    asName("Resources"),
    page.doc.context.obj({ Font: { Probe: font } }),
  );
  const samples = codes.map(
    (i) =>
      `BT /Probe 12 Tf 1 0 0 1 ${40 + 80 * (i % 16)} ${40 + 80 * Math.floor(i / 16)} Tm <${hex(i)}> Tj ET`,
  );
  writePage(page, ascii.encode(samples.join("\n")));
}

function glyphAdvance(font: PDFDict, codes: Iterable<number>) {
  const widths = font.lookupMaybe(asName("Widths"), PDFArray);
  const first = font.lookupMaybe(asName("FirstChar"), PDFNumber)?.asNumber();
  const matrix = font.lookupMaybe(asName("FontMatrix"), PDFArray);
  if (!widths || first === undefined || !matrix) return;
  let units = 0;
  for (const code of codes) {
    const slot = code - first;
    if (slot < 0 || slot >= widths.size()) return;
    const width = widths.get(slot);
    if (!(width instanceof PDFNumber)) return;
    units += width.asNumber();
  }
  return units * matrix.lookup(0, PDFNumber).asNumber();
}

function rewriteStreams(
  doc: PDFDocument,
  page: PDFPage,
  streams: ContentStream[],
  changes: Change[],
) {
  const uses = doc.getPages().flatMap(contentReferences);
  const refs = streams.map(({ ref, start, end, bytes }) => {
    const edits = changes
      .filter((edit) => edit.start >= start && edit.end <= end)
      .map((edit) => ({
        ...edit,
        start: edit.start - start,
        end: edit.end - start,
      }));
    if (!edits.length) return ref;
    const stream = doc.context.flateStream(editBytes(bytes, edits));
    if (uses.indexOf(ref) !== uses.lastIndexOf(ref))
      return doc.context.register(stream);
    doc.context.assign(ref, stream);
    return ref;
  });
  page.node.set(
    asName("Contents"),
    refs.length === 1 ? refs[0] : doc.context.obj(refs),
  );
}

type NativeCommand = Extract<Command, { type: "native" }>;

export async function replaceType3Text(
  api: Awaited<ReturnType<typeof createNativeEngine>>,
  bytes: Uint8Array,
  command: NativeCommand,
) {
  if (
    command.pages.some(({ changes }) =>
      changes.some(
        (change) =>
          change.kind !== "remove" &&
          (change.kind !== "replaceText" || change.font || change.fontData),
      ),
    )
  )
    return;
  const doc = await loadDocument(bytes);
  const pages = command.pages.map(({ page }) => readPage(doc.getPage(page)));
  if (!pages.every((page) => page !== undefined)) return;
  const probes = new Map<PDFDict, { page: number; codes: Set<number> }>();
  for (const { page, contents, operators, fonts } of pages) {
    for (const { dict } of fonts) {
      if (probes.has(dict)) continue;
      const codes = new Set(glyphPrograms(dict).keys());
      if (!codes.size) continue;
      probes.set(dict, { page: doc.getPageCount(), codes });
      probeFont(doc.addPage([1320, 1320]), dict, [...codes]);
    }
    const markers = operators.flatMap(({ start, end }, id) => [
      {
        start,
        end: start,
        bytes: ascii.encode(` /PDFKit << /${textTargetMark} ${id} >> BDC `),
      },
      { start: end, end, bytes: ascii.encode(" EMC ") },
    ]);
    writePage(page, editBytes(contents, markers));
  }
  const tagged = NativeDocument.open(
    api,
    await doc.save({ updateFieldAppearances: false }),
  );
  const editsByPage = new Map<number, Change[]>();
  const offsetsByPage = new Map<number, Map<number, number>>();
  const original = NativeDocument.open(api, bytes);
  const objectsByPage = new Map<
    number,
    ReturnType<NativeDocument["objects"]>
  >();
  try {
    const maps = new Map<PDFDict, Map<string, number>>();
    for (const [font, probe] of probes) {
      const glyphs = new Map<string, number>();
      for (const { matrix, text } of tagged.objects(probe.page, true)) {
        const col = (matrix[4] - 40) / 80;
        const row = (matrix[5] - 40) / 80;
        const code = row * 16 + col;
        if (text && probe.codes.has(code))
          glyphs.set(comparableText(text) || text[0], code);
      }
      maps.set(font, glyphs);
    }
    for (const [i, { page, changes }] of command.pages.entries()) {
      const source = pages[i];
      const targets = tagged.textTargets(
        page,
        changes.map(({ index }) => index),
      );
      const edits: Change[] = [];
      const shifts = new Map<InlinePosition, number>();
      for (const [j, change] of changes.entries()) {
        const target = targets[j];
        const found =
          target === undefined ? undefined : source.operators[target];
        if (
          !found ||
          (change.kind !== "replaceText" && change.kind !== "remove")
        )
          return;
        const text = change.kind === "remove" ? "" : change.text;
        const candidates = [
          found.font,
          ...source.fonts.filter(({ dict }) => dict !== found.font.dict),
        ];
        const replacementFont = candidates.find(({ dict }) => {
          const mapping = maps.get(dict);
          return (
            [...text].every((char) => mapping?.has(char)) &&
            matchingSubsets(found.font.dict, dict)
          );
        });
        if (!replacementFont) return;
        const mapping = maps.get(replacementFont.dict)!;
        const mapped = [...text].map((char) => mapping.get(char)!);
        const { start, end, value } = found.operand;
        if (
          !source.streams.some(
            (stream) => start >= stream.start && end <= stream.end,
          )
        )
          return;
        const replacement = PDFHexString.of(mapped.map(hex).join(""));
        let operand: PDFObject = replacement;
        if (value instanceof PDFArray) {
          const array = value.clone();
          const position = array
            .asArray()
            .findIndex(
              (part) =>
                part instanceof PDFString || part instanceof PDFHexString,
            );
          array.set(position, replacement);
          operand = array;
        }
        edits.push({ start, end, bytes: ascii.encode(operand.toString()) });
        if (replacementFont.dict !== found.font.dict) {
          if (
            !source.streams.some(
              (stream) =>
                found.start >= stream.start && found.end <= stream.end,
            )
          )
            return;
          const { start, end, font } = found;
          edits.push(
            {
              start,
              end: start,
              bytes: ascii.encode(` ${replacementFont.name} ${font.size} Tf `),
            },
            {
              start: end,
              end,
              bytes: ascii.encode(` ${font.name} ${font.size} Tf `),
            },
          );
        }
        const following =
          found.line.resets &&
          found.line.positions.find((position) => position.start >= found.end);
        if (following) {
          const oldAdvance = glyphAdvance(
            found.font.dict,
            found.string.asBytes(),
          );
          const newAdvance = glyphAdvance(replacementFont.dict, mapped);
          if (oldAdvance !== undefined && newAdvance !== undefined) {
            const dx = (newAdvance - oldAdvance) * found.font.size.asNumber();
            if (
              Math.abs(dx) > 0.0001 &&
              source.streams.some(
                (stream) =>
                  following.start >= stream.start &&
                  following.end <= stream.end,
              )
            ) {
              shifts.set(following, (shifts.get(following) ?? 0) + dx);
            }
          }
        }
      }
      for (const [{ start, end, x }, offset] of shifts) {
        edits.push({
          start,
          end,
          bytes: ascii.encode(`${PDFNumber.of(x + offset)} `),
        });
      }
      const objects = original.objects(page);
      objectsByPage.set(page, objects);
      if (shifts.size) {
        const indexes = objects
          .filter((object) => object.kind === "text")
          .map((object) => object.index);
        const offsets = new Map<number, number>();
        tagged.textTargets(page, indexes).forEach((target, j) => {
          if (target === undefined) return;
          const operator = source.operators[target];
          if (!operator) return;
          const offset = operator.line.positions.reduce(
            (dx, position) =>
              position.start < operator.start
                ? dx + (shifts.get(position) ?? 0)
                : dx,
            0,
          );
          if (offset) offsets.set(indexes[j], offset);
        });
        offsetsByPage.set(page, offsets);
      }
      editsByPage.set(page, edits);
    }
  } finally {
    tagged.close();
    original.close();
  }
  const output = await loadDocument(bytes);
  for (const [i, { page }] of command.pages.entries()) {
    const edits = editsByPage.get(page);
    if (edits)
      rewriteStreams(output, output.getPage(page), pages[i].streams, edits);
  }
  const result = Uint8Array.from(
    await output.save({ updateFieldAppearances: false }),
  );
  const verified = NativeDocument.open(api, result);
  try {
    for (const { page, changes } of command.pages) {
      const before = objectsByPage.get(page)!;
      const after = verified.objects(page);
      const removed = (change: NativeChange) =>
        change.kind === "remove" ||
        (change.kind === "replaceText" && !change.text.trim());
      const replacements = new Map(
        changes.map((change) => [change.index, change]),
      );
      if (before.length - changes.filter(removed).length !== after.length)
        return;
      let position = 0;
      for (const object of before) {
        const change = replacements.get(object.index);
        if (change && removed(change)) continue;
        const next = after[position++];
        if (!next) return;
        const offset = offsetsByPage.get(page)?.get(object.index) ?? 0;
        const [a, b, , , x, y] = object.matrix;
        if (
          object.matrix
            .slice(0, 4)
            .some((value, i) => value !== next.matrix[i]) ||
          Math.abs(x + a * offset - next.matrix[4]) > 0.002 ||
          Math.abs(y + b * offset - next.matrix[5]) > 0.002
        )
          return;
        if (change?.kind === "replaceText") {
          if (comparableText(next.text ?? "") !== comparableText(change.text))
            return;
        } else {
          const { box } = object;
          const comparable = (item: typeof object) =>
            JSON.stringify({
              ...item,
              box: undefined,
              matrix: undefined,
              index: undefined,
            });
          if (
            Math.abs(next.box.x - box.x - a * offset) > 0.002 ||
            Math.abs(next.box.y - box.y - b * offset) > 0.002 ||
            Math.abs(next.box.width - box.width) > 0.002 ||
            Math.abs(next.box.height - box.height) > 0.002 ||
            comparable(next) !== comparable(object)
          )
            return;
        }
      }
    }
    return result;
  } finally {
    verified.close();
  }
}
