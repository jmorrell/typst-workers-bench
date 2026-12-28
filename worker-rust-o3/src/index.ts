import wasmModule from "./typst_rust_o3.wasm";
import { createTypstWorker } from "../../shared/worker-core";

export default createTypstWorker({
  impl: "rust" as const,
  typstVersion: "0.15.1-e58a63a-o3",
  wasmModule,
  imports: {},
});
