import { NextRequest, NextResponse } from "next/server";
import { db, websites, type AiWebsiteConfig, type WidgetTheme } from "@support/db";
import { eq } from "drizzle-orm";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = (await req.json()) as {
      name?: string;
      domain?: string;
      supportEmail?: string;
      inboundEmail?: string | null;
      labelName?: string | null;
      labelColor?: string;
      widgetTheme?: Partial<WidgetTheme>;
      aiConfig?: Partial<AiWebsiteConfig>;
    };

    const [existing] = await db
      .select()
      .from(websites)
      .where(eq(websites.id, id));

    if (!existing) {
      return NextResponse.json({ error: "Website not found" }, { status: 404 });
    }

    const mergedTheme: WidgetTheme = {
      ...existing.widgetTheme,
      ...(body.widgetTheme ?? {}),
    };

    const mergedAiConfig: AiWebsiteConfig = {
      ...existing.aiConfig,
      ...(body.aiConfig ?? {}),
    };

    const nextLabelName =
      body.labelName === undefined
        ? existing.labelName
        : body.labelName?.trim() || null;

    const nextInboundEmail =
      body.inboundEmail === undefined
        ? existing.inboundEmail
        : body.inboundEmail?.trim().toLowerCase() || null;

    const [updated] = await db
      .update(websites)
      .set({
        name: body.name?.trim() || existing.name,
        domain: body.domain?.trim() || existing.domain,
        supportEmail: body.supportEmail?.trim() || existing.supportEmail,
        inboundEmail: nextInboundEmail,
        labelName: nextLabelName,
        labelColor: body.labelColor?.trim() || existing.labelColor,
        widgetTheme: mergedTheme,
        aiConfig: mergedAiConfig,
        updatedAt: new Date(),
      })
      .where(eq(websites.id, id))
      .returning();

    return NextResponse.json({ website: updated });
  } catch (error) {
    console.error("PATCH /api/websites/[id] error:", error);
    return NextResponse.json({ error: "Failed to update website" }, { status: 500 });
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const [deleted] = await db
      .delete(websites)
      .where(eq(websites.id, id))
      .returning({ id: websites.id });

    if (!deleted) {
      return NextResponse.json({ error: "Website not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true, id: deleted.id });
  } catch (error) {
    console.error("DELETE /api/websites/[id] error:", error);
    return NextResponse.json({ error: "Failed to delete website" }, { status: 500 });
  }
}
