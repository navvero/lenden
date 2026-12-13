import { useId, useState } from "react";
import { SimpleEditor } from "~/components/form/RichTextEditor/components/tiptap-templates/simple/simple-editor";
import "~/components/form/RichTextEditor/styles/index.scss";
import { setEditorLocale } from "~/components/form/RichTextEditor/lib/i18n";
import { useLocale } from "~/lib/use-app";

interface IProps {
  compact?: boolean;
  allowImages?: boolean;
  ariaLabel?: string;
  disabled?: boolean;
  makePublicFile?: boolean;
  placeholder?: string;
  value?: string;
  onChange?: (value: string) => void;
}

/** Rich text editor (controlled: value / onChange). */
export function RichTextEditor({ placeholder, value = "", ...rest }: IProps) {
  const locale = useLocale();
  setEditorLocale(locale);
  return <SimpleEditor placeholder={placeholder} value={value} {...rest} />;
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Plain text (one paragraph per blank-line block, line breaks kept) to editor HTML; HTML passes through. */
function toEditorHtml(value: string) {
  if (!value || /<\/?[a-z][\s\S]*?>/i.test(value)) return value;
  return value
    .split(/\n{2,}/)
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

const isBlank = (html: string) =>
  !html
    .replace(/<(br|p|\/p)\s*\/?>/gi, "")
    .replace(/&nbsp;/g, "")
    .trim() && !/<img\b/i.test(html);

/**
 * Rich text inside a plain HTML form: the editor's HTML is submitted in a hidden input named
 * `name`. Shares the look of the other form fields (label, hint, error).
 */
export function RichTextField({
  label,
  name,
  defaultValue = "",
  hint,
  error,
  placeholder,
  required,
  compact,
  allowImages,
  labelHidden,
  className,
}: {
  label: string;
  name: string;
  defaultValue?: string;
  hint?: string;
  error?: string | null;
  placeholder?: string;
  required?: boolean;
  compact?: boolean;
  allowImages?: boolean;
  labelHidden?: boolean;
  className?: string;
}) {
  const id = useId();
  // Older entries are plain text: keep their paragraphs when they open in the editor.
  const [html, setHtml] = useState(() => toEditorHtml(defaultValue));
  const blank = isBlank(html);

  return (
    <div className={`relative min-w-0 ${className ?? ""}`}>
      <p id={`${id}-label`} className={labelHidden ? "sr-only" : "block text-caption text-body-strong"}>
        {label}
      </p>
      <div className={labelHidden ? "" : "mt-xxs"}>
        <RichTextEditor
          value={html}
          onChange={setHtml}
          placeholder={placeholder}
          compact={compact}
          allowImages={allowImages}
          ariaLabel={label}
        />
      </div>
      <input type="hidden" name={name} value={blank ? "" : html} />
      {/* Native "required" check: an invisible text input the browser validates before submit. */}
      {required && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          required
          value={blank ? "" : "1"}
          onChange={() => undefined}
          className="pointer-events-none absolute h-px w-px opacity-0"
        />
      )}
      {hint && !error && <p className="mt-xxs text-caption text-muted">{hint}</p>}
      {error && <p className="mt-xxs text-caption text-error">{error}</p>}
    </div>
  );
}

export default RichTextEditor;
