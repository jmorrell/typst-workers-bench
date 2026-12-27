import wasmModule from "./typst_mbt_wasm_gc.wasm";
import { createTypstSessionDOClass, createTypstWorker } from "../../shared/worker-core";

const config = {
  impl: "moonbit-wasm-gc" as const,
  typstVersion: "0.15.1-e58a63a-mbt-wasm-gc",
  wasmModule,
  imports: {},
};

const TypstSessionDOBase = createTypstSessionDOClass(config);
export class TypstSessionDO extends TypstSessionDOBase {}

export default createTypstWorker(config);
