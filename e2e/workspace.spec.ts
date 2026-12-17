import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import fontkit from "@pdf-lib/fontkit";
import {
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  StandardFonts,
  decodePDFRawStream,
  degrees,
  rgb,
} from "pdf-lib";

async function sample(page: Page) {
  await page.goto("/?sample=1");
  await expect(
    page.getByRole("button", { name: "The Atrium Project.pdf", exact: true }),
  ).toBeVisible();
  await expect(page.locator('[data-page="1"] .textLayer')).toContainText(
    "The Atrium",
  );
}

async function upload(page: Page, bytes: Uint8Array, name = "Fixture.pdf") {
  await page.locator('input[aria-label="Open local files"]').setInputFiles({
    name,
    mimeType: "application/pdf",
    buffer: Buffer.from(bytes),
  });
}

async function selectRun(page: Page, value: string) {
  await page.getByRole("button", { name: "Edit text", exact: true }).click();
  const target = page
    .locator('[data-page="1"] .textLayer [data-studio-text]')
    .filter({ hasText: value })
    .first();
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) throw new Error("The text run is unrendered.");
  for (let attempt = 0; attempt < 8; attempt++) {
    await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.55);
    if (
      await page.getByRole("textbox", { name: "Replacement text" }).isVisible()
    )
      break;
    await page.waitForTimeout(135);
  }
  await expect(
    page.getByRole("textbox", { name: "Replacement text" }),
  ).toHaveValue(value);
}

async function pagePatch(page: Page) {
  return page
    .locator('[data-page="1"] canvas')
    .evaluate((canvas: HTMLCanvasElement) => {
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Missing canvas context");
      return Array.from(
        ctx.getImageData(
          Math.floor(canvas.width * 0.32),
          Math.floor(canvas.height * 0.48),
          30,
          30,
        ).data,
      );
    });
}

async function save(page: Page, filename: string) {
  await page.getByRole("button", { name: "Export PDF", exact: true }).click();
  await page.getByLabel("File name").fill(filename);
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download", exact: true }).click(),
  ]);
  expect(file.suggestedFilename()).toBe(filename + ".pdf");
  return readFile((await file.path())!);
}

test("renders, searches, and uses bookmarks on the built site", async ({
  page,
}) => {
  await sample(page);
  await page.getByRole("button", { name: "Search panel" }).click();
  await page.getByRole("textbox", { name: "Find in document" }).fill("olive");
  await expect(page.getByText(/\d+ matches/)).toBeVisible();
  await expect(page.locator(".textLayer mark").first()).toHaveText(/olive/i);
  await page.getByRole("button", { name: "Bookmarks panel" }).click();
  await page
    .getByRole("button", { name: "Material palette", exact: true })
    .click();
  await expect(page.locator(".status-pagination")).toHaveText("Page 2 of 3");
});

test("writes native text, preserves original bytes, and exports a reopenable revision", async ({
  page,
}) => {
  await sample(page);
  const untouched = await pagePatch(page);
  await selectRun(page, "The Atrium");
  await page
    .getByRole("textbox", { name: "Replacement text" })
    .fill("The Courtyard");
  await page.getByRole("button", { name: "Apply replacement" }).click();
  await expect(page.locator('[data-page="1"] .textLayer')).toContainText(
    "The Courtyard",
    { timeout: 14000 },
  );
  await expect(page.locator('[data-page="1"] .textLayer')).not.toContainText(
    "The Atrium",
  );
  expect(await pagePatch(page)).toEqual(untouched);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator('[data-page="1"] .textLayer')).toContainText(
    "The Atrium",
  );
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(page.locator('[data-page="1"] .textLayer')).toContainText(
    "The Courtyard",
  );
  const modified = await save(page, "Revised");
  expect((await PDFDocument.load(modified)).getPageCount()).toBe(3);
  await upload(page, modified, "Revised.pdf");
  await expect(
    page.getByRole("button", { name: "Revised.pdf", exact: true }),
  ).toBeVisible();
  await expect(page.locator('[data-page="1"] .textLayer')).toContainText(
    "The Courtyard",
  );
  await expect(page.locator('[data-page="1"] .textLayer')).not.toContainText(
    "The Atrium",
  );
  await page.getByRole("button", { name: "File", exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("menuitem", { name: "Download original" }).click(),
  ]);
  expect(await readFile((await download.path())!)).toEqual(modified);
});

