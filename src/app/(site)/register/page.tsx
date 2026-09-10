import { registerAction } from "@/actions/auth-actions";
import { SectionHeading } from "@/components/section-heading";
import { SubmitButton } from "@/components/submit-button";
import Link from "next/link";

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
          description="Create a simple student account with an email address and username. New student accounts can access the training dashboard and the Jet Fire demo model."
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
          <label className="grid gap-2 text-sm font-medium text-slate-700 md:col-span-2">
            Username
            <input
              name="username"
              required
              minLength={3}
              maxLength={32}
              pattern="[A-Za-z0-9][A-Za-z0-9._-]*[A-Za-z0-9]"
              className="rounded-2xl border border-[color:var(--border)] px-4 py-3"
            />
            <span className="text-xs font-normal leading-5 text-slate-500">
              Use 3 to 32 letters, numbers, dots, underscores, or hyphens.
            </span>
          </label>
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Password
            <input name="password" type="password" required className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
            <span className="text-xs font-normal leading-5 text-slate-500">
              Use at least 12 characters with one uppercase letter, one lowercase letter, and one number.
            </span>
          </label>
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Confirm password
            <input name="confirmPassword" type="password" required className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          </label>
          <label className="flex gap-3 text-sm text-slate-700 md:col-span-2">
            <input name="termsAccepted" type="checkbox" required className="mt-1 h-4 w-4 rounded border-[color:var(--border)]" />
            <span>
              I accept the{" "}
              <Link className="font-semibold text-[color:var(--primary)]" href="#registration-terms">
                Terms and Conditions
              </Link>{" "}
              and{" "}
              <Link className="font-semibold text-[color:var(--primary)]" href="/privacy">
                Privacy Policy
              </Link>
              .
            </span>
          </label>
          <div className="md:col-span-2">
            <SubmitButton label="Create account" pendingLabel="Creating account..." />
          </div>
        </form>
        {params.error ? (
          <p className="mt-6 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-700">
            {params.error === "email_exists"
              ? "An account with that email already exists."
              : params.error === "username_exists"
                ? "That username is already taken."
              : params.error === "email_unavailable"
                ? "Registration email could not be sent. Please contact EIE or try again later."
              : "Please check the registration details and try again."}
          </p>
        ) : null}
        <section id="registration-terms" className="mt-8 space-y-4 border-t border-slate-200 pt-6 text-sm leading-6 text-slate-600">
          <div>
            <p className="eyebrow">Terms and Conditions</p>
            <h2 className="mt-2 font-[family-name:var(--font-display)] text-xl font-bold tracking-[0.04em] text-slate-900">
              EIE Training development access terms
            </h2>
          </div>
          <p>
            This EIE Training website is operated for Enhance Integration Engineering Pty Ltd and EiE. It is under active development and is provided for demonstration, training, evaluation, and engineering-screening familiarisation only.
          </p>
          <p>
            Training material, model outputs, calculations, examples, charts, reports, and any generated content are not certified engineering deliverables. Do not rely on them for design, operations, safety-case submission, emergency response, regulatory compliance, procurement, construction, or other real-world decisions without independent review by a competent professional.
          </p>
          <p>
            The modelling tools use simplified assumptions and may contain errors, omissions, incomplete features, unavailable services, or changing behaviour. You are responsible for checking all inputs, assumptions, methods, outputs, and suitability for your purpose.
          </p>
          <p>
            To the maximum extent permitted by law, Enhance Integration Engineering Pty Ltd and EiE are not liable for loss, damage, cost, injury, business interruption, lost data, lost profit, or other consequences arising from use of, inability to use, or reliance on this development website, its training material, or its modelling outputs.
          </p>
          <p>
            Nothing in these terms excludes rights, guarantees, or remedies that cannot lawfully be excluded, including any non-excludable rights under Australian law. If you do not accept these terms, do not create an account or use the development calculation tools.
          </p>
        </section>
      </div>
    </div>
  );
}
