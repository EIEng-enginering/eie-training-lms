import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureStorageDirectories } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET() {
  const requestId = crypto.randomUUID();
  try {
    await ensureStorageDirectories();
    await prisma.$queryRaw`SELECT 1`;

    return NextResponse.json(
      {
        ok: true,
        status: "ok",
        service: "eie-training",
        timestamp: new Date().toISOString(),
        components: ["application", "database", "storage"],
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    console.error("Public health check failed.", { requestId, error });
    return NextResponse.json(
      {
        ok: false,
        status: "degraded",
        service: "eie-training",
        timestamp: new Date().toISOString(),
        components: ["application", "database", "storage"],
        requestId,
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
