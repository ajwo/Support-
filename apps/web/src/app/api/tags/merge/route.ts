import { NextRequest, NextResponse } from "next/server";
import { db, conversationTags, tags } from "@support/db";
import { eq } from "drizzle-orm";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      sourceTagId?: string;
      targetTagId?: string;
    };

    const { sourceTagId, targetTagId } = body;
    if (!sourceTagId || !targetTagId) {
      return NextResponse.json(
        { error: "sourceTagId and targetTagId are required" },
        { status: 400 }
      );
    }

    if (sourceTagId === targetTagId) {
      return NextResponse.json(
        { error: "Source and target tags must be different" },
        { status: 400 }
      );
    }

    await db.transaction(async (tx) => {
      const sourceLinks = await tx
        .select({ conversationId: conversationTags.conversationId })
        .from(conversationTags)
        .where(eq(conversationTags.tagId, sourceTagId));

      if (sourceLinks.length > 0) {
        await tx
          .insert(conversationTags)
          .values(
            sourceLinks.map((row) => ({
              conversationId: row.conversationId,
              tagId: targetTagId,
            }))
          )
          .onConflictDoNothing();
      }

      await tx.delete(tags).where(eq(tags.id, sourceTagId));
    });

    return NextResponse.json({ ok: true, sourceTagId, targetTagId });
  } catch (error) {
    console.error("POST /api/tags/merge error:", error);
    return NextResponse.json({ error: "Failed to merge tags" }, { status: 500 });
  }
}
