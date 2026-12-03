import { calculationNavItems } from "./calculations/catalog";

export const siteConfig = {
  name: "EIE Training",
  companyName: "Enhance Integration Engineering Pty Ltd",
  description:
    "Professional engineering and process safety training delivered through secure online modules, assessments, and branded certificates.",
  url: process.env.APP_BASE_URL || "http://localhost:3000",
  supportEmail: "sales@eieng.com.au",
  address: "Western Australia",
  temporaryPricingMessage: "Enquire with EIE for pricing. See contact details.",
  nav: [
    { href: "/", label: "Home" },
    { href: "/courses", label: "Courses" },
    { href: "/books", label: "Books & Web Novels" },
    { href: "/short-courses", label: "Short Courses" },
    { href: "/pricing", label: "Pricing" },
    { href: "/preview", label: "Preview" },
    { href: "/about", label: "About" },
    { href: "/contact", label: "Contact" },
  ],
  publicPolicies: [
    { href: "/terms", label: "Terms" },
    { href: "/privacy", label: "Privacy" },
    { href: "/refund-policy", label: "Refund Policy" },
  ],
  brand: {
    primary: "#0A5DA8",
    secondary: "#566170",
    accent: "#F17A1A",
    background: "#F3F6FA",
    surface: "#FFFFFF",
    ink: "#10233B",
  },
} as const;

export const dashboardNav = {
  student: [
    { href: "/dashboard", label: "Overview" },
    { href: "/dashboard/courses", label: "My Courses" },
    { href: "/dashboard/certificates", label: "Certificates" },
    { href: "/dashboard/purchases", label: "Purchases" },
    { href: "/dashboard/profile", label: "Profile" },
    { href: "/dashboard/author", label: "Author Studio" },
  ],
  admin: [
    { href: "/admin", label: "Overview" },
    { href: "/admin/courses", label: "Courses" },
    { href: "/admin/books", label: "Fiction" },
    { href: "/admin/products", label: "Products" },
    { href: "/admin/payments", label: "Payments" },
    { href: "/admin/bank-transfers", label: "Bank Transfers" },
    { href: "/admin/exams", label: "Exams" },
    { href: "/admin/ai-exam-generator", label: "AI Exam Generator" },
    { href: "/admin/certificates", label: "Certificates" },
    { href: "/admin/coupons", label: "Coupons" },
    { href: "/admin/refunds", label: "Refunds" },
    { href: "/admin/reports", label: "Reports" },
    { href: "/admin/announcements", label: "Announcements" },
    { href: "/admin/settings", label: "Settings" },
    { href: "/calculations", label: "Calculations" },
    ...calculationNavItems().map(({ href, label }) => ({ href, label })),
  ],
  trainer: [
    { href: "/trainer", label: "Overview" },
    { href: "/trainer/courses", label: "Assigned Courses" },
    { href: "/trainer/exams", label: "Exams" },
    { href: "/trainer/reports", label: "Reports" },
    { href: "/calculations", label: "Calculations" },
    ...calculationNavItems().map(({ href, label }) => ({ href, label })),
  ],
} as const;
