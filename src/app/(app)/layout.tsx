import { redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@clerk/nextjs/server";
import { UserButton } from "@clerk/nextjs";
import { getTranslations, getLocale } from "next-intl/server";
import { getAvailableTools, requireTenant } from "@/services/tenants";
import LocaleSwitcher from "@/components/locale-switcher";
import ThemeToggle from "@/components/theme-toggle";
import { getBranding } from "@/services/branding";
import { brandCssVars } from "@/lib/branding";

export const dynamic = "force-dynamic";

const NAV_LINKS = [
  { slug: "payroll",   href: "/payroll",   labelKey: "payroll" },
  { slug: "assets",    href: "/assets",    labelKey: "assets" },
  { slug: "employees", href: "/employees", labelKey: "employees" },
  { slug: "quotes",    href: "/quotes",    labelKey: "quotes" },
  { slug: "invoices",  href: "/invoices",  labelKey: "invoices" },
  { slug: "clients",   href: "/clients",   labelKey: "clients" },
  { slug: "providers", href: "/providers", labelKey: "providers" },
  { slug: "coverage",  href: "/coverage",  labelKey: "coverage" },
  { slug: "barbers",   href: "/barbers",   labelKey: "barbers" },
  { slug: "webhooks",  href: "/webhooks",  labelKey: "webhooks" },
] as const;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { orgId, orgRole } = await auth();

  // If the user is in the internal admin org, send them to /admin
  if (orgId && orgId === process.env.INTERNAL_ORG_ID) {
    redirect("/admin");
  }

  const tenant = await requireTenant();
  const [t, locale, enabledSlugs, branding] = await Promise.all([
    getTranslations("nav"),
    getLocale(),
    getAvailableTools(tenant),
    getBranding(tenant.id),
  ]);

  const isOrgAdmin = orgRole === "org:admin";
  const visibleLinks = NAV_LINKS.filter((l) => enabledSlugs.includes(l.slug));

  return (
    // The tenant's company look (Barbers → Catálogos → Identidad visual): CSS variables + logo/name.
    <div className="flex min-h-full flex-col" style={brandCssVars(branding) as React.CSSProperties}>
      {branding.primaryColor && <div className="h-1 bg-[var(--brand)] print:hidden" />}
      <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-black print:hidden">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4">
          <div className="flex min-w-0 items-center gap-6">
            <Link href="/dashboard" className="shrink-0 text-sm font-semibold text-black dark:text-white">
              {t("appName")}
            </Link>
            <div className="hidden h-4 w-px shrink-0 bg-zinc-200 dark:bg-zinc-700 sm:block" />
            <span className="hidden shrink-0 items-center gap-2 text-sm text-zinc-500 dark:text-zinc-400 sm:flex">
              {branding.logoUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- tenant logo from Blob, any size
                <img src={branding.logoUrl} alt={branding.displayName ?? tenant.name} className="h-7 max-w-28 object-contain" />
              )}
              {branding.displayName ?? tenant.name}
            </span>
            <nav className="flex min-w-0 items-center gap-4 overflow-x-auto">
              {visibleLinks.map((link) => (
                <Link key={link.slug} href={link.href} className="shrink-0 text-sm text-zinc-500 transition-colors hover:text-black dark:text-zinc-400 dark:hover:text-white">
                  {t(link.labelKey)}
                </Link>
              ))}
              {isOrgAdmin && (
                <Link href="/team" className="shrink-0 text-sm text-zinc-500 transition-colors hover:text-black dark:text-zinc-400 dark:hover:text-white">
                  {t("team")}
                </Link>
              )}
            </nav>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <LocaleSwitcher current={locale} />
            <ThemeToggle />
            <UserButton />
          </div>
        </div>
      </header>
      <main className="flex flex-1 flex-col">{children}</main>
    </div>
  );
}
