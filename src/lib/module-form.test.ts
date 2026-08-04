import { describe, expect, it } from "vitest";
import {
  appendQueryParam,
  getModuleFormErrorMessage,
  prepareModuleFormValues,
} from "./module-form";

describe("prepareModuleFormValues", () => {
  it("fills sensible defaults for a quick module create", () => {
    const values = prepareModuleFormValues(
      {
        courseId: "course-123",
        title: "Hazard Review",
        slug: "",
        description: "",
        sortOrder: "",
        estimatedMinutes: "",
        priceAud: "",
        status: "",
        isPreview: false,
      },
      {
        defaultSortOrder: 4,
      },
    );

    expect(values.slug).toBe("hazard-review");
    expect(values.description.length).toBeGreaterThanOrEqual(20);
    expect(values.sortOrder).toBe("4");
    expect(values.estimatedMinutes).toBe("30");
    expect(values.priceAud).toBe("0");
    expect(values.status).toBe("DRAFT");
  });

  it("preserves explicit values for an existing module update", () => {
    const values = prepareModuleFormValues({
      id: "module-1",
      returnTo: "/admin/modules/module-1",
      courseId: "course-1",
      title: "Barrier Management",
      slug: "barrier-management",
      description: "Barrier management module for process safety learners.",
      sortOrder: "8",
      estimatedMinutes: "55",
      priceAud: "295",
      status: "PUBLISHED",
      isPreview: true,
    });

    expect(values.id).toBe("module-1");
    expect(values.returnTo).toBe("/admin/modules/module-1");
    expect(values.sortOrder).toBe("8");
    expect(values.estimatedMinutes).toBe("55");
    expect(values.priceAud).toBe("295");
    expect(values.status).toBe("PUBLISHED");
    expect(values.isPreview).toBe(true);
  });
});

describe("module form helpers", () => {
  it("maps module errors to user-facing messages", () => {
    expect(getModuleFormErrorMessage("invalid_module")).toContain("Add at least a title");
    expect(getModuleFormErrorMessage("module_slug_taken")).toContain("slug is already in use");
  });

  it("appends a query parameter without losing existing query or hash state", () => {
    expect(appendQueryParam("/admin/courses/abc#modules", "moduleSaved", "1")).toBe(
      "/admin/courses/abc?moduleSaved=1#modules",
    );
    expect(appendQueryParam("/admin/modules/123?saved=1", "error", "invalid_module")).toBe(
      "/admin/modules/123?saved=1&error=invalid_module",
    );
  });
});
