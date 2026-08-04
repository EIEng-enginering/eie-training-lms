import { describe, expect, it } from "vitest";
import { getCourseFormErrorMessage, prepareCourseFormValues } from "./course-form";

describe("prepareCourseFormValues", () => {
  it("fills in fallback descriptions and slug when the form is mostly blank", () => {
    const values = prepareCourseFormValues({
      title: "Fire Case Study",
      slug: "",
      shortDescription: "",
      description: "",
      featuredImage: "",
      priceAud: "",
      status: "",
      gstMode: "",
    });

    expect(values.title).toBe("Fire Case Study");
    expect(values.slug).toBe("fire-case-study");
    expect(values.shortDescription.length).toBeGreaterThanOrEqual(20);
    expect(values.description.length).toBeGreaterThanOrEqual(40);
    expect(values.featuredImage).toBeUndefined();
    expect(values.status).toBe("DRAFT");
    expect(values.gstMode).toBe("INCLUSIVE");
  });

  it("keeps the user's longer descriptions intact", () => {
    const values = prepareCourseFormValues({
      title: "Process Safety Leadership",
      slug: "process-safety-leadership",
      shortDescription: "A course for experienced engineers and leaders working in process safety.",
      description:
        "A detailed course for experienced engineers and leaders working in process safety, governance, and barrier assurance across major hazard facilities.",
      priceAud: "2495",
      status: "PUBLISHED",
      gstMode: "EXCLUSIVE",
    });

    expect(values.shortDescription).toBe(
      "A course for experienced engineers and leaders working in process safety.",
    );
    expect(values.description).toContain("barrier assurance");
    expect(values.status).toBe("PUBLISHED");
    expect(values.gstMode).toBe("EXCLUSIVE");
  });
});

describe("getCourseFormErrorMessage", () => {
  it("maps create errors to create-friendly messages", () => {
    expect(getCourseFormErrorMessage("invalid_course")).toContain("course details were incomplete");
    expect(getCourseFormErrorMessage("course_slug_taken")).toContain("slug is already in use");
    expect(getCourseFormErrorMessage("course_delete_failed")).toContain("could not be deleted");
  });
});
