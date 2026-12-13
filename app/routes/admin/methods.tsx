import { Link } from "react-router";
import type { Route } from "./+types/methods";
import { AddButton, EmptyRow, PageHeader, RowActions, StatusPill, Table } from "~/components/admin/ui";
import { MethodBadge } from "~/components/methods/MethodBadge";
import { requireAdmin } from "~/lib/admin.server";
import { db } from "~/lib/db.server";
import { formatNumber } from "~/lib/format";
import { getDictionary } from "~/lib/i18n";
import { pageMeta } from "~/lib/meta";
import { requireLocale } from "~/lib/route.server";
import { useLocale, useLocalePath, useT } from "~/lib/use-app";

export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  await requireAdmin(request);
  const [methods, review] = await Promise.all([
    db.payMethod.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
    db.payment.groupBy({ by: ["methodId"], where: { status: "REVIEW" }, _count: true }),
  ]);
  const reviewBy = new Map(review.map((r) => [r.methodId, r._count]));
  return {
    locale,
    methods: methods.map((m) => ({
      id: m.id,
      kind: m.kind,
      label: m.label,
      logoUrl: m.logoUrl,
      detail: m.kind === "BANK" ? [m.bankName, m.accountNumber].filter(Boolean).join(" · ") : null,
      isActive: m.isActive,
      review: reviewBy.get(m.id) ?? 0,
    })),
  };
}

export const meta: Route.MetaFunction = ({ loaderData }) => pageMeta(loaderData?.locale, getDictionary(loaderData?.locale ?? "bn").admin.nav.methods);

export default function Methods({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const locale = useLocale();
  const lp = useLocalePath();
  const m = t.admin.methods;
  return (
    <div>
      <PageHeader title={t.admin.nav.methods} description={m.hint} actions={<AddButton to="/admin/methods/new">{m.new}</AddButton>} />
      <Table>
        <thead>
          <tr>
            <th>{m.method}</th>
            <th>{m.kind}</th>
            <th>{m.inReview}</th>
            <th>{t.admin.crud.status}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {loaderData.methods.map((x) => (
            <tr key={x.id} className="hover:bg-surface-soft">
              <td>
                <Link to={lp(`/admin/methods/${x.id}`)} className="flex items-center gap-sm">
                  <MethodBadge kind={x.kind} logoUrl={x.logoUrl} label={x.label} size="sm" />
                  <span>
                    <span className="block font-semibold text-ink hover:underline">{x.label}</span>
                    {x.detail ? <span className="block text-caption text-muted">{x.detail}</span> : null}
                  </span>
                </Link>
              </td>
              <td>{m.kinds[x.kind]}</td>
              <td>{x.review ? <Link to={lp("/admin/payments?status=REVIEW")} className="font-semibold text-primary underline underline-offset-4">{formatNumber(x.review, locale)}</Link> : "—"}</td>
              <td>
                <StatusPill active={x.isActive} />
              </td>
              <td>
                <RowActions editTo={`/admin/methods/${x.id}`} />
              </td>
            </tr>
          ))}
          {!loaderData.methods.length ? <EmptyRow colSpan={5}>{m.empty}</EmptyRow> : null}
        </tbody>
      </Table>
    </div>
  );
}
