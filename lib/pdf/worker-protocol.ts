import type {
  Command,
  DocumentInfo,
  ExportOptions,
  NativeObject,
} from "./model";

type AB = Uint8Array<ArrayBuffer>;
export type Jobs = {
  info: { input: { bytes: AB }; output: DocumentInfo };
  objects: { input: { bytes: AB; page: number }; output: NativeObject[] };
  apply: { input: { bytes: AB; commands: Command[] }; output: AB };
  export: { input: { bytes: AB; options: ExportOptions }; output: AB };
  blank: { input: { width: number; height: number }; output: AB };
};
export type Job = keyof Jobs;
export type Request = {
  [K in Job]: { id: number; op: K } & Jobs[K]["input"];
}[Job];
export type Response = {
  id: number;
  result?: Jobs[Job]["output"];
  error?: string;
};
