import type { WebSocket } from "ws";

export type RealtimeEvent =
  | {
      type: "message:new";
      conversationId: string;
      message: {
        id: string;
        senderType: "contact" | "agent" | "ai" | "system";
        senderName?: string | null;
        bodyText: string;
        bodyHtml?: string | null;
        attachments?: Array<{
          id: string;
          filename: string;
          contentType: string;
          size: number;
          url: string;
        }>;
        isInternalNote: boolean;
        createdAt: string;
      };
    }
  | {
      type: "conversation:new";
      conversation: Record<string, unknown>;
    }
  | {
      type: "typing";
      conversationId: string;
      senderType: "contact" | "agent";
      isTyping: boolean;
      agentId?: string;
      agentName?: string;
    }
  | {
      type: "conversation:updated";
      conversationId: string;
      status?: string;
      ragStatus?: "green" | "amber" | "red" | null;
      assignedAgent?: { id: string; name: string } | null;
      aiActive?: boolean;
    }
  | {
      type: "conversation:viewing";
      conversationId: string;
      agentId: string;
      agentName: string;
      isViewing: boolean;
    }
  | {
      type: "contact:updated";
      contactId: string;
      name?: string | null;
      isStarred?: boolean;
      hasWarning?: boolean;
      isBlocked?: boolean;
      countryCode?: string | null;
      notes?: string | null;
    }
  | {
      type: "presence:counts";
      counts: Record<string, number>;
      total: number;
    };

class RealtimeHub {
  private agents = new Set<WebSocket>();
  private conversationRooms = new Map<string, Set<WebSocket>>();
  private sitePresence = new Map<string, Map<string, Set<WebSocket>>>();
  private socketPresence = new Map<WebSocket, { websiteId: string; visitorId: string }>();
  private presenceBroadcastTimer: NodeJS.Timeout | null = null;

  addAgent(ws: WebSocket) {
    this.agents.add(ws);
  }

  registerVisitorPresence(websiteId: string, visitorId: string, ws: WebSocket) {
    const prev = this.socketPresence.get(ws);
    if (prev && prev.websiteId === websiteId && prev.visitorId === visitorId) {
      return;
    }
    if (prev) {
      this.unregisterVisitorPresence(ws);
    }

    let visitors = this.sitePresence.get(websiteId);
    if (!visitors) {
      visitors = new Map<string, Set<WebSocket>>();
      this.sitePresence.set(websiteId, visitors);
    }
    let sockets = visitors.get(visitorId);
    if (!sockets) {
      sockets = new Set<WebSocket>();
      visitors.set(visitorId, sockets);
    }
    sockets.add(ws);
    this.socketPresence.set(ws, { websiteId, visitorId });
    this.schedulePresenceBroadcast();
  }

  private unregisterVisitorPresence(ws: WebSocket): boolean {
    const entry = this.socketPresence.get(ws);
    if (!entry) return false;
    this.socketPresence.delete(ws);

    const visitors = this.sitePresence.get(entry.websiteId);
    if (visitors) {
      const sockets = visitors.get(entry.visitorId);
      if (sockets) {
        sockets.delete(ws);
        if (sockets.size === 0) {
          visitors.delete(entry.visitorId);
        }
      }
      if (visitors.size === 0) {
        this.sitePresence.delete(entry.websiteId);
      }
    }
    return true;
  }

  getPresenceSnapshot(): { counts: Record<string, number>; total: number } {
    const counts: Record<string, number> = {};
    let total = 0;
    for (const [websiteId, visitors] of this.sitePresence.entries()) {
      const count = visitors.size;
      if (count > 0) {
        counts[websiteId] = count;
        total += count;
      }
    }
    return { counts, total };
  }

  private schedulePresenceBroadcast() {
    if (this.presenceBroadcastTimer) return;
    this.presenceBroadcastTimer = setTimeout(() => {
      this.presenceBroadcastTimer = null;
      const snapshot = this.getPresenceSnapshot();
      this.broadcastToAgents({
        type: "presence:counts",
        counts: snapshot.counts,
        total: snapshot.total,
      });
    }, 300);
  }

  removeSocket(ws: WebSocket): string[] {
    this.agents.delete(ws);
    if (this.unregisterVisitorPresence(ws)) {
      this.schedulePresenceBroadcast();
    }
    const vacatedConvIds: string[] = [];
    for (const [convId, clients] of this.conversationRooms.entries()) {
      if (clients.delete(ws)) {
        if (clients.size === 0) {
          this.conversationRooms.delete(convId);
          vacatedConvIds.push(convId);
        } else if (!this.hasActiveVisitor(convId)) {
          vacatedConvIds.push(convId);
        }
      }
    }
    return vacatedConvIds;
  }

