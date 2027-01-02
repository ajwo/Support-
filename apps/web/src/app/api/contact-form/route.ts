import { NextRequest, NextResponse } from "next/server";
import { db, websites, contacts, conversations, messages } from "@support/db";
import { getEmailTransport } from "@support/email";
import { eq } from "drizzle-orm";
import { renderAutoResponderMessage } from "@/lib/auto-responder";
import { realtimeHub } from "@/lib/realtime";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      siteKey?: string;
      name?: string;
      email?: string;
      subject?: string;
      message?: string;
      pageUrl?: string;
      website_hp?: string;
    };

    // Honeypot check
    if (body.website_hp && body.website_hp.trim() !== "") {
      return NextResponse.json(
        { ok: true, ticketNumber: 0 },
        { headers: CORS_HEADERS }
      );
    }

    const siteKey = body.siteKey?.trim();
    const email = body.email?.trim().toLowerCase();
    const messageText = body.message?.trim();
    const name = body.name?.trim() || null;
    const subject =
      body.subject?.trim() || "Support Request from Contact Form";

    if (!siteKey || !email || !messageText) {
      return NextResponse.json(
        { error: "siteKey, email, and message are required" },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json(
        { error: "Please enter a valid email address" },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const [site] = await db
      .select()
      .from(websites)
      .where(eq(websites.siteKey, siteKey))
      .limit(1);

    if (!site) {
      return NextResponse.json(
        { error: "Invalid siteKey" },
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const detectedCountry =
      req.headers.get("cf-ipcountry") ||
      req.headers.get("x-vercel-ip-country") ||
      req.headers.get("x-country-code") ||
      null;
    const validCountry =
      detectedCountry && /^[A-Za-z]{2}$/.test(detectedCountry) && detectedCountry.toUpperCase() !== "XX"
        ? detectedCountry.toUpperCase()
        : null;

    const now = new Date();
    let [contact] = await db
      .select()
      .from(contacts)
      .where(eq(contacts.email, email))
      .limit(1);

    if (!contact) {
      [contact] = await db
        .insert(contacts)
        .values({
          email,
          name,
          countryCode: validCountry,
          customAttributes: body.pageUrl ? { lastPageUrl: body.pageUrl } : {},
          lastSeenAt: now,
        })
        .returning();
    } else {
      if (contact.isBlocked) {
        return NextResponse.json(
          { ok: true, ticketNumber: 0 },
          { headers: CORS_HEADERS }
        );
      }
      const existingAttrs =
        (contact.customAttributes as Record<string, unknown> | null) ?? {};
      [contact] = await db
        .update(contacts)
        .set({
          lastSeenAt: now,
          ...(contact.name || !name ? {} : { name }),
          ...(contact.countryCode || !validCountry
            ? {}
            : { countryCode: validCountry }),
          ...(body.pageUrl
            ? { customAttributes: { ...existingAttrs, lastPageUrl: body.pageUrl } }
            : {}),
        })
        .where(eq(contacts.id, contact.id))
        .returning();
    }

    const [createdConv] = await db
      .insert(conversations)
      .values({
        websiteId: site.id,
        contactId: contact.id,
        channel: "email",
        status: "open",
        priority: "normal",
        subject,
        lastMessageAt: now,
      })
      .returning();

    const bodyHtml = `<p>${escapeHtml(messageText).replace(/\r?\n/g, "<br />")}</p>`;
    const [createdMsg] = await db
      .insert(messages)
      .values({
        conversationId: createdConv.id,
        senderType: "contact",
        senderId: contact.id,
        bodyText: messageText,
        bodyHtml,
        isInternalNote: false,
        attachments: [],
      })
      .returning();

    realtimeHub.broadcastToAgents({
      type: "conversation:new",
      conversation: {
        id: createdConv.id,
        ticketNumber: createdConv.ticketNumber,
        channel: createdConv.channel,
        status: createdConv.status,
        priority: createdConv.priority,
        aiActive: createdConv.aiActive,
        subject: createdConv.subject,
        lastMessageAt: createdConv.lastMessageAt.toISOString(),
        createdAt: createdConv.createdAt.toISOString(),
        website: {
          id: site.id,
          name: site.name,
          domain: site.domain,
          supportEmail: site.supportEmail,
          labelName: site.labelName,
          labelColor: site.labelColor,
          iconUrl: site.iconUrl,
          orderConfig: site.orderConfig,
        },
        contact: {
          id: contact.id,
          name: contact.name,
          email: contact.email,
          countryCode: contact.countryCode,
          isStarred: contact.isStarred,
          hasWarning: contact.hasWarning,
          notes: contact.notes,
          customAttributes: contact.customAttributes ?? undefined,
        },
        assignedAgent: null,
        tags: [],
        messages: [
          {
            id: createdMsg.id,
            senderType: "contact",
            senderName: contact.name || contact.email || "Customer",
            bodyText: createdMsg.bodyText,
            bodyHtml: createdMsg.bodyHtml,
            isInternalNote: false,
            createdAt: createdMsg.createdAt.toISOString(),
          },
        ],
      },
    });

    if (
      site.autoResponderEnabled &&
      email !== site.supportEmail.toLowerCase() &&
      email !== site.inboundEmail?.toLowerCase() &&
      !/^(no-?reply|mailer-daemon|postmaster|bounces)/i.test(email)
    ) {
      try {
        const rendered = renderAutoResponderMessage(site.autoResponderMessage, {
          ticketNumber: createdConv.ticketNumber,
          customerName: contact.name,
          websiteName: site.name,
          supportEmail: site.supportEmail,
          subject: createdConv.subject,
        });
        const transport = getEmailTransport(site.emailProviderOverride);
        const fromAddress =
          process.env.EMAIL_FROM_OVERRIDE ||
          `${site.name} <${site.supportEmail}>`;
        const replyToAddress = site.inboundEmail || site.supportEmail;
        const autoSubject = `Re: ${subject} [#${createdConv.ticketNumber}]`;

        const sendResult = await transport.send({
          from: fromAddress,
          to: [email],
          replyTo: replyToAddress,
          subject: autoSubject,
          text: rendered.text,
          html: rendered.html,
        });

        await db.insert(messages).values({
          conversationId: createdConv.id,
          senderType: "system",
          senderId: null,
          bodyText: rendered.text,
          bodyHtml: rendered.html,
          isInternalNote: false,
          emailMessageId: sendResult.rfcMessageId ?? null,
          attachments: [],
        });
      } catch (autoErr) {
        console.error("[Contact Form] Auto-responder send failed:", autoErr);
      }
    }

    return NextResponse.json(
      {
        ok: true,
        ticketNumber: createdConv.ticketNumber,
      },
      { headers: CORS_HEADERS }
    );
  } catch (err) {
    console.error("POST /api/contact-form error:", err);
    return NextResponse.json(
      { error: "Failed to submit support request" },
      { status: 500, headers: CORS_HEADERS }
    );
  }
}
