import { NextRequest, NextResponse } from "next/server";
import { db, knowledgeArticles } from "@support/db";
import { eq, isNull } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { fetchAndExpandUrls } from "@/lib/web-scraper";

export async function POST(req: NextRequest) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await req.json()) as {
      websiteId?: string | null;
      urls?: string[];
      maxPages?: number;
    };

    const rawUrls = Array.isArray(body.urls)
      ? body.urls.map((u) => String(u).trim()).filter(Boolean)
      : [];

    if (rawUrls.length === 0) {
      return NextResponse.json(
        { error: "Provide at least one URL or sitemap.xml URL" },
        { status: 400 }
      );
    }

    const websiteId = body.websiteId?.trim() || null;
    const maxPages = Math.min(Math.max(Number(body.maxPages) || 20, 1), 30);

    const { pages, skipped } = await fetchAndExpandUrls(rawUrls, maxPages);

    if (pages.length === 0) {
      return NextResponse.json(
        {
          error:
            skipped[0]?.reason
              ? `No readable pages found (${skipped[0].reason})`
              : "No readable pages found",
          imported: [],
          updated: [],
          skipped,
        },
        { status: 400 }
      );
    }

    const existingArticles = await db
      .select()
      .from(knowledgeArticles)
      .where(
        websiteId
          ? eq(knowledgeArticles.websiteId, websiteId)
          : isNull(knowledgeArticles.websiteId)
      );

    const imported: (typeof knowledgeArticles.$inferSelect)[] = [];
    const updated: (typeof knowledgeArticles.$inferSelect)[] = [];

    for (const page of pages) {
      const sourcePrefix = `Source: ${page.url}\n`;
      const fullContent = `${sourcePrefix}\n${page.text}`;
      const match = existingArticles.find(
        (a) =>
          a.content.startsWith(sourcePrefix) ||
          a.title.trim().toLowerCase() === page.title.trim().toLowerCase()
      );

      if (match) {
        const [upd] = await db
          .update(knowledgeArticles)
          .set({
            title: page.title,
            content: fullContent,
            updatedAt: new Date(),
          })
          .where(eq(knowledgeArticles.id, match.id))
          .returning();
        if (upd) updated.push(upd);
      } else {
        const [ins] = await db
          .insert(knowledgeArticles)
          .values({
            websiteId,
            title: page.title,
            content: fullContent,
            isActive: true,
          })
          .returning();
        if (ins) imported.push(ins);
      }
    }

    return NextResponse.json({
      imported,
      updated,
      skipped,
    });
  } catch (err) {
    console.error("POST /api/knowledge/import error:", err);
    return NextResponse.json(
      { error: "Failed to import website pages" },
      { status: 500 }
    );
  }
}
