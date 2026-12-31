import http from "node:http";
import next from "next";
import { WebSocketServer, type WebSocket } from "ws";
import { asc, eq } from "drizzle-orm";
import {
  db,
  bootstrapDatabase,
  aiHandoffEvents,
  contacts,
  conversations,
  messages,
  websites,
} from "@support/db";
import { getEmailTransport } from "@support/email";
import { realtimeHub } from "./src/lib/realtime";
// Gemini AI responder (bundled in Dockerfile runner stage)
import {
  generateChatAiResponse,
  generateHandoffTicketSummary,
  isGeminiConfigured,
} from "./src/lib/ai";

const dev = process.env.NODE_ENV !== "production";
const hostname = "0.0.0.0";
const port = Number(process.env.PORT ?? 3000);

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

async function createFollowupEmailTicketAndNotify(convId: string) {
  if (realtimeHub.hasHandoffTicketCreated(convId)) return;

  const [conv] = await db
    .select()
    .from(conversations)
    .where(eq(conversations.id, convId))
    .limit(1);
  if (!conv) return;

  const [[site], [contact], history] = await Promise.all([
    db.select().from(websites).where(eq(websites.id, conv.websiteId)).limit(1),
    db.select().from(contacts).where(eq(contacts.id, conv.contactId)).limit(1),
    db
      .select({
        senderType: messages.senderType,
        bodyText: messages.bodyText,
        isInternalNote: messages.isInternalNote,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .where(eq(messages.conversationId, conv.id))
      .orderBy(asc(messages.createdAt)),
  ]);

  if (!site || !contact) return;
  if (history.some((m) => m.senderType === "agent")) {
    realtimeHub.cancelHandoffFollowup(convId);
    return;
  }

  realtimeHub.markHandoffTicketCreated(convId);

  const { subject, summary } = await generateHandoffTicketSummary({
    websiteName: site.name,
    contactName: contact.name,
    contactEmail: contact.email,
    history,
  });

  const transcriptLines = history
    .filter((m) => !m.isInternalNote)
    .map((m) => {
      const who =
        m.senderType === "contact"
          ? contact.name || contact.email || "Customer"
          : m.senderType === "ai"
          ? site.aiConfig?.personaName || "AI Assistant"
          : "System";
      return `${who}: ${m.bodyText}`;
    })
    .join("\n");

  const now = new Date();
  const ticketSubject = `Chat Follow-up: ${subject}`;
  const ticketBody = `AI Summary:\n${summary}\n\n--- Live Chat #${conv.ticketNumber} Transcript ---\n${transcriptLines}`;

  const [emailConv] = await db
    .insert(conversations)
    .values({
      websiteId: site.id,
      contactId: contact.id,
      channel: "email",
      status: "open",
      priority: "normal",
      aiActive: false,
      subject: ticketSubject,
      lastMessageAt: now,
    })
    .returning();

  const [ticketMsg] = await db
    .insert(messages)
    .values({
      conversationId: emailConv.id,
      senderType: "contact",
      senderId: contact.id,
      bodyText: ticketBody,
      isInternalNote: false,
    })
    .returning();

  realtimeHub.broadcastToAgents({
    type: "conversation:new",
    conversation: {
      id: emailConv.id,
      ticketNumber: emailConv.ticketNumber,
      channel: emailConv.channel,
      status: emailConv.status,
      priority: emailConv.priority,
      aiActive: emailConv.aiActive,
      subject: emailConv.subject,
      lastMessageAt: emailConv.lastMessageAt.toISOString(),
      website: {
        id: site.id,
        name: site.name,
        domain: site.domain,
        supportEmail: site.supportEmail,
        labelName: site.labelName,
        labelColor: site.labelColor,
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
          id: ticketMsg.id,
          senderType: ticketMsg.senderType,
          bodyText: ticketMsg.bodyText,
          attachments: ticketMsg.attachments,
          isInternalNote: ticketMsg.isInternalNote,
          createdAt: ticketMsg.createdAt.toISOString(),
        },
      ],
    },
  });

  // Send email confirmation to customer if we have their email address
  if (contact.email) {
    try {
      const transport = getEmailTransport(site.emailProviderOverride);
      const fromAddress =
        process.env.EMAIL_FROM_OVERRIDE || `${site.name} <${site.supportEmail}>`;
      const replyToAddress = site.inboundEmail || site.supportEmail;
      const fullSubject = `${ticketSubject} [#${emailConv.ticketNumber}]`;
      const customerEmailText = `Hi ${
        contact.name || "there"
      },\n\nSorry we couldn't connect you with an agent on live chat right away. We've created support ticket #${
        emailConv.ticketNumber
      } with a summary of your request and our team will reply to you here as soon as possible.\n\nSummary:\n${summary}\n\n— ${
        site.name
      } Support`;

      await transport.send({
        from: fromAddress,
        to: [contact.email],
        replyTo: replyToAddress,
        subject: fullSubject,
        text: customerEmailText,
      });
    } catch (emailErr) {
      console.error("[ai] Failed to send handoff confirmation email:", emailErr);
    }
  }

  // Post follow-up message in the live chat
  const chatFollowupText = `Sorry, an agent can't be contacted at this time. I've created email ticket #${emailConv.ticketNumber} with a summary of your conversation${
    contact.email ? ` and our team will follow up with you at ${contact.email}` : ""
  }.`;

  const [followupMsg] = await db
    .insert(messages)
    .values({
      conversationId: conv.id,
      senderType: "ai",
      bodyText: chatFollowupText,
      isInternalNote: false,
    })
    .returning();

  const chatNow = new Date();
  await db
    .update(conversations)
    .set({ lastMessageAt: chatNow, updatedAt: chatNow })
    .where(eq(conversations.id, conv.id));

  realtimeHub.broadcastToConversation(conv.id, {
    type: "message:new",
    conversationId: conv.id,
    message: {
      id: followupMsg.id,
      senderType: followupMsg.senderType,
      senderName: site.aiConfig?.personaName || "Support Assistant",
      bodyText: followupMsg.bodyText,
      attachments: followupMsg.attachments,
      isInternalNote: false,
      createdAt: followupMsg.createdAt.toISOString(),
    },
  });
}

async function autoCloseVisitorChat(convId: string, force = false) {
  try {
    if (!force && realtimeHub.hasActiveVisitor(convId)) return;

    const [conv] = await db
      .select({
        id: conversations.id,
        channel: conversations.channel,
        status: conversations.status,
      })
      .from(conversations)
      .where(eq(conversations.id, convId))
      .limit(1);

    if (!conv || conv.channel !== "web_chat") return;
    if (conv.status !== "open" && conv.status !== "pending") return;

    const now = new Date();
    await db
      .update(conversations)
      .set({ status: "closed", resolvedAt: now, updatedAt: now })
      .where(eq(conversations.id, conv.id));

    realtimeHub.broadcastToConversation(conv.id, {
      type: "conversation:updated",
      conversationId: conv.id,
      status: "closed",
    });
  } catch (err) {
    console.error("[ws] Failed to auto-close visitor chat:", err);
  }
}

async function main() {
  if (process.env.DATABASE_URL) {
    bootstrapDatabase().catch((err) => {
      console.error("[server] Database bootstrap error:", err);
    });
  }

  await app.prepare();

  const server = http.createServer((req, res) => {
    handle(req, res);
  });

  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    if (url.pathname === "/ws") {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit("connection", ws, req);
      });
    } else {
      socket.destroy();
    }
  });

  const siteKeyToIdCache = new Map<string, string>();

  wss.on("connection", (ws: WebSocket) => {
    ws.on("message", async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type: string;
          conversationId?: string;
          siteKey?: string;
          visitorId?: string;
          senderType?: "contact" | "agent";
          bodyText?: string;
          attachments?: Array<{
            id: string;
            filename: string;
            contentType: string;
            size: number;
            url: string;
          }>;
          isTyping?: boolean;
          agentId?: string;
          agentName?: string;
          isViewing?: boolean;
        };

        if (msg.type === "agent:subscribe") {
          realtimeHub.addAgent(ws);
          ws.send(JSON.stringify({ type: "subscribed", role: "agent" }));
          ws.send(
            JSON.stringify({
              type: "presence:counts",
              ...realtimeHub.getPresenceSnapshot(),
            })
          );
          return;
        }

        if (msg.type === "visitor:presence" && msg.siteKey && msg.visitorId) {
          let websiteId = siteKeyToIdCache.get(msg.siteKey);
          if (!websiteId) {
            const [site] = await db
              .select({ id: websites.id })
              .from(websites)
              .where(eq(websites.siteKey, msg.siteKey))
              .limit(1);
            if (site) {
              websiteId = site.id;
              siteKeyToIdCache.set(msg.siteKey, websiteId);
            }
          }
          if (websiteId) {
            realtimeHub.registerVisitorPresence(websiteId, msg.visitorId, ws);
          }
          return;
        }

        if (msg.type === "visitor:subscribe" && msg.conversationId) {
          realtimeHub.joinConversation(msg.conversationId, ws);
          ws.send(
            JSON.stringify({
              type: "subscribed",
              role: "visitor",
              conversationId: msg.conversationId,
            })
          );
          return;
        }

        if (msg.type === "visitor:leave" && msg.conversationId) {
          realtimeHub.cancelAutoClose(msg.conversationId);
          await autoCloseVisitorChat(msg.conversationId, true);
          return;
        }

        if (
          msg.type === "conversation:viewing" &&
          msg.conversationId &&
          msg.agentId &&
          msg.agentName
        ) {
          realtimeHub.broadcastToAgents({
            type: "conversation:viewing",
            conversationId: msg.conversationId,
            agentId: msg.agentId,
            agentName: msg.agentName,
            isViewing: Boolean(msg.isViewing),
          });
          return;
        }

        if (msg.type === "typing" && msg.conversationId && msg.senderType) {
          const event = {
            type: "typing" as const,
            conversationId: msg.conversationId,
            senderType: msg.senderType,
            isTyping: Boolean(msg.isTyping),
            agentId: msg.agentId,
            agentName: msg.agentName,
          };
          if (msg.senderType === "contact") {
            realtimeHub.broadcastToAgents(event);
          } else {
            realtimeHub.broadcastToVisitorsOnly(msg.conversationId, event);
            realtimeHub.broadcastToAgents(event);
          }
          return;
        }

        const safeAttachments = Array.isArray(msg.attachments)
          ? msg.attachments
              .slice(0, 5)
              .filter(
                (a) =>
                  a &&
                  typeof a.filename === "string" &&
                  typeof a.url === "string" &&
                  a.url.startsWith("data:")
              )
          : [];

        const finalBodyText =
          msg.bodyText?.trim() ||
          (safeAttachments.length > 0
            ? `Sent attachment: ${safeAttachments.map((a) => a.filename).join(", ")}`
            : "");

        if (msg.type === "visitor:message" && msg.conversationId && finalBodyText) {
          const [conv] = await db
            .select()
            .from(conversations)
            .where(eq(conversations.id, msg.conversationId));

          if (!conv) return;
          realtimeHub.cancelAutoClose(conv.id);

          const [created] = await db
            .insert(messages)
            .values({
              conversationId: conv.id,
              senderType: "contact",
              senderId: conv.contactId,
              bodyText: finalBodyText,
              attachments: safeAttachments,
              isInternalNote: false,
            })
            .returning();

          const now = new Date();
          await db
            .update(conversations)
            .set({ lastMessageAt: now, updatedAt: now, status: "open" })
            .where(eq(conversations.id, conv.id));

          realtimeHub.broadcastToConversation(conv.id, {
            type: "message:new",
            conversationId: conv.id,
            message: {
              id: created.id,
              senderType: created.senderType,
              bodyText: created.bodyText,
              attachments: created.attachments,
              isInternalNote: created.isInternalNote,
              createdAt: created.createdAt.toISOString(),
            },
          });

          if (isGeminiConfigured()) {
            void (async () => {
              try {
                const [[site], [contact], history, handoffs] = await Promise.all([
                  db
                    .select()
                    .from(websites)
                    .where(eq(websites.id, conv.websiteId))
                    .limit(1),
                  db
                    .select()
                    .from(contacts)
                    .where(eq(contacts.id, conv.contactId))
                    .limit(1),
                  db
                    .select({
                      senderType: messages.senderType,
                      bodyText: messages.bodyText,
                    })
                    .from(messages)
                    .where(eq(messages.conversationId, conv.id))
                    .orderBy(asc(messages.createdAt)),
                  db
                    .select({ id: aiHandoffEvents.id })
                    .from(aiHandoffEvents)
                    .where(eq(aiHandoffEvents.conversationId, conv.id))
                    .limit(1),
                ]);

                if (!site || !contact || !site.aiConfig?.enabled) {
                  console.log("[ai] Skipping: site AI disabled or missing site/contact", conv.id);
                  return;
                }
                if (realtimeHub.isAwaitingHandoffDetails(conv.id)) {
                  realtimeHub.scheduleHandoffFollowup(conv.id, 15_000, false, () =>
                    createFollowupEmailTicketAndNotify(conv.id)
                  );
                  return;
                }
                if (!conv.aiActive) {
                  if (history.some((m) => m.senderType === "agent")) {
                    console.log("[ai] Skipping: human agent already replied", conv.id);
                    return;
                  }
                  if (handoffs.length > 0) {
                    console.log("[ai] Skipping: conversation already handed off", conv.id);
                    return;
                  }
                }

                const aiTurnsSoFar = history.filter((m) => m.senderType === "ai").length;
                const aiResult = await generateChatAiResponse({
                  websiteName: site.name,
                  websiteDomain: site.domain,
                  supportEmail: site.supportEmail,
                  aiConfig: site.aiConfig,
                  websiteId: site.id,
                  contactName: contact.name,
                  contactEmail: contact.email,
                  history,
                  aiTurnsSoFar,
                });

                const [aiMsg] = await db
                  .insert(messages)
                  .values({
                    conversationId: conv.id,
                    senderType: "ai",
                    bodyText: aiResult.reply,
                    isInternalNote: false,
                  })
                  .returning();

                const aiNow = new Date();
                await db
                  .update(conversations)
                  .set({
                    lastMessageAt: aiNow,
                    updatedAt: aiNow,
                    aiActive: !aiResult.shouldHandoff,
                  })
                  .where(eq(conversations.id, conv.id));

                if (aiResult.shouldHandoff) {
                  await db.insert(aiHandoffEvents).values({
                    conversationId: conv.id,
                    reason: aiResult.handoffReason ?? "low_confidence",
                    summary:
                      aiResult.handoffSummary || "AI handed off to human support.",
                    aiTurnsCount: aiTurnsSoFar + 1,
                  });

                  const delayMs = aiResult.needsMoreDetails ? 90_000 : 45_000;
                  realtimeHub.scheduleHandoffFollowup(
                    conv.id,
                    delayMs,
                    Boolean(aiResult.needsMoreDetails),
                    () => createFollowupEmailTicketAndNotify(conv.id)
                  );
                }

                realtimeHub.broadcastToConversation(conv.id, {
                  type: "message:new",
                  conversationId: conv.id,
                  message: {
                    id: aiMsg.id,
                    senderType: aiMsg.senderType,
                    senderName: site.aiConfig.personaName || "Support Assistant",
                    bodyText: aiMsg.bodyText,
                    attachments: aiMsg.attachments,
                    isInternalNote: false,
                    createdAt: aiMsg.createdAt.toISOString(),
                  },
                });

                realtimeHub.broadcastToAgents({
                  type: "conversation:updated",
                  conversationId: conv.id,
                  aiActive: !aiResult.shouldHandoff,
                });
              } catch (aiErr) {
                console.error("[ai] Live chat auto-reply failed:", aiErr);
              }
            })();
          } else {
            console.log("[ai] Skipping live chat auto-reply: GEMINI_API_KEY is not set.");
          }
        }
      } catch (err) {
        console.error("[ws] Message handling error:", err);
      }
    });

    ws.on("close", () => {
      const vacatedConvIds = realtimeHub.removeSocket(ws);
      for (const convId of vacatedConvIds) {
        realtimeHub.scheduleAutoClose(convId, 45_000, () =>
          autoCloseVisitorChat(convId)
        );
      }
    });
  });

  server.listen(port, hostname, () => {
    console.log(`> SupportDesk ready on http://${hostname}:${port} (WebSocket on /ws)`);
  });
}

main().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
