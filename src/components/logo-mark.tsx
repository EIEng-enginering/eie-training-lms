import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/utils";

type LogoMarkProps = {
  className?: string;
  compact?: boolean;
  /** Use "dark" on dark backgrounds so the subtitle keeps a 4.5:1 contrast ratio. */
  tone?: "light" | "dark";
};

export function LogoMark({ className, compact = false, tone = "light" }: LogoMarkProps) {
  return (
    <Link href="/" className={cn("flex items-center gap-3", className)}>
      <Image
        src="/eie-logo.jpg"
        alt="Enhance Integration Engineering Pty Ltd logo"
        width={compact ? 44 : 56}
        height={compact ? 44 : 56}
        className="rounded-2xl bg-white object-cover shadow-sm"
      />
      <div>
        <p className="font-[family-name:var(--font-display)] text-xl font-bold tracking-[0.12em] text-[color:var(--primary)]">
          EIE TRAINING
        </p>
        {!compact ? (
          <p className={cn("text-sm font-medium", tone === "dark" ? "text-slate-300" : "text-slate-500")}>
            Enhance Integration Engineering Pty Ltd
          </p>
        ) : null}
      </div>
    </Link>
  );
}
