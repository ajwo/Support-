"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Code2,
  Copy,
  ExternalLink,
  GitMerge,
  Globe,
  Palette,
  Pencil,
  Plus,
  Tag,
  Trash2,
} from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";

export interface WidgetThemeConfig {
  primaryColor: string;
  accentColor: string;
  position: "bottom-right" | "bottom-left";
  greeting: string;
  offlineMessage: string;
}

export interface WebsiteRow {
  id: string;
  name: string;
  domain: string;
  siteKey: string;
  supportEmail: string;
  labelName: string | null;
  labelColor: string;
  widgetTheme: WidgetThemeConfig;
}

export interface TagRow {
  id: string;
  name: string;
  color: string;
  usageCount: number;
}

export function WebsitesManager({
  initialWebsites,
  initialTags = [],
}: {
  initialWebsites: WebsiteRow[];
  initialTags?: TagRow[];
}) {
  const [activeTab, setActiveTab] = useState<"websites" | "tags">("websites");

  // Websites state
  const [websites, setWebsites] = useState<WebsiteRow[]>(initialWebsites);
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [supportEmail, setSupportEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [visibleEmbedIds, setVisibleEmbedIds] = useState<Record<string, boolean>>({});

  // Website customization state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTheme, setDraftTheme] = useState<WidgetThemeConfig | null>(null);
  const [draftLabelName, setDraftLabelName] = useState("");
  const [draftLabelColor, setDraftLabelColor] = useState("#475569");
  const [savingTheme, setSavingTheme] = useState(false);
  const [savedThemeId, setSavedThemeId] = useState<string | null>(null);

  // Website delete confirmation state
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Tags state
  const [tags, setTags] = useState<TagRow[]>(initialTags);
  const [newTagName, setNewTagName] = useState("");
  const [newTagColor, setNewTagColor] = useState("#2563eb");
  const [tagError, setTagError] = useState<string | null>(null);
  const [creatingTag, setCreatingTag] = useState(false);

  const [editingTagId, setEditingTagId] = useState<string | null>(null);
  const [editTagName, setEditTagName] = useState("");
  const [editTagColor, setEditTagColor] = useState("#64748b");
  const [savingTag, setSavingTag] = useState(false);

  const [confirmDeleteTagId, setConfirmDeleteTagId] = useState<string | null>(null);
  const [deletingTagId, setDeletingTagId] = useState<string | null>(null);

  const [mergeSourceId, setMergeSourceId] = useState<string>("");
  const [mergeTargetId, setMergeTargetId] = useState<string>("");
  const [merging, setMerging] = useState(false);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !domain.trim() || !supportEmail.trim() || saving) return;
    setSaving(true);
    try {
      const res = await fetch("/api/websites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          domain: domain.trim(),
          supportEmail: supportEmail.trim(),
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { website: WebsiteRow };
        setWebsites((prev) => [...prev, data.website]);
        setName("");
        setDomain("");
        setSupportEmail("");
      }
    } finally {
      setSaving(false);
    }
  }

  function startCustomize(site: WebsiteRow) {
    if (editingId === site.id) {
      setEditingId(null);
      setDraftTheme(null);
      return;
    }
    setEditingId(site.id);
    setDraftTheme({ ...site.widgetTheme });
    setDraftLabelName(site.labelName ?? "");
    setDraftLabelColor(site.labelColor || "#475569");
  }

  async function handleSaveTheme(siteId: string) {
    if (!draftTheme || savingTheme) return;
    setSavingTheme(true);
    try {
      const res = await fetch(`/api/websites/${siteId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          labelName: draftLabelName.trim() || null,
          labelColor: draftLabelColor,
          widgetTheme: draftTheme,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { website: WebsiteRow };
        setWebsites((prev) => prev.map((w) => (w.id === siteId ? data.website : w)));
        setSavedThemeId(siteId);
        setTimeout(() => setSavedThemeId(null), 2000);
      }
    } finally {
      setSavingTheme(false);
    }
  }

  async function handleDelete(siteId: string) {
    if (deletingId) return;
    setDeletingId(siteId);
    try {
      const res = await fetch(`/api/websites/${siteId}`, { method: "DELETE" });
      if (res.ok) {
        setWebsites((prev) => prev.filter((w) => w.id !== siteId));
        setConfirmDeleteId(null);
        if (editingId === siteId) {
          setEditingId(null);
          setDraftTheme(null);
        }
      }
    } finally {
      setDeletingId(null);
    }
  }

  function toggleEmbedVisible(siteId: string) {
    setVisibleEmbedIds((prev) => ({ ...prev, [siteId]: !prev[siteId] }));
  }

  function getEmbedCode(siteKey: string) {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "https://your-app.up.railway.app";
    return `<script src="${origin}/widget.js" data-site-key="${siteKey}" async></script>`;
  }

  function handleCopy(id: string, siteKey: string) {
    navigator.clipboard.writeText(getEmbedCode(siteKey));
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  async function refreshTags() {
    const res = await fetch("/api/tags");
    if (res.ok) {
      const data = (await res.json()) as { tags: TagRow[] };
      setTags(data.tags);
    }
  }

  async function handleCreateTag(e: React.FormEvent) {
    e.preventDefault();
    if (!newTagName.trim() || creatingTag) return;
    setTagError(null);
    setCreatingTag(true);
    try {
      const res = await fetch("/api/tags", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newTagName.trim(), color: newTagColor }),
      });
      const data = (await res.json()) as { tag?: TagRow; error?: string };
      if (!res.ok) {
        setTagError(data.error ?? "Failed to create tag");
      } else if (data.tag) {
        setTags((prev) =>
          [...prev, data.tag!].sort((a, b) => a.name.localeCompare(b.name))
        );
        setNewTagName("");
      }
    } finally {
      setCreatingTag(false);
    }
  }

  function startEditTag(tag: TagRow) {
    setEditingTagId(tag.id);
    setEditTagName(tag.name);
    setEditTagColor(tag.color);
    setTagError(null);
  }

  async function handleSaveTag(tagId: string) {
    if (!editTagName.trim() || savingTag) return;
    setTagError(null);
    setSavingTag(true);
    try {
      const res = await fetch(`/api/tags/${tagId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: editTagName.trim(), color: editTagColor }),
      });
      const data = (await res.json()) as {
        tag?: { id: string; name: string; color: string };
        error?: string;
      };
      if (!res.ok) {
        setTagError(data.error ?? "Failed to update tag");
      } else if (data.tag) {
        setTags((prev) =>
          prev
            .map((t) =>
              t.id === tagId
                ? { ...t, name: data.tag!.name, color: data.tag!.color }
                : t
            )
            .sort((a, b) => a.name.localeCompare(b.name))
        );
        setEditingTagId(null);
      }
    } finally {
      setSavingTag(false);
    }
  }

  async function handleDeleteTag(tagId: string) {
    if (deletingTagId) return;
    setDeletingTagId(tagId);
    try {
      const res = await fetch(`/api/tags/${tagId}`, { method: "DELETE" });
      if (res.ok) {
        setTags((prev) => prev.filter((t) => t.id !== tagId));
        setConfirmDeleteTagId(null);
        if (mergeSourceId === tagId) setMergeSourceId("");
        if (mergeTargetId === tagId) setMergeTargetId("");
      }
    } finally {
      setDeletingTagId(null);
    }
  }

  async function handleMergeTags(e: React.FormEvent) {
    e.preventDefault();
    if (!mergeSourceId || !mergeTargetId || mergeSourceId === mergeTargetId || merging) {
      return;
    }
    setTagError(null);
    setMerging(true);
    try {
      const res = await fetch("/api/tags/merge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceTagId: mergeSourceId, targetTagId: mergeTargetId }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setTagError(data.error ?? "Failed to merge tags");
      } else {
        setMergeSourceId("");
        setMergeTargetId("");
        await refreshTags();
      }
    } finally {
      setMerging(false);
    }
  }

  return (
    <div className="min-h-screen overflow-y-auto bg-slate-50 p-6 dark:bg-slate-950">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Inbox
            </Link>
            <div>
              <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                Settings
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Manage your websites, chat widgets, and customer tags.
              </p>
            </div>
          </div>

          <ThemeToggle />
        </div>

        {/* Settings Navigation Tabs */}
        <div className="flex gap-2 border-b border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setActiveTab("websites")}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold transition ${
              activeTab === "websites"
                ? "border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400"
                : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            Websites ({websites.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("tags")}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold transition ${
              activeTab === "tags"
                ? "border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400"
                : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            }`}
          >
            <Tag className="h-3.5 w-3.5" />
            Tags ({tags.length})
          </button>
        </div>

        {activeTab === "websites" ? (
          <>
            {/* Add Website Form */}
            <form
              onSubmit={handleCreate}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Add a New Website
              </h2>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Brand Name (e.g. My Shop)"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  required
                />
                <input
                  type="text"
                  value={domain}
                  onChange={(e) => setDomain(e.target.value)}
                  placeholder="Domain (e.g. myshop.co.uk)"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  required
                />
                <input
                  type="email"
                  value={supportEmail}
                  onChange={(e) => setSupportEmail(e.target.value)}
                  placeholder="Support Email (e.g. help@myshop.co.uk)"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  required
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                {saving ? "Adding..." : "Add Website"}
              </button>
            </form>

            {/* Websites List */}
            <div className="space-y-3">
              {websites.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
                  No websites configured yet. Add one above to get started.
                </div>
              ) : (
                websites.map((w) => {
                  const isEditing = editingId === w.id && draftTheme !== null;
                  const isConfirmingDelete = confirmDeleteId === w.id;
                  const showEmbed = Boolean(visibleEmbedIds[w.id]);

                  return (
                    <div
                      key={w.id}
                      className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <div
                            className="flex h-9 w-9 items-center justify-center rounded-lg text-white"
                            style={{ backgroundColor: w.widgetTheme?.primaryColor || "#2563eb" }}
                          >
                            <Globe className="h-4 w-4" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                {w.name}
                              </h3>
                              <span
                                className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-white"
                                style={{ backgroundColor: w.labelColor || "#475569" }}
                              >
                                {w.labelName || w.name}
                              </span>
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {w.domain} &middot; {w.supportEmail}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => toggleEmbedVisible(w.id)}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                              showEmbed
                                ? "border-slate-400 bg-slate-100 text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                            }`}
                          >
                            <Code2 className="h-3.5 w-3.5" />
                            {showEmbed ? "Hide Embed Code" : "Show Embed Code"}
                          </button>

                          <button
                            type="button"
                            onClick={() => startCustomize(w)}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                              isEditing
                                ? "border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                            }`}
                          >
                            <Palette className="h-3.5 w-3.5" />
                            Customize Widget
                          </button>

                          <Link
                            href={`/widget-demo?siteKey=${encodeURIComponent(w.siteKey)}`}
                            target="_blank"
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/60"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            Test Widget
                          </Link>

                          {isConfirmingDelete ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={deletingId === w.id}
                                onClick={() => handleDelete(w.id)}
                                className="rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                              >
                                {deletingId === w.id ? "Deleting..." : "Confirm Delete"}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(w.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:bg-slate-800 dark:text-red-400 dark:hover:bg-red-950/40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Delete
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Customization Panel */}
                      {isEditing && draftTheme && (
                        <div className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/60">
                          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                Primary Color
                              </label>
                              <div className="mt-1 flex items-center gap-2">
                                <input
                                  type="color"
                                  value={draftTheme.primaryColor}
                                  onChange={(e) =>
                                    setDraftTheme({ ...draftTheme, primaryColor: e.target.value })
                                  }
                                  className="h-8 w-10 cursor-pointer rounded border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
                                />
                                <input
                                  type="text"
                                  value={draftTheme.primaryColor}
                                  onChange={(e) =>
                                    setDraftTheme({ ...draftTheme, primaryColor: e.target.value })
                                  }
                                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                />
                              </div>
                            </div>

                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                Accent Color
                              </label>
                              <div className="mt-1 flex items-center gap-2">
                                <input
                                  type="color"
                                  value={draftTheme.accentColor}
                                  onChange={(e) =>
                                    setDraftTheme({ ...draftTheme, accentColor: e.target.value })
                                  }
                                  className="h-8 w-10 cursor-pointer rounded border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
                                />
                                <input
                                  type="text"
                                  value={draftTheme.accentColor}
                                  onChange={(e) =>
                                    setDraftTheme({ ...draftTheme, accentColor: e.target.value })
                                  }
                                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                />
                              </div>
                            </div>

                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                Widget Position
                              </label>
                              <select
                                value={draftTheme.position}
                                onChange={(e) =>
                                  setDraftTheme({
                                    ...draftTheme,
                                    position: e.target.value as "bottom-right" | "bottom-left",
                                  })
                                }
                                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              >
                                <option value="bottom-right">Bottom Right</option>
                                <option value="bottom-left">Bottom Left</option>
                              </select>
                            </div>
                          </div>

                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                              Initial Greeting Message
                            </label>
                            <input
                              type="text"
                              value={draftTheme.greeting}
                              onChange={(e) =>
                                setDraftTheme({ ...draftTheme, greeting: e.target.value })
                              }
                              placeholder="Hi there! How can we help you today?"
                              className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            />
                          </div>

                          <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-3 dark:border-slate-700 sm:grid-cols-2">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                Inbox List Label Name
                              </label>
                              <input
                                type="text"
                                value={draftLabelName}
                                onChange={(e) => setDraftLabelName(e.target.value)}
                                placeholder={w.name}
                                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                Inbox List Label Color
                              </label>
                              <div className="mt-1 flex items-center gap-2">
                                <input
                                  type="color"
                                  value={draftLabelColor}
                                  onChange={(e) => setDraftLabelColor(e.target.value)}
                                  className="h-8 w-10 cursor-pointer rounded border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
                                />
                                <input
                                  type="text"
                                  value={draftLabelColor}
                                  onChange={(e) => setDraftLabelColor(e.target.value)}
                                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                />
                                <span
                                  className="shrink-0 rounded px-2 py-1 text-[10px] font-semibold text-white"
                                  style={{ backgroundColor: draftLabelColor }}
                                >
                                  {draftLabelName.trim() || w.name}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={savingTheme}
                              onClick={() => handleSaveTheme(w.id)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                            >
                              {savedThemeId === w.id ? (
                                <>
                                  <Check className="h-3.5 w-3.5" />
                                  Saved!
                                </>
                              ) : savingTheme ? (
                                "Saving..."
                              ) : (
                                "Save Widget Settings"
                              )}
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Embed Code (only shown when toggled) */}
                      {showEmbed && (
                        <div className="mt-3 flex items-center justify-between gap-2 rounded-lg bg-slate-900 p-3 text-xs text-slate-100 dark:bg-slate-950">
                          <code className="overflow-x-auto whitespace-nowrap font-mono">
                            {getEmbedCode(w.siteKey)}
                          </code>
                          <button
                            type="button"
                            onClick={() => handleCopy(w.id, w.siteKey)}
                            className="inline-flex shrink-0 items-center gap-1 rounded-md bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-700"
                          >
                            {copiedId === w.id ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-400" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                Copy
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </>
        ) : (
          /* Tag Management Screen */
          <div className="space-y-6">
            {tagError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                {tagError}
              </div>
            )}

            {/* Create Tag */}
            <form
              onSubmit={handleCreateTag}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Create New Tag
              </h2>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <input
                  type="text"
                  value={newTagName}
                  onChange={(e) => setNewTagName(e.target.value)}
                  placeholder="Tag name (e.g. Premium, Bespoke, Billing)"
                  className="min-w-[220px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  required
                />
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={newTagColor}
                    onChange={(e) => setNewTagColor(e.target.value)}
                    className="h-9 w-10 cursor-pointer rounded border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-800"
                  />
                  <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    {newTagColor}
                  </span>
                </div>
                <button
                  type="submit"
                  disabled={creatingTag || !newTagName.trim()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {creatingTag ? "Creating..." : "Create Tag"}
                </button>
              </div>
            </form>

            {/* Merge Tags */}
            <form
              onSubmit={handleMergeTags}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-center gap-2">
                <GitMerge className="h-4 w-4 text-slate-500" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Merge Tags
                </h2>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Move all tickets from one tag into another and remove the old tag.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2.5">
                <select
                  value={mergeSourceId}
                  onChange={(e) => setMergeSourceId(e.target.value)}
                  className="min-w-[180px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="">Select tag to merge from...</option>
                  {tags.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.usageCount})
                    </option>
                  ))}
                </select>
                <span className="text-xs font-medium text-slate-400">into</span>
                <select
                  value={mergeTargetId}
                  onChange={(e) => setMergeTargetId(e.target.value)}
                  className="min-w-[180px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="">Select target tag...</option>
                  {tags
                    .filter((t) => t.id !== mergeSourceId)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.usageCount})
                      </option>
                    ))}
                </select>
                <button
                  type="submit"
                  disabled={
                    merging ||
                    !mergeSourceId ||
                    !mergeTargetId ||
                    mergeSourceId === mergeTargetId
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
                >
                  <GitMerge className="h-3.5 w-3.5" />
                  {merging ? "Merging..." : "Merge Tags"}
                </button>
              </div>
            </form>

            {/* Existing Tags List */}
            <div className="rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="border-b border-slate-200 px-5 py-3 dark:border-slate-800">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  All Tags ({tags.length})
                </h2>
              </div>
              {tags.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  No tags created yet.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {tags.map((tag) => {
                    const isEditingTag = editingTagId === tag.id;
                    const isConfirmingTagDelete = confirmDeleteTagId === tag.id;

                    return (
                      <div
                        key={tag.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
                      >
                        {isEditingTag ? (
                          <div className="flex flex-1 flex-wrap items-center gap-2">
                            <input
                              type="color"
                              value={editTagColor}
                              onChange={(e) => setEditTagColor(e.target.value)}
                              className="h-8 w-9 cursor-pointer rounded border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-800"
                            />
                            <input
                              type="text"
                              value={editTagName}
                              onChange={(e) => setEditTagName(e.target.value)}
                              className="min-w-[180px] flex-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                            />
                            <button
                              type="button"
                              disabled={savingTag || !editTagName.trim()}
                              onClick={() => handleSaveTag(tag.id)}
                              className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                            >
                              {savingTag ? "Saving..." : "Save"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingTagId(null)}
                              className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <>
                            <div className="flex items-center gap-2.5">
                              <span
                                className="h-3 w-3 rounded-full"
                                style={{ backgroundColor: tag.color || "#64748b" }}
                              />
                              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                {tag.name}
                              </span>
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                                {tag.usageCount} {tag.usageCount === 1 ? "ticket" : "tickets"}
                              </span>
                            </div>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => startEditTag(tag)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                              >
                                <Pencil className="h-3 w-3" />
                                Edit
                              </button>

                              {isConfirmingTagDelete ? (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={deletingTagId === tag.id}
                                    onClick={() => handleDeleteTag(tag.id)}
                                    className="rounded-md bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                                  >
                                    {deletingTagId === tag.id ? "Deleting..." : "Confirm"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteTagId(null)}
                                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteTagId(tag.id)}
                                  className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:bg-slate-800 dark:text-red-400 dark:hover:bg-red-950/40"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  Delete
                                </button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
