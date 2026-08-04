import { CourseStatus, GstMode, ProductStatus, ProductType } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  buildWholeCourseProductData,
  getWholeCourseProduct,
  mapCourseStatusToProductStatus,
} from "./course-products";

describe("course product helpers", () => {
  it("picks the active whole-course product instead of the first related product", () => {
    const product = getWholeCourseProduct([
      {
        id: "module-product-1",
        type: ProductType.MODULE,
        moduleId: "module-1",
        status: ProductStatus.ACTIVE,
      },
      {
        id: "course-product-1",
        type: ProductType.COURSE,
        moduleId: null,
        status: ProductStatus.ACTIVE,
      },
    ]);

    expect(product?.id).toBe("course-product-1");
  });

  it("maps course status to the matching product status", () => {
    expect(mapCourseStatusToProductStatus(CourseStatus.DRAFT)).toBe(ProductStatus.DRAFT);
    expect(mapCourseStatusToProductStatus(CourseStatus.PUBLISHED)).toBe(ProductStatus.ACTIVE);
    expect(mapCourseStatusToProductStatus(CourseStatus.ARCHIVED)).toBe(ProductStatus.ARCHIVED);
  });

  it("builds whole-course product data from the course record", () => {
    const data = buildWholeCourseProductData({
      id: "course-1",
      title: "Process Safety Basics",
      shortDescription: "A complete process safety course.",
      priceAud: 3495 as never,
      gstMode: GstMode.INCLUSIVE,
      status: CourseStatus.PUBLISHED,
    });

    expect(data.type).toBe(ProductType.COURSE);
    expect(data.title).toBe("Process Safety Basics Course");
    expect(data.status).toBe(ProductStatus.ACTIVE);
    expect(data.courseId).toBe("course-1");
    expect(data.moduleId).toBeNull();
  });
});
