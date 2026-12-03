import { reportFiction } from "@/lib/fiction/actions";

export function ReportForm({ slug, target, id }: { slug: string; target: "book" | "chapter" | "comment" | "review"; id: string }) {
  return <details className="fiction-report">
    <summary>Report {target === "book" ? "title" : target}</summary>
    <form action={reportFiction.bind(null, slug, target, id)} className="fiction-form">
      <label>Reason<textarea name="reason" rows={2} maxLength={1200} required /></label>
      <button className="fiction-button outline">Send report</button>
    </form>
  </details>;
}

export function readerName(user: { username: string | null }) {
  return user.username ?? "EIE reader";
}
