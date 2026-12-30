"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Calendar } from "lucide-react";

const PRESETS = [
  { id: "day", label: "Today" },
  { id: "week", label: "This Week" },
  { id: "14d", label: "Last 14 Days" },
  { id: "month", label: "This Month" },
  { id: "quarter", label: "This Quarter" },
  { id: "year", label: "This Year" },
  { id: "all", label: "All Time" },
] as const;

export function AnalyticsDateFilter({
  range,
  from,
  to,
}: {
  range: string;
  from: string;
  to: string;
}) {
  const router = useRouter();
  const [fromInput, setFromInput] = useState(from);
  const [toInput, setToInput] = useState(to);

  function selectPreset(id: string) {
    router.push(`/analytics?range=${encodeURIComponent(id)}`);
  }

  function applyCustom(e: React.FormEvent) {
    e.preventDefault();
    if (!fromInput || !toInput) return;
    router.push(
      `/analytics?range=custom&from=${encodeURIComponent(fromInput)}&to=${encodeURIComponent(toInput)}`
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
          <Calendar className="h-3.5 w-3.5" />
          Period:
        </span>
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => selectPreset(p.id)}
            className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
              range === p.id
                ? "bg-blue-600 text-white shadow-xs"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      <form onSubmit={applyCustom} className="flex flex-wrap items-center gap-2 text-xs">
        <input
          type="date"
          value={fromInput}
          onChange={(e) => setFromInput(e.target.value)}
          className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-700 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        />
        <span className="text-slate-400">to</span>
        <input
          type="date"
          value={toInput}
          onChange={(e) => setToInput(e.target.value)}
          className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-700 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        />
        <button
          type="submit"
          className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
            range === "custom"
              ? "bg-blue-600 text-white"
              : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          }`}
        >
          Apply
        </button>
      </form>
    </div>
  );
}
