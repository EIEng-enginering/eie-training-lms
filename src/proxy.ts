import { Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { hasAnyRole } from "@/lib/permissions";
import { CALCULATION_ALLOWED_ROLES } from "@/lib/calculations/roles";

const roleMatrix = [
  {
    prefix: "/dashboard",
    roles: [Role.STUDENT, Role.TRAINER, Role.ADMIN, Role.SUPER_ADMIN],
  },
  {
    prefix: "/trainer",
    roles: [Role.TRAINER, Role.ADMIN, Role.SUPER_ADMIN],
  },
  {
    prefix: "/admin",
    roles: [Role.ADMIN, Role.SUPER_ADMIN],
  },
  {
    prefix: "/calculations",
    roles: [...CALCULATION_ALLOWED_ROLES],
  },
];

export default auth((request) => {
  const session = request.auth;
  const pathname = request.nextUrl.pathname;
  const matchedRule = roleMatrix.find((rule) => pathname.startsWith(rule.prefix));

  if (!matchedRule) {
    return NextResponse.next();
  }

  if (!session?.user) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirectTo", pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (!hasAnyRole(session.user.role, matchedRule.roles)) {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  return NextResponse.next();
});

export const config = {
  matcher: ["/dashboard/:path*", "/trainer/:path*", "/admin/:path*", "/calculations", "/calculations/:path*"],
};
