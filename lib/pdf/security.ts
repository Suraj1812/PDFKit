export function validatePdfSignature(bytes: Uint8Array): void {
  const header = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  if (!/%PDF-[12]\.\d/.test(header))
    throw new Error("This file does not have a recognized PDF header.");
}

export function safeLink(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (
      ["https:", "http:", "mailto:", "tel:"].includes(url.protocol) &&
      !url.username &&
      !url.password
    )
      return url.href;
  } catch {
    return undefined;
  }
}

export function parsePageRanges(input: string, count: number): number[] {
  const result = new Set<number>();
  for (const entry of input.split(",")) {
    const parsed = /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(entry);
    if (!parsed)
      throw new Error(
        "Enter page numbers and ranges, such as 1, 3–5, using a hyphen.",
      );
    const start = Number(parsed[1]);
    const end = Number(parsed[2] ?? parsed[1]);
    if (start < 1 || start > end || end > count)
      throw new Error(`Use page numbers between 1 and ${count}.`);
    for (let page = start; page <= end; page++) result.add(page - 1);
  }
  return [...result];
}
