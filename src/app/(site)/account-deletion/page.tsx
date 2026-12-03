import { SectionHeading } from "@/components/section-heading";
import { siteConfig } from "@/lib/site";

export const metadata = { title: "Delete your account" };

export default function AccountDeletionPage() {
  return (
    <div className="container-shell space-y-10 py-16">
      <SectionHeading eyebrow="Your account" title="Delete your account" description="How to ask us to delete your EIE Training and EIE Books account and the data linked to it." />
      <div className="surface-card space-y-4 p-8 text-sm leading-8 text-slate-600">
        <p>
          Email <a className="font-semibold text-[color:var(--primary)]" href={`mailto:${siteConfig.supportEmail}?subject=Delete%20my%20account`}>{siteConfig.supportEmail}</a> from
          the address on your account with the subject &ldquo;Delete my account&rdquo;. We will confirm it is you and then delete the account.
        </p>
        <p>
          What is deleted: your sign-in details, name and username, your library, reading progress, reviews and comments, and your device and notification
          registrations for the Android app. What we may keep because the law requires it: records of purchases and certificates issued.
        </p>
        <p>
          Chapters you downloaded to your phone stay on that phone until you delete them in the app or remove the app. Signing out and deleting the account
          do not delete them, and we cannot reach them from here.
        </p>
      </div>
    </div>
  );
}
