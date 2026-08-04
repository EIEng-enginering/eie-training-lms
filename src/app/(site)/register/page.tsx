import { registerAction } from "@/actions/auth-actions";
import { SectionHeading } from "@/components/section-heading";
import { SubmitButton } from "@/components/submit-button";

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const params = await searchParams;

  return (
    <div className="container-shell grid gap-10 py-16 lg:grid-cols-[0.8fr_1.2fr]">
      <div className="space-y-6">
        <SectionHeading
          eyebrow="Student Registration"
          title="Create your EIE Training account."
          description="Email verification is required before the account receives full access."
        />
      </div>
      <div className="surface-card p-8">
        <form action={registerAction} className="grid gap-5 md:grid-cols-2">
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            First name
            <input name="firstName" required className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          </label>
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Last name
            <input name="lastName" required className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          </label>
          <label className="grid gap-2 text-sm font-medium text-slate-700 md:col-span-2">
            Email
            <input name="email" type="email" required className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          </label>
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Password
            <input name="password" type="password" required className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          </label>
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Confirm password
            <input name="confirmPassword" type="password" required className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          </label>
          <div className="md:col-span-2">
            <SubmitButton label="Create account" pendingLabel="Creating account..." />
          </div>
        </form>
        {params.error ? (
          <p className="mt-6 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-700">
            {params.error === "email_exists"
              ? "An account with that email already exists."
              : "Please check the registration details and try again."}
          </p>
        ) : null}
      </div>
    </div>
  );
}
