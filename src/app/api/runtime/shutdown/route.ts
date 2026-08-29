import { NextRequest, NextResponse } from "next/server";
import { isPackagedRuntime } from "@/lib/app-paths";
import { prisma } from "@/lib/prisma";

export async function POST(request: NextRequest) {
  const expected = process.env.DMFORGE_SHUTDOWN_TOKEN;
  const provided = request.headers.get("x-dmforge-shutdown-token");
  if (!isPackagedRuntime() || !expected || provided !== expected) {
    return NextResponse.json({ status: "forbidden" }, { status: 403 });
  }

  setTimeout(() => {
    void prisma.$disconnect().finally(() => process.exit(0));
  }, 100);
  return NextResponse.json({ status: "stopping" }, { status: 202 });
}
