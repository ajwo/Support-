import { NextRequest, NextResponse } from "next/server";
import { db, contacts, websites } from "@support/db";
import { eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import {
  BIGQUERY_SUMMARY_VERSION,
  fetchCustomerOrderSummary,
  isBigQueryConfigured,
  resolveBigQueryDataset,
  type CustomerOrderSummary,
} from "@/lib/bigquery";

const CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await context.params;
    const body = (await req.json().catch(() => ({}))) as {
      force?: boolean;
      websiteId?: string;
    };

    const [contact] = await db
      .select()
      .from(contacts)
      .where(eq(contacts.id, id))
      .limit(1);

    if (!contact) {
      return NextResponse.json({ error: "Contact not found" }, { status: 404 });
    }

    const existingAttrs =
      (contact.customAttributes as Record<string, unknown> | null) ?? {};
    const existingSummary = existingAttrs.orderSummary as
      | CustomerOrderSummary
      | undefined;

    if (!contact.email?.trim()) {
      return NextResponse.json({
        configured: isBigQueryConfigured(),
        summary: null,
        cached: false,
      });
    }

    let site:
      | {
          name: string;
          domain: string;
          orderConfig: { enabled?: boolean; dataset?: string } | null;
        }
      | undefined;
    if (body.websiteId) {
      const [foundSite] = await db
        .select({
          name: websites.name,
          domain: websites.domain,
          orderConfig: websites.orderConfig,
        })
        .from(websites)
        .where(eq(websites.id, body.websiteId))
        .limit(1);
      if (foundSite) site = foundSite;
    }

    if (site && site.orderConfig?.enabled === false) {
      return NextResponse.json({
        configured: isBigQueryConfigured(),
        enabled: false,
        summary: null,
        cached: false,
      });
    }

    const dataset = resolveBigQueryDataset(site);

    if (
      !body.force &&
      existingSummary &&
      existingSummary.queryVersion === BIGQUERY_SUMMARY_VERSION &&
      existingSummary.dataset === dataset &&
      existingSummary.syncedAt
    ) {
      const ageMs = Date.now() - new Date(existingSummary.syncedAt).getTime();
      if (Number.isFinite(ageMs) && ageMs < CACHE_TTL_MS) {
        return NextResponse.json({
          configured: isBigQueryConfigured(),
          summary: existingSummary,
          cached: true,
        });
      }
    }

    if (!isBigQueryConfigured()) {
      return NextResponse.json({
        configured: false,
        summary: existingSummary ?? null,
        cached: Boolean(existingSummary),
      });
    }

    const summary = await fetchCustomerOrderSummary(contact.email, dataset);
    if (!summary) {
      return NextResponse.json({
        configured: false,
        summary: existingSummary ?? null,
        cached: Boolean(existingSummary),
      });
    }

    await db
      .update(contacts)
      .set({
        customAttributes: {
          ...existingAttrs,
          orderSummary: summary,
        },
      })
      .where(eq(contacts.id, contact.id));

    return NextResponse.json({
      configured: true,
      summary,
      cached: false,
    });
  } catch (err) {
    console.error("POST /api/contacts/[id]/order-summary error:", err);
    return NextResponse.json(
      { error: "Failed to fetch BigQuery order summary" },
      { status: 500 }
    );
  }
}
