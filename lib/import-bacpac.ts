import type { BacpacModel } from "@/lib/parser/bacpac-model";
import type { BacpacWorkerReply } from "@/lib/bacpac.worker";

/** Reads a .bacpac's schema in a background worker. The file is never uploaded. */
export function importBacpac(file: File): Promise<BacpacModel> {
  const worker = new Worker(new URL("./bacpac.worker.ts", import.meta.url), { type: "module" });
  return new Promise<BacpacModel>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<BacpacWorkerReply>) =>
      data.ok ? resolve(data.model) : reject(new Error(data.error));
    // The worker failed to load or ran out of memory; the event says little.
    worker.onerror = () =>
      reject(new Error("Failed to parse BACPAC. Check the file and try again."));
    worker.postMessage(file);
  }).finally(() => worker.terminate());
}
