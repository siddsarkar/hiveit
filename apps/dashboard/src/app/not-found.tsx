import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 px-6 text-center">
      <p className="text-[13px] font-semibold text-ink">Page not found</p>
      <p className="max-w-md text-[12px] text-ink-secondary">
        That page is not part of the dashboard. If you were expecting an API response, check the
        path: the API lives under <code className="font-mono">/api/v1</code>.
      </p>
      <Link
        href="/"
        className="mt-1 rounded-sm border border-hairline bg-surface px-2.5 py-1.5 text-[13px] hover:bg-raised"
      >
        Back to overview
      </Link>
    </div>
  );
}
