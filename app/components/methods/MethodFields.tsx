import { Plus, X } from "lucide-react";
import { useState } from "react";
import type { MethodField } from "~/lib/methods.server";
import { useT } from "~/lib/use-app";

type Row = MethodField & { key: number };

/**
 * Editor for payer fields (bank/QR methods, payment links): repeated fieldId / fieldType / fieldLabelBn /
 * fieldLabelEn / fieldRequired / fieldOptions inputs, read back by `readFieldRows()`.
 */
export function MethodFields({ initial, types = ["text", "textarea", "select", "file"] }: { initial: MethodField[]; types?: readonly MethodField["type"][] }) {
  const t = useT();
  const m = t.admin.methods;
  const [rows, setRows] = useState<Row[]>(() => initial.map((f, key) => ({ ...f, key })));
  const [nextKey, setNextKey] = useState(rows.length);
  const set = (key: number, patch: Partial<Row>) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const input = "h-10 w-full rounded-md border border-hairline bg-canvas px-3 text-body-sm text-ink outline-hidden focus:border-primary focus:ring-[3px] focus:ring-primary/20";

  return (
    <div className="flex flex-col gap-sm sm:col-span-2">
      {rows.map((r, i) => (
        <div key={r.key} className="grid gap-xs rounded-lg border border-hairline-soft p-sm sm:grid-cols-[8rem_minmax(0,1fr)_minmax(0,1fr)_7rem_2.5rem] sm:items-start">
          <input type="hidden" name="fieldId" value={r.id} />
          <select name="fieldType" value={r.type} onChange={(e) => set(r.key, { type: e.currentTarget.value as Row["type"] })} aria-label={`${m.fieldType} ${i + 1}`} className={input}>
            {types.map((type) => (
              <option key={type} value={type}>
                {m.fieldTypes[type]}
              </option>
            ))}
          </select>
          <input name="fieldLabelBn" value={r.labelBn} onChange={(e) => set(r.key, { labelBn: e.currentTarget.value })} maxLength={80} placeholder={m.fieldLabelBn} aria-label={`${m.fieldLabelBn} ${i + 1}`} className={input} />
          <input name="fieldLabelEn" value={r.labelEn} onChange={(e) => set(r.key, { labelEn: e.currentTarget.value })} maxLength={80} placeholder={m.fieldLabelEn} aria-label={`${m.fieldLabelEn} ${i + 1}`} className={input} />
          <select name="fieldRequired" value={r.required ? "yes" : "no"} onChange={(e) => set(r.key, { required: e.currentTarget.value === "yes" })} aria-label={`${m.fieldRequired} ${i + 1}`} className={input}>
            <option value="yes">{m.required}</option>
            <option value="no">{m.optional}</option>
          </select>
          <button
            type="button"
            onClick={() => setRows((list) => list.filter((x) => x.key !== r.key))}
            aria-label={`${m.removeField} ${i + 1}`}
            className="inline-flex size-10 items-center justify-center justify-self-end rounded-md text-muted hover:bg-surface-soft hover:text-error"
          >
            <X className="size-4" />
          </button>
          {/* Always sent so the rows stay aligned; only kept for dropdowns. */}
          <input
            name="fieldOptions"
            value={r.options.join(", ")}
            onChange={(e) => set(r.key, { options: e.currentTarget.value.split(",").map((o) => o.trimStart()) })}
            placeholder={m.fieldOptions}
            aria-label={`${m.fieldOptions} ${i + 1}`}
            className={r.type === "select" ? `${input} sm:col-span-4` : "hidden"}
          />
        </div>
      ))}
      <button
        type="button"
        onClick={() => {
          setRows((list) => [...list, { key: nextKey, id: `f${Date.now().toString(36)}`, type: "text", labelBn: "", labelEn: "", required: false, options: [] }]);
          setNextKey((n) => n + 1);
        }}
        className="inline-flex h-9 items-center gap-xxs self-start rounded-md border border-hairline bg-canvas px-3 text-caption font-semibold text-ink hover:bg-surface-soft"
      >
        <Plus className="size-3.5" /> {m.addField}
      </button>
    </div>
  );
}
