import wasmModule from "./typst_rust.wasm";
import { createTypstSessionDOClass, createTypstWorker } from "../../shared/worker-core";

const config = {
  impl: "rust" as const,
  typstVersion: "0.15.1-e58a63a",
  wasmModule,
  imports: {},
};

const TypstSessionDOBase = createTypstSessionDOClass(config);
export class TypstSessionDO extends TypstSessionDOBase {}

export default createTypstWorker(config);
