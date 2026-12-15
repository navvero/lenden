import { Plus, X } from "lucide-react";
import { useState } from "react";
import { formatPrice } from "~/lib/format";
import { useLocale, useT } from "~/lib/use-app";

type Row = { key: number; description: string; quantity: string; price: string };

/** Invoice line editor: repeated itemDescription / itemQuantity / itemPrice inputs with a live total. */
export function LineItems({ initial, discount: initialDiscount }: { initial: { description: string; quantity: number; unitPriceMinor: number }[]; discount: string }) {
  const t = useT();
  const locale = useLocale();
  const v = t.admin.invoices;
  const [rows, setRows] = useState<Row[]>(() =>
    (initial.length ? initial.map((l) => ({ description: l.description, quantity: String(l.quantity), price: String(l.unitPriceMinor / 100) })) : [{ description: "", quantity: "1", price: "" }]).map((r, key) => ({ ...r, key })),
  );
  const [nextKey, setNextKey] = useState(rows.length);
  const [discount, setDiscount] = useState(initialDiscount);
  const minor = (value: string) => (Number.isFinite(Number(value)) ? Math.round(Number(value) * 100) : 0);
  const subtotal = rows.reduce((sum, r) => sum + (Number.parseInt(r.quantity) || 0) * minor(r.price), 0);
  const total = Math.max(0, subtotal - minor(discount));
  const set = (key: number, patch: Partial<Row>) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const input = "h-10 w-full rounded-md border border-hairline bg-canvas px-3 text-body-sm text-ink outline-hidden focus:border-primary focus:ring-[3px] focus:ring-primary/20";

  return (
    <div className="flex flex-col gap-sm sm:col-span-2">
      <div className="hidden gap-xs text-caption text-muted sm:grid sm:grid-cols-[minmax(0,1fr)_5rem_8rem_7rem_2.5rem]">
        <span>{v.item}</span>
        <span>{v.qty}</span>
        <span>{v.price}</span>
        <span className="text-right">{v.lineTotal}</span>
        <span />
      </div>
      {rows.map((r, i) => (
        <div key={r.key} className="grid grid-cols-[minmax(0,1fr)_2.5rem] gap-xs rounded-lg border border-hairline-soft p-xs sm:grid-cols-[minmax(0,1fr)_5rem_8rem_7rem_2.5rem] sm:items-center sm:border-0 sm:p-0">
          <input name="itemDescription" value={r.description} onChange={(e) => set(r.key, { description: e.currentTarget.value })} maxLength={200} placeholder={v.itemPlaceholder} aria-label={`${v.item} ${i + 1}`} className={input} />
          <button
            type="button"
            onClick={() => setRows((list) => (list.length > 1 ? list.filter((x) => x.key !== r.key) : list))}
            aria-label={`${v.removeLine} ${i + 1}`}
            className="row-span-2 inline-flex size-10 items-center justify-center rounded-md text-muted hover:bg-surface-soft hover:text-error sm:order-last sm:row-span-1"
          >
            <X className="size-4" />
          </button>
          <div className="grid grid-cols-2 gap-xs sm:contents">
            <input name="itemQuantity" value={r.quantity} onChange={(e) => set(r.key, { quantity: e.currentTarget.value })} type="number" min={1} step={1} aria-label={`${v.qty} ${i + 1}`} className={input} />
            <input name="itemPrice" value={r.price} onChange={(e) => set(r.key, { price: e.currentTarget.value })} type="number" min={0} step="0.01" placeholder="0" aria-label={`${v.price} ${i + 1}`} className={input} />
          </div>
          <span className="col-span-2 text-right text-body-sm text-ink sm:col-span-1">{formatPrice((Number.parseInt(r.quantity) || 0) * minor(r.price), locale)}</span>
        </div>
      ))}
      <button
        type="button"
        onClick={() => {
          setRows((list) => [...list, { key: nextKey, description: "", quantity: "1", price: "" }]);
          setNextKey((n) => n + 1);
        }}
        className="inline-flex h-9 items-center gap-xxs self-start rounded-md border border-hairline bg-canvas px-3 text-caption font-semibold text-ink hover:bg-surface-soft"
      >
        <Plus className="size-3.5" /> {v.addLine}
      </button>
      <dl className="ml-auto grid w-full max-w-[20rem] grid-cols-[1fr_auto] items-center gap-x-md gap-y-xs text-body-sm">
        <dt className="text-muted">{v.subtotal}</dt>
        <dd className="text-right text-ink">{formatPrice(subtotal, locale)}</dd>
        <dt className="text-muted">
          <label htmlFor="discount">{v.discount}</label>
        </dt>
        <dd>
          <input id="discount" name="discount" value={discount} onChange={(e) => setDiscount(e.currentTarget.value)} type="number" min={0} step="0.01" placeholder="0" className={`${input} w-32 text-right`} />
        </dd>
        <dt className="text-title-sm text-ink">{v.total}</dt>
        <dd className="text-right text-title-md text-ink">{formatPrice(total, locale)}</dd>
      </dl>
    </div>
  );
}
