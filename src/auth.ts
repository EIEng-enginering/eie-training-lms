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
        identifier: {},
        password: {},
      },
      authorize: async (credentials) => {
        const parsed = loginSchema.safeParse(credentials);

        if (!parsed.success) {
          return null;
        }

        const user = await prisma.user.findFirst({
          where: {
            OR: [{ email: parsed.data.identifier }, { username: parsed.data.identifier }],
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
          username: user.username || undefined,
          role: user.role,
          firstName: user.firstName,
          lastName: user.lastName,
          authVersion: user.authVersion,
        };
      },
    }),
  ],
  callbacks: {
    redirect({ url, baseUrl }) {
      const configured = (process.env.NEXTAUTH_URL || baseUrl || "http://127.0.0.1:3020").replace(/\/$/, "");
      let target = url || configured;

      if (target.startsWith("/")) {
        target = `${configured}${target}`;
      }

      try {
        const parsed = new URL(target);
        const wanted = new URL(configured);
        const loopback = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
        if (loopback && (parsed.port === "3020" || parsed.port === wanted.port)) {
          parsed.protocol = wanted.protocol;
          parsed.hostname = wanted.hostname;
          parsed.port = wanted.port;
          return parsed.toString();
        }
        if (parsed.origin === wanted.origin) {
          return parsed.toString();
        }
      } catch {
        return configured;
      }

      return configured;
    },    jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = user.role;
        token.firstName = user.firstName || "";
        token.lastName = user.lastName || "";
        token.username = user.username || "";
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
        session.user.username = typeof token.username === "string" ? token.username : "";
        session.user.authVersion = typeof token.authVersion === "number" ? token.authVersion : 0;
      }

      return session;
    },
  },
});
