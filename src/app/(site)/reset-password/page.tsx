import { resetPasswordAction } from "@/actions/auth-actions";
import { SectionHeading } from "@/components/section-heading";
import { SubmitButton } from "@/components/submit-button";

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const params = await searchParams;

  return (
    <div className="container-shell grid gap-10 py-16 lg:grid-cols-[0.8fr_1.2fr]">
      <SectionHeading
        eyebrow="Reset Password"
        title="Choose a new password."
        description="Use a strong password with at least 12 characters, including upper and lower case letters and a number."
      />
      <div className="surface-card p-8">
        <form action={resetPasswordAction} className="grid gap-5">
          <input type="hidden" name="token" value={params.token || ""} />
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            New password
            <input name="password" type="password" required className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          </label>
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Confirm password
            <input name="confirmPassword" type="password" required className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          </label>
          <SubmitButton label="Reset password" pendingLabel="Updating..." />
        </form>
        {params.error ? (
          <p className="mt-6 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-700">
            The reset link is invalid or the form details need attention.
          </p>
        ) : null}
      </div>
    </div>
  );
}
