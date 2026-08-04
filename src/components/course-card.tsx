import Link from "next/link";
import { siteConfig } from "@/lib/site";

type CourseCardProps = {
  course: {
    title: string;
    slug: string;
    shortDescription: string;
    priceAud: number | string | { toNumber?: () => number };
    modules: Array<{ id: string }>;
  };
};

export function CourseCard({ course }: CourseCardProps) {
  return (
    <article className="surface-card flex h-full flex-col p-6">
      <span className="eyebrow w-fit">Process Safety</span>
      <h2 className="mt-6 font-[family-name:var(--font-display)] text-2xl font-bold text-slate-900">
        {course.title}
      </h2>
      <p className="mt-4 flex-1 text-sm leading-7 text-slate-600">{course.shortDescription}</p>
      <div className="mt-6 flex items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">
            Enquiry
          </p>
          <p className="mt-1 text-2xl font-bold text-[color:var(--primary)]">
            {siteConfig.temporaryPricingMessage}
          </p>
          <p className="text-sm text-slate-500">{course.modules.length} modules included</p>
        </div>
        <Link
          href={`/courses/${course.slug}`}
          className="rounded-full bg-[color:var(--primary)] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[color:var(--primary-strong)]"
        >
          View course
        </Link>
      </div>
    </article>
  );
}
