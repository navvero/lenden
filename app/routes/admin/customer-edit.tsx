import { Prisma } from "~/generated/prisma/client";
import { data, Form, Link } from "react-router";
import { z } from "zod";
import type { Route } from "./+types/customer-edit";
import { DangerZone, EmptyRow, Field, FormError, FormFooter, FormSection, PageHeader, Panel, paymentTone, Pill, Table, TextArea } from "~/components/admin/ui";
import { PhoneField } from "~/components/ui/PhoneField";
import { redirectToast, requireAdmin, requireStaff } from "~/lib/admin.server";
import { paidTotals } from "~/lib/customers.server";
import { db } from "~/lib/db.server";
import { formatDateTime, formatNumber, formatPrice } from "~/lib/format";
import { getDictionary, interpolate, localizePath } from "~/lib/i18n";
import { metaT, pageMeta } from "~/lib/meta";
import { requireLocale } from "~/lib/route.server";
import { useTimeZone } from "~/lib/timezone-context";
import { useLocale, useLocalePath, useT } from "~/lib/use-app";
import { bdPhone } from "~/lib/validation";

export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  const user = await requireStaff(request);
  const isAdmin = user.role === "ADMIN";
  if (params.id === "new") return { locale, isAdmin, customer: null, payments: [], totals: { count: 0, amountMinor: 0 } };
  const customer = await db.customer.findUnique({ where: { id: params.id } });
  if (!customer) throw data("Not Found", { status: 404 });
  const [payments, totals] = await Promise.all([
    db.payment.findMany({ where: { customerId: customer.id }, orderBy: { createdAt: "desc" }, take: 100 }),
    paidTotals([customer.id]),
  ]);
  return {
    locale,
    isAdmin,
    customer,
    totals: totals.get(customer.id) ?? { count: 0, amountMinor: 0 },
    payments: payments.map((p) => ({
      id: p.id,
      status: p.status,
      amountMinor: p.amountMinor + p.feeMinor,
      description: p.description,
      createdAt: p.createdAt.toISOString(),
      paidAt: p.paidAt?.toISOString() ?? null,
    })),
  };
}

const schema = z.object({
  name: z.string().trim().max(80),
  phone: z.union([z.literal(""), bdPhone]).transform((v) => v || null),
  email: z.union([z.literal(""), z.email().max(120)]).transform((v) => v?.toLowerCase() || null),
  note: z.string().trim().max(500),
});

export async function action({ request, params }: Route.ActionArgs) {
  const locale = requireLocale(params);
  const t = getDictionary(locale);
  const c = t.admin.customers;
  await requireStaff(request);
  const id = params.id === "new" ? null : params.id;
  const list = localizePath("/admin/customers", locale);
  const form = await request.formData();

  if (form.get("intent") === "delete" && id) {
    await requireAdmin(request);
    // Payments keep their own copy of the details; they just lose the link.
    await db.customer.deleteMany({ where: { id } });
    return redirectToast(request, list, t.admin.deleted);
  }

  const parsed = schema.safeParse(Object.fromEntries(form));
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? "");
    return data({ error: field === "phone" ? t.errors.phone : field === "email" ? t.errors.email : t.errors.invalid }, { status: 400 });
  }
  const v = parsed.data;
  if (!v.phone && !v.email) return data({ error: c.contactRequired }, { status: 400 });
  const other = { ...(id ? { id: { not: id } } : {}) };
  if (v.phone && (await db.customer.findFirst({ where: { phone: v.phone, ...other } }))) return data({ error: c.phoneTaken }, { status: 400 });
  if (v.email && (await db.customer.findFirst({ where: { email: v.email, ...other } }))) return data({ error: c.emailTaken }, { status: 400 });
  try {
    if (id) await db.customer.update({ where: { id }, data: v });
    else await db.customer.create({ data: v });
  } catch (error) {
    // Another save took the same phone or email in the meantime.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      // The clashing field: in `meta.target`, or with the pg driver adapter under `meta.driverAdapterError`.
      return data({ error: JSON.stringify(error.meta ?? {}).includes("email") ? c.emailTaken : c.phoneTaken }, { status: 400 });
    }
    throw error;
  }
  return redirectToast(request, list, id ? t.admin.saved : t.admin.crud.created);
}

export const meta: Route.MetaFunction = ({ loaderData, matches }) =>
  pageMeta(matches, loaderData?.customer?.name || metaT(matches).admin.customers.new);

export default function CustomerEdit({ loaderData, actionData }: Route.ComponentProps) {
  const t = useT();
  const locale = useLocale();
  const timeZone = useTimeZone();
  const lp = useLocalePath();
  const c = t.admin.customers;
  const x = loaderData.customer;
  return (
    <div>
      <PageHeader title={x ? x.name || c.noName : c.new} description={x ? interpolate(c.summary, { count: formatNumber(loaderData.totals.count, locale), amount: formatPrice(loaderData.totals.amountMinor, locale) }) : c.newHint} back={{ to: "/admin/customers", label: t.admin.nav.customers }} />
      <FormError message={actionData?.error} />
      <Form method="post">
        <Panel>
          <FormSection title={t.admin.crud.sections.basic} description={c.basicHint}>
            <Field label={c.name} name="name" defaultValue={x?.name} maxLength={80} />
            <PhoneField label={c.phone} name="phone" defaultValue={x?.phone ?? undefined} size="sm" />
            <Field label={c.email} name="email" type="email" maxLength={120} defaultValue={x?.email ?? ""} />
            <TextArea label={c.note} name="note" defaultValue={x?.note} rows={2} maxLength={500} className="sm:col-span-2" />
          </FormSection>
        </Panel>
        <FormFooter cancelTo="/admin/customers" />
      </Form>
      {x ? (
        <Panel title={c.history} className="mt-lg">
          <Table>
            <thead>
              <tr>
                <th>{c.created}</th>
                <th>{c.for}</th>
                <th>{c.amount}</th>
                <th>{t.admin.crud.status}</th>
              </tr>
            </thead>
            <tbody>
              {loaderData.payments.map((p) => (
                <tr key={p.id} className="hover:bg-surface-soft">
                  <td className="whitespace-nowrap">
                    <Link to={lp(`/admin/payments/${p.id}`)} className="text-primary underline underline-offset-4">
                      {formatDateTime(p.createdAt, locale, timeZone)}
                    </Link>
                  </td>
                  <td>{p.description || "—"}</td>
                  <td className="whitespace-nowrap font-semibold">{formatPrice(p.amountMinor, locale)}</td>
                  <td>
                    <Pill className={paymentTone[p.status]}>{t.admin.payments.statuses[p.status]}</Pill>
                  </td>
                </tr>
              ))}
              {!loaderData.payments.length ? <EmptyRow colSpan={4}>{c.noPayments}</EmptyRow> : null}
            </tbody>
          </Table>
        </Panel>
      ) : null}
      {x && loaderData.isAdmin ? <DangerZone body={c.deleteHint} /> : null}
    </div>
  );
}
