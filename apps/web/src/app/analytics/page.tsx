import { redirect } from "next/navigation";
import { Clock, Mail, MessageSquare, Tag, Users } from "lucide-react";
import { db, conversations, conversationTags, messages, tags, users, websites } from "@support/db";
import { and, asc, desc, eq, gte, inArray, lte } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { AppPageHeader } from "@/components/AppPageHeader";
import { AnalyticsDateFilter } from "@/components/AnalyticsDateFilter";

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

function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function resolveDateRange(
  rangeParam?: string,
  fromParam?: string,
  toParam?: string
): {
  range: string;
  label: string;
  start: Date | null;
  end: Date | null;
  fromStr: string;
  toStr: string;
  granularity: "hour" | "day" | "month";
} {
  const now = new Date();
  const todayEnd = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999)
  );
  const todayStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0)
  );

  const range = rangeParam || "month";

  if (range === "day") {
    return {
      range,
      label: "Today",
      start: todayStart,
      end: todayEnd,
      fromStr: toIsoDate(todayStart),
      toStr: toIsoDate(todayEnd),
      granularity: "hour",
    };
  }

  if (range === "week") {
    const dayOfWeek = (now.getUTCDay() + 6) % 7; // Monday = 0
    const start = new Date(todayStart.getTime() - dayOfWeek * 86400000);
    return {
      range,
      label: "This Week",
      start,
      end: todayEnd,
      fromStr: toIsoDate(start),
      toStr: toIsoDate(todayEnd),
      granularity: "day",
    };
  }

  if (range === "14d") {
    const start = new Date(todayStart.getTime() - 13 * 86400000);
    return {
      range,
      label: "Last 14 Days",
      start,
      end: todayEnd,
      fromStr: toIsoDate(start),
      toStr: toIsoDate(todayEnd),
      granularity: "day",
    };
  }

  if (range === "quarter") {
    const qMonth = Math.floor(now.getUTCMonth() / 3) * 3;
    const start = new Date(Date.UTC(now.getUTCFullYear(), qMonth, 1, 0, 0, 0, 0));
    return {
      range,
      label: "This Quarter",
      start,
      end: todayEnd,
      fromStr: toIsoDate(start),
      toStr: toIsoDate(todayEnd),
      granularity: "month",
    };
  }

  if (range === "year") {
    const start = new Date(Date.UTC(now.getUTCFullYear(), 0, 1, 0, 0, 0, 0));
    return {
      range,
      label: "This Year",
      start,
      end: todayEnd,
      fromStr: toIsoDate(start),
      toStr: toIsoDate(todayEnd),
      granularity: "month",
    };
  }

  if (range === "all") {
    return {
      range,
      label: "All Time",
      start: null,
      end: null,
      fromStr: toIsoDate(new Date(todayStart.getTime() - 29 * 86400000)),
      toStr: toIsoDate(todayEnd),
      granularity: "month",
    };
  }

  if (range === "custom" && fromParam && toParam) {
    const parsedFrom = new Date(`${fromParam}T00:00:00.000Z`);
    const parsedTo = new Date(`${toParam}T23:59:59.999Z`);
    if (!Number.isNaN(parsedFrom.getTime()) && !Number.isNaN(parsedTo.getTime())) {
      const start = parsedFrom <= parsedTo ? parsedFrom : parsedTo;
      const end = parsedFrom <= parsedTo ? parsedTo : parsedFrom;
      const diffDays = Math.ceil((end.getTime() - start.getTime()) / 86400000);
      return {
        range: "custom",
        label: `${toIsoDate(start)} to ${toIsoDate(end)}`,
        start,
        end,
        fromStr: toIsoDate(start),
        toStr: toIsoDate(end),
        granularity: diffDays <= 1 ? "hour" : diffDays <= 62 ? "day" : "month",
      };
    }
  }

  // Default: This Month
  const monthStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0)
  );
  return {
    range: "month",
    label: "This Month",
    start: monthStart,
    end: todayEnd,
    fromStr: toIsoDate(monthStart),
    toStr: toIsoDate(todayEnd),
    granularity: "day",
  };
}

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; from?: string; to?: string; websiteId?: string }>;
}) {
  const currentUser = await getCurrentUser();
  if (!currentUser) {
    redirect("/login");
  }

  const sp = await searchParams;
  const resolved = resolveDateRange(sp.range, sp.from, sp.to);
  const selectedWebsiteId = sp.websiteId?.trim() || "";

  const convFilters = [];
  if (resolved.start && resolved.end) {
    convFilters.push(
      gte(conversations.createdAt, resolved.start),
      lte(conversations.createdAt, resolved.end)
    );
  }
  if (selectedWebsiteId) {
    convFilters.push(eq(conversations.websiteId, selectedWebsiteId));
  }
  const convWhere = convFilters.length > 0 ? and(...convFilters) : undefined;

  const [allConvs, allSites, allUsers] = await Promise.all([
    db
      .select()
      .from(conversations)
      .where(convWhere)
      .orderBy(desc(conversations.createdAt)),
    db.select().from(websites).orderBy(asc(websites.name)),
    db
      .select({ id: users.id, name: users.name, chatName: users.chatName })
      .from(users),
  ]);

  const convIds = allConvs.map((c) => c.id);

  const msgFilters = [eq(messages.senderType, "agent")];
  if (resolved.start && resolved.end) {
    msgFilters.push(
      gte(messages.createdAt, resolved.start),
      lte(messages.createdAt, resolved.end)
    );
  }
  if (selectedWebsiteId && convIds.length > 0) {
    msgFilters.push(inArray(messages.conversationId, convIds));
  }

  const [agentMsgs, convTagRows] = await Promise.all([
    selectedWebsiteId && convIds.length === 0
      ? Promise.resolve([])
      : db
          .select({ senderId: messages.senderId })
          .from(messages)
          .where(and(...msgFilters)),
    convIds.length === 0
      ? Promise.resolve([])
      : db
          .select({
            tagId: tags.id,
            tagName: tags.name,
            tagColor: tags.color,
            tagWebsiteId: tags.websiteId,
          })
          .from(conversationTags)
          .innerJoin(tags, eq(conversationTags.tagId, tags.id))
          .where(inArray(conversationTags.conversationId, convIds)),
  ]);

  const tagCountsMap = new Map<
    string,
    { id: string; name: string; color: string; websiteId: string | null; count: number }
  >();
  for (const row of convTagRows) {
    const existing = tagCountsMap.get(row.tagId);
    if (existing) {
      existing.count += 1;
    } else {
      tagCountsMap.set(row.tagId, {
        id: row.tagId,
        name: row.tagName,
        color: row.tagColor,
        websiteId: row.tagWebsiteId,
        count: 1,
      });
    }
  }
  const tagBreakdown = Array.from(tagCountsMap.values()).sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name)
  );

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

  // Dynamic Volume Chart buckets
  const buckets: Array<{ key: string; label: string; email: number; chat: number }> = [];
  const bucketMap = new Map<string, { email: number; chat: number }>();

  if (resolved.granularity === "hour") {
    for (let h = 0; h < 24; h++) {
      const key = String(h).padStart(2, "0");
      const entry = { email: 0, chat: 0 };
      bucketMap.set(key, entry);
      buckets.push({ key, label: key, email: 0, chat: 0 });
    }
    for (const c of allConvs) {
      const key = String(c.createdAt.getUTCHours()).padStart(2, "0");
      const b = bucketMap.get(key);
      if (b) {
        if (c.channel === "email") b.email += 1;
        else b.chat += 1;
      }
    }
  } else if (resolved.granularity === "month") {
    const start =
      resolved.start ??
      (allConvs.length > 0
        ? allConvs[allConvs.length - 1].createdAt
        : new Date(Date.UTC(new Date().getUTCFullYear(), 0, 1)));
    const end = resolved.end ?? new Date();
    const cur = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
    const endMonth = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1));
    while (cur <= endMonth && buckets.length < 36) {
      const key = `${cur.getUTCFullYear()}-${String(cur.getUTCMonth() + 1).padStart(2, "0")}`;
      const label = new Intl.DateTimeFormat("en-GB", {
        month: "short",
        timeZone: "UTC",
      }).format(cur);
      const entry = { email: 0, chat: 0 };
      bucketMap.set(key, entry);
      buckets.push({ key, label, email: 0, chat: 0 });
      cur.setUTCMonth(cur.getUTCMonth() + 1);
    }
    for (const c of allConvs) {
      const key = `${c.createdAt.getUTCFullYear()}-${String(
        c.createdAt.getUTCMonth() + 1
      ).padStart(2, "0")}`;
      const b = bucketMap.get(key);
      if (b) {
        if (c.channel === "email") b.email += 1;
        else b.chat += 1;
      }
    }
  } else {
    const start = resolved.start!;
    const end = resolved.end!;
    const cur = new Date(
      Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate())
    );
    const endDay = new Date(
      Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate())
    );
    while (cur <= endDay && buckets.length < 64) {
      const key = toIsoDate(cur);
      const label = String(cur.getUTCDate());
      const entry = { email: 0, chat: 0 };
      bucketMap.set(key, entry);
      buckets.push({ key, label, email: 0, chat: 0 });
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
    for (const c of allConvs) {
      const key = toIsoDate(c.createdAt);
      const b = bucketMap.get(key);
      if (b) {
        if (c.channel === "email") b.email += 1;
        else b.chat += 1;
      }
    }
  }

  for (const b of buckets) {
    const counts = bucketMap.get(b.key);
    if (counts) {
      b.email = counts.email;
      b.chat = counts.chat;
    }
  }
  const maxBucket = Math.max(1, ...buckets.map((d) => d.email + d.chat));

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
      <AppPageHeader
        currentUser={currentUser}
        activePage="analytics"
        subtitle="Analytics & Reporting"
      />

      <main className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
        <AnalyticsDateFilter
          range={resolved.range}
          from={resolved.fromStr}
          to={resolved.toStr}
          websites={allSites.map((s) => ({ id: s.id, name: s.name }))}
          websiteId={selectedWebsiteId}
        />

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

        {/* Ticket Volume Chart */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">
              Ticket Volume &middot; {resolved.label}
            </h2>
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

          <div className="flex h-48 items-end gap-1 sm:gap-1.5">
            {buckets.map((d) => {
              const totalBucket = d.email + d.chat;
              const emailPct = (d.email / maxBucket) * 100;
              const chatPct = (d.chat / maxBucket) * 100;
              return (
                <div
                  key={d.key}
                  className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
                >
                  <span className="h-4 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    {totalBucket > 0 ? totalBucket : ""}
                  </span>
                  <div className="flex w-full max-w-[28px] flex-1 flex-col justify-end overflow-hidden rounded-t bg-slate-100 dark:bg-slate-800">
                    <div
                      className="w-full bg-indigo-500 transition-all"
                      style={{ height: `${chatPct}%` }}
                      title={`${d.key}: ${d.chat} chats`}
                    />
                    <div
                      className="w-full bg-sky-500 transition-all"
                      style={{ height: `${emailPct}%` }}
                      title={`${d.key}: ${d.email} emails`}
                    />
                  </div>
                  <span className="truncate text-[9px] text-slate-400 dark:text-slate-500">
                    {d.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Website Breakdown + Tags Breakdown + Agent Leaderboard */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-4 text-sm font-semibold">Tickets by Website</h2>
            <div className="space-y-3">
              {allSites
                .filter((s) => !selectedWebsiteId || s.id === selectedWebsiteId)
                .map((s) => {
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
              <Tag className="h-4 w-4 text-blue-500" />
              Tags Applied
            </h2>
            <div className="space-y-3">
              {tagBreakdown.map((t) => {
                const pct = total > 0 ? Math.round((t.count / total) * 100) : 0;
                const tagSite = t.websiteId
                  ? allSites.find((s) => s.id === t.websiteId)
                  : null;
                return (
                  <div key={t.id}>
                    <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                      <span className="flex min-w-0 items-center gap-2 font-medium">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: t.color || "#64748b" }}
                        />
                        <span className="truncate">{t.name}</span>
                        {tagSite && !selectedWebsiteId && (
                          <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                            {tagSite.labelName || tagSite.name}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 text-slate-500 dark:text-slate-400">
                        {t.count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: t.color || "#64748b",
                        }}
                      />
                    </div>
                  </div>
                );
              })}
              {tagBreakdown.length === 0 && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No tags applied in this period.
                </p>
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
