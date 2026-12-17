export type Point = { x: number; y: number };
export type Box = { x: number; y: number; width: number; height: number };
export type Matrix = [number, number, number, number, number, number];
export type PdfLink = { id: string; box: Box; url?: string };

export type NativeObject = {
  index: number;
  kind: "text" | "image" | "path";
  box: Box;
  matrix: Matrix;
  text?: string;
  font?: string;
  size?: number;
  color?: string;
  weight?: number;
  embedded?: boolean;
};

export type NativeChange =
  | {
      kind: "replaceText";
      index: number;
      text: string;
      font?: string;
      fontData?: Uint8Array;
    }
  | { kind: "remove"; index: number }
  | { kind: "transform"; index: number; matrix: Matrix }
  | {
      kind: "replaceImage";
      index: number;
      pixels: Uint8Array;
      width: number;
      height: number;
    };

type MarkBase = { color: string; opacity: number };
export type Mark =
  | (MarkBase & {
      kind: "text" | "note" | "link";
      box: Box;
      text: string;
      size: number;
      font?: Uint8Array;
      bold?: boolean;
      italic?: boolean;
      url?: string;
      linkRegions?: Box[];
    })
  | (MarkBase & {
      kind: "image";
      box: Box;
      bytes: Uint8Array;
      format: "png" | "jpg";
    })
  | (MarkBase & {
      kind: "rectangle" | "ellipse" | "highlight" | "whiteout";
      box: Box;
      thickness: number;
    })
  | (MarkBase & {
      kind: "ink" | "arrow" | "line";
      points: Point[];
      thickness: number;
    });

export type OcrWord = { text: string; box: Box; confidence: number };

export type FormField = {
  name: string;
  kind: "text" | "checkbox" | "radio" | "dropdown" | "list" | "unsupported";
  value: string | string[] | boolean;
  options: string[];
  required: boolean;
};

export type DocumentInfo = {
  encrypted: boolean;
  signed: boolean;
  fields: FormField[];
  xfa: boolean;
  metadata: {
    title: string;
    author: string;
    subject: string;
    keywords: string;
  };
};

export const paperSizes = {
  A4: [595.28, 841.89],
  A3: [841.89, 1190.55],
  Letter: [612, 792],
  Legal: [612, 1008],
} as const;

export type Command =
  | { type: "native"; pages: { page: number; changes: NativeChange[] }[] }
  | { type: "mark"; page: number; mark: Mark }
  | {
      type: "editLink";
      page: number;
      link: PdfLink;
      url?: string;
      regions?: Box[];
    }
  | { type: "reorder"; order: number[] }
  | { type: "delete"; pages: number[] }
  | { type: "duplicate"; page: number }
  | { type: "rotate"; pages: number[]; degrees: number }
  | { type: "crop"; page: number; box: Box }
  | { type: "resize"; page: number; width: number; height: number }
  | { type: "blank"; width: number; height: number }
  | { type: "append"; sources: Uint8Array[] }
  | {
      type: "imagePages";
      images: { bytes: Uint8Array; format: "png" | "jpg" }[];
    }
  | {
      type: "ocr";
      pages: { page: number; words: OcrWord[] }[];
      font?: Uint8Array;
    }
  | {
      type: "metadata";
      values: DocumentInfo["metadata"];
      clearDetails?: boolean;
    }
  | {
      type: "decorate";
      mode: "watermark" | "number" | "header" | "footer";
      text: string;
    }
  | { type: "formValues"; values: Record<string, FormField["value"]> }
  | {
      type: "createField";
      page: number;
      box: Box;
      name: string;
      kind: FormField["kind"];
      options: string[];
      required: boolean;
      multiline: boolean;
    };

export type ExportOptions = {
  pages?: number[];
  flatten?: boolean;
  compression?: boolean;
};
