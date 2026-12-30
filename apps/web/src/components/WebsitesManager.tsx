"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Copy, ExternalLink, Globe, Plus } from "lucide-react";

export interface WebsiteRow {
  id: string;
  name: string;
  domain: string;
  siteKey: string;
  supportEmail: string;
}

export function WebsitesManager({ initialWebsites }: { initialWebsites: WebsiteRow[] }) {
  const [websites, setWebsites] = useState<WebsiteRow[]>(initialWebsites);
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [supportEmail, setSupportEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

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

  return (
    <div className="min-h-screen bg-slate-50 p-6 overflow-y-auto">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Inbox
            </Link>
            <div>
              <h1 className="text-lg font-semibold text-slate-900">Websites &amp; Chat Widgets</h1>
              <p className="text-xs text-slate-500">
                Manage your brands and copy the embed snippet for each website.
              </p>
            </div>
          </div>
        </div>

        {/* Add Website Form */}
        <form
          onSubmit={handleCreate}
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <h2 className="text-sm font-semibold text-slate-900">Add a New Website</h2>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Brand Name (e.g. My Shop)"
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-blue-500"
              required
            />
            <input
              type="text"
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              placeholder="Domain (e.g. myshop.co.uk)"
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-blue-500"
              required
            />
            <input
              type="email"
              value={supportEmail}
              onChange={(e) => setSupportEmail(e.target.value)}
              placeholder="Support Email (e.g. help@myshop.co.uk)"
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-blue-500"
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
          {websites.map((w) => (
            <div
              key={w.id}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                    <Globe className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">{w.name}</h3>
                    <p className="text-xs text-slate-500">
                      {w.domain} &middot; {w.supportEmail}
                    </p>
                  </div>
                </div>

                <Link
                  href={`/widget-demo?siteKey=${encodeURIComponent(w.siteKey)}`}
                  target="_blank"
                  className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Test Widget
                </Link>
              </div>

              <div className="mt-3 flex items-center justify-between gap-2 rounded-lg bg-slate-900 p-3 text-xs text-slate-100">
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
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
