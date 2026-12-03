import { loginAction, resendVerificationAction } from "@/actions/auth-actions";
import { SectionHeading } from "@/components/section-heading";
import { SubmitButton } from "@/components/submit-button";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const params = await searchParams;

  const fiction = params.redirectTo?.startsWith("/books") || params.redirectTo?.startsWith("/dashboard/author");
  return (
    <div className="container-shell grid gap-10 py-16 lg:grid-cols-[0.8fr_1.2fr]">
      <div className="space-y-6">
        <SectionHeading
          eyebrow={fiction ? "Books & Web Novels" : "Student Login"}
          title={fiction ? "Sign in to EIE." : "Sign in to continue training."}
          description={fiction ? "Use your EIE account to manage your reading library or publish fiction." : "Students, trainers, administrators, and super-admins all use the same secure credentials flow in Phase 1."}
        />
      </div>
      <div className="surface-card p-8">
        <form action={loginAction} className="grid gap-5">
          <input type="hidden" name="redirectTo" value={params.redirectTo || ""} />
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Email or username
            <input name="identifier" required className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          </label>
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Password
            <input name="password" type="password" required className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          </label>
          <SubmitButton label="Log in" pendingLabel="Signing in..." />
        </form>
        <div className="mt-6 flex flex-wrap gap-4 text-sm text-slate-600">
          <a href="/forgot-password" className="font-semibold text-[color:var(--primary)]">
            Forgot password?
          </a>
          <a href="/register" className="font-semibold text-[color:var(--primary)]">
            Create account
          </a>
        </div>
        {params.error ? (
          <p className="mt-6 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-700">
            {params.error === "email_not_verified"
              ? "Please verify your email before signing in."
              : "We could not sign you in with those credentials."}
          </p>
        ) : null}
        {params.error === "email_not_verified" && params.email ? (
          <form action={resendVerificationAction} className="mt-4">
            <input type="hidden" name="email" value={params.email} />
            <SubmitButton label="Resend verification email" pendingLabel="Sending..." className="bg-[color:var(--accent)] hover:brightness-95" />
          </form>
        ) : null}
        {params.registered ? (
          <p className="mt-6 rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
            Registration complete. You can sign in with your email address or username.
          </p>
        ) : null}
        {params.reset ? (
          <p className="mt-6 rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
            Password updated. You can sign in now.
          </p>
        ) : null}
      </div>
    </div>
  );
}
