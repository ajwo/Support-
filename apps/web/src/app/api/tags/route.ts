import { NextRequest, NextResponse } from "next/server";
import { db, conversationTags, tags } from "@support/db";
import { and, asc, count, eq, ilike, isNull } from "drizzle-orm";

export async function GET() {
  try {
    const rows = await db
      .select({
        id: tags.id,
        websiteId: tags.websiteId,
        name: tags.name,
        color: tags.color,
        usageCount: count(conversationTags.conversationId),
      })
      .from(tags)
      .leftJoin(conversationTags, eq(tags.id, conversationTags.tagId))
      .groupBy(tags.id)
      .orderBy(asc(tags.name));

    return NextResponse.json({
      tags: rows.map((r) => ({ ...r, usageCount: Number(r.usageCount) })),
    });
  } catch (error) {
    console.error("GET /api/tags error:", error);
    return NextResponse.json({ error: "Failed to load tags" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      name?: string;
      color?: string;
      websiteId?: string | null;
    };
    const cleanName = body.name?.trim();
    if (!cleanName) {
      return NextResponse.json({ error: "Tag name is required" }, { status: 400 });
    }
    const cleanWebsiteId = body.websiteId?.trim() || null;

    const [existing] = await db
      .select()
      .from(tags)
      .where(
        and(
          ilike(tags.name, cleanName),
          cleanWebsiteId ? eq(tags.websiteId, cleanWebsiteId) : isNull(tags.websiteId)
        )
      );

    if (existing) {
      return NextResponse.json(
        { error: `Tag "${existing.name}" already exists for this scope` },
        { status: 409 }
      );
    }

    const [created] = await db
      .insert(tags)
      .values({
        websiteId: cleanWebsiteId,
        name: cleanName,
        color: body.color?.trim() || "#64748b",
      })
      .returning();

    return NextResponse.json(
      {
        tag: {
          id: created.id,
          websiteId: created.websiteId,
          name: created.name,
          color: created.color,
          usageCount: 0,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/tags error:", error);
    return NextResponse.json({ error: "Failed to create tag" }, { status: 500 });
  }
}