test("uses an embedded glyph from another run and preserves the selected run's appearance", async ({
  page,
}) => {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(
    await readFile("public/fonts/NotoSansDevanagari-Regular.ttf"),
    { subset: true },
  );
  const sheet = doc.addPage([300, 360]);
  sheet.drawText("3", {
    x: 50,
    y: 270,
    font,
    size: 26,
    color: rgb(0.29, 0.29, 0.29),
    opacity: 0.6,
  });
  sheet.drawText("4", {
    x: 50,
    y: 170,
    font,
    size: 13,
    color: rgb(0.1, 0.2, 0.7),
  });
  await page.goto("/?open=1");
  await upload(page, await doc.save());
  await expect(page.locator('[data-page="1"] .textLayer')).toContainText("3");
  await selectRun(page, "3");
  await expect(page.getByText("26.0 pt")).toBeVisible();
  await expect(page.getByText("#4a4a4a")).toBeVisible();
  await page.getByRole("textbox", { name: "Replacement text" }).fill("4");
  await page.getByRole("button", { name: "Apply replacement" }).click();
  await expect(
    page.locator('[data-page="1"] .textLayer [data-studio-text="4"]'),
  ).toHaveCount(2);
  const edited = await save(page, "Embedded glyph");
  await upload(page, edited, "Embedded glyph.pdf");
  await expect(
    page.locator('[data-page="1"] .textLayer [data-studio-text="4"]'),
  ).toHaveCount(2);
  await selectRun(page, "4");
  await expect(page.getByText("26.0 pt")).toBeVisible();
  await expect(page.getByText("#4a4a4a")).toBeVisible();
  await page.getByRole("textbox", { name: "Replacement text" }).fill("8");
  await page.getByRole("button", { name: "Apply replacement" }).click();
  await expect(
    page.getByRole("alert").filter({
      hasText: "The original font could not render this replacement",
    }),
  ).toBeVisible();
  await expect(
    page.locator('[data-page="1"] .textLayer [data-studio-text="4"]'),
  ).toHaveCount(2);
});

test("edits text drawn by an unnamed Type 3 font in its original page stream", async ({
  page,
}) => {
  const doc = await PDFDocument.create();
  const sheet = doc.addPage([300, 360]);
  const { context } = doc;
  const glyph = (path: string) =>
    context.register(context.flateStream(`600 0 0 0 600 700 d1 ${path}`));
  const three = glyph("100 0 420 700 re f");
  const four = glyph("200 0 280 700 re f");
  const common = {
    Type: "Font",
    Subtype: "Type3",
    FontBBox: [0, 0, 600, 700],
    FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
    FirstChar: 50,
    LastChar: 52,
    Widths: [600, 600, 600],
  };
  const font = context.obj({
    ...common,
    Encoding: { Type: "Encoding", Differences: [50, "g0", "three", "four"] },
    CharProcs: { g0: glyph("0 0 600 700 re S"), three, four },
  });
  const sibling = context.obj({
    ...common,
    Encoding: { Type: "Encoding", Differences: [50, "two", "three", "four"] },
    CharProcs: { two: glyph("120 100 400 360 re f"), three, four },
  });
  sheet.node.setFontDictionary(PDFName.of("Custom"), context.register(font));
  sheet.node.setFontDictionary(
    PDFName.of("Sibling"),
    context.register(sibling),
  );
  sheet.node.addContentStream(
    context.register(
      context.flateStream(
        "0.29 0.29 0.29 rg BT /Custom 26 Tf 1 0 0 1 50 270 Tm <33> Tj ET BT /Custom 13 Tf 1 0 0 1 50 170 Tm [<34>] TJ ET",
      ),
    ),
  );
  await page.goto("/?open=1");
  await upload(page, await doc.save());
  await expect(page.locator('[data-page="1"] .textLayer')).toContainText("3");
  await selectRun(page, "3");
  await page.getByRole("textbox", { name: "Replacement text" }).fill("4");
  await page.getByRole("button", { name: "Apply replacement" }).click();
  await expect(
    page.locator('[data-page="1"] .textLayer [data-studio-text="4"]'),
  ).toHaveCount(2);
  const edited = await save(page, "Type 3 glyph");
  await upload(page, edited, "Type 3 glyph.pdf");
  await expect(
    page.locator('[data-page="1"] .textLayer [data-studio-text="4"]'),
  ).toHaveCount(2);
  await selectRun(page, "4");
  await expect(page.getByText("26.0 pt")).toBeVisible();
  await expect(page.getByText("#4a4a4a")).toBeVisible();
  await page.getByRole("textbox", { name: "Replacement text" }).fill("2");
  await page.getByRole("button", { name: "Apply replacement" }).click();
  await expect(
    page.locator('[data-page="1"] .textLayer [data-studio-text="2"]'),
  ).toHaveCount(1);
  const withSibling = await save(page, "Sibling glyph");
  const reopened = await PDFDocument.load(withSibling);
  const contents = reopened.getPage(0).node.Contents();
  expect(contents).toBeInstanceOf(PDFRawStream);
  expect(
    new TextDecoder().decode(
      decodePDFRawStream(contents as PDFRawStream).decode(),
    ),
  ).toMatch(/\/Sibling 26 Tf\s+<32> Tj\s+\/Custom 26 Tf/);
});

