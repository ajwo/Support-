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
    };

class RealtimeHub {
  private agents = new Set<WebSocket>();
  private conversationRooms = new Map<string, Set<WebSocket>>();

  addAgent(ws: WebSocket) {
    this.agents.add(ws);
  }

  removeSocket(ws: WebSocket): string[] {
    this.agents.delete(ws);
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
