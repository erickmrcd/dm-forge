import { readFile } from "node:fs/promises";
import { prisma } from "@/lib/prisma";
import { resolvePrivatePath, sanitizeOriginalFilename } from "@/features/pdf-import/storage";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  const document = await prisma.sourceDocument.findUnique({
    where: { id },
    select: {
      originalFilename: true,
      storagePath: true,
      mimeType: true,
      deletedAt: true,
    },
  });
  if (!document || document.deletedAt)
    return new Response("Source document not found.", { status: 404 });

  try {
    const bytes = await readFile(resolvePrivatePath(document.storagePath));
    const body = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;
    const filename = sanitizeOriginalFilename(document.originalFilename).replaceAll('"', "_");
    return new Response(body, {
      headers: {
        "Content-Type": document.mimeType,
        "Content-Length": String(bytes.byteLength),
        "Content-Disposition": `inline; filename="${filename}"`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return new Response("The private source file is unavailable.", { status: 404 });
    }
    console.error(`sourceDocument=${id} stage=serve error`, error);
    return new Response("The private source file could not be read.", { status: 500 });
  }
}
