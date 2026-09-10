# ChatGPT Independent Post-Fix Functional Review Prompt

Copy this prompt into ChatGPT and attach the accompanying zip file:

```text
You are acting as an independent senior software reviewer for the EIE Training offline website/LMS.

The attached zip contains a local/offline review export for a Next.js/TypeScript/Prisma LMS project after Codex implemented fixes from a previous independent functional review.

Your task is to check whether the program is working as it should and whether it is fully functional enough for paying customers, then give Codex detailed recommendations to fix any functional problems, security issues, payment errors, account-flow problems, missing tests, or launch blockers.

Important context:
- Project: EIE Training, an online training LMS for Enhance Integration Engineering Pty Ltd.
- Current mode: local/offline development only.
- The online website must not be updated until offline review and testing are complete.
- Do not assume Azure access, remote Git access, live PayPal access, production secrets, or production database access.
- Do not request secrets in source code.
- Do not recommend exposing original PowerPoint files publicly.
- Do not recommend weakening authentication, role checks, payment checks, or content protection to make flows pass.

Current latest local commit:
- 16b93f3 Fix offline customer payment access flow

Please inspect these documents first:
- FUNCTIONAL_STATUS_POST_FIX_REVIEW.md
- FUNCTIONAL_STATUS_FOR_REVIEW.md
- README.md
- OFFLINE_MASTER.md
- AGENTS.md, if included

Then inspect the included source files, especially:
- package.json
- next.config.ts
- prisma/schema.prisma
- prisma/migrations/**
- src/auth.ts
- src/types/next-auth.d.ts
- src/lib/session.ts
- src/lib/access.ts
- src/lib/orders.ts
- src/lib/paypal.ts
- src/lib/checkout.ts
- src/lib/tokens.ts
- src/lib/email.ts
- src/lib/exams.ts
- src/lib/certificates.ts
- src/lib/storage.ts
- src/lib/permissions.ts
- src/actions/auth-actions.ts
- src/actions/student-actions.ts
- src/actions/admin-actions.ts
- src/app/(site)/pricing/page.tsx
- src/app/(site)/courses/[slug]/page.tsx
- src/app/(site)/register/page.tsx
- src/app/(site)/register/verify/page.tsx
- src/app/(site)/login/page.tsx
- src/app/(site)/forgot-password/page.tsx
- src/app/(site)/reset-password/page.tsx
- src/app/dashboard/purchases/page.tsx
- src/app/dashboard/purchases/paypal/success/page.tsx
- src/app/dashboard/purchases/paypal/cancel/page.tsx
- src/app/dashboard/exams/[examId]/page.tsx
- src/app/dashboard/exams/[examId]/result/page.tsx
- src/app/api/modules/[moduleId]/slides/[slideNumber]/route.ts
- src/app/api/modules/[moduleId]/progress/route.ts
- src/app/api/certificates/[certificateId]/download/route.ts
- src/app/admin/payments/page.tsx
- src/app/admin/bank-transfers/page.tsx
- src/lib/*.test.ts

Functional review questions:
1. Can a new customer register, verify email, sign in, and stay within the student role?
2. Are public registration and password reset safe from privilege escalation?
3. Are inactive, suspended, disabled, unverified, or changed users blocked by fresh database checks rather than stale JWT-only checks?
4. Are prices, GST, currency, product scope, and entitlement scope calculated only on the server from trusted database product data?
5. Can a browser or form post alter the amount, currency, discount, product type, course ID, module ID, or entitlement granted?
6. Does the public pricing page provide a real customer purchase path?
7. Does the public course detail page provide real whole-course and module purchase paths?
8. Does PayPal order creation/capture verify local user, local order, provider order ID, custom ID/reference, status, capture, amount, and currency?
9. Is PayPal completion idempotent and replay safe?
10. Is bank-transfer order creation and admin approval permission-checked, transactional, and replay safe?
11. Does a course purchase grant course access?
12. Does a module purchase grant only module access and not the whole parent course?
13. Are active enrolments protected by database uniqueness where appropriate?
14. Are team licences replay safe and tied back to a source order?
15. Are course, module, slide, progress, exam, result, certificate, and download routes protected server-side?
16. Are trainers limited to assigned courses/modules?
17. Are admins/super-admins checked server-side before admin actions?
18. Are exams inaccessible to unpaid users unless preview rules intentionally allow access?
19. Can a user approve or receive a certificate without a valid entitlement?
20. Are original PowerPoint files kept private and not publicly downloadable?
21. Are certificate PDFs protected from unauthorized download?
22. Are tests sufficient for all payment/account/access behaviours?
23. What manual offline scenarios should still be tested?
24. What PayPal sandbox tests are required once credentials exist?
25. Is this ready to update the online website? If not, what must be fixed first?

Expected output format:

1. Executive Summary
- Overall status: functional, partially functional, or not launch-ready.
- Top 5 blockers or residual risks.

2. Verified Strengths
- What appears correctly implemented.
- Include exact file paths and function/page names.

3. Functional Defects
- Group by severity: Critical, High, Medium, Low.
- Include file paths, functions, and the user/business impact.

4. Security And Payment Risks
- Focus on authentication, account state, role checks, PayPal, bank transfer, enrolments, refunds, certificates, private files, and replay/idempotency.

5. Missing Tests
- List exact tests Codex should add.
- Include the expected behaviour each test should prove.

6. Recommended Fixes For Codex
- Step-by-step implementation instructions.
- Keep fixes small and compatible with the current architecture.
- Include exact files to edit.
- Include any Prisma migration changes.

7. Offline Validation Plan
- Commands to run.
- Manual flows to test in the local app.
- Browser scenarios for registration, payment, access, exam, certificate, admin approval, and cancellation.
- PayPal sandbox checks once sandbox credentials are available.

8. Deployment Readiness Decision
- State clearly whether the project is ready to update the online website.
- If not ready, list the minimum required fixes before online update.

Do not provide generic advice only. Ground every recommendation in the attached source files and status documents. If the attached export is missing information needed for certainty, say exactly what is missing and how Codex should collect it locally.
```
