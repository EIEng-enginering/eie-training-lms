import { createUserAction } from "@/actions/admin-actions";
import { SectionHeading } from "@/components/section-heading";
import { SubmitButton } from "@/components/submit-button";
import { prisma } from "@/lib/prisma";

export default async function AdminUsersPage() {
  const users = await prisma.user.findMany({
    orderBy: { createdAt: "desc" },
  });

  return (
    <div className="space-y-8">
      <SectionHeading eyebrow="Users" title="Manage students, trainers, and admins" description="Phase 1 supports admin-created user accounts with role-based access." />
      <div className="grid gap-4">
        {users.map((user) => (
          <article key={user.id} className="surface-card p-6">
            <h2 className="text-lg font-semibold text-slate-900">{user.firstName} {user.lastName}</h2>
            <p className="mt-2 text-sm text-slate-600">{user.email} • {user.role.replaceAll("_", " ")}</p>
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
          <input name="password" type="password" placeholder="Temporary password" className="rounded-2xl border border-[color:var(--border)] px-4 py-3 md:col-span-2" />
          <div className="md:col-span-2">
            <SubmitButton label="Create user" pendingLabel="Saving..." />
          </div>
        </form>
      </div>
    </div>
  );
}
