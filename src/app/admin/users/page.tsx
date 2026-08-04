import {
  changeUserRoleAction,
  createUserAction,
  resendInvitationAction,
  setUserStatusAction,
} from "@/actions/admin-actions";
import { SectionHeading } from "@/components/section-heading";
import { SubmitButton } from "@/components/submit-button";
import { prisma } from "@/lib/prisma";

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const query = await searchParams;
  const users = await prisma.user.findMany({
    orderBy: { createdAt: "desc" },
  });

  return (
    <div className="space-y-8">
      <SectionHeading eyebrow="Users" title="Manage students, trainers, and admins" description="Create accounts by invitation so users choose their own password." />
      {query.invited ? (
        <div className="surface-card border-emerald-200 bg-emerald-50/90 p-5 text-sm text-emerald-700">
          Invitation sent. In local development, check `storage/dev-emails/` for the set-password link.
        </div>
      ) : null}
      {query.invitationResent ? (
        <div className="surface-card border-emerald-200 bg-emerald-50/90 p-5 text-sm text-emerald-700">
          Invitation resent.
        </div>
      ) : null}
      <div className="grid gap-4">
        {users.map((user) => (
          <article key={user.id} className="surface-card p-6">
            <h2 className="text-lg font-semibold text-slate-900">{user.firstName} {user.lastName}</h2>
            <p className="mt-2 text-sm text-slate-600">
              {user.email} • {user.role.replaceAll("_", " ")} • {user.accountStatus.replaceAll("_", " ")}
            </p>
            <div className="mt-5 grid gap-3 md:grid-cols-4">
              {user.accountStatus === "INVITED" ? (
                <form action={resendInvitationAction}>
                  <input type="hidden" name="userId" value={user.id} />
                  <SubmitButton label="Resend invite" pendingLabel="Sending..." className="w-full" />
                </form>
              ) : null}
              <form action={setUserStatusAction} className="grid gap-2">
                <input type="hidden" name="userId" value={user.id} />
                <select name="status" defaultValue={user.accountStatus} className="rounded-2xl border border-[color:var(--border)] px-4 py-3 text-sm">
                  <option value="ACTIVE">Active</option>
                  <option value="SUSPENDED">Suspended</option>
                  <option value="DISABLED">Disabled</option>
                </select>
                <SubmitButton label="Update status" pendingLabel="Updating..." />
              </form>
              <form action={changeUserRoleAction} className="grid gap-2">
                <input type="hidden" name="userId" value={user.id} />
                <select name="role" defaultValue={user.role} className="rounded-2xl border border-[color:var(--border)] px-4 py-3 text-sm">
                  <option value="STUDENT">Student</option>
                  <option value="TRAINER">Trainer</option>
                  <option value="ADMIN">Admin</option>
                  <option value="SUPER_ADMIN">Super Admin</option>
                </select>
                <SubmitButton label="Update role" pendingLabel="Updating..." />
              </form>
            </div>
          </article>
        ))}
      </div>
      <div className="surface-card p-8">
        <form action={createUserAction} className="grid gap-4 md:grid-cols-2">
          <input name="firstName" placeholder="First name" className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <input name="lastName" placeholder="Last name" className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <input name="email" type="email" placeholder="Email" className="rounded-2xl border border-[color:var(--border)] px-4 py-3" />
          <select name="role" className="rounded-2xl border border-[color:var(--border)] px-4 py-3">
            <option value="STUDENT">Student</option>
            <option value="TRAINER">Trainer</option>
            <option value="ADMIN">Admin</option>
            <option value="SUPER_ADMIN">Super Admin</option>
          </select>
          <div className="md:col-span-2">
            <SubmitButton label="Send invitation" pendingLabel="Sending..." />
          </div>
        </form>
      </div>
    </div>
  );
}