  joinConversation(conversationId: string, ws: WebSocket) {
    this.cancelAutoClose(conversationId);
    let room = this.conversationRooms.get(conversationId);
    if (!room) {
      room = new Set<WebSocket>();
      this.conversationRooms.set(conversationId, room);
    }
    room.add(ws);
  }

  broadcastToAgents(event: RealtimeEvent) {
    const payload = JSON.stringify(event);
    for (const ws of this.agents) {
      if (ws.readyState === 1) {
        ws.send(payload);
      }
    }
  }

  broadcastToConversation(conversationId: string, event: RealtimeEvent) {
    const payload = JSON.stringify(event);
    const room = this.conversationRooms.get(conversationId);
    if (room) {
      for (const ws of room) {
        if (ws.readyState === 1) {
          ws.send(payload);
        }
      }
    }
    // Also notify all connected agent inbox clients (skipping internal notes for visitors)
    for (const ws of this.agents) {
      if (ws.readyState === 1) {
        ws.send(payload);
      }
    }
  }

  broadcastToVisitorsOnly(conversationId: string, event: RealtimeEvent) {
    const payload = JSON.stringify(event);
    const room = this.conversationRooms.get(conversationId);
    if (!room) return;
    for (const ws of room) {
      if (ws.readyState === 1) {
        ws.send(payload);
      }
    }
  }

  private handoffFollowups = new Map<
    string,
    { timer: NodeJS.Timeout | null; awaitingDetails: boolean; ticketCreated: boolean }
  >();

  scheduleHandoffFollowup(
    conversationId: string,
    delayMs: number,
    awaitingDetails: boolean,
    onTimeout: () => Promise<void> | void
  ) {
    const existing = this.handoffFollowups.get(conversationId);
    if (existing?.ticketCreated) return;
    if (existing?.timer) {
      clearTimeout(existing.timer);
    }
    const timer = setTimeout(() => {
      const state = this.handoffFollowups.get(conversationId);
      if (state) {
        state.timer = null;
      }
      void onTimeout();
    }, delayMs);
    this.handoffFollowups.set(conversationId, {
      timer,
      awaitingDetails,
      ticketCreated: false,
    });
  }

  cancelHandoffFollowup(conversationId: string) {
    const existing = this.handoffFollowups.get(conversationId);
    if (existing?.timer) {
      clearTimeout(existing.timer);
    }
    this.handoffFollowups.delete(conversationId);
  }

  isAwaitingHandoffDetails(conversationId: string): boolean {
    const state = this.handoffFollowups.get(conversationId);
    return Boolean(state && state.awaitingDetails && !state.ticketCreated);
  }

  hasHandoffTicketCreated(conversationId: string): boolean {
    return Boolean(this.handoffFollowups.get(conversationId)?.ticketCreated);
  }

  markHandoffTicketCreated(conversationId: string) {
    const existing = this.handoffFollowups.get(conversationId);
    if (existing?.timer) {
      clearTimeout(existing.timer);
    }
    this.handoffFollowups.set(conversationId, {
      timer: null,
      awaitingDetails: false,
      ticketCreated: true,
    });
  }

  private autoCloseTimers = new Map<string, NodeJS.Timeout>();

  scheduleAutoClose(
    conversationId: string,
    delayMs: number,
    onTimeout: () => Promise<void> | void
  ) {
    this.cancelAutoClose(conversationId);
    const timer = setTimeout(() => {
      this.autoCloseTimers.delete(conversationId);
      void onTimeout();
    }, delayMs);
    this.autoCloseTimers.set(conversationId, timer);
  }

  cancelAutoClose(conversationId: string) {
    const existing = this.autoCloseTimers.get(conversationId);
    if (existing) {
      clearTimeout(existing);
      this.autoCloseTimers.delete(conversationId);
    }
  }

  hasActiveVisitor(conversationId: string): boolean {
    const room = this.conversationRooms.get(conversationId);
    if (!room) return false;
    for (const ws of room) {
      if (ws.readyState === 1) {
        return true;
      }
    }
    return false;
  }
}

const globalForRealtime = globalThis as unknown as {
  __realtimeHub?: RealtimeHub;
};

export const realtimeHub = globalForRealtime.__realtimeHub ?? new RealtimeHub();
globalForRealtime.__realtimeHub = realtimeHub;