test("edits a whole row and a two-row selection without crowding proportional Type 3 digits", async ({
  page,
}) => {
  const doc = await PDFDocument.create();
  const sheet = doc.addPage([300, 360]);
  const { context } = doc;
  const glyph = (advance: number, left: number, width: number) =>
    context.register(
      context.flateStream(
        `${advance} 0 ${left} 0 ${left + width} 700 d1 ${left} 0 ${width} 700 re f`,
      ),
    );
  const font = context.obj({
    Type: "Font",
    Subtype: "Type3",
    FontBBox: [0, 0, 660, 700],
    FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
    FirstChar: 43,
    LastChar: 53,
    Widths: [530, 0, 0, 0, 0, 630, 430, 660, 0, 0, 650],
    Encoding: {
      Type: "Encoding",
      Differences: [43, "plus", 48, "zero", "one", "two", 53, "five"],
    },
    CharProcs: {
      plus: glyph(530, 80, 370),
      zero: glyph(630, 60, 510),
      one: glyph(430, 80, 270),
      two: glyph(660, 100, 540),
      five: glyph(650, 80, 470),
    },
  });
  sheet.node.setFontDictionary(PDFName.of("Digits"), context.register(font));
  const row = (y: number) =>
    `BT /Digits 28 Tf 1 0 0 1 50 ${y} Tm <31> Tj 12.04 0 Td <35> Tj 18.2 0 Td <2b> Tj ET`;
  sheet.node.addContentStream(
    context.register(context.flateStream(`${row(280)}\n${row(230)}`)),
  );
  await page.goto("/?open=1");
  await upload(page, await doc.save());
  await expect(page.locator(".textLayer")).toContainText("15+");
  await page.getByRole("button", { name: "Edit text", exact: true }).click();
  const canvas = page.locator('[data-page="1"] canvas');
  const point = async (x: number, y: number) => {
    const box = (await canvas.boundingBox())!;
    return {
      x: box.x + (x / 300) * box.width,
      y: box.y + ((360 - y) / 360) * box.height,
    };
  };
  const first = await point(55, 290);
  await page.mouse.dblclick(first.x, first.y);
  const editor = page.getByRole("textbox", { name: "Replacement text" });
  await expect(editor).toHaveValue("15+");
  await editor.fill("20+");
  await page.getByRole("button", { name: "Apply replacement" }).click();
  await expect(page.locator(".textLayer")).toContainText("20+");
  const ink = await canvas.evaluate((element: HTMLCanvasElement) =>
    [56, 69.2, 75].map(
      (x) =>
        element
          .getContext("2d")!
          .getImageData(
            Math.round((x * element.width) / 300),
            Math.round((70 * element.height) / 360),
            1,
            1,
          ).data[0],
    ),
  );
  expect(ink[0]).toBeLessThan(30);
  expect(ink[1]).toBeGreaterThan(240);
  expect(ink[2]).toBeLessThan(30);

  const top = await point(47, 302);
  const bottom = await point(108, 228);
  await page.mouse.move(top.x, top.y);
  await page.mouse.down();
  await page.mouse.move(bottom.x, bottom.y, { steps: 6 });
  await page.mouse.up();
  await expect(editor).toHaveValue("20+\n15+");
  await editor.fill("20+\n2+");
  await page.getByRole("button", { name: "Apply replacement" }).click();
  await expect(page.locator(".textLayer")).toContainText("2+");
  await upload(page, await save(page, "Spaced rows"), "Spaced rows.pdf");
  await expect(page.locator(".textLayer")).toContainText("20+");
  await expect(page.locator(".textLayer")).toContainText("2+");
  await expect(page.locator(".textLayer")).not.toContainText("15+");
});

