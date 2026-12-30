import { NextRequest, NextResponse } from "next/server";
import { db, websites } from "@support/db";
import { asc } from "drizzle-orm";
import crypto from "node:crypto";

export async function GET() {
  try {
    const rows = await db.select().from(websites).orderBy(asc(websites.name));
    return NextResponse.json({ websites: rows });
  } catch (error) {
    console.error("GET /api/websites error:", error);
    return NextResponse.json({ error: "Failed to load websites" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      name?: string;
      domain?: string;
      supportEmail?: string;
    };

    if (!body.name || !body.domain || !body.supportEmail) {
      return NextResponse.json(
        { error: "name, domain, and supportEmail are required" },
        { status: 400 }
      );
    }

    const slug = body.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");
    const siteKey = `pk_live_${slug}_${crypto.randomBytes(6).toString("hex")}`;

    const [created] = await db
      .insert(websites)
      .values({
        name: body.name,
        slug,
        domain: body.domain,
        siteKey,
        supportEmail: body.supportEmail,
      })
      .returning();

    return NextResponse.json({ website: created }, { status: 201 });
  } catch (error) {
    console.error("POST /api/websites error:", error);
    return NextResponse.json({ error: "Failed to create website" }, { status: 500 });
  }
}
