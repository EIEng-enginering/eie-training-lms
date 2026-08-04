import { Role } from "@prisma/client";
import { DashboardShell } from "@/components/dashboard-shell";
import { dashboardNav } from "@/lib/site";
import { requireRole } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function AdminLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  await requireRole(Role.ADMIN, Role.SUPER_ADMIN);

  return (
    <DashboardShell
      title="Admin Dashboard"
      description="Manage courses, modules, pricing, payments, learners, certificates, reporting, and platform settings."
      navItems={dashboardNav.admin}
    >
      {children}
    </DashboardShell>
  );
}