test("replaces an end date across disjoint subsets of the same embedded font", async ({
  page,
}) => {
  const doc = await PDFDocument.create();
  const sheet = doc.addPage([420, 360]);
  const { context } = doc;
  const descriptor = context.register(
    context.obj({
      Type: "FontDescriptor",
      FontName: "Date-Regular",
      Flags: 4,
      FontBBox: [0, 0, 600, 700],
      Ascent: 700,
      Descent: -200,
      CapHeight: 700,
      ItalicAngle: 0,
      StemV: 80,
      FontWeight: 400,
    }),
  );
  const createSubset = (glyphs: [number, string][]) => {
    const first = glyphs[0][0];
    const last = glyphs.at(-1)![0];
    return context.register(
      context.obj({
        Type: "Font",
        Subtype: "Type3",
        FontDescriptor: descriptor,
        FontBBox: [0, 0, 600, 700],
        FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
        FirstChar: first,
        LastChar: last,
        Widths: Array.from({ length: last - first + 1 }, (_, i) =>
          i + first === 32 ? 270 : 600,
        ),
        Encoding: {
          Type: "Encoding",
          Differences: glyphs.flatMap(([code, name]) => [code, name]),
        },
        CharProcs: Object.fromEntries(
          glyphs.map(([code, name]) => [
            name,
            context.register(
              context.flateStream(
                code === 32
                  ? "270 0 0 0 0 0 d1"
                  : "600 0 75 0 525 700 d1 75 0 450 700 re f",
              ),
            ),
          ]),
        ),
      }),
    );
  };
  sheet.node.setFontDictionary(
    PDFName.of("Letters"),
    createSubset([..."CDEJNPRSTU"].map((char) => [char.charCodeAt(0), char])),
  );
  sheet.node.setFontDictionary(
    PDFName.of("Numbers"),
    createSubset([
      [32, "space"],
      [45, "hyphen"],
      [48, "zero"],
      [50, "two"],
      [53, "five"],
      [54, "six"],
    ]),
  );
  const original = "DEC 2025 - PRESENT";
  const operations = [...original].map((char, i) => {
    const advance = original[i - 1] === " " ? 5.4 : 12;
    const font = /[A-Z]/.test(char) ? "Letters" : "Numbers";
    return `${i ? `${advance} 0 Td ` : ""}/${font} 20 Tf <${char.charCodeAt(0).toString(16)}> Tj`;
  });
  sheet.node.addContentStream(
    context.register(
      context.flateStream(
        `0.29 0.29 0.29 rg BT 1 0 0 1 50 260 Tm ${operations.join("\n")} ET`,
      ),
    ),
  );
  sheet.drawText("Unrelated text", { x: 50, y: 210, size: 14 });
  await page.goto("/?open=1");
  await upload(page, await doc.save());
  await expect(page.locator(".textLayer")).toContainText(original);
  await page.getByRole("button", { name: "Edit text", exact: true }).click();
  const canvas = (await page.locator('[data-page="1"] canvas').boundingBox())!;
  await page.mouse.dblclick(
    canvas.x + (canvas.width * 55) / 420,
    canvas.y + (canvas.height * 93) / 360,
  );
  const editor = page.getByRole("textbox", { name: "Replacement text" });
  await expect(editor).toHaveValue(original);
  const updated = "DEC 2025 - JUN 2026";
  await editor.fill(updated);
  await page.getByRole("button", { name: "Apply replacement" }).click();
  await expect(page.locator(".textLayer")).toContainText(updated);
  await expect(page.locator(".textLayer")).toContainText("Unrelated text");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator(".textLayer")).toContainText(original);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(page.locator(".textLayer")).toContainText(updated);

  const exported = await save(page, "Updated date");
  await upload(page, exported, "Updated date.pdf");
  await expect(page.locator(".textLayer")).toContainText(updated);
  await expect(page.locator(".textLayer")).not.toContainText("PRESENT");
});

