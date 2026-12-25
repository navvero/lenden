import { useState } from "react";
import { ExternalLink, Mail } from "lucide-react";
import { data, Form, Link } from "react-router";
import { z } from "zod";
import type { Route } from "./+types/invoice-edit";
import { LineItems } from "~/components/admin/LineItems";
import { DangerZone, EmptyRow, Field, FormError, FormFooter, FormSection, invoiceTone, PageHeader, Panel, paymentTone, Pill, Select, smallBtn, Table, TextArea } from "~/components/admin/ui";
import { RichTextField } from "~/components/form/RichTextEditor";
import { ConfirmButton } from "~/components/ui/Confirm";
import { CopyButton } from "~/components/ui/CopyButton";
import { PhoneField } from "~/components/ui/PhoneField";
import { okToast, redirectToast, requireStaff, takaToMinor } from "~/lib/admin.server";
import { db } from "~/lib/db.server";
import { formatDateTime, formatPrice } from "~/lib/format";
import { sanitizeRichText } from "~/lib/html.server";
import { getDictionary, localizePath } from "~/lib/i18n";
import { createInvoice, invoiceUrl, readLines, updateInvoice } from "~/lib/invoices.server";
import { sendInvoiceEmail } from "~/lib/mail.server";
import { metaT, pageMeta } from "~/lib/meta";
import { closeOpenTries, createPayment, markPaidWithoutSms, MAX_PAYMENT_MINOR } from "~/lib/payments.server";
import { requireLocale } from "~/lib/route.server";
import { systemTimeZone } from "~/lib/settings.server";
import { dateKey, zonedTime } from "~/lib/timezone";
import { useTimeZone } from "~/lib/timezone-context";
import { useLocale, useLocalePath, useT } from "~/lib/use-app";
import { bdPhone } from "~/lib/validation";


export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  const user = await requireStaff(request);
  // Invoice dates are calendar days in the system timezone.
  const zone = await systemTimeZone();
  const today = dateKey(new Date(), zone);
  if (params.id === "new") return { locale, today, isAdmin: user.role === "ADMIN", invoice: null, items: [], payments: [], url: null };
  const invoice = await db.invoice.findUnique({ where: { id: params.id }, include: { items: { orderBy: { sortOrder: "asc" } }, payments: { orderBy: { createdAt: "desc" } } } });
  if (!invoice) throw data("Not Found", { status: 404 });
  return {
    locale,
    today,
    isAdmin: user.role === "ADMIN",
    invoice: {
      id: invoice.id,
      number: invoice.number,
      status: invoice.status,
      customerName: invoice.customerName,
      customerPhone: invoice.customerPhone,
      customerEmail: invoice.customerEmail,
      customerAddress: invoice.customerAddress,
      locale: invoice.locale,
      issueDate: dateKey(invoice.issueDate, zone),
      dueDate: invoice.dueDate ? dateKey(invoice.dueDate, zone) : "",
      discountMinor: invoice.discountMinor,
      totalMinor: invoice.totalMinor,
      note: invoice.note,
      paidAt: invoice.paidAt?.toISOString() ?? null,
    },
    items: invoice.items.map((i) => ({ description: i.description, quantity: i.quantity, unitPriceMinor: i.unitPriceMinor })),
    payments: invoice.payments.map((p) => ({ id: p.id, status: p.status, amountMinor: p.amountMinor, trxId: p.trxId, at: p.createdAt.toISOString() })),
    url: invoice.status === "DRAFT" ? null : invoiceUrl(invoice, request),
  };
}

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const schema = z.object({
  customerName: z.string().trim().min(2).max(100),
  customerPhone: z.union([z.literal(""), bdPhone]).transform((v) => v || null),
  customerEmail: z.union([z.literal(""), z.email().max(120)]).transform((v) => (v ? v.toLowerCase() : null)),
  customerAddress: z.string().trim().max(300),
  locale: z.enum(["bn", "en"]),
  issueDate: date,
  dueDate: z.union([z.literal(""), date]),
  discountMinor: z.number().int().min(0).max(MAX_PAYMENT_MINOR),
  note: z.string().max(20000),
});

