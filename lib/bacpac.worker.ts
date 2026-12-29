// Runs off the main thread so a large schema doesn't freeze the editor.
// Started by lib/import-bacpac.ts, one worker per file.
import { readBacpacFile, type BacpacModel } from "@/lib/parser/bacpac-file";

export type BacpacWorkerReply =
  | { ok: true; model: BacpacModel }
  | { ok: false; error: string };

self.onmessage = async (event: MessageEvent<File>) => {
  let reply: BacpacWorkerReply;
  try {
    reply = { ok: true, model: await readBacpacFile(event.data) };
  } catch (error) {
    reply = { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(reply);
};