test("adds a link to existing text, opens it, edits its destination, and removes it after export", async ({
  page,
}) => {
  await sample(page);
  await selectRun(page, "The Atrium");
  await page.getByRole("button", { name: "Add link", exact: true }).click();
  const original = "http://127.0.0.1:4173/about/";
  await page.getByLabel("Destination URL").fill(original);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add link", exact: true })
    .click();
  await expect(page.getByText("Link added.")).toBeVisible();
  await page.getByRole("button", { name: "Select", exact: true }).click();
  const link = page
    .locator('[data-page="1"]')
    .getByRole("link", { name: "Open external PDF link" })
    .filter({ visible: true });
  const created = link.and(page.locator(`[href="${original}"]`));
  await expect(created).toHaveCount(1);
  const [popup] = await Promise.all([
    page.waitForEvent("popup"),
    created.click(),
  ]);
  await popup.waitForURL(original);
  await popup.close();

  await page.getByRole("button", { name: "Annotate", exact: true }).click();
  await page.getByRole("button", { name: "Link", exact: true }).click();
  await page
    .getByRole("button", { name: `Edit link to ${original}`, exact: true })
    .click();
  const edit = page.getByRole("dialog", { name: "Edit link", exact: true });
  await expect(edit.getByLabel("Destination URL")).toHaveValue(original);
  await edit.getByLabel("Destination URL").fill("javascript:alert(1)");
  await edit.getByRole("button", { name: "Save link", exact: true }).click();
  await expect(edit).toBeVisible();
  const updated = "mailto:studio@example.com";
  await edit.getByLabel("Destination URL").fill(updated);
  await edit.getByRole("button", { name: "Save link", exact: true }).click();
  await expect(
    page.getByRole("button", { name: `Edit link to ${updated}`, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: `Edit link to ${original}`, exact: true }),
  ).toHaveCount(0);
  await expect(page.locator('[data-page="1"] .textLayer')).toContainText(
    "The Atrium",
  );
  await upload(page, await save(page, "Linked PDF"), "Linked PDF.pdf");
  await expect(
    page.getByRole("button", { name: "Linked PDF.pdf", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Link", exact: true }).click();
  await page
    .getByRole("button", { name: `Edit link to ${updated}`, exact: true })
    .click();
  await edit.getByRole("button", { name: "Remove link", exact: true }).click();
  await expect(
    page.getByRole("button", { name: `Edit link to ${updated}`, exact: true }),
  ).toHaveCount(0);
  await expect(page.locator('[data-page="1"] .textLayer')).toContainText(
    "The Atrium",
  );
});

test("shows imported links and attaches one link to a selected section from the Inspector", async ({
  page,
}) => {
  const doc = await PDFDocument.create();
  const sheet = doc.addPage([350, 420]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const text = [
    "Existing heading",
    "Existing label",
    "Section title",
    "Section label",
  ];
  text.forEach((line, i) =>
    sheet.drawText(line, {
      x: 45,
      y: [350, 319, 250, 221][i],
      size: 18,
      font,
    }),
  );
  const previous = "https://example.com/portfolio";
  const replacement = "https://example.com/updated-portfolio";
  const added = "http://127.0.0.1:4173/about/";
  sheet.node.addAnnot(
    doc.context.register(
      doc.context.obj({
        Type: "Annot",
        Subtype: "Link",
        Rect: [45, 316, 170, 338],
        A: {
          S: "URI",
          URI: PDFHexString.of(Buffer.from(previous).toString("hex")),
        },
      }),
    ),
  );
  const selectSection = async (top: number, bottom: number) => {
    const sheet = (await page
      .locator('[data-page="1"] .pdf-sheet')
      .boundingBox())!;
    const start = {
      x: sheet.x + (sheet.width * 35) / 350,
      y: sheet.y + (sheet.height * (420 - top)) / 420,
    };
    const end = {
      x: sheet.x + (sheet.width * 200) / 350,
      y: sheet.y + (sheet.height * (420 - bottom)) / 420,
    };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 5 });
    await page.mouse.up();
  };

  await page.goto("/?open=1");
  await upload(page, await doc.save());
  await expect(page.locator(".textLayer")).toContainText("Existing label");
  const editText = page.getByRole("button", { name: "Edit text", exact: true });
  await editText.click();
  await selectSection(370, 310);
  const selection = page.getByRole("region", { name: "Selection links" });
  const editor = page.getByRole("textbox", { name: "Replacement text" });
  await expect(editor).toHaveValue("Existing heading\nExisting label");
  await expect(selection.getByRole("link")).toHaveAttribute("href", previous);
  await selection.getByRole("button", { name: "Edit link" }).click();
  const edit = page.getByRole("dialog", { name: "Edit link" });
  await expect(edit.getByLabel("Destination URL")).toHaveValue(previous);
  await edit.getByLabel("Destination URL").fill(replacement);
  await edit
    .getByRole("checkbox", { name: "Apply link to all selected text" })
    .check();
  await edit.getByRole("button", { name: "Save link" }).click();
  await expect(selection.getByRole("link")).toHaveAttribute(
    "href",
    replacement,
  );

  await selectSection(271, 210);
  await expect(editor).toHaveValue("Section title\nSection label");
  await selection.getByRole("button", { name: "Add link" }).click();
  const insert = page.getByRole("dialog", { name: "Insert link" });
  await expect(insert.getByText("Label (optional)")).toHaveCount(0);
  await insert.getByLabel("Destination URL").fill(added);
  await insert.getByRole("button", { name: "Add link" }).click();
  await expect(selection.getByRole("link")).toHaveAttribute("href", added);
  await expect(editor).toHaveValue("Section title\nSection label");

  const exported = await save(page, "Section links");
  const result = await PDFDocument.load(exported);
  expect(result.getPage(0).node.Annots()?.size()).toBe(2);
  await upload(page, exported, "Section links.pdf");
  await expect(
    page.getByRole("button", { name: "Section links.pdf", exact: true }),
  ).toBeVisible();
  const hotspots = page
    .locator('[data-page="1"]')
    .locator(`a[href="${added}"]`);
  await expect(hotspots).toHaveCount(2);
  await expect(
    page.locator(`[data-page="1"] a[href="${replacement}"]`),
  ).toHaveCount(2);
  for (const line of text)
    await expect(page.locator(".textLayer")).toContainText(line);
  const [popup] = await Promise.all([
    page.waitForEvent("popup"),
    hotspots.last().click(),
  ]);
  await popup.waitForURL(added);
  await popup.close();
  await editText.click();
  await selectSection(271, 210);
  await expect(selection.getByRole("link")).toHaveAttribute("href", added);
  await expect(
    selection.getByRole("button", { name: "Edit link" }),
  ).toHaveCount(1);
});

test("adds text in a drawn box and keeps it editable after export", async ({
  page,
}) => {
  const doc = await PDFDocument.create();
  doc.addPage([350, 420]).drawText("Existing text", { x: 40, y: 360 });
  await page.goto("/?open=1");
  await upload(page, await doc.save());
  await expect(page.locator(".textLayer")).toContainText("Existing text");
  await page
    .getByLabel("Edit tools")
    .getByRole("button", { name: "Add text", exact: true })
    .click();
  const canvas = (await page.locator('[data-page="1"] canvas').boundingBox())!;
  await page.mouse.move(
    canvas.x + 0.14 * canvas.width,
    canvas.y + 0.36 * canvas.height,
  );
  await page.mouse.down();
  await page.mouse.move(
    canvas.x + 0.8 * canvas.width,
    canvas.y + 0.57 * canvas.height,
    { steps: 5 },
  );
  await page.mouse.up();
  const dialog = page.getByRole("dialog", { name: "Add text", exact: true });
  await dialog.getByLabel("Text", { exact: true }).fill("New line of text");
  await dialog.getByRole("button", { name: "Place on page" }).click();
  await expect(page.locator(".textLayer")).toContainText("New line of text");
  await upload(page, await save(page, "Added line"), "Added line.pdf");
  await expect(page.locator(".textLayer")).toContainText("New line of text");
  await selectRun(page, "New line of text");
  await page
    .getByRole("textbox", { name: "Replacement text" })
    .fill("Edited line of text");
  await page.getByRole("button", { name: "Apply replacement" }).click();
  await expect(page.locator(".textLayer")).toContainText("Edited line of text");
  await expect(page.locator(".textLayer")).toContainText("Existing text");
});

test("organizes rotated and mixed-size pages and preserves page order through export", async ({
  page,
}) => {
  await page.goto("/?open=1");
  const source = await PDFDocument.create();
  const font = await source.embedFont(StandardFonts.Helvetica);
  source
    .addPage([400, 500])
    .drawText("First page label", { x: 40, y: 400, font });
  const second = source.addPage([640, 350]);
  second.drawText("Second page label", { x: 80, y: 240, font });
  second.setRotation(degrees(90));
  await upload(page, await source.save());
  await expect(page.locator('[data-page="1"] .textLayer')).toContainText(
    "First page label",
  );
  await page
    .getByRole("button", { name: "Organize pages", exact: true })
    .click();
  await page.getByRole("button", { name: "Reverse page order" }).click();
  await expect(page.locator('[data-page="1"] .textLayer')).toContainText(
    "Second page label",
  );
  const result = await PDFDocument.load(await save(page, "Reversed"));
  expect(result.getPage(0).getRotation().angle).toBe(90);
  expect(result.getPage(0).getWidth()).toBe(640);
  expect(result.getPage(1).getWidth()).toBe(400);
});

test("starts from clean static pages and a usable brand and sharing asset", async ({
  request,
  page,
}) => {
  const response = await request.get("/");
  const html = await response.text();
  expect(html).toContain("PDFKit");
  expect(html).toContain("summary_large_image");
  expect(html).toContain("/brand/share.jpg");
  expect(response.headers()["content-security-policy"]).toContain(
    "connect-src 'self'",
  );
  expect(
    (await request.get("/brand/share.jpg")).headers()["content-type"],
  ).toBe("image/jpeg");
  expect((await request.get("/brand/icon-192.png")).ok()).toBe(true);
  expect((await request.get("/robots.txt")).ok()).toBe(true);
  await page.goto("/start/");
  await expect(
    page.getByRole("heading", { name: "Edit PDFs. Keep them yours." }),
  ).toBeVisible();
});

test("opens a hundred pages and keeps full-size canvases near the viewport", async ({
  page,
}) => {
  const fixture = await PDFDocument.create();
  for (let i = 1; i <= 100; i++)
    fixture.addPage([380, 520]).drawText(`Fixture page ${i}`);
  await page.goto("/?open=1");
  await upload(page, await fixture.save(), "100 pages.pdf");
  await expect(page.locator('[data-page="1"] .textLayer')).toContainText(
    "Fixture page 1",
  );
  expect(await page.locator(".pdf-sheet canvas").count()).toBeLessThan(8);
  await page
    .getByRole("button", { name: "Go to page 100", exact: true })
    .click();
  await expect(page.locator('[data-page="100"] .textLayer')).toContainText(
    "Fixture page 100",
  );
  await expect(page.locator(".status-pagination")).toHaveText(
    "Page 100 of 100",
  );
});

test("rejects malformed input and makes no external requests while processing locally", async ({
  page,
  context,
}) => {
  const external: string[] = [];
  const bodies: string[] = [];
  await context.route("**/*", async (route) => {
    const request = route.request();
    if (!request.url().startsWith("http://127.0.0.1:4173/")) {
      external.push(request.url());
      await route.abort();
      return;
    }
    if (request.method() !== "GET" && request.method() !== "HEAD")
      bodies.push(request.url());
    await route.continue();
  });
  await sample(page);
  await upload(page, new Uint8Array([17, 33, 9]), "invalid.pdf");
  await expect(
    page.getByRole("alert").filter({ hasText: "PDF header" }),
  ).toBeVisible();
  await upload(
    page,
    Uint8Array.from(await readFile("public/samples/atrium.pdf")),
    "Private.pdf",
  );
  await expect(
    page.getByRole("button", { name: "Private.pdf", exact: true }),
  ).toBeVisible();
  await expect(page.locator('[data-page="1"] .textLayer')).toContainText(
    "The Atrium",
  );
  expect(external).toEqual([]);
  expect(bodies).toEqual([]);
});

test("opens with no selection and keeps full-page thumbnails aligned with their labels", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Open a PDF" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "The Atrium Project.pdf", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Try sample PDF" }).click();
  await expect(page.locator('[data-page="1"] .textLayer')).toContainText(
    "The Atrium",
  );
  await expect(
    page.getByRole("button", { name: "Select page 1", exact: true }),
  ).toHaveAttribute("aria-pressed", "false");
  const preview = page.locator(".thumb-card").first();
  await expect
    .poll(async () => {
      const card = await preview.boundingBox();
      const wrapper = await preview.locator(".thumb-art").boundingBox();
      const bitmap = await preview.locator("canvas").boundingBox();
      const caption = await preview.locator(".thumb-index").boundingBox();
      return !!(
        card &&
        wrapper &&
        bitmap &&
        caption &&
        bitmap.y >= wrapper.y + 3 &&
        bitmap.y + bitmap.height <= wrapper.y + wrapper.height - 3 &&
        caption.y + caption.height < card.y + card.height - 3
      );
    })
    .toBe(true);
});

