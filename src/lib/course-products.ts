import { CourseStatus, GstMode, ProductStatus, ProductType, type Course, type Product } from "@prisma/client";

type CourseProductCandidate = Pick<Product, "id" | "type" | "moduleId" | "status">;

export function getWholeCourseProduct(products: CourseProductCandidate[]) {
  return (
    products.find(
      (product) =>
        product.type === ProductType.COURSE &&
        product.moduleId === null &&
        product.status === ProductStatus.ACTIVE,
    ) ?? null
  );
}

export function mapCourseStatusToProductStatus(courseStatus: CourseStatus) {
  switch (courseStatus) {
    case CourseStatus.PUBLISHED:
      return ProductStatus.ACTIVE;
    case CourseStatus.ARCHIVED:
      return ProductStatus.ARCHIVED;
    case CourseStatus.DRAFT:
    default:
      return ProductStatus.DRAFT;
  }
}

export function buildWholeCourseProductData(
  course: Pick<Course, "id" | "title" | "shortDescription" | "priceAud" | "gstMode" | "status">,
) {
  return {
    type: ProductType.COURSE,
    title: `${course.title} Course`,
    description:
      course.shortDescription ||
      `Full course access for ${course.title} with secure lesson viewing, progress tracking, and assessments.`,
    priceAud: course.priceAud,
    gstMode: course.gstMode as GstMode,
    status: mapCourseStatusToProductStatus(course.status),
    courseId: course.id,
    moduleId: null,
    bundleId: null,
    subscriptionPlanId: null,
  };
}
