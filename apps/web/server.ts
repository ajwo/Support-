import http from "node:http";
import next from "next";
import { WebSocketServer, type WebSocket } from "ws";
import { eq } from "drizzle-orm";
import { db, bootstrapDatabase, conversations, messages } from "@support/db";
import { realtimeHub } from "./src/lib/realtime";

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