test("recognizes an image-only PDF and exports a selectable OCR layer", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Open a PDF" })).toBeVisible();
  const bitmap = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 320;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "black";
    ctx.font = "bold 96px Arial";
    ctx.fillText("LOCAL DOCUMENT", 55, 185);
    return canvas.toDataURL("image/png");
  });
  const fixture = await PDFDocument.create();
  const canvas = await fixture.embedPng(bitmap);
  fixture
    .addPage([600, 160])
    .drawImage(canvas, { x: 0, y: 0, width: 600, height: 160 });
  await upload(page, await fixture.save(), "Scan.pdf");
  await expect(page.getByText("Page 1 · No text layer")).toBeVisible();
  await page
    .getByRole("button", { name: "Recognize text", exact: true })
    .click();
  await page.getByRole("button", { name: "Run OCR" }).click();
  await expect(
    page.getByRole("dialog", { name: "Review recognized text" }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(
    page.getByRole("textbox", { name: "Page 1 word 1", exact: true }),
  ).toHaveValue("LOCAL");
  await page.getByRole("button", { name: "Add searchable layer" }).click();
  await expect(page.locator('[data-page="1"] .textLayer')).toContainText(
    "DOCUMENT",
  );
  const exported = await save(page, "Searchable scan");
  expect((await PDFDocument.load(exported)).getPageCount()).toBe(1);
});

