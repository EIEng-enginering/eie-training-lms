import Link from "next/link";
import { LogoMark } from "./logo-mark";

type DashboardShellProps = {
  title: string;
  description: string;
  navItems: ReadonlyArray<{ href: string; label: string }>;
  children: React.ReactNode;
};

export function DashboardShell({
  title,
  description,
  navItems,
  children,
}: DashboardShellProps) {
  return (
    <div className="container-shell grid gap-8 py-8 lg:grid-cols-[280px_1fr]">
      <aside className="surface-card h-fit space-y-8 p-6">
        <LogoMark compact />
        <div>
          <h2 className="font-[family-name:var(--font-display)] text-lg font-bold tracking-[0.06em] text-slate-900">
            {title}
          </h2>
          <p className="mt-2 text-sm text-slate-600">{description}</p>
        </div>
        <nav className="space-y-2">
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="block rounded-2xl px-4 py-3 text-sm font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-[color:var(--primary)]"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </aside>
      <main className="space-y-6">{children}</main>
    </div>
  );
}
