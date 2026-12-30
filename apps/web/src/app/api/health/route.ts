import { NextResponse } from "next/server";
import { db, websites } from "@support/db";
import { count } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET() {
  const hasDatabaseUrl = Boolean(process.env.DATABASE_URL);
  let dbStatus: { connected: boolean; websiteCount?: number; error?: string } = {
    connected: false,
  };

  try {
    const [{ value }] = await db.select({ value: count() }).from(websites);
    dbStatus = { connected: true, websiteCount: Number(value) };
  } catch (err) {
    dbStatus = {
      connected: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  return NextResponse.json({
    ok: true,
    service: "support-web",
    hasDatabaseUrl,
    db: dbStatus,
    timestamp: new Date().toISOString(),
  });
}