test("keeps the viewport chrome usable at mobile width", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await sample(page);
  await expect(
    page.getByRole("button", { name: "Export PDF", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("complementary", { name: "Properties panel" }),
  ).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBe(390);
  const sheet = await page.locator(".pdf-sheet").first().boundingBox();
  expect(sheet!.x).toBeGreaterThan(30);
  expect(sheet!.x + sheet!.width).toBeLessThan(391);
});

async function recentFiles(page: Page) {
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page
    .getByRole("menuitem", { name: "Recent files", exact: true })
    .click();
  return page.getByRole("dialog", { name: "Recent files" });
}

test("recovers an opted-in PDF with its original bytes, history, and workspace preferences", async ({
  page,
}) => {
  const doc = await PDFDocument.create();
  doc.addPage([380, 500]).drawText("Original saved text", { x: 40, y: 410 });
  const source = await doc.save();
  await page.goto("/");
  await upload(page, source, "Recovery.pdf");
  await expect(page.locator(".textLayer")).toContainText("Original saved text");
  const recent = await recentFiles(page);
  await expect(
    recent.getByText("No documents are stored in this browser."),
  ).toBeVisible();
  await recent
    .getByRole("button", { name: "Save this PDF on this device" })
    .click();
  await expect(
    recent.getByRole("button", { name: "Recovery.pdf", exact: true }),
  ).toBeVisible();
  await recent.getByRole("button", { name: "Close dialog" }).click();
  await page
    .getByRole("button", { name: "Use dark theme", exact: true })
    .click();
  await selectRun(page, "Original saved text");
  await page
    .getByRole("textbox", { name: "Replacement text" })
    .fill("Recovered revision");
  await page.getByRole("button", { name: "Apply replacement" }).click();
  await expect(page.locator(".textLayer")).toContainText("Recovered revision");
  await expect(page.locator(".status-left")).toContainText(
    "Saved on this device",
  );
  await page.reload();
  await expect(page.locator(".textLayer")).toContainText("Recovered revision");
  await expect(
    page.getByRole("button", { name: "Use light theme", exact: true }),
  ).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.cookie))
    .toContain("pdfkit-theme=dark");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator(".textLayer")).toContainText("Original saved text");
  await page.reload();
  await expect(page.locator(".textLayer")).toContainText("Original saved text");
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(page.locator(".textLayer")).toContainText("Recovered revision");
  await page.getByRole("button", { name: "File", exact: true }).click();
  const [original] = await Promise.all([
    page.waitForEvent("download"),
    page
      .getByRole("menuitem", { name: "Download original", exact: true })
      .click(),
  ]);
  expect(await readFile((await original.path())!)).toEqual(Buffer.from(source));
  await save(page, "Preserved revision");
  await recentFiles(page);
  await recent
    .getByRole("button", { name: "Remove local copy of Recovery.pdf" })
    .click();
  await expect(
    recent.getByText("No documents are stored in this browser."),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Open a PDF" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Use light theme", exact: true }),
  ).toBeVisible();
});

