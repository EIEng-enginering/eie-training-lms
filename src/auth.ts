import { PrismaAdapter } from "@auth/prisma-adapter";
import { AccountStatus, Role } from "@prisma/client";
import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { prisma } from "@/lib/prisma";
import { verifyPassword } from "@/lib/passwords";
import { loginSchema } from "@/lib/validators";

class UnverifiedEmailError extends CredentialsSignin {
  code = "email_not_verified";
}

class InactiveAccountError extends CredentialsSignin {
  code = "account_inactive";
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(prisma),
  trustHost: true,
  session: {
    strategy: "jwt",
  },
  pages: {
    signIn: "/login",
  },
  providers: [
    Credentials({
      credentials: {
        email: {},
        password: {},
      },
      authorize: async (credentials) => {
        const parsed = loginSchema.safeParse(credentials);

        if (!parsed.success) {
          return null;
        }

        const user = await prisma.user.findUnique({
          where: {
            email: parsed.data.email,
          },
        });

        if (!user) {
          return null;
        }

        const isValidPassword = await verifyPassword(parsed.data.password, user.passwordHash);

        if (!isValidPassword) {
          return null;
        }

        if (user.accountStatus !== AccountStatus.ACTIVE) {
          if (user.accountStatus === AccountStatus.PENDING_VERIFICATION) {
            throw new UnverifiedEmailError();
          }

          throw new InactiveAccountError();
        }

        if (!user.emailVerifiedAt) {
          throw new UnverifiedEmailError();
        }

        prisma.user
          .update({
            where: { id: user.id },
            data: { lastLoginAt: new Date() },
          })
          .catch(() => undefined);

        return {
          id: user.id,
          email: user.email,
          name: `${user.firstName} ${user.lastName}`,
          role: user.role,
          firstName: user.firstName,
          lastName: user.lastName,
          authVersion: user.authVersion,
        };
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = user.role;
        token.firstName = user.firstName || "";
        token.lastName = user.lastName || "";
        token.authVersion = user.authVersion || 0;
      }

      return token;
    },
    session({ session, token }) {
      if (session.user) {
        session.user.id = typeof token.id === "string" ? token.id : token.sub || "";
        session.user.role = (token.role as Role | undefined) || Role.STUDENT;
        session.user.firstName = typeof token.firstName === "string" ? token.firstName : "";
        session.user.lastName = typeof token.lastName === "string" ? token.lastName : "";
        session.user.authVersion = typeof token.authVersion === "number" ? token.authVersion : 0;
      }

      return session;
    },
  },
});
