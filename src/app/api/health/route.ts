import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

// Always run at request time; never cache a health check.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ status: "ok", database: "up", time: new Date().toISOString() });
  } catch {
    return NextResponse.json(
      { status: "degraded", database: "down", time: new Date().toISOString() },
      { status: 503 },
    );
  }
}
