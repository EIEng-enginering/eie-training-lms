import { ProductType } from "@prisma/client";

type PurchaseRedirectProduct = {
  type: ProductType;
  course?: { slug: string } | null;
  module?: { slug: string } | null;
};

export function isTestCheckoutEnabled() {
  if (process.env.NODE_ENV === "production") {
    return false;
  }

  if (process.env.TEST_CHECKOUT_BYPASS === "true") {
    return true;
  }

  if (process.env.TEST_CHECKOUT_BYPASS === "false") {
    return false;
  }

  return false;
}

export function getPostPurchaseRedirectPath(product: PurchaseRedirectProduct) {
  switch (product.type) {
    case ProductType.COURSE:
      return product.course?.slug
        ? `/dashboard/courses/${product.course.slug}?purchased=1`
        : "/dashboard/courses?purchased=1";
    case ProductType.MODULE:
      return product.module?.slug
        ? `/dashboard/modules/${product.module.slug}?purchased=1`
        : "/dashboard/courses?purchased=1";
    case ProductType.FICTION_BOOK:
      return "/books/library";
    case ProductType.FICTION_CREDITS:
      return "/books/credits";
    case ProductType.BUNDLE:
    case ProductType.SUBSCRIPTION:
    case ProductType.TEAM_LICENCE:
    default:
      return "/dashboard/courses?purchased=1";
  }
}
