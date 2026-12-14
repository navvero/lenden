import { clsx } from "clsx";
import { Link, useSearchParams } from "react-router";
import type { Route } from "./+types/users";
import { AddButton, EmptyRow, PageHeader, Pill, roleTone, RowActions, SearchBox, StatusPill, Table } from "~/components/admin/ui";
import type { Prisma } from "~/generated/prisma/client";
import { requireStaff } from "~/lib/admin.server";
import { db } from "~/lib/db.server";
import { formatDate } from "~/lib/format";
import { getDictionary } from "~/lib/i18n";
import { pageMeta } from "~/lib/meta";
import { formatPhone } from "~/lib/phone";
import { requireLocale } from "~/lib/route.server";
import { useTimeZone } from "~/lib/timezone-context";
import { useLocale, useLocalePath, useT } from "~/lib/use-app";

const TABS = ["", "ADMIN", "STAFF"] as const;

/** The team: everyone who can sign in to the admin. */
export async function loader({ request, params, url }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  const me = await requireStaff(request);
  const q = url.searchParams.get("q")?.trim() ?? "";
  const tab = url.searchParams.get("type") ?? "";
  const where: Prisma.UserWhereInput = {
    ...(tab === "ADMIN" || tab === "STAFF" ? { role: tab } : {}),
    ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }, { email: { contains: q, mode: "insensitive" } }] } : {}),
  };
  const users = await db.user.findMany({ where, orderBy: { createdAt: "asc" }, take: 200 });
  return {
    locale,
    meId: me.id,
    isAdmin: me.role === "ADMIN",
    users: users.map((u) => ({ id: u.id, name: u.name, phone: u.phone, email: u.email, role: u.role, isActive: u.isActive, joined: u.createdAt.toISOString() })),
  };
}

export const meta: Route.MetaFunction = ({ loaderData }) => pageMeta(loaderData?.locale, getDictionary(loaderData?.locale ?? "bn").admin.nav.users);

export default function AdminUsers({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const locale = useLocale();
  const timeZone = useTimeZone();
  const lp = useLocalePath();
  const [params] = useSearchParams();
  const type = params.get("type") ?? "";
  const label: Record<(typeof TABS)[number], string> = { "": t.admin.users.all, ADMIN: t.admin.users.admins, STAFF: t.admin.users.staff };
  return (
    <div>
      <PageHeader
        title={t.admin.nav.users}
        description={t.admin.users.hint}
        actions={loaderData.isAdmin ? <AddButton to="/admin/users/new">{t.admin.users.new}</AddButton> : undefined}
      />
      <nav className="mb-sm flex flex-wrap gap-xs" aria-label={t.admin.users.role}>
        {TABS.map((key) => (
          <Link
            key={key}
            to={lp(key ? `/admin/users?type=${key}` : "/admin/users")}
            className={clsx(
              "inline-flex h-9 items-center rounded-pill border px-md text-caption font-semibold",
              type === key ? "border-ink bg-ink text-on-dark" : "border-hairline bg-canvas text-ink hover:bg-surface-soft",
            )}
          >
            {label[key]}
          </Link>
        ))}
      </nav>
      <SearchBox>{type ? <input type="hidden" name="type" value={type} /> : null}</SearchBox>
      <Table>
        <thead>
          <tr>
            <th>{t.auth.name}</th>
            <th>{t.admin.users.phone}</th>
            <th>{t.admin.users.role}</th>
            <th>{t.admin.users.joined}</th>
            <th>{t.admin.crud.status}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {loaderData.users.map((u) => (
            <tr key={u.id} className="hover:bg-surface-soft">
              <td>
                <Link to={lp(`/admin/users/${u.id}`)} className="font-semibold text-ink hover:underline">
                  {u.name}
                </Link>
                {u.id === loaderData.meId ? <Pill className="ml-xs bg-primary-soft text-primary">{t.admin.crud.you}</Pill> : null}
                {u.email ? <div className="text-caption text-muted">{u.email}</div> : null}
              </td>
              <td className="whitespace-nowrap">{formatPhone(u.phone)}</td>
              <td>
                <Pill className={roleTone[u.role]}>{t.admin.roles[u.role]}</Pill>
              </td>
              <td className="whitespace-nowrap">{formatDate(u.joined, locale, timeZone)}</td>
              <td>
                <StatusPill active={u.isActive} />
              </td>
              <td>
                <RowActions editTo={`/admin/users/${u.id}`} />
              </td>
            </tr>
          ))}
          {!loaderData.users.length ? <EmptyRow colSpan={6} /> : null}
        </tbody>
      </Table>
    </div>
  );
}
