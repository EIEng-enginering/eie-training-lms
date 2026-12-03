"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function FdsCaseCreateForm() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!title.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/fds/cases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not create case.");
        return;
      }
      router.push(`/calculations/fds-cfd/${data.id}`);
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="surface-card space-y-3 p-6">
      <h2 className="font-[family-name:var(--font-display)] text-lg font-bold text-slate-900">New CFD case</h2>
      <input
        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
        placeholder="Case title"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      <button
        type="button"
        onClick={submit}
        disabled={busy || !title.trim()}
        className="rounded-full bg-[color:var(--primary)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
      >
        {busy ? "Creating..." : "Create case"}
      </button>
    </div>
  );
}
