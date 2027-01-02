import { NextRequest, NextResponse } from "next/server";
import { db, conversations, messages, websites, contacts, type MessageAttachment } from "@support/db";
import { and, asc, desc, eq, isNotNull } from "drizzle-orm";
import { getEmailTransport } from "@support/email";
import { realtimeHub } from "@/lib/realtime";
import { getCurrentUser } from "@/lib/auth";
import { sanitizeRichHtml } from "@/lib/sanitize";
import { formatSignatureForEmail } from "@/lib/signature";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const rows = await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, id))
      .orderBy(asc(messages.createdAt));

    return NextResponse.json({ messages: rows });
  } catch (error) {
    console.error("GET /api/conversations/[id]/messages error:", error);
    return NextResponse.json({ error: "Failed to load messages" }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const currentUser = await getCurrentUser();
    const { id } = await context.params;
    const body = (await req.json()) as {
      bodyText?: string;
      bodyHtml?: string;
      attachments?: MessageAttachment[];
      isInternalNote?: boolean;
      senderId?: string;
    };

    const safeAttachments: MessageAttachment[] = Array.isArray(body.attachments)
      ? body.attachments.slice(0, 5).filter(
          (a) =>
            a &&
            typeof a.filename === "string" &&
            typeof a.url === "string" &&
            a.url.startsWith("data:")
        )
      : [];

    const finalBodyText =
      body.bodyText?.trim() ||
      (safeAttachments.length > 0
        ? `Sent attachment: ${safeAttachments.map((a) => a.filename).join(", ")}`
        : "");

    if (!finalBodyText) {
      return NextResponse.json({ error: "bodyText is required" }, { status: 400 });
    }

    const sanitizedHtml = body.bodyHtml?.trim()
      ? sanitizeRichHtml(body.bodyHtml)
      : null;

    const senderId = currentUser?.id ?? body.senderId ?? null;
    const senderName = currentUser ? currentUser.chatName || currentUser.name : "Agent";

    const [created] = await db
      .insert(messages)
      .values({
        conversationId: id,
        senderType: "agent",
        senderId,
        bodyText: finalBodyText,
        bodyHtml: sanitizedHtml,
        attachments: safeAttachments,
        isInternalNote: Boolean(body.isInternalNote),
      })
      .returning();

    const now = new Date();
    const [updatedConv] = await db
      .update(conversations)
      .set({
        lastMessageAt: now,
        updatedAt: now,
        ...(body.isInternalNote ? {} : { aiActive: false }),
      })
      .where(eq(conversations.id, id))
      .returning();

    let nextStatus = updatedConv?.status;
    if (!body.isInternalNote && updatedConv?.channel === "email" && updatedConv.status !== "pending") {
      await db
        .update(conversations)
        .set({ status: "pending", updatedAt: now })
        .where(eq(conversations.id, id));
      nextStatus = "pending";
      realtimeHub.broadcastToConversation(id, {
        type: "conversation:updated",
        conversationId: id,
        status: "pending",
      });
    }

    const event = {
      type: "message:new" as const,
      conversationId: id,
      message: {
        id: created.id,
        senderType: created.senderType,
        senderName,
        bodyText: created.bodyText,
        bodyHtml: created.bodyHtml,
        attachments: created.attachments,
        isInternalNote: created.isInternalNote,
        createdAt: created.createdAt.toISOString(),
      },
    };

    if (created.isInternalNote) {
      realtimeHub.broadcastToAgents(event);
    } else {
      realtimeHub.cancelHandoffFollowup(id);
      realtimeHub.broadcastToConversation(id, event);
    }

    // Send outbound email if this is an email ticket or offline web_chat visitor
    let emailSendError: string | null = null;
    if (!created.isInternalNote && updatedConv) {
      try {
        const conv = updatedConv;

        if (!conv.firstResponseAt) {
          await db
            .update(conversations)
            .set({ firstResponseAt: now })
            .where(eq(conversations.id, id));
        }
          const isEmailChannel = conv.channel === "email";
          const isOfflineChat =
            conv.channel === "web_chat" && !realtimeHub.hasActiveVisitor(id);

          if (isEmailChannel || isOfflineChat) {
            const [[website], [contact]] = await Promise.all([
              db.select().from(websites).where(eq(websites.id, conv.websiteId)).limit(1),
              db.select().from(contacts).where(eq(contacts.id, conv.contactId)).limit(1),
            ]);

            if (website && contact?.email) {
              const [prevEmailMsg] = await db
                .select({ emailMessageId: messages.emailMessageId })
                .from(messages)
                .where(
                  and(
                    eq(messages.conversationId, id),
                    isNotNull(messages.emailMessageId)
                  )
                )
                .orderBy(desc(messages.createdAt))
                .limit(1);

              const transport = getEmailTransport(website.emailProviderOverride);
              const fromAddress =
                process.env.EMAIL_FROM_OVERRIDE ||
                `${website.name} <${website.supportEmail}>`;
              const replyToAddress = website.inboundEmail || website.supportEmail;
              const baseSubject =
                conv.subject || `Support Conversation with ${website.name}`;
              const subject = baseSubject.includes(`[#${conv.ticketNumber}]`)
                ? baseSubject
                : `${baseSubject} [#${conv.ticketNumber}]`;

              const sig = formatSignatureForEmail(
                currentUser?.signature,
                `— ${senderName}, ${website.name}`
              );

              const emailAttachments = safeAttachments
                .map((att) => {
                  const commaIdx = att.url.indexOf(",");
                  if (commaIdx === -1) return null;
                  return {
                    filename: att.filename,
                    contentBase64: att.url.slice(commaIdx + 1),
                    contentType: att.contentType,
                  };
                })
                .filter((a): a is NonNullable<typeof a> => Boolean(a));

              const sendResult = await transport.send({
                from: fromAddress,
                to: [contact.email],
                replyTo: replyToAddress,
                subject,
                text: `${created.bodyText}\n\n${sig.text}`,
                html: sanitizedHtml
                  ? `${sanitizedHtml}<div style="margin-top:16px;color:#64748b;font-size:13px;">${sig.html}</div>`
                  : undefined,
                inReplyTo: prevEmailMsg?.emailMessageId ?? undefined,
                references: prevEmailMsg?.emailMessageId
                  ? [prevEmailMsg.emailMessageId]
                  : undefined,
                attachments: emailAttachments.length > 0 ? emailAttachments : undefined,
              });

              const storedEmailId =
                sendResult.rfcMessageId || sendResult.providerMessageId;
              if (storedEmailId) {
                await db
                  .update(messages)
                  .set({ emailMessageId: storedEmailId })
                  .where(eq(messages.id, created.id));
              }
            }
          }
      } catch (emailErr) {
        console.warn("[Outbound Email Warning] Failed to send email reply:", emailErr);
        emailSendError =
          emailErr instanceof Error ? emailErr.message : "Failed to send outbound email";
      }
    }

    return NextResponse.json(
      {
        message: { ...created, senderName },
        emailSendError,
        conversationStatus: nextStatus,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/conversations/[id]/messages error:", error);
    return NextResponse.json({ error: "Failed to send message" }, { status: 500 });
  }
}
