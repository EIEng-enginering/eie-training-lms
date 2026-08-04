import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureStorageDirectories } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await ensureStorageDirectories();
    await prisma.$queryRaw`SELECT 1`;

    return NextResponse.json(
      {
        ok: true,
        service: "eie-training",
        timestamp: new Date().toISOString(),
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        service: "eie-training",
        timestamp: new Date().toISOString(),
        error: error instanceof Error ? error.message : "Health check failed.",
      },
      {
        status: 500,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  }
}
