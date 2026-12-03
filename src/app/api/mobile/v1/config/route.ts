import { siteConfig } from "@/lib/site";
import { taxonomyPayload } from "@/lib/mobile/catalogue";
import { mobileEnv } from "@/lib/mobile/config";
import { json } from "@/lib/mobile/errors";
import { mobile } from "@/lib/mobile/handler";

export const dynamic = "force-dynamic";

export const GET = mobile({ auth: "none", exempt: true }, async () => {
  const env = mobileEnv();
  const site = siteConfig.url.replace(/\/$/, "");
  const taxonomy = await taxonomyPayload();
  return json({
    apiVersion: 1,
    minAppVersion: env.minAppVersion,
    latestAppVersion: env.latestAppVersion,
    maintenance: { active: Boolean(env.maintenanceMessage), message: env.maintenanceMessage },
    siteUrl: site,
    features: { comments: true, reviews: true, pushAlerts: env.pushConfigured, offlineDownloads: env.offlineDownloads, lockedChapterLink: env.lockedLink, requireIntegrity: env.requireIntegrity, registration: env.registration },
    limits: { commentMax: 2000, reviewMax: 3000, reportMax: 1200, pageSizeMax: 50, downloadBatchMax: 50 },
    taxonomyVersion: taxonomy.version,
    legal: { privacyUrl: `${site}/privacy`, termsUrl: `${site}/terms`, deleteAccountUrl: `${site}/account-deletion`, supportEmail: siteConfig.supportEmail },
  }, { headers: { "Cache-Control": "public, max-age=60" } });
});
