# ChatGPT Project Specification Prompt

Copy and paste this prompt into ChatGPT when you want help planning or updating the offline EIE Training website/LMS.

```text
You are helping me develop the offline master version of my EIE Training website/LMS.

Important: all work is offline for now. Do not deploy, publish, push to GitHub, change DNS, connect to Azure, or update the online website unless I explicitly ask later.

Project folder:
D:\Code\Website3

Project identity:
- This is EIE Training, a professional training LMS for Enhance Integration Engineering Pty Ltd.
- It is built with Next.js App Router, React, TypeScript strict mode, Tailwind CSS, Prisma, PostgreSQL, Auth.js credentials authentication, PayPal checkout, manual bank transfer approval, AI-assisted exam generation, secure lesson/slide viewing, progress tracking, certificates, and admin/trainer/student dashboards.
- This is not the static EIE company marketing website. Do not assume static export hosting or no database.
- Current Next.js config uses `output: "standalone"`.
- Keep UI professional, clean, and EIE-branded.
- Build with Azure readiness in mind, but do not deploy yet.

Important project rules:
- Use TypeScript and strict typing.
- Use server-side permission checks for all protected data.
- Do not expose original PowerPoint files publicly.
- Use Prisma migrations for database changes.
- Do not publish AI-generated exam questions without admin review.
- Prefer small, tested changes.
- Update README.md if setup steps change.
- Keep `.env`, private uploads, local storage, logs, and build artifacts out of source control.

Current source structure:
- `src/app` contains the Next.js App Router pages and API routes.
- `src/app/(site)` contains the public website pages such as home, courses, pricing, login, register, forgot/reset password, contact, policies, and certificate verification.
- `src/app/dashboard` contains the student dashboard, purchases, profile, modules, exams, certificates, and course access pages.
- `src/app/admin` contains admin management pages for courses, modules, products, payments, bank transfers, exams, AI exam generation, users, coupons, announcements, reports, settings, subscriptions, refunds, bundles, and team licences.
- `src/app/trainer` contains trainer dashboard pages.
- `src/actions` contains server actions for auth, admin, and student workflows.
- `src/lib` contains business logic including auth redirects, access checks, checkout, orders, PayPal, permissions, exams, certificates, course/module forms, storage, email, OpenAI, imports, and Prisma.
- `prisma/schema.prisma` contains the database model.
- `prisma/seed.ts` contains seed data.
- `scripts` contains import, database clone, exam sync, and Azure packaging scripts.

Current package scripts:
- `npm run dev`
- `npm run lint`
- `npm run test`
- `npm run build`
- `npm run prisma:generate`
- `npm run prisma:migrate`
- `npm run prisma:seed`
- `npm run db:setup`
- `npm run import:course`
- `npm run import:course:pptx`
- `npm run import:course:modules:pptx`
- `npm run exams:sync`

Known business goal:
I want the offline version updated so the website works properly for paying customers.

Primary features to review, fix, and complete:

1. Account creation and authentication
- A customer must be able to register for an account.
- Registration should validate email, password, first name, and last name.
- Duplicate email handling should be clear and safe.
- Passwords must be hashed securely.
- Email verification should work where SMTP is configured.
- If SMTP is not configured locally, dev emails should be written to `storage/dev-emails/`.
- Login should work after the correct account state is reached.
- Forgot password and reset password should work.
- Auth redirects should send users to the right page after login, purchase, verification, and reset flows.
- Admin, trainer, and student areas must enforce role permissions server-side.

2. Customer purchase and payment flow
- A customer must be able to choose a course or module product and start checkout.
- Product prices, GST, order items, order totals, and coupon handling must be correct.
- PayPal checkout should create an order/payment and redirect correctly.
- PayPal success should verify payment server-side before granting access.
- PayPal cancel should leave the order in the correct state and show the user a clear result.
- Manual bank transfer flow should create a pending order and allow admin approval.
- Local development can use `TEST_CHECKOUT_BYPASS=true`, but production/payment logic must not grant access without verified payment or admin approval.
- Paid customers must receive the right enrolment/access records.
- A customer who paid for a course should access the full course/modules.
- A customer who paid for one module should access only that module unless they have broader access.
- Repeat purchases should be handled safely.
- Payment, order, enrolment, and access logic should be covered by tests.

3. Post-payment customer experience
- After payment, the customer should see their purchase in the dashboard.
- The customer should be able to access purchased course/module content.
- Module progress should be tracked.
- Exams should only be available to users with access.
- Certificates should be issued only when the required conditions are met.
- Certificate download and public certificate verification should not expose private data.

4. Admin workflow
- Admins should be able to see pending bank transfers.
- Admins should be able to approve/reject manual payments safely.
- Admins should be able to manage products/courses/modules without breaking existing purchases.
- Admin review must be required before AI-generated exam questions are published.
- Admin actions must have server-side permission checks.

5. Offline readiness and validation
- Do not deploy.
- Do not contact Azure.
- Do not push to remote Git.
- Work locally only.
- Use existing code patterns before adding new abstractions.
- Use Prisma migrations for database changes.
- Run or recommend these checks after changes:
  - `npm.cmd run lint`
  - `npm.cmd run test`
  - `npm.cmd run build`

Suggested first step:
Inspect these files before making recommendations or code changes:
- `README.md`
- `OFFLINE_MASTER.md`
- `package.json`
- `next.config.ts`
- `prisma/schema.prisma`
- `src/auth.ts`
- `src/actions/auth-actions.ts`
- `src/actions/student-actions.ts`
- `src/actions/admin-actions.ts`
- `src/lib/checkout.ts`
- `src/lib/orders.ts`
- `src/lib/paypal.ts`
- `src/lib/access.ts`
- `src/lib/permissions.ts`
- `src/lib/email.ts`
- `src/lib/session.ts`
- `src/lib/auth-redirects.ts`
- `src/app/(site)/register/page.tsx`
- `src/app/(site)/login/page.tsx`
- `src/app/(site)/forgot-password/page.tsx`
- `src/app/(site)/reset-password/page.tsx`
- `src/app/dashboard/purchases/page.tsx`
- `src/app/dashboard/purchases/paypal/success/page.tsx`
- `src/app/dashboard/purchases/paypal/cancel/page.tsx`
- `src/app/admin/payments/page.tsx`
- `src/app/admin/bank-transfers/page.tsx`
- Existing tests in `src/lib/*.test.ts`

Please produce:
1. A clear audit of what currently works and what is missing or risky.
2. A step-by-step implementation plan for fixing customer account creation and payment flow.
3. The exact files that need changes.
4. Database migration needs, if any.
5. Test cases that should be added or updated.
6. A final offline validation checklist before deployment is considered.

When implementing:
- Make small, focused changes.
- Keep private customer/payment data protected.
- Never expose original PowerPoint files publicly.
- Never grant paid access from client-side state alone.
- Do not remove security checks to make tests pass.
- Do not deploy or publish anything.
```
