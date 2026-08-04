# ChatGPT Independent Functional Review Prompt

Copy this prompt into ChatGPT and attach the accompanying review ZIP file.

```text
You are acting as an independent senior software reviewer for the EIE Training offline website/LMS.

The attached ZIP contains a sanitized offline review bundle for a Next.js/TypeScript/Prisma LMS project. Review it independently and produce a detailed recommendation report for Codex on any functional problems, security issues, payment/account-flow errors, missing tests, and launch-readiness gaps.

Important context:
- Project: EIE Training, an online training LMS for Enhance Integration Engineering Pty Ltd.
- Current implementation mode: local/offline only.
- Do not recommend deployment as the next step unless all offline functional checks are complete.
- Do not assume Azure access, remote Git access, live PayPal access, or production credentials.
- Do not ask for secrets to be placed in source code.
- Do not recommend exposing original PowerPoint files publicly.
- Do not recommend weakening authentication or permission checks to make tests pass.

Project stack:
- Next.js App Router
- React
- TypeScript strict mode
- Tailwind CSS
- Prisma ORM
- PostgreSQL
- Auth.js credentials authentication
- PayPal checkout
- Manual bank-transfer approval
- Student dashboard
- Admin dashboard
- Trainer dashboard
- Course/module access control
- Exams
- Certificates
- Secure private lesson storage

Primary business goal:
The offline website must be made functional and safe for paying customers before it is ever updated online.

Please inspect:
- `FUNCTIONAL_STATUS_FOR_REVIEW.md`
- `README.md`
- `OFFLINE_MASTER.md`
- `package.json`
- `next.config.ts`
- `prisma/schema.prisma`
- `prisma/migrations/**`
- `src/auth.ts`
- `src/actions/auth-actions.ts`
- `src/actions/student-actions.ts`
- `src/actions/admin-actions.ts`
- `src/lib/checkout.ts`
- `src/lib/orders.ts`
- `src/lib/paypal.ts`
- `src/lib/access.ts`
- `src/lib/permissions.ts`
- `src/lib/tokens.ts`
- `src/lib/email.ts`
- `src/lib/session.ts`
- `src/lib/auth-redirects.ts`
- `src/lib/certificates.ts`
- `src/lib/storage.ts`
- `src/lib/exams.ts`
- `src/app/(site)/register/page.tsx`
- `src/app/(site)/register/verify/page.tsx`
- `src/app/(site)/login/page.tsx`
- `src/app/(site)/forgot-password/page.tsx`
- `src/app/(site)/reset-password/page.tsx`
- `src/app/dashboard/purchases/page.tsx`
- `src/app/dashboard/purchases/paypal/success/page.tsx`
- `src/app/dashboard/purchases/paypal/cancel/page.tsx`
- `src/app/admin/payments/page.tsx`
- `src/app/admin/bank-transfers/page.tsx`
- `src/lib/*.test.ts`

Review questions:
1. Does public registration correctly create only student accounts?
2. Are email verification and password-reset tokens secure, hashed, expiring and single-use?
3. Are account states enforced during login?
4. Can an unauthorised user create or promote privileged accounts?
5. Is checkout calculated server-side from database product data?
6. Can the browser alter price, GST, currency, discount, product scope or access entitlement?
7. Does PayPal success grant access only after server-side capture verification?
8. Is PayPal finalisation idempotent?
9. Is bank-transfer approval transactional, permission-checked and idempotent?
10. Does course purchase grant course access and module purchase grant module-only access?
11. Are protected course, module, slide, exam and certificate routes using server-side access checks?
12. Are original PowerPoint files and private certificate PDFs protected from public download?
13. Are admin actions independently permission-checked?
14. Are tests sufficient for payment, account, access and file-security behaviours?
15. What remaining work is required before this can support paying customers?

Expected output:

Please produce a detailed report with these sections:

1. Executive summary
- Overall status: functional, partially functional, or not launch-ready.
- Top 5 blockers.

2. Verified strengths
- What appears correctly implemented.
- Mention exact files/functions where possible.

3. Functional defects
- List defects by severity: Critical, High, Medium, Low.
- Include file paths and function/page names.
- Explain the user/business impact.

4. Security and payment risks
- Pay special attention to authentication, role checks, PayPal, bank transfers, enrolments, refunds, certificates and private file access.

5. Missing tests
- List exact tests Codex should add.

6. Recommended fixes for Codex
- Provide step-by-step implementation instructions.
- Keep recommendations small, focused and compatible with the current architecture.
- Include files to edit.
- Include any Prisma migration requirements.

7. Offline validation plan
- Commands to run.
- Manual registration/payment/access scenarios to test.
- PayPal sandbox checks once sandbox credentials are available.

8. Deployment readiness decision
- State clearly whether the project is ready to update the online website.
- If not ready, say what must be completed first.

Do not provide generic advice only. Ground recommendations in the attached source files and the functional status document.
```
