import { NextRequest, NextResponse } from "next/server";
import { asc } from "drizzle-orm";
import { db, knowledgeArticles } from "@support/db";
import { getCurrentUser } from "@/lib/auth";

export async function GET() {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rows = await db
      .select()
      .from(knowledgeArticles)
      .orderBy(asc(knowledgeArticles.title));

    return NextResponse.json({ articles: rows });
  } catch (err) {
    console.error("GET /api/knowledge error:", err);
    return NextResponse.json({ error: "Failed to load knowledge articles" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await req.json()) as {
      websiteId?: string | null;
      title?: string;
      content?: string;
      isActive?: boolean;
    };

    const title = body.title?.trim();
    const content = body.content?.trim();
    if (!title || !content) {
      return NextResponse.json(
        { error: "Title and content are required" },
        { status: 400 }
      );
    }

    const [created] = await db
      .insert(knowledgeArticles)
      .values({
        websiteId: body.websiteId || null,
        title,
        content,
        isActive: body.isActive ?? true,
      })
      .returning();

    return NextResponse.json({ article: created }, { status: 201 });
  } catch (err) {
    console.error("POST /api/knowledge error:", err);
    return NextResponse.json({ error: "Failed to create knowledge article" }, { status: 500 });
  }
}
