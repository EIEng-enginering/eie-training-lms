import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { ZodError, type ZodType } from "zod";
import { CoreError } from "@/lib/fiction/core";
import { resolveContext, type MobileContext } from "./context";
import { mobileEnv, parseVersion, versionBelow } from "./config";
import { ApiError, errorResponse, type ErrorCode } from "./errors";
import { limit, MINUTE } from "./limits";

type RouteArgs<P> = { params: Promise<P> };
type Options = {
  /** "none": never reads a token. "optional": guest or signed in. "required": signed in. */
  auth: "none" | "optional" | "required";
  /** The config endpoint must answer even when the app is too old or the site is in maintenance. */
  exempt?: boolean;
};

/** Maps the shared fiction rules' errors onto API error codes. */
export function fromCore(error: CoreError): ApiError {
  const code: ErrorCode = error.code;
  return new ApiError(code, undefined, error.details ? { details: error.details } : {});
}

/**
 * Wraps a route handler with the rules every mobile call shares: maintenance and minimum-version gates, token handling,
 * the per-device GET limit, and one error envelope no matter what fails inside.
 */
export function mobile<P = Record<string, never>>(options: Options, handler: (ctx: MobileContext, params: P) => Promise<Response>) {
  return async (req: Request, args: RouteArgs<P>): Promise<Response> => {
    try {
      const env = mobileEnv();
      if (!options.exempt) {
        if (env.maintenanceMessage) throw new ApiError("maintenance", env.maintenanceMessage);
        const have = parseVersion(req.headers.get("x-app-version"));
        const need = parseVersion(env.minAppVersion);
        if (have && need && versionBelow(have, need)) throw new ApiError("upgrade_required");
      }
      const ctx = await resolveContext(req, options.auth !== "none");
      if (options.auth === "required" && !ctx.user) throw new ApiError("unauthorized");
      if (req.method === "GET") limit(`mobile:get:${ctx.deviceId ?? ctx.ip}`, 300, MINUTE);
      const params = (args?.params ? await args.params : {}) as P;
      return await handler(ctx, params);
    } catch (error) {
      if (error instanceof ApiError) return errorResponse(error);
      if (error instanceof CoreError) return errorResponse(fromCore(error));
      if (error instanceof ZodError) {
        const details: Record<string, string> = {};
        for (const issue of error.issues) details[issue.path.join(".") || "body"] ??= issue.message;
        return errorResponse(new ApiError("validation_failed", undefined, { details }));
      }
      console.error("mobile api error", error instanceof Error ? error.name : "unknown");
      return errorResponse(new ApiError("server_error"));
    }
  };
}

/** Parses and validates a JSON body that was already read as text (the idempotency check needs the raw text). */
export function parseJson<T>(text: string, schema: ZodType<T>): T {
  if (text.length > 200_000) throw new ApiError("bad_request");
  let raw: unknown;
  try {
    raw = text ? JSON.parse(text) : {};
  } catch {
    throw new ApiError("bad_request");
  }
  return schema.parse(raw);
}

export async function readJson<T>(req: Request, schema: ZodType<T>): Promise<T> {
  return parseJson(await req.text(), schema);
}

export function etagOf(...parts: (string | number | Date | null | undefined)[]) {
  const text = parts.map((part) => (part instanceof Date ? part.getTime() : String(part ?? ""))).join("|");
  return `"${createHash("sha1").update(text).digest("hex").slice(0, 20)}"`;
}

/** Sends the body with an ETag, or a 304 when the app already has this version. */
export function withEtag(req: Request, etag: string, body: unknown, cacheControl: string) {
  const headers = { ETag: etag, "Cache-Control": cacheControl, Vary: "Authorization, X-Adult-Confirmed, X-EIE-Show-Adult" };
  const given = req.headers.get("if-none-match");
  if (given && given.split(",").map((value) => value.trim().replace(/^W\//, "")).includes(etag)) return new NextResponse(null, { status: 304, headers });
  return new NextResponse(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", "X-Content-Type-Options": "nosniff", ...headers } });
}

export function pageSize(url: URL, fallback = 20, max = 50) {
  const value = Number(url.searchParams.get("limit") ?? fallback);
  if (!Number.isInteger(value) || value < 1 || value > max) throw new ApiError("bad_request");
  return value;
}

/** A path number such as a chapter position. Anything that is not a whole number of at least 1 is treated as not found. */
export function positionParam(value: string) {
  const n = Number(value);
  if (!/^[0-9]{1,9}$/.test(value) || !Number.isInteger(n) || n < 1) throw new ApiError("not_found");
  return n;
}
