import { Role } from "@prisma/client";
import { DashboardShell } from "@/components/dashboard-shell";
import { dashboardNav } from "@/lib/site";
import { requireRole } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function TrainerLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  await requireRole(Role.TRAINER, Role.ADMIN, Role.SUPER_ADMIN);

  return (
    <DashboardShell
      title="Trainer Dashboard"
      description="Review assigned courses, learner progress, exam outcomes, and trainer-facing reports."
      navItems={dashboardNav.trainer}
    >
      {children}
    </DashboardShell>
  );
}
