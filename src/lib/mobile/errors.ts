import { NextResponse } from "next/server";

/** The codes in spec/07 section 1.2, plus four the Android client already understands (progress_removed, idempotency_conflict, book_withdrawn, chapter_withdrawn). */
export type ErrorCode =
  | "bad_request" | "unauthorized" | "invalid_credentials" | "email_not_verified" | "account_inactive" | "invalid_token"
  | "email_taken" | "username_taken" | "community_suspended" | "downloads_not_permitted" | "chapter_locked" | "not_found"
  | "conflict" | "progress_removed" | "idempotency_conflict" | "upgrade_required" | "validation_failed" | "rate_limited"
  | "maintenance" | "server_error" | "book_withdrawn" | "chapter_withdrawn";

export const ERROR_STATUS: Record<ErrorCode, number> = {
  bad_request: 400, unauthorized: 401, invalid_credentials: 401, email_not_verified: 403, account_inactive: 403, invalid_token: 400,
  email_taken: 409, username_taken: 409, community_suspended: 403, downloads_not_permitted: 403, chapter_locked: 403, not_found: 404,
  conflict: 409, progress_removed: 409, idempotency_conflict: 409, upgrade_required: 410, validation_failed: 422, rate_limited: 429,
  maintenance: 503, server_error: 500, book_withdrawn: 410, chapter_withdrawn: 410,
};

const DEFAULT_MESSAGE: Record<ErrorCode, string> = {
  bad_request: "The request was not valid.",
  unauthorized: "Please sign in again.",
  invalid_credentials: "Check your details and try again.",
  email_not_verified: "Verify your email address to sign in.",
  account_inactive: "This account is not active.",
  invalid_token: "This link has expired or was already used.",
  email_taken: "An account with this email already exists.",
  username_taken: "That username is already in use.",
  community_suspended: "Posting is not available on this account.",
  downloads_not_permitted: "This title cannot be saved for offline reading.",
  chapter_locked: "This chapter is not available to you.",
  not_found: "This title is not available.",
  conflict: "The data changed. Refresh and try again.",
  progress_removed: "This book was removed from the library.",
  idempotency_conflict: "That request key was already used for a different request.",
  upgrade_required: "Update the app to continue.",
  validation_failed: "Some fields need attention.",
  rate_limited: "Too many requests. Please wait and try again.",
  maintenance: "The service is down for maintenance.",
  server_error: "Something went wrong. Please try again.",
  book_withdrawn: "This title has been withdrawn.",
  chapter_withdrawn: "This chapter has been withdrawn.",
};

export class ApiError extends Error {
  readonly status: number;
  constructor(readonly code: ErrorCode, message?: string, readonly opts: { retryAfterSeconds?: number; details?: Record<string, unknown> } = {}) {
    super(message ?? DEFAULT_MESSAGE[code]);
    this.status = ERROR_STATUS[code];
  }
}

const baseHeaders = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

export function errorResponse(error: ApiError, extra: Record<string, string> = {}) {
  const retry = error.opts.retryAfterSeconds ?? null;
  return new NextResponse(JSON.stringify({ error: { code: error.code, message: error.message, retryAfterSeconds: retry, details: error.opts.details ?? null } }), {
    status: error.status,
    headers: { ...baseHeaders, ...extra, ...(retry ? { "Retry-After": String(retry) } : {}) },
  });
}

export function json(body: unknown, init: { status?: number; headers?: Record<string, string> } = {}) {
  return new NextResponse(JSON.stringify(body), { status: init.status ?? 200, headers: { ...baseHeaders, ...init.headers } });
}

export function noContent(headers: Record<string, string> = {}) {
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store", ...headers } });
}
