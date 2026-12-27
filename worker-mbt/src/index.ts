import wasmModule from "./typst_mbt.wasm";
import { createTypstWorker } from "../../shared/worker-core";

export default createTypstWorker({
  impl: "moonbit-wasm",
  typstVersion: "0.15.1-e58a63a-mbt",
  wasmModule,
  imports: {
    spectest: {
      print_char: () => {},
    },
  },
});
