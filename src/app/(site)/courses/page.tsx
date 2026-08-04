import { CourseCard } from "@/components/course-card";
import { SectionHeading } from "@/components/section-heading";
import { getPublishedCourses } from "@/lib/queries";

export default async function CoursesPage() {
  const courses = await getPublishedCourses();

  return (
    <div className="container-shell space-y-10 py-16">
      <SectionHeading
        eyebrow="Course Catalogue"
        title="Browse current EIE Training course offerings."
        description="Guests can view public course details, outlines, pricing, sample modules, and preview assessments before purchasing."
      />
      <div className="grid gap-6 lg:grid-cols-2">
        {courses.map((course) => (
          <CourseCard
            key={course.id}
            course={{
              title: course.title,
              slug: course.slug,
              shortDescription: course.shortDescription,
              priceAud: course.priceAud,
              modules: course.modules,
            }}
          />
        ))}
      </div>
    </div>
  );
}