export async function action({ request, params }: Route.ActionArgs) {
  const locale = requireLocale(params);
  const t = getDictionary(locale);
  const v = t.admin.invoices;
  const user = await requireStaff(request);
  const zone = await systemTimeZone();
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const id = params.id === "new" ? null : params.id;
  const invoice = id ? await db.invoice.findUnique({ where: { id } }) : null;
  if (id && !invoice) throw data("Not Found", { status: 404 });
  const here = (target: string) => localizePath(target, locale);

  if (invoice) {
    if (intent === "send") {
      if (invoice.status !== "OPEN" || !invoice.customerEmail) return data({ error: v.cantSend }, { status: 400 });
      // Sent while the owner waits, so the page can say whether it actually went out.
      if (!(await sendInvoiceEmail(invoice.id, invoiceUrl(invoice, request)))) return data({ error: v.sendFailed }, { status: 502 });
      return okToast(request, v.sent, { error: null as string | null });
    }
    if (intent === "void") {
      // Only while it is still unpaid: a payment may have just come in.
      const voided = await db.invoice.updateMany({ where: { id: invoice.id, status: { in: ["DRAFT", "OPEN"] } }, data: { status: "VOID" } });
      if (!voided.count) return data({ error: v.cantVoid }, { status: 400 });
      await closeOpenTries({ invoiceId: invoice.id });
      return okToast(request, v.voided, { error: null as string | null });
    }
    if (intent === "paid-without-sms") {
      if (user.role !== "ADMIN") return data({ error: t.admin.users.adminOnly }, { status: 403 });
      const note = z.string().trim().min(3).max(300).safeParse(form.get("note"));
      if (!note.success) return data({ error: t.admin.payments.noteRequired }, { status: 400 });
      // One "mark paid" per invoice at a time (advisory lock), so a double submit can't pay it twice.
      const paid = await db.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`invoice:${invoice.id}`}))`;
          const current = await tx.invoice.findUnique({ where: { id: invoice.id }, select: { status: true } });
          if (current?.status !== "OPEN") return false;
          const payment = await createPayment({
            amountMinor: invoice.totalMinor,
            description: invoice.number,
            customerName: invoice.customerName,
            customerPhone: invoice.customerPhone,
            customerEmail: invoice.customerEmail,
            invoiceId: invoice.id,
            locale: invoice.locale,
            createdById: user.id,
          });
          return markPaidWithoutSms(payment.id, user.id, note.data);
        },
        { timeout: 15_000 },
      );
      if (!paid) return data({ error: v.notOpen }, { status: 400 });
      return okToast(request, v.markedPaid, { error: null as string | null });
    }
    if (intent === "delete") {
      if (invoice.status !== "DRAFT") return data({ error: v.onlyDraftDelete }, { status: 400 });
      await db.invoice.delete({ where: { id: invoice.id } });
      return redirectToast(request, here("/admin/invoices"), t.admin.deleted);
    }
    if (invoice.status === "PAID" || invoice.status === "VOID") return data({ error: v.locked }, { status: 400 });
  }

  const parsed = schema.safeParse({ ...Object.fromEntries(form), discountMinor: takaToMinor(form.get("discount")) ?? 0 });
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? "");
    const error = field === "customerPhone" ? t.errors.phone : field === "customerEmail" ? t.errors.email : field === "discountMinor" ? v.badDiscount : t.errors.invalid;
    return data({ error }, { status: 400 });
  }
  const lines = readLines(form);
  if (!lines) return data({ error: v.badLines }, { status: 400 });
  const f = parsed.data;
  // Both are YYYY-MM-DD, so text order is date order: due before issue would be overdue from the start.
  if (f.dueDate && f.dueDate < f.issueDate) return data({ error: v.dueBeforeIssue }, { status: 400 });
  const fields = {
    customerName: f.customerName,
    customerPhone: f.customerPhone,
    customerEmail: f.customerEmail,
    customerAddress: f.customerAddress,
    locale: f.locale,
    issueDate: zonedTime(f.issueDate, zone),
    dueDate: f.dueDate ? zonedTime(f.dueDate, zone) : null,
    discountMinor: f.discountMinor,
    note: sanitizeRichText(f.note),
  };
  if (lines.reduce((s, l) => s + l.quantity * l.unitPriceMinor, 0) - fields.discountMinor < 100) return data({ error: v.tooSmall }, { status: 400 });
  const issue = intent === "issue";

  if (!invoice) {
    const created = await createInvoice(fields, lines, user.id);
    if (issue) await db.invoice.update({ where: { id: created.id }, data: { status: "OPEN" } });
    return redirectToast(request, here(`/admin/invoices/${created.id}`), issue ? v.issuedToast : v.savedDraft);
  }
  if (!(await updateInvoice(invoice, fields, lines, issue))) return data({ error: v.locked }, { status: 400 });
  return redirectToast(request, here(`/admin/invoices/${invoice.id}`), issue && invoice.status === "DRAFT" ? v.issuedToast : t.admin.saved);
}

export const meta: Route.MetaFunction = ({ loaderData, matches }) => pageMeta(matches, loaderData?.invoice?.number ?? metaT(matches).admin.invoices.new);

export default function InvoiceEdit({ loaderData, actionData }: Route.ComponentProps) {
  const t = useT();
  const locale = useLocale();
  const timeZone = useTimeZone();
  const lp = useLocalePath();
  const v = t.admin.invoices;
  const { invoice: x, items, payments, url } = loaderData;
  // The due date can't come before the issue date.
  const [issueDate, setIssueDate] = useState(x?.issueDate ?? loaderData.today);
  const editable = !x || x.status === "DRAFT" || x.status === "OPEN";
  return (
    <div>
      <PageHeader title={x ? x.number : v.new} description={x ? undefined : v.newHint} back={{ to: "/admin/invoices", label: t.admin.nav.invoices }}>
        {x ? (
          <div className="mt-xs flex items-center gap-xs">
            <Pill className={invoiceTone[x.status]}>{v.statuses[x.status]}</Pill>
            <span className="text-body-sm text-ink">{formatPrice(x.totalMinor, locale)}</span>
            {x.paidAt ? <span className="text-caption text-muted">· {formatDateTime(x.paidAt, locale, timeZone)}</span> : null}
          </div>
        ) : null}
      </PageHeader>
      <FormError message={actionData?.error} />

      {url ? (
        <Panel className="mb-lg" title={v.share}>
          <div className="flex flex-col gap-xs sm:flex-row sm:items-center">
            <code className="min-w-0 flex-1 break-all rounded-md bg-surface-soft px-sm py-xs text-code text-ink">{url}</code>
            <div className="flex flex-wrap gap-xs">
              <CopyButton value={url} />
              <a href={url} target="_blank" rel="noreferrer" className={smallBtn}>
                <ExternalLink className="size-3.5" /> {t.admin.payments.open}
              </a>
              {x?.status === "OPEN" && x.customerEmail ? (
                <Form method="post">
                  <input type="hidden" name="intent" value="send" />
                  <button type="submit" className={smallBtn}>
                    <Mail className="size-3.5" /> {v.send}
                  </button>
                </Form>
              ) : null}
            </div>
          </div>
        </Panel>
      ) : null}

      <Form method="post">
        <fieldset disabled={!editable} className="contents">
          <Panel>
            <FormSection title={v.customer} description={v.customerHint}>
              <Field label={t.auth.name} name="customerName" defaultValue={x?.customerName} required maxLength={100} />
              <PhoneField label={t.auth.phone} name="customerPhone" defaultValue={x?.customerPhone} size="sm" disabled={!editable} />
              <Field label={t.auth.email} name="customerEmail" type="email" defaultValue={x?.customerEmail ?? ""} />
              <Select label={v.language} name="locale" defaultValue={x?.locale ?? locale}>
                <option value="bn">বাংলা</option>
                <option value="en">English</option>
              </Select>
              <TextArea label={v.address} name="customerAddress" defaultValue={x?.customerAddress} rows={2} maxLength={300} className="sm:col-span-2" />
            </FormSection>
            <FormSection title={v.dates}>
              <Field label={v.issued} name="issueDate" type="date" defaultValue={x?.issueDate ?? loaderData.today} onChange={(e) => setIssueDate(e.target.value)} required />
              <Field label={v.due} name="dueDate" type="date" defaultValue={x?.dueDate} min={issueDate} />
            </FormSection>
            <FormSection title={v.items} description={v.itemsHint}>
              <LineItems initial={items} discount={x?.discountMinor ? String(x.discountMinor / 100) : ""} />
            </FormSection>
            <FormSection title={v.note} description={v.noteHint} className="sm:grid-cols-1">
              <RichTextField label={v.note} name="note" defaultValue={x?.note} compact labelHidden />
            </FormSection>
          </Panel>
        </fieldset>
        {editable ? (
          <FormFooter
            cancelTo="/admin/invoices"
            name="intent"
            value="issue"
            label={!x || x.status === "DRAFT" ? v.saveIssue : t.admin.save}
            secondary={
              !x || x.status === "DRAFT" ? (
                <button type="submit" name="intent" value="draft" className="inline-flex h-10 items-center rounded-md border border-hairline bg-canvas px-md text-button text-ink hover:bg-surface-soft">
                  {v.saveDraft}
                </button>
              ) : null
            }
          />
        ) : null}
      </Form>

      {x ? (
        <div className="mt-lg grid gap-lg">
          <Panel title={t.admin.nav.payments}>
            <Table>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="whitespace-nowrap">
                      <Link to={lp(`/admin/payments/${p.id}`)} className="font-semibold text-ink hover:underline">
                        {formatDateTime(p.at, locale, timeZone)}
                      </Link>
                    </td>
                    <td>{formatPrice(p.amountMinor, locale)}</td>
                    <td className="text-code">{p.trxId ?? "—"}</td>
                    <td>
                      <Pill className={paymentTone[p.status]}>{t.admin.payments.statuses[p.status]}</Pill>
                    </td>
                  </tr>
                ))}
                {!payments.length ? <EmptyRow colSpan={4}>{v.noPayments}</EmptyRow> : null}
              </tbody>
            </Table>
            {x.status === "OPEN" && loaderData.isAdmin ? (
              <Form method="post" className="mt-md flex flex-col gap-sm border-t border-hairline-soft pt-md">
                <input type="hidden" name="intent" value="paid-without-sms" />
                <TextArea label={t.admin.payments.withoutSms} name="note" rows={2} required minLength={3} maxLength={300} placeholder={t.admin.payments.notePlaceholder} />
                <ConfirmButton className={`${smallBtn} self-start`} confirm={{ tone: "primary", body: t.admin.payments.withoutSmsConfirm, confirmLabel: t.admin.payments.markPaid }}>
                  {t.admin.payments.markPaid}
                </ConfirmButton>
              </Form>
            ) : null}
          </Panel>
          {x.status === "OPEN" || x.status === "DRAFT" ? (
            x.status === "DRAFT" ? (
              <DangerZone body={v.deleteDraft} />
            ) : (
              <DangerZone title={v.void} body={v.voidBody} buttonLabel={v.void} confirmText={v.voidConfirm} formIntent="void" />
            )
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
