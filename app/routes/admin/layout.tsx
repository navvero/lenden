import { clsx } from "clsx";
import { Banknote, Blocks, Contact, ChartColumn, FileText, Images, Landmark, Link2, LayoutDashboard, LogOut, Menu, MessageSquareText, Settings, Smartphone, Users, Wallet, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Form, Link, NavLink, Outlet, useLocation } from "react-router";
import type { Route } from "./+types/layout";
import { BrandLogo } from "~/components/brand/Brand";
import { monogram } from "~/lib/branding";
import { DeveloperCredit } from "~/components/layout/DeveloperCredit";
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
  const [waiting, held] = await Promise.all([
    db.payment.count({ where: { OR: [{ ...waitingWhere, expiresAt: { gt: new Date() } }, { status: "REVIEW" }] } }),
    // Money-received SMS the balance check held: nothing they could pay moves until someone looks.
    db.walletSms.count({ where: { status: "PARSED", needsReview: true, payment: null } }),
  ]);
  return { user, badges: { payments: waiting, sms: held } };
}

export default function AdminLayout({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const locale = useLocale();
  const lp = useLocalePath();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);
  // The phone menu is a modal <dialog>: focus moves into it, Escape closes it, the page behind is inert.
  const drawer = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = drawer.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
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
      { to: "/admin/sms", label: t.admin.nav.sms, icon: MessageSquareText, badge: loaderData.badges.sms },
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
    <div className="flex h-full flex-col">
      <div className="h-2.5 shrink-0 bg-stripe" aria-hidden />
      <nav className="scroll-dark flex flex-1 flex-col gap-md overflow-y-auto px-sm pb-md pt-lg">
        <Link to={lp("/admin")} className="mb-xs px-sm">
          <BrandLogo tone="dark" />
        </Link>
        {groups.map((items, i) => (
          <ul key={i} className={clsx("flex flex-col gap-[2px]", i > 0 && "border-t border-surface-dark-elevated pt-md")}>
            {items.map(({ to, label, icon: Icon, end, badge }) => (
              <li key={to}>
                <NavLink
                  to={lp(to)}
                  end={end}
                  className={({ isActive }) =>
                    clsx(
                      "group flex h-10 items-center gap-sm rounded-md px-sm text-nav-link transition-colors duration-150",
                      isActive
                        ? "bg-surface-dark-elevated font-semibold text-on-dark shadow-[inset_3px_0_0_var(--color-accent)]"
                        : "text-on-dark-soft hover:bg-surface-dark-soft hover:text-on-dark",
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon className={clsx("size-[18px]", isActive ? "text-accent" : "opacity-80 group-hover:opacity-100")} strokeWidth={isActive ? 2.25 : 1.75} />
                      <span className="flex-1">{label}</span>
                      {badge ? (
                        <span className="min-w-5 rounded-pill bg-error px-1.5 text-center text-[12px] font-bold leading-5 text-white">{formatNumber(badge, locale)}</span>
                      ) : null}
                    </>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        ))}
        <div className="mt-auto flex items-center gap-sm rounded-lg bg-surface-dark-soft p-sm">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-title-sm text-ink" aria-hidden>
            {monogram(loaderData.user.name)}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-caption font-semibold text-on-dark">{loaderData.user.name}</span>
            <span className="block text-caption text-on-dark-soft">{t.admin.roles[loaderData.user.role]}</span>
          </span>
        </div>
        <DeveloperCredit tone="dark" className="px-sm" />
      </nav>
    </div>
  );

  return (
    <div className="min-h-dvh bg-surface-soft lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      <aside className="hidden bg-surface-dark lg:sticky lg:top-0 lg:block lg:h-dvh">{sidebar}</aside>
      <dialog
        ref={drawer}
        aria-label={t.nav.menu}
        onClose={() => setOpen(false)}
        onClick={(e) => e.target === drawer.current && setOpen(false)}
        className="m-0 h-dvh max-h-none w-[264px] max-w-none bg-surface-dark p-0 shadow-raised backdrop:bg-surface-dark/70 lg:hidden"
      >
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label={t.nav.close}
          className="absolute right-sm top-md z-10 inline-flex size-9 items-center justify-center rounded-full text-on-dark-soft transition-colors hover:bg-surface-dark-soft hover:text-on-dark"
        >
          <X className="size-5" />
        </button>
        {sidebar}
      </dialog>
      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-md border-b border-hairline bg-surface-soft/90 px-md backdrop-blur-md lg:px-xl">
          <button type="button" className="inline-flex size-10 items-center justify-center rounded-full text-ink hover:bg-canvas lg:hidden" onClick={() => setOpen(true)} aria-label={t.nav.menu} aria-expanded={open} aria-haspopup="dialog">
            <Menu className="size-5" />
          </button>
          <span className="text-title-sm text-ink lg:invisible">{t.admin.title}</span>
          <div className="flex items-center gap-sm">
            <Link
              to={localizePath(stripLocale(pathname), other)}
              reloadDocument
              className="inline-flex h-9 items-center rounded-pill border border-hairline bg-canvas px-3 text-caption font-semibold text-ink transition-colors hover:border-ink/30"
            >
              {t.nav.switchLanguage}
            </Link>
            <Form method="post" action={lp("/logout")}>
              <button
                type="submit"
                title={loaderData.user.name}
                aria-label={t.nav.logout}
                className="inline-flex h-9 items-center gap-xs rounded-pill border border-hairline bg-canvas px-3 text-caption font-semibold text-ink transition-colors hover:border-ink/30"
              >
                <LogOut className="size-4" />
                <span className="sr-only sm:not-sr-only">{t.nav.logout}</span>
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
