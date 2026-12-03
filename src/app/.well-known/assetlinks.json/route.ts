export const dynamic = "force-dynamic";

const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

/**
 * Digital Asset Links for Android App Links. The package names and certificate fingerprints come from the environment
 * (MOBILE_ANDROID_PACKAGE, MOBILE_ANDROID_SHA256_CERTS), so each site publishes only its own app: the staging package must appear on staging only.
 * With nothing configured the file is a valid empty list.
 */
export function GET() {
  const packages = (process.env.MOBILE_ANDROID_PACKAGE ?? "").split(",").map((value) => value.trim()).filter((value) => /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(value));
  const fingerprints = (process.env.MOBILE_ANDROID_SHA256_CERTS ?? "").split(",").map((value) => value.trim().toUpperCase()).filter((value) => FINGERPRINT.test(value));
  const statements = packages.length && fingerprints.length
    ? packages.map((packageName) => ({ relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: packageName, sha256_cert_fingerprints: fingerprints } }))
    : [];
  return new Response(JSON.stringify(statements, null, 2), { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" } });
}
