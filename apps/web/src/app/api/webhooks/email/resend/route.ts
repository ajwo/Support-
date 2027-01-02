import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { eq, inArray } from "drizzle-orm";
import { db, websites, contacts, conversations, messages } from "@support/db";
import { getEmailTransport, ResendTransport } from "@support/email";
import { renderAutoResponderMessage } from "@/lib/auto-responder";
import { realtimeHub } from "@/lib/realtime";

function verifySvixSignature(
  rawBody: string,
  headers: Headers,
  secret: string
): boolean {
  const svixId = headers.get("svix-id");
  const svixTimestamp = headers.get("svix-timestamp");
  const svixSignature = headers.get("svix-signature");

  if (!svixId || !svixTimestamp || !svixSignature) {
    return false;
  }

  const tsNum = Number(svixTimestamp);
  if (!Number.isFinite(tsNum) || Math.abs(Date.now() / 1000 - tsNum) > 300) {
    return false;
  }

  const secretBytes = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const signedContent = `${svixId}.${svixTimestamp}.${rawBody}`;
  const expectedSig = crypto
    .createHmac("sha256", secretBytes)
    .update(signedContent)
    .digest("base64");

  const expectedBuf = Buffer.from(expectedSig, "utf8");
  const signatures = svixSignature.split(" ");
  for (const entry of signatures) {
    const [version, sig] = entry.split(",", 2);
    if (version !== "v1" || !sig) continue;
    const sigBuf = Buffer.from(sig, "utf8");
    if (
      sigBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(sigBuf, expectedBuf)
    ) {
      return true;
    }
  }
  return false;
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const webhookSecret = process.env.RESEND_WEBHOOK_SECRET;
    if (webhookSecret && !verifySvixSignature(rawBody, req.headers, webhookSecret)) {
      return NextResponse.json({ error: "Invalid webhook signature" }, { status: 401 });
    }

    const payload = JSON.parse(rawBody) as {
      type?: string;
      data?: Record<string, unknown>;
    };

    if (payload.type && payload.type !== "email.received") {
      return NextResponse.json({ ok: true, ignored: payload.type });
    }

    let emailData: Record<string, unknown> = payload.data ?? (payload as Record<string, unknown>);

    // Resend email.received webhooks omit body/headers; fetch full received email if needed
    const emailId = typeof emailData.email_id === "string" ? emailData.email_id : null;
    if (emailId && emailData.text == null && emailData.html == null) {
      if (!process.env.RESEND_API_KEY) {
        console.warn(
          "[Resend Webhook] RESEND_API_KEY is not set; cannot fetch email body for",
          emailId
        );
      } else {
        const fetchRes = await fetch(
          `https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`,
          {
            headers: {
              Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
            },
          }
        );
        if (fetchRes.ok) {
          const full = (await fetchRes.json()) as Record<string, unknown>;
          const unwrapped =
            full.data && typeof full.data === "object"
              ? (full.data as Record<string, unknown>)
              : full;
          emailData = { ...emailData, ...unwrapped };
        } else {
          console.warn(
            `[Resend Webhook] Failed to fetch received email ${emailId}: ${fetchRes.status} ${fetchRes.statusText}`
          );
        }
      }
    }

    const transport = new ResendTransport();
    const inbound = await transport.parseInboundWebhook(emailData);
    if (!inbound.fromEmail) {
      return NextResponse.json({ error: "Missing sender email" }, { status: 400 });
    }

    // Deduplicate webhook retries by RFC Message-ID
    if (inbound.messageId) {
      const [existingMsg] = await db
        .select({ id: messages.id })
        .from(messages)
        .where(eq(messages.emailMessageId, inbound.messageId))
        .limit(1);
      if (existingMsg) {
        return NextResponse.json({ ok: true, duplicate: true });
      }
    }

    // Match destination website by inboundEmail or supportEmail
    const allWebsites = await db.select().from(websites);
    if (allWebsites.length === 0) {
      return NextResponse.json({ error: "No websites configured" }, { status: 404 });
    }

    const toSet = new Set(inbound.toEmails.map((e) => e.toLowerCase()));
    const toDomains = new Set(
      inbound.toEmails
        .map((e) => e.split("@")[1]?.toLowerCase())
        .filter((d): d is string => Boolean(d))
    );
    const matchedByExact = allWebsites.find(
      (w) =>
        (w.inboundEmail && toSet.has(w.inboundEmail.toLowerCase())) ||
        toSet.has(w.supportEmail.toLowerCase())
    );
    const matchedByDomain =
      matchedByExact ??
      allWebsites.find((w) => {
        const siteDomain = w.domain.replace(/^www\./i, "").toLowerCase();
        const supportDomain = w.supportEmail.split("@")[1]?.toLowerCase();
        return toDomains.has(siteDomain) || (supportDomain ? toDomains.has(supportDomain) : false);
      });
    if (!matchedByDomain) {
      console.warn(
        "[Resend Webhook] No website matched recipients:",
        inbound.toEmails,
        "falling back to",
        allWebsites[0]?.name
      );
    }
    const matchedWebsite = matchedByDomain ?? allWebsites[0];

    const normalizedFrom = inbound.fromEmail.toLowerCase();
    const now = new Date();

    // Find or create contact
    let [contact] = await db
      .select()
      .from(contacts)
      .where(eq(contacts.email, normalizedFrom))
      .limit(1);

    if (!contact) {
      [contact] = await db
        .insert(contacts)
        .values({
          email: normalizedFrom,
          name: inbound.fromName ?? null,
          lastSeenAt: now,
        })
        .returning();
    } else {
      if (contact.isBlocked) {
        return NextResponse.json({ ok: true, blocked: true });
      }
      [contact] = await db
        .update(contacts)
        .set({
          lastSeenAt: now,
          ...(contact.name ? {} : { name: inbound.fromName ?? null }),
        })
        .where(eq(contacts.id, contact.id))
        .returning();
    }

    // Thread matching: In-Reply-To / References -> [#ticketNumber] -> new conversation
    let conversationId: string | null = null;
    const candidateIds = [
      ...(inbound.inReplyTo ? [inbound.inReplyTo] : []),
      ...inbound.references,
    ].filter(Boolean);

    if (candidateIds.length > 0) {
      const [refMsg] = await db
        .select({ conversationId: messages.conversationId })
        .from(messages)
        .where(inArray(messages.emailMessageId, candidateIds))
        .limit(1);
      if (refMsg) {
        conversationId = refMsg.conversationId;
      }
    }

    if (!conversationId && inbound.subject) {
      const ticketMatch = inbound.subject.match(/\[#(\d+)\]/);
      if (ticketMatch) {
        const ticketNum = Number(ticketMatch[1]);
        if (Number.isFinite(ticketNum)) {
          const [convByTicket] = await db
            .select({ id: conversations.id })
            .from(conversations)
            .where(eq(conversations.ticketNumber, ticketNum))
            .limit(1);
          if (convByTicket) {
            conversationId = convByTicket.id;
          }
        }
      }
    }

    let isNewConversation = false;
    let createdConv: typeof conversations.$inferSelect | null = null;

    if (!conversationId) {
      isNewConversation = true;
      [createdConv] = await db
        .insert(conversations)
        .values({
          websiteId: matchedWebsite.id,
          contactId: contact.id,
          channel: "email",
          status: "open",
          priority: "normal",
          subject: inbound.subject || "(no subject)",
          lastMessageAt: now,
        })
        .returning();
      conversationId = createdConv.id;
    } else {
      const [existingConv] = await db
        .select()
        .from(conversations)
        .where(eq(conversations.id, conversationId))
        .limit(1);

      const nextStatus = "open" as const;

      await db
        .update(conversations)
        .set({
          status: nextStatus,
          lastMessageAt: now,
          updatedAt: now,
        })
        .where(eq(conversations.id, conversationId));

      if (existingConv && existingConv.status !== "open") {
        realtimeHub.broadcastToConversation(conversationId, {
          type: "conversation:updated",
          conversationId,
          status: "open",
        });
      }
    }

    const htmlFallback = inbound.htmlBody
      ? inbound.htmlBody
          .replace(/<head[\s\S]*?<\/head>/gi, " ")
          .replace(/<style[\s\S]*?<\/style>/gi, " ")
          .replace(/<script[\s\S]*?<\/script>/gi, " ")
          .replace(/<[^>]+>/g, " ")
          .replace(/&nbsp;/gi, " ")
          .replace(/&amp;/gi, "&")
          .replace(/&lt;/gi, "<")
          .replace(/&gt;/gi, ">")
          .replace(/&quot;/gi, '"')
          .replace(/&#39;|&apos;/gi, "'")
          .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
          .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
            String.fromCharCode(parseInt(hex, 16))
          )
          .replace(/\s+/g, " ")
          .trim()
      : "";

    const bodyText =
      inbound.strippedReplyText?.trim() ||
      inbound.textBody?.trim() ||
      htmlFallback ||
      "(empty email)";

    const [createdMsg] = await db
      .insert(messages)
      .values({
        conversationId,
        senderType: "contact",
        senderId: contact.id,
        bodyText,
        bodyHtml: inbound.htmlBody ?? null,
        isInternalNote: false,
        emailMessageId: inbound.messageId ?? null,
        inReplyTo: inbound.inReplyTo ?? null,
        attachments: [],
      })
      .returning();

    if (isNewConversation && createdConv) {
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
            id: matchedWebsite.id,
            name: matchedWebsite.name,
            domain: matchedWebsite.domain,
            supportEmail: matchedWebsite.supportEmail,
            labelName: matchedWebsite.labelName,
            labelColor: matchedWebsite.labelColor,
            iconUrl: matchedWebsite.iconUrl,
          },
          contact: {
            id: contact.id,
            name: contact.name,
            email: contact.email,
            countryCode: contact.countryCode,
            isStarred: contact.isStarred,
            hasWarning: contact.hasWarning,
            notes: contact.notes,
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
    }

    realtimeHub.broadcastToConversation(conversationId, {
      type: "message:new",
      conversationId,
      message: {
        id: createdMsg.id,
        senderType: "contact",
        senderName: contact.name || contact.email || "Customer",
        bodyText: createdMsg.bodyText,
        bodyHtml: createdMsg.bodyHtml,
        isInternalNote: false,
        createdAt: createdMsg.createdAt.toISOString(),
      },
    });

    if (
      isNewConversation &&
      createdConv &&
      matchedWebsite.autoResponderEnabled &&
      normalizedFrom !== matchedWebsite.supportEmail.toLowerCase() &&
      normalizedFrom !== matchedWebsite.inboundEmail?.toLowerCase() &&
      !/^(no-?reply|mailer-daemon|postmaster|bounces)/i.test(normalizedFrom)
    ) {
      try {
        const rendered = renderAutoResponderMessage(
          matchedWebsite.autoResponderMessage,
          {
            ticketNumber: createdConv.ticketNumber,
            customerName: contact.name,
            websiteName: matchedWebsite.name,
            supportEmail: matchedWebsite.supportEmail,
            subject: createdConv.subject,
          }
        );

        const transport = getEmailTransport(matchedWebsite.emailProviderOverride);
        const fromAddress =
          process.env.EMAIL_FROM_OVERRIDE ||
          `${matchedWebsite.name} <${matchedWebsite.supportEmail}>`;
        const replyToAddress =
          matchedWebsite.inboundEmail || matchedWebsite.supportEmail;
        const rawSubj = createdConv.subject || "Support Request";
        const subjWithRe = /^re:/i.test(rawSubj) ? rawSubj : `Re: ${rawSubj}`;
        const autoSubject = subjWithRe.includes(`[#${createdConv.ticketNumber}]`)
          ? subjWithRe
          : `${subjWithRe} [#${createdConv.ticketNumber}]`;

        const sendResult = await transport.send({
          from: fromAddress,
          to: [normalizedFrom],
          replyTo: replyToAddress,
          subject: autoSubject,
          text: rendered.text,
          html: rendered.html,
          inReplyTo: inbound.messageId ?? undefined,
          references: inbound.messageId ? [inbound.messageId] : undefined,
        });

        const [autoMsg] = await db
          .insert(messages)
          .values({
            conversationId,
            senderType: "system",
            senderId: null,
            bodyText: rendered.text,
            bodyHtml: rendered.html,
            isInternalNote: false,
            emailMessageId: sendResult.rfcMessageId ?? null,
            inReplyTo: inbound.messageId ?? null,
            attachments: [],
          })
          .returning();

        realtimeHub.broadcastToConversation(conversationId, {
          type: "message:new",
          conversationId,
          message: {
            id: autoMsg.id,
            senderType: "system",
            senderName: `${matchedWebsite.name} Auto-Responder`,
            bodyText: autoMsg.bodyText,
            bodyHtml: autoMsg.bodyHtml,
            isInternalNote: false,
            createdAt: autoMsg.createdAt.toISOString(),
          },
        });
      } catch (autoErr) {
        console.error("[Resend Webhook] Auto-responder send failed:", autoErr);
      }
    }

    return NextResponse.json({
      ok: true,
      conversationId,
      messageId: createdMsg.id,
      isNewConversation,
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    console.error("[Resend Webhook Error]", err);
    return NextResponse.json(
      { error: "Failed to process inbound email", detail },
      { status: 500 }
    );
  }
}
