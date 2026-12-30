import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, BarChart3, Clock, Mail, MessageSquare, Settings, Users } from "lucide-react";
import { db, conversations, messages, users, websites } from "@support/db";
import { asc, desc, eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { ThemeToggle } from "@/components/ThemeToggle";

export const dynamic = "force-dynamic";

function formatDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms <= 0) return "—";
  const mins = Math.round(ms / 60000);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs < 24) return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}d ${hrs % 24}h`;
}

export default async function AnalyticsPage() {
  const currentUser = await getCurrentUser();
  if (!currentUser) {
    redirect("/login");
  }

  const [allConvs, allSites, allUsers, agentMsgs] = await Promise.all([
    db.select().from(conversations).orderBy(desc(conversations.createdAt)),
    db.select().from(websites).orderBy(asc(websites.name)),
    db
      .select({ id: users.id, name: users.name, chatName: users.chatName })
      .from(users),
    db
      .select({ senderId: messages.senderId })
      .from(messages)
      .where(eq(messages.senderType, "agent")),
  ]);

  const total = allConvs.length;
  const openCount = allConvs.filter((c) => c.status === "open").length;
  const pendingCount = allConvs.filter((c) => c.status === "pending").length;
  const closedCount = allConvs.filter(
    (c) => c.status === "closed" || c.status === "resolved"
  ).length;
  const emailCount = allConvs.filter((c) => c.channel === "email").length;
  const chatCount = allConvs.filter((c) => c.channel === "web_chat").length;

  const firstResponseDurations = allConvs
    .filter((c) => c.firstResponseAt)
    .map((c) => c.firstResponseAt!.getTime() - c.createdAt.getTime())
    .filter((d) => d >= 0);
  const avgFirstResponseMs =
    firstResponseDurations.length > 0
      ? firstResponseDurations.reduce((a, b) => a + b, 0) / firstResponseDurations.length
      : null;

  const resolutionDurations = allConvs
    .filter((c) => c.resolvedAt)
    .map((c) => c.resolvedAt!.getTime() - c.createdAt.getTime())
    .filter((d) => d >= 0);
  const avgResolutionMs =
    resolutionDurations.length > 0
      ? resolutionDurations.reduce((a, b) => a + b, 0) / resolutionDurations.length
      : null;

  // Volume by website
  const siteCounts = new Map<string, number>();
  for (const c of allConvs) {
    siteCounts.set(c.websiteId, (siteCounts.get(c.websiteId) ?? 0) + 1);
  }

  // Last 14 days daily trend
  const days: Array<{ key: string; label: string; email: number; chat: number }> = [];
  const dayMap = new Map<string, { email: number; chat: number }>();
  for (let i = 13; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    const key = d.toISOString().slice(0, 10);
    const label = new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "short",
    }).format(d);
    const bucket = { email: 0, chat: 0 };
    dayMap.set(key, bucket);
    days.push({ key, label, email: 0, chat: 0 });
  }
  for (const c of allConvs) {
    const key = c.createdAt.toISOString().slice(0, 10);
    const b = dayMap.get(key);
    if (b) {
      if (c.channel === "email") b.email += 1;
      else b.chat += 1;
    }
  }
  for (const d of days) {
    const b = dayMap.get(d.key);
    if (b) {
      d.email = b.email;
      d.chat = b.chat;
    }
  }
  const maxDaily = Math.max(1, ...days.map((d) => d.email + d.chat));

  // Agent stats
  const replyCountByAgent = new Map<string, number>();
  for (const m of agentMsgs) {
    if (m.senderId) {
      replyCountByAgent.set(m.senderId, (replyCountByAgent.get(m.senderId) ?? 0) + 1);
    }
  }
  const assignedCountByAgent = new Map<string, number>();
  for (const c of allConvs) {
    if (c.assignedAgentId) {
      assignedCountByAgent.set(
        c.assignedAgentId,
        (assignedCountByAgent.get(c.assignedAgentId) ?? 0) + 1
      );
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Inbox
            </Link>
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-blue-600" />
              <h1 className="text-sm font-semibold">Support Analytics &amp; Reporting</h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/websites"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Settings className="h-3.5 w-3.5" />
              Settings
            </Link>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
        {/* Top KPI Cards */}
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Total Tickets
            </p>
            <p className="mt-1 text-2xl font-bold">{total}</p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              {openCount} open &middot; {pendingCount} pending &middot; {closedCount} closed
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <p className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
              <Clock className="h-3.5 w-3.5 text-blue-500" />
              Avg First Response
            </p>
            <p className="mt-1 text-2xl font-bold">{formatDuration(avgFirstResponseMs)}</p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Based on {firstResponseDurations.length} replied tickets
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <p className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
              <Clock className="h-3.5 w-3.5 text-emerald-500" />
              Avg Resolution Time
            </p>
            <p className="mt-1 text-2xl font-bold">{formatDuration(avgResolutionMs)}</p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Based on {resolutionDurations.length} resolved tickets
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Channel Breakdown
            </p>
            <div className="mt-2 flex items-center gap-3 text-sm font-semibold">
              <span className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400">
                <Mail className="h-4 w-4" />
                {emailCount} Email
              </span>
              <span className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400">
                <MessageSquare className="h-4 w-4" />
                {chatCount} Chat
              </span>
            </div>
            <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="bg-sky-500"
                style={{ width: `${total ? (emailCount / total) * 100 : 50}%` }}
              />
              <div
                className="bg-indigo-500"
                style={{ width: `${total ? (chatCount / total) * 100 : 50}%` }}
              />
            </div>
          </div>
        </div>

        {/* 14-Day Volume Chart */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold">14-Day Ticket Volume</h2>
            <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-sky-500" />
                Email
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-indigo-500" />
                Live Chat
              </span>
            </div>
          </div>

          <div className="grid h-44 grid-cols-14 items-end gap-1.5 sm:gap-2">
            {days.map((d) => {
              const totalDay = d.email + d.chat;
              const emailPct = (d.email / maxDaily) * 100;
              const chatPct = (d.chat / maxDaily) * 100;
              return (
                <div key={d.key} className="flex h-full flex-col items-center justify-end gap-1">
                  <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    {totalDay > 0 ? totalDay : ""}
                  </span>
                  <div className="flex w-full max-w-[28px] flex-1 flex-col justify-end overflow-hidden rounded-t bg-slate-100 dark:bg-slate-800">
                    <div
                      className="w-full bg-indigo-500"
                      style={{ height: `${chatPct}%` }}
                      title={`${d.label}: ${d.chat} chats`}
                    />
                    <div
                      className="w-full bg-sky-500"
                      style={{ height: `${emailPct}%` }}
                      title={`${d.label}: ${d.email} emails`}
                    />
                  </div>
                  <span className="text-[9px] text-slate-400 dark:text-slate-500">
                    {d.label.split(" ")[0]}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Website Breakdown + Agent Leaderboard */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-4 text-sm font-semibold">Tickets by Website</h2>
            <div className="space-y-3">
              {allSites.map((s) => {
                const count = siteCounts.get(s.id) ?? 0;
                const pct = total > 0 ? Math.round((count / total) * 100) : 0;
                return (
                  <div key={s.id}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 font-medium">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: s.labelColor || "#475569" }}
                        />
                        {s.name}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: s.labelColor || "#2563eb",
                        }}
                      />
                    </div>
                  </div>
                );
              })}
              {allSites.length === 0 && (
                <p className="text-xs text-slate-500">No websites configured yet.</p>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold">
              <Users className="h-4 w-4 text-blue-500" />
              Team Activity
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {allUsers.map((u) => {
                const replies = replyCountByAgent.get(u.id) ?? 0;
                const assigned = assignedCountByAgent.get(u.id) ?? 0;
                return (
                  <div
                    key={u.id}
                    className="flex items-center justify-between py-2.5 text-xs"
                  >
                    <div>
                      <p className="font-semibold">{u.name}</p>
                      {u.chatName && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Display: {u.chatName}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-slate-600 dark:text-slate-300">
                      <span>{assigned} assigned</span>
                      <span className="rounded bg-blue-50 px-2 py-0.5 font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                        {replies} replies
                      </span>
                    </div>
                  </div>
                );
              })}
              {allUsers.length === 0 && (
                <p className="text-xs text-slate-500">No team users found.</p>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
