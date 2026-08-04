import { Role } from "@prisma/client";
import { DashboardShell } from "@/components/dashboard-shell";
import { dashboardNav } from "@/lib/site";
import { requireRole } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function StudentDashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  await requireRole(Role.STUDENT, Role.TRAINER, Role.ADMIN, Role.SUPER_ADMIN);

  return (
    <DashboardShell
      title="Student Dashboard"
      description="Continue learning, track progress, manage purchases, and download certificates."
      navItems={dashboardNav.student}
    >
      {children}
    </DashboardShell>
  );
}
