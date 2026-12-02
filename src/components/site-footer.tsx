import Link from "next/link";
import { siteConfig } from "@/lib/site";
import { LogoMark } from "./logo-mark";

export function SiteFooter() {
  return (
    <footer className="mt-20 border-t border-white/70 bg-slate-950 text-slate-200">
      <div className="container-shell grid gap-10 py-14 lg:grid-cols-[1.4fr_0.8fr_0.8fr]">
        <div className="space-y-5">
          <LogoMark className="text-white" tone="dark" />
          <p className="max-w-xl text-sm leading-7 text-slate-400">
            EIE Training delivers professional process safety engineering training for
            individuals, technical teams, and enterprise licence holders across
            Australia and beyond.
          </p>
        </div>
        <div className="space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-lg font-semibold tracking-[0.08em] text-white">
            Explore
          </h2>
          <div className="space-y-3 text-sm text-slate-400">
            {siteConfig.nav.map((item) => (
              <Link key={item.href} href={item.href} className="block transition hover:text-white">
                {item.label}
              </Link>
            ))}
          </div>
        </div>
        <div className="space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-lg font-semibold tracking-[0.08em] text-white">
            Policies
          </h2>
          <div className="space-y-3 text-sm text-slate-400">
            {siteConfig.publicPolicies.map((item) => (
              <Link key={item.href} href={item.href} className="block transition hover:text-white">
                {item.label}
              </Link>
            ))}
            <Link href="/bank-transfer-instructions" className="block transition hover:text-white">
              Bank Transfer Instructions
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
