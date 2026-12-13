import { clsx } from "clsx";
import { looksLikeHtml } from "~/lib/html";

/**
 * Shows text written in the rich text editor. Rich text is sanitized when it is saved
 * (`sanitizeRichText`), so the stored HTML is safe to render. Plain-text entries keep their line breaks.
 */
export function RichContent({ value, className }: { value?: string | null; className?: string }) {
  if (!value) return null;
  if (!looksLikeHtml(value)) return <p className={clsx("whitespace-pre-line break-words", className)}>{value}</p>;
  return <div className={clsx("rich-content break-words", className)} dangerouslySetInnerHTML={{ __html: value }} />;
}
