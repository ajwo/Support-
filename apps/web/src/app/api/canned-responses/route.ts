import { NextRequest, NextResponse } from "next/server";
import { asc } from "drizzle-orm";
import { db, cannedResponses } from "@support/db";
import { getCurrentUser } from "@/lib/auth";

export async function GET() {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rows = await db
      .select()
      .from(cannedResponses)
      .orderBy(asc(cannedResponses.shortcut));

    return NextResponse.json({ cannedResponses: rows });
  } catch (err) {
    console.error("GET /api/canned-responses error:", err);
    return NextResponse.json(
      { error: "Failed to load canned responses" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await req.json()) as {
      shortcut?: string;
      title?: string;
      content?: string;
      websiteId?: string | null;
    };

    const shortcut = body.shortcut?.trim().replace(/^\/+/, "");
    const title = body.title?.trim();
    const content = body.content?.trim();

    if (!shortcut || !title || !content) {
      return NextResponse.json(
        { error: "shortcut, title, and content are required" },
        { status: 400 }
      );
    }

    const [created] = await db
      .insert(cannedResponses)
      .values({
        shortcut,
        title,
        content,
        websiteId: body.websiteId || null,
      })
      .returning();

    return NextResponse.json({ cannedResponse: created }, { status: 201 });
  } catch (err) {
    console.error("POST /api/canned-responses error:", err);
    return NextResponse.json(
      { error: "Failed to create canned response" },
      { status: 500 }
    );
  }
}
