import { clsx } from "clsx";
import { ArrowLeft, ChevronLeft, ChevronRight, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { Children, cloneElement, Fragment, isValidElement, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { Form, Link, useNavigate, useNavigation, useSearchParams } from "react-router";
import { ConfirmButton, type ConfirmOptions } from "~/components/ui/Confirm";
import type { InvoiceStatus, PaymentStatus, Role, WebhookStatus } from "~/generated/prisma/enums";
import { formatNumber } from "~/lib/format";
import { useLocale, useLocalePath, useT } from "~/lib/use-app";

export function PageHeader({
  title,
  description,
  back,
  actions,
  children,
  amount,
}: {
  title: string;
  /** The title is a money figure: painted large in the display numeral. */
  amount?: boolean;
  description?: string;
  /** Path (without locale) of the parent page. With `history`, go back to the previous page when there is one. */
  back?: { to: string; label: string; history?: boolean };
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const lp = useLocalePath();
  const navigate = useNavigate();
  return (
    <div className="mb-lg flex flex-col gap-sm sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {back ? (
          <Link
            to={lp(back.to)}
            onClick={(e) => {
              if (back.history && (window.history.state?.idx ?? 0) > 0) {
                e.preventDefault();
                navigate(-1);
              }
            }}
            className="mb-xs inline-flex items-center gap-xxs text-caption text-muted hover:text-ink"
          >
            <ArrowLeft className="size-3.5" /> {back.label}
          </Link>
        ) : null}
        <h1 className={amount ? "text-display-lg tabular-nums" : "text-display-sm"}>{title}</h1>
        {description ? <p className="mt-xxs max-w-[44rem] text-body-sm text-muted">{description}</p> : null}
        {children}
      </div>
      {actions ? <div className="flex flex-wrap gap-xs">{actions}</div> : null}
    </div>
  );
}

/** The status/type tab bar above a list: underlined tabs that scroll sideways on small screens. */
export const tabsNav = "-mx-md mb-md flex gap-lg overflow-x-auto overflow-y-hidden border-b border-hairline px-md [scrollbar-width:none] lg:mx-0 lg:px-0 [&::-webkit-scrollbar]:hidden";

export function tabClass(active: boolean) {
  return clsx(
    "-mb-px inline-flex h-11 shrink-0 items-center whitespace-nowrap border-b-2 text-body-sm font-semibold transition-colors duration-150",
    active ? "border-ink text-ink" : "border-transparent text-muted hover:border-hairline hover:text-ink",
  );
}

/** Primary "add new" button for list pages. */
export function AddButton({ to, children }: { to: string; children: ReactNode }) {
  const lp = useLocalePath();
  return (
    <Link to={lp(to)} className="inline-flex h-10 shrink-0 items-center gap-xs whitespace-nowrap rounded-md bg-primary px-md text-button text-on-primary shadow-subtle transition-colors hover:bg-primary-active">
      <Plus className="size-4" /> {children}
    </Link>
  );
}

/** GET search box for list pages; keeps other query params. */
export function SearchBox({ children }: { children?: ReactNode }) {
  const t = useT();
  const [params] = useSearchParams();
  return (
    <Form method="get" className="mb-md flex flex-col gap-sm sm:flex-row">
      <label className="relative flex-1 sm:max-w-[24rem]">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <input
          name="q"
          type="search"
          defaultValue={params.get("q") ?? ""}
          placeholder={t.admin.search}
          aria-label={t.admin.search}
          className="h-10 w-full rounded-md border border-hairline bg-canvas pl-9 pr-3 text-body-sm outline-hidden transition-shadow focus:border-primary focus:ring-[3px] focus:ring-primary/20"
        />
      </label>
      {children}
    </Form>
  );
}

/** Edit link + optional delete button for a table row. */
export function RowActions({
  editTo,
  deleteId,
  deleteIntent = "delete",
  confirmText,
  deleteDisabled,
}: {
  editTo: string;
  deleteId?: string;
  deleteIntent?: string;
  confirmText?: string;
  deleteDisabled?: string;
}) {
  const t = useT();
  const lp = useLocalePath();
  return (
    <div className="flex items-center justify-end gap-xxs">
      <Link to={lp(editTo)} className={smallBtn} aria-label={t.admin.edit}>
        <Pencil className="size-3.5" /> <span className="sr-only sm:not-sr-only">{t.admin.edit}</span>
      </Link>
      {deleteId ? (
        <Form method="post">
          <input type="hidden" name="intent" value={deleteIntent} />
          <input type="hidden" name="id" value={deleteId} />
          <ConfirmButton
            className={smallDanger}
            disabled={Boolean(deleteDisabled)}
            title={deleteDisabled || t.admin.delete}
            aria-label={t.admin.delete}
            confirm={{ tone: "danger", body: confirmText ?? t.admin.crud.dangerBody, confirmLabel: t.confirm.delete }}
          >
            <Trash2 className="size-3.5" />
          </ConfirmButton>
        </Form>
      ) : null}
    </div>
  );
}

/** A table row that says the list is empty. */
export function EmptyRow({ colSpan, children }: { colSpan: number; children?: ReactNode }) {
  const t = useT();
  return (
    <tr>
      <td colSpan={colSpan} className="py-xl! text-center text-muted">
        {children ?? t.admin.crud.noResults}
      </td>
    </tr>
  );
}

export function StatusPill({ active }: { active: boolean }) {
  const t = useT();
  return <Pill className={active ? tone.ok : tone.off}>{active ? t.admin.active : t.admin.inactive}</Pill>;
}

/** One titled block of a create/edit form: label column on the left, fields on the right. */
export function FormSection({ title, description, children, className, hidden }: { title: string; description?: string; children: ReactNode; className?: string; hidden?: boolean }) {
  // Hidden sections stay in the form (typed values survive switching back); the action ignores what doesn't apply.
  return (
    <section hidden={hidden} className="grid gap-md border-b border-hairline-soft py-lg first:pt-0 last:border-b-0 last:pb-0 xl:grid-cols-[15rem_minmax(0,1fr)] xl:gap-xl">
      <div>
        <h2 className="text-title-sm text-ink">{title}</h2>
        {description ? <p className="mt-xxs text-caption text-muted">{description}</p> : null}
      </div>
      <div className={clsx("grid min-w-0 content-start gap-md *:min-w-0 sm:grid-cols-2", className)}>{children}</div>
    </section>
  );
}

/** Sticky save bar at the bottom of a create/edit form. */
/** `secondary` sits between Cancel and the main button (e.g. "Save draft"); `name`/`value` tag the main submit. */
export function FormFooter({
  cancelTo,
  label,
  confirm,
  secondary,
  name,
  value,
}: {
  cancelTo: string;
  label?: string;
  confirm?: ConfirmOptions;
  secondary?: ReactNode;
  name?: string;
  value?: string;
}) {
  const t = useT();
  const lp = useLocalePath();
  const busy = useNavigation().state !== "idle";
  return (
    <div className="sticky bottom-0 z-20 -mx-md mt-lg flex items-center justify-end gap-xs border-t border-hairline bg-canvas/95 px-md py-sm backdrop-blur lg:-mx-xl lg:px-xl">
      <Link to={lp(cancelTo)} className="inline-flex h-10 items-center rounded-md border border-hairline bg-canvas px-md text-button text-ink hover:bg-surface-soft">
        {t.admin.crud.cancel}
      </Link>
      {secondary}
      {confirm ? (
        <ConfirmButton disabled={busy} confirm={confirm} className="inline-flex h-10 items-center rounded-md bg-primary px-lg text-button text-on-primary active:bg-primary-active disabled:opacity-50">
          {label ?? t.admin.save}
        </ConfirmButton>
      ) : (
        <button type="submit" name={name} value={value} disabled={busy} className="inline-flex h-10 items-center rounded-md bg-primary px-lg text-button text-on-primary shadow-subtle transition-colors hover:bg-primary-active disabled:opacity-50">
          {label ?? t.admin.save}
        </button>
      )}
    </div>
  );
}

/** Delete block at the end of an edit page. */
export function DangerZone({
  title,
  body,
  buttonLabel,
  confirmText,
  disabledReason,
  formIntent = "delete",
}: {
  title?: string;
  body?: string;
  buttonLabel?: string;
  confirmText?: string;
  disabledReason?: string;
  /** The `intent` the button submits. */
  formIntent?: string;
}) {
  const t = useT();
  return (
    <section className="mt-lg flex flex-col gap-sm rounded-xl border border-error/40 bg-canvas p-lg sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h2 className="text-title-sm text-error">{title ?? t.admin.crud.dangerTitle}</h2>
        <p className="mt-xxs text-caption text-muted">{disabledReason ?? body ?? t.admin.crud.dangerBody}</p>
      </div>
      <Form method="post">
        <input type="hidden" name="intent" value={formIntent} />
        <ConfirmButton
          disabled={Boolean(disabledReason)}
          className="inline-flex h-10 items-center gap-xs rounded-md border border-error px-md text-button text-error hover:bg-error hover:text-on-dark disabled:pointer-events-none disabled:opacity-40"
          confirm={{ tone: "danger", title, body: confirmText ?? body ?? t.admin.crud.dangerBody, confirmLabel: buttonLabel ?? t.confirm.delete }}
        >
          <Trash2 className="size-4" /> {buttonLabel ?? t.admin.delete}
        </ConfirmButton>
      </Form>
    </section>
  );
}

export function FormError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="mb-md rounded-md border border-error/40 bg-canvas px-md py-sm text-body-sm text-error">
      {message}
    </p>
  );
}

