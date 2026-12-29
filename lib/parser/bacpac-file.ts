import JSZip from "jszip";
import { createBacpacModelParser, type BacpacModel } from "@/lib/parser/bacpac-model";

export type { BacpacModel };

/** A documented JSZip method that its own type definitions leave out. */
type StreamableEntry = {
  internalStream(type: "string"): JSZip.JSZipStreamHelper<string>;
};

/** Unzipped size. Protects the browser tab's memory, also from a zip bomb. */
export const MAX_MODEL_XML_CHARS = 50 * 1024 * 1024;

/**
 * Reads the schema out of a .bacpac. Only model.xml is unzipped, never the
 * table data, and it is parsed as it unzips instead of being held whole.
 */
export async function readBacpacFile(
  file: Blob | Uint8Array,
  maxChars = MAX_MODEL_XML_CHARS,
): Promise<BacpacModel> {
  const zip = await JSZip.loadAsync(file).catch(() => {
    throw new Error("This file isn't a valid BACPAC, or it is damaged.");
  });
  const entry = zip.file("model.xml");
  if (!entry) throw new Error("Could not find model.xml inside this BACPAC file");

  const parser = createBacpacModelParser();
  return new Promise((resolve, reject) => {
    let length = 0;
    const stream = (entry as unknown as StreamableEntry).internalStream("string");
    const fail = (error: unknown) => {
      stream.pause();
      reject(error);
    };
    stream
      .on("data", (chunk) => {
        length += chunk.length;
        try {
          if (length > maxChars) {
            throw new Error(
              `This schema is too large: model.xml is over ${Math.round(maxChars / 1024 / 1024)} MB.`,
            );
          }
          parser.write(chunk);
        } catch (error) {
          fail(error);
        }
      })
      .on("error", fail)
      .on("end", () => {
        try {
          resolve(parser.end());
        } catch (error) {
          reject(error);
        }
      })
      .resume();
  });
}
