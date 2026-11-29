import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { fetchQuery } from "convex/nextjs";
import { Readable, Transform } from "node:stream";
import { api } from "@/convex/_generated/api";
import { EDITING_GATE_ENABLED } from "@/lib/feature-flags";
import { parseBacpacModel } from "@/lib/parser/bacpac-model";

const MAX_BACPAC_XML_BYTES = 50 * 1024 * 1024; // 50 MB

class PayloadTooLargeError extends Error {
  constructor() {
    super("BACPAC model.xml exceeds the 50 MB size limit.");
  }
}

function createByteLimitStream(maxBytes: number): Transform {
  let bytesRead = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      bytesRead += chunk.byteLength;
      if (bytesRead > maxBytes) {
        callback(new PayloadTooLargeError());
        return;
      }
      callback(null, chunk);
    },
  });
}

export async function POST(req: NextRequest) {
  const { userId, getToken } = await auth();
  if (!userId) {
    return NextResponse.json(
      { success: false, error: "Sign in to import a schema." },
      { status: 401 },
    );
  }

  if (EDITING_GATE_ENABLED) {
    const token = (await getToken({ template: "convex" })) ?? undefined;
    const { isPro } = await fetchQuery(api.users.getCurrentUserPlan, {}, { token });
    if (!isPro) {
      return NextResponse.json(
        { success: false, error: "Upgrade to Pro to import a schema." },
        { status: 403 },
      );
    }
  }

  const declaredLength = Number(req.headers.get("content-length") ?? "");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BACPAC_XML_BYTES) {
    return NextResponse.json(
      { success: false, error: "BACPAC model.xml exceeds the 50 MB size limit." },
      { status: 413 },
    );
  }

  if (!req.body) {
    return NextResponse.json(
      { success: false, error: "No XML body provided" },
      { status: 400 },
    );
  }

  const source = Readable.fromWeb(req.body as import("node:stream/web").ReadableStream);
  const limited = createByteLimitStream(MAX_BACPAC_XML_BYTES);
  source.once("error", (err) => limited.destroy(err));
  source.pipe(limited);

  try {
    return NextResponse.json({ success: true, ...(await parseBacpacModel(limited)) });
  } catch (error) {
    source.destroy();
    limited.destroy();
    if (error instanceof PayloadTooLargeError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 413 },
      );
    }
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : String(error) },
      { status: 400 },
    );
  }
}
