import type { DefaultSession } from "next-auth";
import type { Role } from "@prisma/client";

declare module "next-auth" {
  interface Session {
    user: DefaultSession["user"] & {
      id: string;
      role: Role;
      firstName: string;
      lastName: string;
      username: string;
      authVersion: number;
    };
  }

  interface User {
    role: Role;
    firstName?: string;
    lastName?: string;
    username?: string;
    authVersion?: number;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id?: string;
    role?: Role;
    firstName?: string;
    lastName?: string;
    username?: string;
    authVersion?: number;
  }
}
