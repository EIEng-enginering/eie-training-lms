import { Role } from "@prisma/client";
import { DashboardShell } from "@/components/dashboard-shell";
import { requireCalculationUser } from "@/lib/calculations/access";
import { dashboardNav } from "@/lib/site";

const studentCalculationNav = [
  ...dashboardNav.student,
  { href: "/calculations", label: "Calculations" },
  { href: "/calculations/jet-fire", label: "Jet Fire" },
] as const;

export async function CalculationsPortalShell({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const user = await requireCalculationUser();
  const navItems =
    user.role === Role.STUDENT
      ? studentCalculationNav
      : user.role === Role.TRAINER
        ? dashboardNav.trainer
        : dashboardNav.admin;

  return (
    <DashboardShell
      title={user.role === Role.STUDENT ? "Student Dashboard" : user.role === Role.TRAINER ? "Trainer Dashboard" : "Admin Dashboard"}
      description="EIE Safety & Risk Modelling Portal. Projects and cases are saved separately from training. Training remains the site home."
      navItems={navItems}
    >
      {children}
    </DashboardShell>
  );
}
