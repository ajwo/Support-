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
import { realtimeHub } from "./src/lib/realtime";
// Gemini AI responder (bundled in Dockerfile runner stage)
import { generateChatAiResponse, isGeminiConfigured } from "./src/lib/ai";

const dev = process.env.NODE_ENV !== "production";
const hostname = "0.0.0.0";
const port = Number(process.env.PORT ?? 3000);

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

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

  wss.on("connection", (ws: WebSocket) => {
    ws.on("message", async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type: string;
          conversationId?: string;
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
      realtimeHub.removeSocket(ws);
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
