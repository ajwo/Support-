import Script from "next/script";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function WidgetDemoPage({
  searchParams,
}: {
  searchParams: Promise<{ siteKey?: string }>;
}) {
  const params = await searchParams;
  const siteKey = params.siteKey ?? "pk_live_acme_001";

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-blue-50 p-8">
      <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-xl font-bold text-slate-900">Live Chat Widget Sandbox</h1>
        <p className="mt-2 text-sm text-slate-600">
          This page simulates one of your customer-facing websites with{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">widget.js</code>{" "}
          embedded using site key{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{siteKey}</code>.
        </p>

        <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm text-slate-700">
          <li>Keep your SupportDesk Unified Inbox open in another tab.</li>
          <li>Click the blue chat bubble in the bottom-right corner of this page.</li>
          <li>Send a message—it will appear in your inbox in real time!</li>
        </ol>

        <div className="mt-6">
          <Link
            href="/"
            className="inline-block rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            Open Agent Inbox
          </Link>
        </div>
      </div>

      <Script src="/widget.js" data-site-key={siteKey} strategy="afterInteractive" />
    </div>
  );
}
