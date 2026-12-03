import Link from "next/link";
import { signOut } from "@/auth";
import { getCurrentSession } from "@/lib/session";
import { siteConfig } from "@/lib/site";
import { LogoMark } from "./logo-mark";

export async function SiteHeader() {
  const session = await getCurrentSession();

  return (
    <header className="sticky top-0 z-40 border-b border-white/60 bg-white/85 backdrop-blur">
      <div className="container-shell flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-4 xl:flex-nowrap">
        <LogoMark compact />
        <nav className="hidden items-center gap-6 lg:flex">
          {siteConfig.nav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="text-sm font-medium text-slate-600 transition hover:text-[color:var(--primary)]"
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-2 sm:gap-3">
          <details className="relative lg:hidden">
            <summary className="cursor-pointer rounded-full border border-[color:var(--border)] px-3 py-2 text-sm font-semibold">Menu</summary>
            <nav aria-label="Main navigation" className="absolute right-0 mt-2 grid min-w-48 gap-1 rounded-xl border border-[color:var(--border)] bg-white p-2 shadow-lg">
              {siteConfig.nav.map((item) => <Link key={item.href} href={item.href} className="rounded-lg px-3 py-2 text-sm font-medium hover:bg-slate-100">{item.label}</Link>)}
            </nav>
          </details>
          {session?.user ? (
            <>
              <Link
                href="/dashboard"
                className="rounded-full border border-[color:var(--border)] px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-[color:var(--primary)] hover:text-[color:var(--primary)]"
              >
                Dashboard
              </Link>
              <form
                action={async () => {
                  "use server";
                  await signOut({ redirectTo: "/" });
                }}
              >
                <button
                  type="submit"
                  className="rounded-full bg-[color:var(--primary)] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[color:var(--primary-strong)]"
                >
                  Sign out
                </button>
              </form>
            </>
          ) : (
            <>
              <Link
                href="/login"
                className="rounded-full border border-[color:var(--border)] px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-[color:var(--primary)] hover:text-[color:var(--primary)]"
              >
                Log in
              </Link>
              <Link
                href="/register"
                className="rounded-full bg-[color:var(--primary)] px-4 py-2 text-sm font-semibold text-white! transition hover:bg-[color:var(--primary-strong)]"
              >
                Register
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
