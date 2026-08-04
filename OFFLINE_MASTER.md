# EIE Training Offline Master

Last updated: 2026-08-04

This local project folder is the offline master source for the EIE Training website/LMS in this workspace:

```text
D:\Code\Website3
```

All development work should happen offline in this folder until the owner explicitly asks to package, publish, push, or deploy changes.

## Current Offline Rule

- Do not deploy from this project without explicit approval.
- Do not push changes to any remote repository without explicit approval.
- Do not run Azure deployment scripts without explicit approval.
- Do not change DNS, domains, App Service bindings, Microsoft 365 records, or mail records from this project.
- Keep original PowerPoint files and private uploads out of public source, static output, and deployment packages.

## Project Identity

This project is currently the EIE Training LMS, not the static EIE company marketing website described in the attached Azure handoff note.

Current app characteristics:

- Next.js App Router application
- TypeScript strict mode
- Prisma and PostgreSQL
- Auth.js credentials authentication
- Server-side LMS, checkout, exam, certificate, and admin workflows
- `next.config.ts` uses `output: "standalone"`

## Owner Functional Testing Status

The offline LMS is being prepared for owner browser testing only. Public checkout is intentionally limited to course and module products. Bundles, subscriptions, team licences, coupons, and refund initiation must remain unavailable for public customer operation until they are completed and separately tested.

Owner testing should use:

- local registration and verification emails in `storage/dev-emails/` with `ENABLE_DEV_EMAIL=true`
- invited admin-created users who set their own password
- PayPal sandbox credentials and `PAYPAL_WEBHOOK_ID` when testing PayPal
- manual bank-transfer order creation plus admin approval/rejection
- private runtime storage outside `public/`
- standalone validation with `node .next\standalone\server.js` after build/package preparation

Do not use `next start` as the final standalone validation for this project.

The attached company website handoff describes a different static export project with:

- `output: "export"`
- no backend API
- no database
- no uploads
- Azure App Service static export deployment scripts

Do not mix those deployment assumptions into this LMS unless the owner explicitly asks to convert or replace this project.

## Offline Workflow

Use this pattern while developing offline:

1. Edit files locally.
2. Run local checks:

```powershell
npm.cmd run lint
npm.cmd run test
npm.cmd run build
```

3. Review changes locally.
4. Keep deployment paused until the owner says the offline work is finished and ready to update the online website.

## Deployment Hold

When the owner later asks to update the online website, first confirm which online site is intended:

- EIE Training LMS, likely `training.eieng.com.au`
- EIE company static marketing website, referenced in the handoff as `staging.eieng.com.au`
- Another Azure App Service or production domain

Only after that confirmation should deployment settings, Azure resources, DNS, or hosting scripts be used.
