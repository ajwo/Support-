import { NextRequest, NextResponse } from "next/server";
import { db, websites } from "@support/db";
import { eq } from "drizzle-orm";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(req: NextRequest) {
  const siteKey = req.nextUrl.searchParams.get("siteKey");
  if (!siteKey) {
    return NextResponse.json(
      { error: "siteKey is required" },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  try {
    const [site] = await db
      .select({
        id: websites.id,
        name: websites.name,
        widgetTheme: websites.widgetTheme,
      })
      .from(websites)
      .where(eq(websites.siteKey, siteKey));

    if (!site) {
      return NextResponse.json(
        { error: "Website not found" },
        { status: 404, headers: CORS_HEADERS }
      );
    }

    return NextResponse.json({ website: site }, { headers: CORS_HEADERS });
  } catch (error) {
    console.error("GET /api/widget/config error:", error);
    return NextResponse.json(
      { error: "Failed to load widget config" },
      { status: 500, headers: CORS_HEADERS }
    );
  }
}
