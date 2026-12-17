import { clsx } from "clsx";

/**
 * Shows text written in the rich text editor. It is always stored as HTML cleaned by
 * `sanitizeRichText`, so it is safe to render.
 */
export function RichContent({ value, className }: { value?: string | null; className?: string }) {
  if (!value) return null;
  return <div className={clsx("rich-content break-words", className)} dangerouslySetInnerHTML={{ __html: value }} />;
}
