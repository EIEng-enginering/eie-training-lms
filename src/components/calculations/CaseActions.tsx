"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const STATUSES = ["Draft", "Checked", "Approved", "Issued"] as const;

export function CaseActions({
  caseId,
  title,
  notes,
  assumptions,
  workflowStatus,
  issued,
}: {
  caseId: number;
  title: string;
  notes: string | null;
  assumptions: string | null;
  workflowStatus: string;
  issued: boolean;
}) {
  const router = useRouter();
  const [nextTitle, setTitle] = useState(title);
  const [nextNotes, setNotes] = useState(notes ?? "");
  const [nextAssumptions, setAssumptions] = useState(assumptions ?? "");
  const [statusNote, setStatusNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function saveDetails(event: React.FormEvent) {
    event.preventDefault();
    setBusy("save");
    setError(null);
    try {
      const response = await fetch(`/api/calculations/cases/${caseId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: nextTitle, notes: nextNotes, assumptions: nextAssumptions }),
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(payload.error || "Case was not saved.");
      }
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Case was not saved.");
    } finally {
      setBusy(null);
    }
  }

  async function changeStatus(status: string) {
    setBusy(status);
    setError(null);
    try {
      const response = await fetch(`/api/calculations/cases/${caseId}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, note: statusNote }),
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(payload.error || "Status was not changed.");
      }
      setStatusNote("");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Status was not changed.");
    } finally {
      setBusy(null);
    }
  }

  async function cloneCase() {
    setBusy("clone");
    setError(null);
    try {
      const response = await fetch(`/api/calculations/cases/${caseId}/clone`, { method: "POST" });
      const payload = (await response.json()) as { error?: string; href?: string };
      if (!response.ok || !payload.href) {
        throw new Error(payload.error || "Case was not cloned.");
      }
      router.push(payload.href);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Case was not cloned.");
      setBusy(null);
    }
  }

  async function uploadFile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy("upload");
    setError(null);
    try {
      const response = await fetch(`/api/calculations/cases/${caseId}/uploads`, { method: "POST", body: data });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(payload.error || "File was not attached.");
      }
      form.reset();
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "File was not attached.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      {error ? <p className="rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
      <form onSubmit={saveDetails} className="grid gap-3">
        <label className="block text-sm text-slate-700">
          Title
          <input
            value={nextTitle}
            onChange={(event) => setTitle(event.target.value)}
            disabled={issued}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
          />
        </label>
        <label className="block text-sm text-slate-700">
          Notes
          <textarea
            value={nextNotes}
            onChange={(event) => setNotes(event.target.value)}
            disabled={issued}
            rows={3}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
          />
        </label>
        <label className="block text-sm text-slate-700">
          Assumptions
          <textarea
            value={nextAssumptions}
            onChange={(event) => setAssumptions(event.target.value)}
            disabled={issued}
            rows={3}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={issued || busy !== null}
            className="rounded-full bg-[color:var(--primary)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
          >
            {busy === "save" ? "Saving..." : "Save case details"}
          </button>
          <button
            type="button"
            onClick={cloneCase}
            disabled={busy !== null}
            className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700"
          >
            {busy === "clone" ? "Cloning..." : "Clone case"}
          </button>
        </div>
        {issued ? <p className="text-sm text-slate-600">Issued cases must be cloned before revision.</p> : null}
      </form>

      <div className="rounded-2xl border border-slate-200 p-4">
        <p className="text-sm font-semibold text-slate-900">Workflow status</p>
        <p className="mt-1 text-sm text-slate-600">Current status: {workflowStatus}. Changing status writes an audit event.</p>
        <label className="mt-3 block text-sm text-slate-700">
          Note
          <input
            value={statusNote}
            onChange={(event) => setStatusNote(event.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
          />
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          {STATUSES.map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => changeStatus(status)}
              disabled={busy !== null || status === workflowStatus}
              className={`rounded-full px-3 py-1.5 text-sm font-semibold ${
                status === workflowStatus
                  ? "bg-slate-900 text-white"
                  : "border border-slate-200 bg-white text-slate-700"
              }`}
            >
              {busy === status ? "Saving..." : status}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={uploadFile} className="rounded-2xl border border-slate-200 p-4">
        <p className="text-sm font-semibold text-slate-900">Attach a file</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input name="file" type="file" className="text-sm" />
          <button
            type="submit"
            disabled={busy !== null}
            className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700"
          >
            {busy === "upload" ? "Uploading..." : "Attach"}
          </button>
        </div>
      </form>
    </div>
  );
}