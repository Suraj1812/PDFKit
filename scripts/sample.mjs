import { readFile, writeFile } from "node:fs/promises";
import { PDFDocument, StandardFonts, rgb, PDFName, PDFString } from "pdf-lib";

export async function makeSample() {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const image = await doc.embedJpg(
    await readFile("public/samples/atrium-courtyard.jpg"),
  );
  const serif = await doc.embedFont(StandardFonts.TimesRoman);
  const sans = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const dark = rgb(0.14, 0.12, 0.1);
  const muted = rgb(0.42, 0.36, 0.32);
  const rust = rgb(0.57, 0.28, 0.17);
  const rule = rgb(0.85, 0.81, 0.76);
  const cream = rgb(0.99, 0.978, 0.954);
  doc.setTitle("The Atrium Project");
  doc.setAuthor("Form & Field");
  doc.setSubject("Concept proposal for a courtyard retreat");

  function template(index, label) {
    const page = doc.addPage([612, 792]);
    page.drawRectangle({ x: 0, y: 0, width: 612, height: 792, color: cream });
    const text = (value, x, y, size, font = sans, color = dark) =>
      page.drawText(value, { x, y, size, font, color });
    text("FORM & FIELD", 49, 742, 10, bold, rust);
    text(label, 433, 742, 9, bold, muted);
    page.drawLine({
      start: { x: 49, y: 727 },
      end: { x: 563, y: 727 },
      color: rule,
      thickness: 0.8,
    });
    page.drawLine({
      start: { x: 49, y: 62 },
      end: { x: 563, y: 62 },
      color: rule,
      thickness: 0.8,
    });
    text("FORM & FIELD  /  DESIGN STUDIO", 49, 42, 8, bold, muted);
    text(`0${index} / 03`, 536, 42, 8, bold, muted);
    return { page, text };
  }

  const { page, text } = template(1, "CONCEPT PROPOSAL  /  2026");
  text("The Atrium", 45, 647, 80, serif);
  text("Project", 45, 579, 80, serif);
  text(
    "A courtyard retreat shaped by light and material.",
    49,
    541,
    15,
    sans,
    muted,
  );
  page.drawImage(image, { x: 49, y: 264, width: 514, height: 245 });
  text("01  /  THE CONCEPT", 49, 225, 10, bold, rust);
  text("An invitation to slow down.", 49, 190, 29, serif);
  text(
    "A sequence of rooms gathers around an open-air court, where",
    49,
    156,
    13,
    sans,
    muted,
  );
  text(
    "warm plaster, deep shadows, and an olive tree mark the passage of time.",
    49,
    136,
    13,
    sans,
    muted,
  );
  text("CONCEPT DESIGN", 49, 94, 8, bold, muted);
  text("PRIVATE RESIDENCE", 447, 94, 8, bold, muted);

  const two = template(2, "MATERIAL STUDY  /  2026");
  two.text("Material palette", 46, 640, 53, serif);
  two.text(
    "A restrained palette drawn from the landscape.",
    49,
    598,
    15,
    sans,
    muted,
  );
  const swatches = [
    {
      name: "Limewash",
      color: rgb(0.86, 0.64, 0.48),
      note: "A soft, breathable finish for the courtyard walls.",
    },
    {
      name: "Terracotta",
      color: rgb(0.65, 0.31, 0.19),
      note: "Handmade clay with subtle variation in tone.",
    },
    {
      name: "Olive wood",
      color: rgb(0.46, 0.45, 0.33),
      note: "A quiet accent for millwork and furnishings.",
    },
  ];
  for (const [i, swatch] of swatches.entries()) {
    const y = 455 - i * 105;
    two.page.drawRectangle({
      x: 49,
      y,
      width: 121,
      height: 78,
      color: swatch.color,
    });
    two.text(swatch.name, 193, y + 40, 25, serif);
    two.text(swatch.note, 193, y + 17, 12, sans, muted);
  }

  const three = template(3, "DESIGN NOTES  /  2026");
  three.text("Design notes", 46, 640, 58, serif);
  three.text(
    "A few principles carry through the project.",
    49,
    595,
    15,
    sans,
    muted,
  );
  const notes = [
    [
      "Calibrate the light",
      "Deep openings frame the sky while filtering the strongest sun.",
    ],
    [
      "Keep the center open",
      "The courtyard is a room with a changing ceiling and no fixed use.",
    ],
    [
      "Work with the seasons",
      "Shaded circulation and natural ventilation support everyday comfort.",
    ],
  ];
  for (const [i, [title, value]] of notes.entries()) {
    const y = 505 - i * 90;
    three.page.drawLine({
      start: { x: 49, y: y + 34 },
      end: { x: 563, y: y + 34 },
      color: rule,
      thickness: 0.8,
    });
    three.text(`0${i + 1}`, 49, y, 10, bold, rust);
    three.text(title, 88, y, 24, serif);
    three.text(value, 88, y - 25, 12, sans, muted);
  }
  const root = doc.context.obj({ Type: "Outlines", Count: 3 });
  const rootRef = doc.context.register(root);
  const items = ["Concept proposal", "Material palette", "Design notes"].map(
    (title, index) =>
      doc.context.obj({
        Title: PDFString.of(title),
        Parent: rootRef,
        Dest: [doc.getPage(index).ref, "Fit"],
      }),
  );
  const refs = items.map((item) => doc.context.register(item));
  items.forEach((item, index) => {
    if (index) item.set(PDFName.of("Prev"), refs[index - 1]);
    if (index < refs.length - 1) item.set(PDFName.of("Next"), refs[index + 1]);
  });
  root.set(PDFName.of("First"), refs[0]);
  root.set(PDFName.of("Last"), refs.at(-1));
  doc.catalog.set(PDFName.of("Outlines"), rootRef);
  await writeFile("public/samples/atrium.pdf", await doc.save());
}
