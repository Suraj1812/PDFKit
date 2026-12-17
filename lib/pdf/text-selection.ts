import { boxFromPoints } from "./coordinates";
import type { Box, NativeChange, NativeObject } from "./model";

export type TextRow = { runs: NativeObject[]; box: Box; text: string };

export function textRows(objects: NativeObject[]): TextRow[] {
  const rows: NativeObject[][] = [];
  const ordered = objects
    .filter((object) => object.kind === "text" && object.text?.trim())
    .sort((a, b) => b.matrix[5] - a.matrix[5] || a.matrix[4] - b.matrix[4]);
  for (const object of ordered) {
    const row = rows.at(-1);
    const anchor = row?.[0];
    if (
      row &&
      anchor &&
      Math.abs(anchor.matrix[5] - object.matrix[5]) <=
        Math.max(1.5, object.box.height * 0.2)
    )
      row.push(object);
    else rows.push([object]);
  }
  return rows.flatMap((row) => {
    const groups: NativeObject[][] = [];
    for (const object of row.sort((a, b) => a.matrix[4] - b.matrix[4])) {
      const group = groups.at(-1);
      const last = group?.at(-1);
      if (
        group &&
        last &&
        object.box.x - last.box.x - last.box.width <=
          Math.max(12, object.box.height * 1.8)
      )
        group.push(object);
      else groups.push([object]);
    }
    return groups.map((runs) => ({
      runs,
      box: boxFromPoints(
        runs.flatMap(({ box }) => [
          { x: box.x, y: box.y },
          { x: box.x + box.width, y: box.y + box.height },
        ]),
      ),
      text: rowParts(runs)
        .map(({ gap, text }) => gap + text)
        .join(""),
    }));
  });
}

function rowParts(runs: NativeObject[]) {
  return runs.map((object, index) => {
    const previous = runs[index - 1];
    const text = object.text?.trim() ?? "";
    const distance = previous
      ? object.box.x - (previous.box.x + previous.box.width)
      : 0;
    const size =
      (object.size ?? object.box.height) *
      Math.hypot(object.matrix[0], object.matrix[1]);
    const gap =
      previous &&
      (/\s$/.test(previous.text ?? "") ||
        /^\s/.test(object.text ?? "") ||
        distance > size * 0.22)
        ? " "
        : "";
    return { object, text, gap };
  });
}

export function replaceRows(rows: TextRow[], edited: string): NativeChange[] {
  const lines = edited.replace(/\r\n?/g, "\n").split("\n");
  if (lines.length > rows.length)
    throw new Error("Select more existing rows to replace this many lines.");
  return rows.flatMap((row, index) => {
    const newText = lines[index]?.trim() ?? "";
    if (row.text === newText) return [];
    const old = [...row.text];
    const next = [...newText];
    let start = 0;
    while (
      start < old.length &&
      start < next.length &&
      old[start] === next[start]
    )
      start++;
    let oldEnd = old.length;
    let newEnd = next.length;
    while (
      oldEnd > start &&
      newEnd > start &&
      old[oldEnd - 1] === next[newEnd - 1]
    ) {
      oldEnd--;
      newEnd--;
    }
    let offset = 0;
    const parts = rowParts(row.runs).map(({ object, gap, text }) => {
      const from = offset + gap.length;
      const chars = [...text];
      offset = from + chars.length;
      return { object, chars, from, to: offset, gap };
    });
    let touched = parts.filter(({ from, to }) => from < oldEnd && to > start);
    if (!touched.length) {
      const nearest = parts.findLast(({ from }) => from <= start) ?? parts[0];
      touched = nearest ? [nearest] : [];
    }
    let cursor = start;
    const changes: NativeChange[] = [];
    for (const [i, part] of touched.entries()) {
      const cutStart = Math.max(0, start - part.from);
      const cutEnd = Math.max(0, oldEnd - part.from);
      if (i && part.gap && /\s/.test(next[cursor] ?? "")) cursor++;
      const end =
        i === touched.length - 1
          ? newEnd
          : Math.min(
              newEnd,
              cursor +
                Math.max(0, Math.min(part.chars.length, cutEnd) - cutStart),
            );
      const text = [
        ...part.chars.slice(0, cutStart),
        ...next.slice(cursor, end),
        ...part.chars.slice(cutEnd),
      ].join("");
      cursor = end;
      if (text === part.chars.join("")) continue;
      changes.push(
        text.trim()
          ? { kind: "replaceText", index: part.object.index, text }
          : { kind: "remove", index: part.object.index },
      );
    }
    return changes;
  });
}