export function Panel({ title, className, children, actions }: { title?: string; className?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className={clsx("min-w-0 rounded-xl border border-hairline bg-canvas p-lg shadow-subtle", className)}>
      {title ? (
        <div className="mb-md flex items-center justify-between gap-sm">
          <h2 className="text-title-md">{title}</h2>
          {actions}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** Plain text of a header cell, for the labels phones show next to each value. */
function textOf(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

type WithChildren = ReactElement<{ children?: ReactNode; colSpan?: number }>;
const elementsOf = (children: ReactNode) => Children.toArray(children).filter(isValidElement) as WithChildren[];

/** Gives every body cell a `data-label` from its column's header, so phones can show each row as a labelled card. */
function labelCells(children: ReactNode): ReactNode {
  const head = elementsOf(children).find((el) => el.type === "thead");
  const headRow = head ? elementsOf(head.props.children).find((el) => el.type === "tr") : undefined;
  if (!headRow) return children;
  const labels = elementsOf(headRow.props.children).map((th) => textOf(th.props.children).trim());
  const labelRow = (row: ReactNode): ReactNode => {
    if (!isValidElement(row)) return row;
    const el = row as WithChildren;
    if (el.type === Fragment) return cloneElement(el, {}, Children.map(el.props.children, labelRow));
    if (el.type !== "tr") return el;
    let column = 0;
    return cloneElement(
      el,
      {},
      Children.map(el.props.children, (cell) => {
        if (!isValidElement(cell) || cell.type !== "td") return cell;
        const td = cell as WithChildren;
        const span = td.props.colSpan ?? 1;
        const label = labels[column] ?? "";
        column += span;
        return span > 1 ? td : cloneElement(td, { "data-label": label } as object);
      }),
    );
  };
  return Children.map(children, (part) => {
    if (!isValidElement(part) || part.type !== "tbody") return part;
    const body = part as WithChildren;
    return cloneElement(body, {}, Children.map(body.props.children, labelRow));
  });
}

/**
 * List table. From `xl` up it is a table that scrolls sideways inside its card when it must; below that
 * each row becomes a card (two per line from tablets up): the first cell as its title, the rest as
 * "label  value" lines (`.data-table` in app.css). `compact` tables (short ones in half-width panels)
 * stay tables everywhere and drop the minimum width.
 */
export function Table({ children, compact }: { children: ReactNode; compact?: boolean }) {
  return (
    <div className="relative overflow-x-auto rounded-xl border border-hairline bg-canvas shadow-subtle">
      <table
        className={clsx(
          !compact && "data-table",
          "w-full text-body-sm [&_td]:border-t [&_td]:border-hairline-soft [&_td]:px-md [&_td]:py-[13px] [&_th]:bg-surface-soft/70 [&_th]:px-md [&_th]:py-[10px] [&_th]:text-left [&_th]:text-caption [&_th]:font-semibold [&_th]:tracking-[0.02em] [&_th]:text-muted [&_tbody_tr]:transition-colors [&_tbody_tr:hover]:bg-surface-soft/60",
          !compact && "xl:min-w-[640px]",
        )}
      >
        {labelCells(children)}
      </table>
    </div>
  );
}

/**
 * Status tones carry a shape as well as a colour, so colour is never the only signal:
 * solid = done/healthy, dashed = waiting on someone, dotted = lapsed, struck = cancelled.
 */
export const tone = {
  ok: "bg-success text-white",
  wait: "border border-dashed border-accent-ink/50 bg-accent-soft text-accent-ink",
  act: "bg-accent text-ink",
  lapsed: "border border-dotted border-muted-soft text-muted before:opacity-60",
  struck: "border border-hairline text-muted line-through decoration-1",
  bad: "bg-error-soft text-error",
  quiet: "bg-surface-card text-body",
  off: "border border-hairline text-muted before:bg-transparent before:ring-1 before:ring-current",
};

export const roleTone: Record<Role, string> = {
  ADMIN: "bg-ink text-on-dark before:bg-accent",
  STAFF: "bg-surface-card text-ink",
};

export const paymentTone: Record<PaymentStatus, string> = {
  PENDING: tone.wait,
  REVIEW: tone.act,
  PAID: tone.ok,
  EXPIRED: tone.lapsed,
  CANCELLED: tone.struck,
  REFUNDED: tone.quiet,
};

export const webhookTone: Record<WebhookStatus, string> = {
  PENDING: tone.wait,
  DELIVERED: tone.ok,
  FAILED: tone.bad,
};

export const invoiceTone: Record<InvoiceStatus, string> = {
  DRAFT: tone.lapsed,
  OPEN: tone.wait,
  PAID: tone.ok,
  VOID: tone.struck,
};

export function Pill({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-pill px-2.5 py-0.5 text-caption font-semibold before:size-1.5 before:shrink-0 before:rounded-full before:bg-current before:content-['']",
        className,
      )}
    >
      {children}
    </span>
  );
}

const field =
  "rounded-md border border-hairline bg-canvas px-3 text-body-sm text-ink outline-hidden transition-shadow hover:border-ink/25 focus:border-primary focus:ring-[3px] focus:ring-primary/20";

export function Field({ label, error, hint, className, ...props }: ComponentProps<"input"> & { label: string; error?: string; hint?: string }) {
  return (
    <label className={clsx("flex min-w-0 flex-col gap-xxs", className)}>
      <span className="text-caption text-body-strong">{label}</span>
      <input className={clsx(field, "h-10 w-full min-w-0", error && "border-error")} {...props} />
      {error ? <span className="text-caption text-error">{error}</span> : hint ? <span className="text-caption text-muted">{hint}</span> : null}
    </label>
  );
}

export function TextArea({ label, className, ...props }: ComponentProps<"textarea"> & { label: string }) {
  return (
    <label className={clsx("flex min-w-0 flex-col gap-xxs", className)}>
      <span className="text-caption text-body-strong">{label}</span>
      <textarea className={clsx(field, "py-2")} {...props} />
    </label>
  );
}

export function Select({ label, hint, className, children, ...props }: ComponentProps<"select"> & { label?: string; hint?: string }) {
  const select = (
    <select className={clsx(field, "h-10 min-w-0 disabled:opacity-60")} {...props}>
      {children}
    </select>
  );
  if (!label) return select;
  return (
    <label className={clsx("flex min-w-0 flex-col gap-xxs", className)}>
      <span className="text-caption text-body-strong">{label}</span>
      {select}
      {hint ? <span className="text-caption text-muted">{hint}</span> : null}
    </label>
  );
}

export function Check({ label, hint, ...props }: ComponentProps<"input"> & { label: string; hint?: string }) {
  return (
    <label className="inline-flex items-start gap-xs text-body-sm text-ink">
      <input type="checkbox" className="mt-[3px] size-4 shrink-0 accent-primary" {...props} />
      <span>
        {label}
        {hint ? <span className="block text-caption text-muted">{hint}</span> : null}
      </span>
    </label>
  );
}

export const smallBtn =
  "inline-flex h-9 items-center gap-xxs rounded-md border border-hairline bg-canvas px-3 text-caption font-semibold text-ink transition-colors hover:border-ink/25 hover:bg-surface-soft disabled:opacity-50";
export const smallPrimary =
  "inline-flex h-9 items-center gap-xxs rounded-md bg-primary px-3 text-caption font-semibold text-on-primary transition-colors hover:bg-primary-active disabled:opacity-50";
const smallDanger =
  "inline-flex h-9 items-center gap-xxs rounded-md border border-hairline bg-canvas px-3 text-caption font-semibold text-error hover:bg-surface-soft disabled:pointer-events-none disabled:opacity-40";

/** Previous / "2 / 5" / next links for paged lists; keeps the other query params. */
export function Pager({ page, pages }: { page: number; pages: number }) {
  const locale = useLocale();
  const t = useT();
  const [params] = useSearchParams();
  if (pages <= 1) return null;
  const link = (n: number) => {
    const next = new URLSearchParams(params);
    next.set("page", String(n));
    return `?${next}`;
  };
  const cls = "inline-flex size-9 items-center justify-center rounded-md border border-hairline bg-canvas text-ink transition-colors hover:border-ink/25";
  return (
    <nav className="mt-md flex items-center justify-center gap-xs text-body-sm">
      {page > 1 ? (
        <Link to={link(page - 1)} className={cls} aria-label={t.common.prevPage}>
          <ChevronLeft className="size-4" aria-hidden />
        </Link>
      ) : null}
      <span className="text-muted">
        {formatNumber(page, locale)} / {formatNumber(pages, locale)}
      </span>
      {page < pages ? (
        <Link to={link(page + 1)} className={cls} aria-label={t.common.nextPage}>
          <ChevronRight className="size-4" aria-hidden />
        </Link>
      ) : null}
    </nav>
  );
}