test("a tab with an older revision cannot recreate a deleted local copy", async ({
  page,
  context,
}) => {
  const doc = await PDFDocument.create();
  doc.addPage([380, 500]).drawText("Stored revision", { x: 40, y: 410 });
  await page.goto("/");
  await upload(page, await doc.save(), "Shared device.pdf");
  await expect(page.locator(".textLayer")).toContainText("Stored revision");
  const recent = await recentFiles(page);
  await recent
    .getByRole("button", { name: "Save this PDF on this device" })
    .click();
  await expect(
    recent.getByRole("button", { name: "Shared device.pdf", exact: true }),
  ).toBeVisible();

  const other = await context.newPage();
  await other.goto("/");
  await expect(other.locator(".textLayer")).toContainText("Stored revision");
  await recent
    .getByRole("button", { name: "Remove local copy of Shared device.pdf" })
    .click();
  await expect(
    recent.getByText("No documents are stored in this browser."),
  ).toBeVisible();
  await selectRun(other, "Stored revision");
  await other
    .getByRole("textbox", { name: "Replacement text" })
    .fill("Open only");
  await other.getByRole("button", { name: "Apply replacement" }).click();
  await expect(other.locator(".textLayer")).toContainText("Open only");
  await expect(other.locator(".status-left")).toContainText(
    "Local save failed",
  );
  const otherRecent = await recentFiles(other);
  await expect(
    otherRecent.getByText("No documents are stored in this browser."),
  ).toBeVisible();
});

test.describe("offline asset cache", () => {
  test.use({ serviceWorkers: "allow" });

  test("opens and edits a local PDF with the network disabled after setup", async ({
    page,
    context,
  }) => {
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Open a PDF" }),
    ).toBeVisible();
    await expect
      .poll(
        () =>
          page.evaluate(async () => {
            const loaded = await caches.match(
              location.origin + "/engines/pdfium.wasm",
            );
            return !!loaded && !!navigator.serviceWorker.controller;
          }),
        { timeout: 15_000 },
      )
      .toBe(true);
    const bytes = await readFile("public/samples/atrium.pdf");
    await context.setOffline(true);
    try {
      await page.goto("/");
      await expect(
        page.getByRole("heading", { name: "Open a PDF" }),
      ).toBeVisible();
      await upload(page, bytes, "Offline.pdf");
      await expect(page.locator('[data-page="1"] .textLayer')).toContainText(
        "The Atrium",
      );
      await selectRun(page, "The Atrium");
      await page
        .getByRole("textbox", { name: "Replacement text" })
        .fill("Offline edit");
      await page.getByRole("button", { name: "Apply replacement" }).click();
      await expect(page.locator('[data-page="1"] .textLayer')).toContainText(
        "Offline edit",
      );
      const recent = await recentFiles(page);
      await recent
        .getByRole("button", { name: "Save this PDF on this device" })
        .click();
      await expect(
        recent.getByRole("button", { name: "Offline.pdf", exact: true }),
      ).toBeVisible();
      await page.reload();
      await expect(page.locator('[data-page="1"] .textLayer')).toContainText(
        "Offline edit",
      );
    } finally {
      await context.setOffline(false);
    }
  });
});
