import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, websites, contacts, conversations, messages } from "@support/db";
import { getEmailTransport } from "@support/email";
import { getCurrentUser } from "@/lib/auth";
import { realtimeHub } from "@/lib/realtime";

export async function POST(req: NextRequest) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await req.json()) as {
      websiteId?: string;
      toEmail?: string;
      customerName?: string;
      subject?: string;
      bodyText?: string;
    };

    const websiteId = body.websiteId?.trim();
    const toEmail = body.toEmail?.trim().toLowerCase();
    const customerName = body.customerName?.trim() || null;
    const subject = body.subject?.trim();
    const bodyText = body.bodyText?.trim();

    if (!websiteId || !toEmail || !subject || !bodyText) {
      return NextResponse.json(
        { error: "websiteId, toEmail, subject, and bodyText are required" },
        { status: 400 }
      );
    }

    const [website] = await db
      .select()
      .from(websites)
      .where(eq(websites.id, websiteId))
      .limit(1);

    if (!website) {
      return NextResponse.json({ error: "Website not found" }, { status: 404 });
    }

    const now = new Date();
    let [contact] = await db
      .select()
      .from(contacts)
      .where(eq(contacts.email, toEmail))
      .limit(1);

    if (!contact) {
      [contact] = await db
        .insert(contacts)
        .values({
          email: toEmail,
          name: customerName,
          lastSeenAt: now,
        })
        .returning();
    } else if (customerName && !contact.name) {
      [contact] = await db
        .update(contacts)
        .set({ name: customerName })
        .where(eq(contacts.id, contact.id))
        .returning();
    }

    const [createdConv] = await db
      .insert(conversations)
      .values({
        websiteId: website.id,
        contactId: contact.id,
        assignedAgentId: currentUser.id,
        channel: "email",
        status: "open",
        priority: "normal",
        subject,
        firstResponseAt: now,
        lastMessageAt: now,
      })
      .returning();

    const senderName = currentUser.chatName || currentUser.name;
    let emailMessageId: string | null = null;
    let emailSendError: string | null = null;

    try {
      const transport = getEmailTransport(website.emailProviderOverride);
      const fromAddress =
        process.env.EMAIL_FROM_OVERRIDE ||
        `${website.name} <${website.supportEmail}>`;
      const replyToAddress = website.inboundEmail || website.supportEmail;
      const fullSubject = subject.includes(`[#${createdConv.ticketNumber}]`)
        ? subject
        : `${subject} [#${createdConv.ticketNumber}]`;

      const signatureText =
        currentUser.signature?.trim() || `— ${senderName}, ${website.name}`;

      const sendResult = await transport.send({
        from: fromAddress,
        to: [toEmail],
        replyTo: replyToAddress,
        subject: fullSubject,
        text: `${bodyText}\n\n${signatureText}`,
      });
      emailMessageId = sendResult.rfcMessageId || sendResult.providerMessageId || null;
    } catch (err) {
      console.warn("[Compose Email Warning] Failed to send outbound email:", err);
      emailSendError =
        err instanceof Error ? err.message : "Failed to send via email provider";
    }

    const [createdMsg] = await db
      .insert(messages)
      .values({
        conversationId: createdConv.id,
        senderType: "agent",
        senderId: currentUser.id,
        bodyText,
        isInternalNote: false,
        emailMessageId,
        attachments: [],
      })
      .returning();

    const conversationPayload = {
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
        id: website.id,
        name: website.name,
        domain: website.domain,
        supportEmail: website.supportEmail,
        labelName: website.labelName,
        labelColor: website.labelColor,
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
      assignedAgent: {
        id: currentUser.id,
        name: currentUser.name,
      },
      tags: [],
      messages: [
        {
          id: createdMsg.id,
          senderType: "agent" as const,
          senderName,
          bodyText: createdMsg.bodyText,
          isInternalNote: false,
          createdAt: createdMsg.createdAt.toISOString(),
        },
      ],
    };

    realtimeHub.broadcastToAgents({
      type: "conversation:new",
      conversation: conversationPayload,
    });

    return NextResponse.json(
      {
        conversation: conversationPayload,
        emailSent: !emailSendError,
        emailSendError,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("POST /api/conversations/email error:", err);
    return NextResponse.json({ error: "Failed to compose email" }, { status: 500 });
  }
}
