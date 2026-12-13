import { clsx } from "clsx";
import { Banknote, Blocks, Contact, ChartColumn, FileText, Images, Landmark, Link2, LayoutDashboard, LogOut, Menu, MessageSquareText, Settings, Smartphone, Users, Wallet, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Form, Link, NavLink, Outlet, useLocation } from "react-router";
import type { Route } from "./+types/layout";
import { Wordmark } from "~/components/brand/Wordmark";
import { requireStaff } from "~/lib/admin.server";
import { db } from "~/lib/db.server";
import { waitingWhere } from "~/lib/payment-state";
import { formatNumber } from "~/lib/format";
import { localizePath, stripLocale } from "~/lib/i18n";
import { requireLocale } from "~/lib/route.server";
import { useLocale, useLocalePath, useT } from "~/lib/use-app";

export async function loader({ request, params }: Route.LoaderArgs) {
  requireLocale(params);
  const user = await requireStaff(request);
  // Payers waiting on us: a TrxID whose SMS hasn't arrived yet, or bank/QR proof to check.
  const waiting = await db.payment.count({
    where: { OR: [{ ...waitingWhere, expiresAt: { gt: new Date() } }, { status: "REVIEW" }] },
  });
  return { user, badges: { payments: waiting } };
}

export default function AdminLayout({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const locale = useLocale();
  const lp = useLocalePath();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);
  const isAdmin = loaderData.user.role === "ADMIN";

  type NavItem = { to: string; label: string; icon: typeof Users; end?: boolean; badge?: number };
  const groups: NavItem[][] = [
    [
      { to: "/admin", label: t.admin.nav.dashboard, icon: LayoutDashboard, end: true },
      { to: "/admin/payments", label: t.admin.nav.payments, icon: Banknote, badge: loaderData.badges.payments },
      { to: "/admin/customers", label: t.admin.nav.customers, icon: Contact },
      { to: "/admin/links", label: t.admin.nav.links, icon: Link2 },
      { to: "/admin/invoices", label: t.admin.nav.invoices, icon: FileText },
      { to: "/admin/reports", label: t.admin.nav.reports, icon: ChartColumn },
      { to: "/admin/sms", label: t.admin.nav.sms, icon: MessageSquareText },
    ],
    ...(isAdmin
      ? [
          [
            { to: "/admin/wallets", label: t.admin.nav.wallets, icon: Wallet },
            { to: "/admin/methods", label: t.admin.nav.methods, icon: Landmark },
            { to: "/admin/devices", label: t.admin.nav.devices, icon: Smartphone },
            { to: "/admin/apps", label: t.admin.nav.apps, icon: Blocks },
          ],
        ]
      : []),
    [
      { to: "/admin/media", label: t.admin.nav.media, icon: Images },
      { to: "/admin/users", label: t.admin.nav.users, icon: Users },
      ...(isAdmin ? [{ to: "/admin/settings", label: t.admin.nav.settings, icon: Settings }] : []),
    ],
  ];
  const other = locale === "bn" ? "en" : "bn";

  const sidebar = (
    <nav className="flex h-full flex-col gap-lg overflow-y-auto p-md">
      <Link to={lp("/admin")} className="px-xs py-xs">
        <Wordmark tone="dark" />
      </Link>
      {groups.map((items, i) => (
        <ul key={i} className="flex flex-col gap-[2px]">
          {items.map(({ to, label, icon: Icon, end, badge }) => (
            <li key={to}>
              <NavLink
                to={lp(to)}
                end={end}
                className={({ isActive }) =>
                  clsx(
                    "flex items-center gap-sm rounded-md px-sm py-2 text-nav-link transition-colors",
                    isActive ? "bg-surface-dark-elevated text-on-dark" : "text-on-dark-soft hover:text-on-dark",
                  )
                }
              >
                <Icon className="size-4" />
                <span className="flex-1">{label}</span>
                {badge ? (
                  <span className="rounded-pill bg-accent px-2 text-[11px] font-bold leading-5 text-ink">{formatNumber(badge, locale)}</span>
                ) : null}
              </NavLink>
            </li>
          ))}
        </ul>
      ))}
      <div className="mt-auto border-t border-surface-dark-elevated px-sm pt-md">
        <p className="truncate text-caption text-on-dark">{loaderData.user.name}</p>
        <p className="text-caption text-on-dark-soft">{t.admin.roles[loaderData.user.role]}</p>
      </div>
    </nav>
  );

  return (
    <div className="min-h-dvh bg-surface-soft lg:grid lg:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="hidden bg-surface-dark lg:sticky lg:top-0 lg:block lg:h-dvh">{sidebar}</aside>
      {open ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-surface-dark/60" onClick={() => setOpen(false)} aria-hidden />
          <aside className="absolute inset-y-0 left-0 w-[260px] bg-surface-dark">{sidebar}</aside>
        </div>
      ) : null}
      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-md border-b border-hairline bg-canvas/95 px-md backdrop-blur lg:px-xl">
          <button type="button" className="inline-flex size-10 items-center justify-center rounded-full lg:hidden" onClick={() => setOpen(true)} aria-label={t.nav.menu}>
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
          <span className="text-title-sm text-ink">{t.admin.title}</span>
          <div className="flex items-center gap-sm">
            <Link
              to={localizePath(stripLocale(pathname), other)}
              reloadDocument
              className="inline-flex h-9 items-center rounded-pill border border-hairline px-3 text-caption text-ink hover:bg-surface-soft"
            >
              {t.nav.switchLanguage}
            </Link>
            <Form method="post" action={lp("/logout")}>
              <button
                type="submit"
                title={loaderData.user.name}
                aria-label={t.nav.logout}
                className="inline-flex h-9 items-center gap-xs rounded-pill border border-hairline px-3 text-caption text-ink hover:bg-surface-soft"
              >
                <LogOut className="size-4" />
                <span className="hidden sm:inline">{t.nav.logout}</span>
              </button>
            </Form>
          </div>
        </header>
        <main className="min-w-0 flex-1 p-md lg:p-xl">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
