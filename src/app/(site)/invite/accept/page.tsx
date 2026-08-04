import Link from "next/link";
import { acceptInvitationAction } from "@/actions/auth-actions";
import { SubmitButton } from "@/components/submit-button";
import { SectionHeading } from "@/components/section-heading";

export default async function AcceptInvitationPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const query = await searchParams;
  const token = query.token || "";

  return (
    <div className="container-shell py-16">
      <div className="surface-card mx-auto max-w-2xl p-10">
        <SectionHeading
          eyebrow="Invitation"
          title="Set your EIE Training password."
          description="Choose a password to activate your invited account. The invitation link is single-use."
        />
        {query.error ? (
          <div className="mt-6 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
            The invitation link could not be used. It may be expired or already consumed.
          </div>
        ) : null}
        {token ? (
          <form action={acceptInvitationAction} className="mt-8 grid gap-4">
            <input type="hidden" name="token" value={token} />
            <input
              name="password"
              type="password"
              placeholder="Password"
              className="rounded-2xl border border-[color:var(--border)] px-4 py-3"
              required
            />
            <input
              name="confirmPassword"
              type="password"
              placeholder="Confirm password"
              className="rounded-2xl border border-[color:var(--border)] px-4 py-3"
              required
            />
            <SubmitButton label="Activate account" pendingLabel="Activating..." />
          </form>
        ) : (
          <div className="mt-8">
            <Link
              href="/login"
              className="rounded-full bg-[color:var(--primary)] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[color:var(--primary-strong)]"
            >
              Go to login
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
