import sanitizeHtml from "sanitize-html";

/**
 * Rich text from the editor (wallet instructions, invoice notes). Only formatting survives: no
 * scripts, event handlers, javascript: links or styles beyond a few safe inline properties. Run it
 * on every save; pages then render the stored HTML as is.
 */
const RICH_TEXT: sanitizeHtml.IOptions = {
  allowedTags: [
    "p", "br", "hr", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre", "code", "strong", "b", "em", "i", "u", "s",
    "sub", "sup", "mark", "span", "a", "ul", "ol", "li", "label", "input", "img", "figure", "figcaption", "table", "thead",
    "tbody", "tr", "th", "td", "colgroup", "col", "div",
  ],
  allowedAttributes: {
    a: ["href", "target", "rel"],
    img: ["src", "alt", "title", "width", "height"],
    td: ["colspan", "rowspan", "colwidth"],
    th: ["colspan", "rowspan", "colwidth"],
    col: ["style"],
    ul: ["data-type"],
    li: ["data-type", "data-checked"],
    input: ["type", "checked", "disabled"],
    "*": ["style", "data-text-align"],
  },
  allowedStyles: {
    "*": {
      color: [/^#[0-9a-f]{3,8}$/i, /^rgba?\([\d\s.,%]+\)$/i],
      "background-color": [/^#[0-9a-f]{3,8}$/i, /^rgba?\([\d\s.,%]+\)$/i],
      "text-align": [/^(left|right|center|justify)$/],
      "font-size": [/^\d{1,3}(px|em|rem|%)$/],
      width: [/^\d{1,4}(px|%)$/],
    },
  },
  allowedSchemes: ["http", "https", "mailto", "tel"],
  allowedSchemesAppliedToAttributes: ["href", "src"],
  transformTags: {
    a: sanitizeHtml.simpleTransform("a", { rel: "noopener noreferrer nofollow" }, true),
    input: (tagName, attribs) => ({ tagName, attribs: { ...attribs, type: "checkbox", disabled: "disabled" } }),
  },
};

const escapeText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Clean editor HTML to the tags and styles RichContent renders. An empty editor gives "". */
export function sanitizeRichText(value: string): string {
  const v = value.trim();
  if (!v) return "";
  // The editor always sends HTML; anything else (a form posted without it) becomes paragraphs.
  const html = /<\/?[a-z][\s\S]*?>/i.test(v) ? v : v.split(/\n{2,}/).map((block) => `<p>${escapeText(block).replace(/\n/g, "<br>")}</p>`).join("");
  const clean = sanitizeHtml(html, RICH_TEXT).trim();
  return clean.replace(/<p>(\s|&nbsp;|<br\s*\/?>)*<\/p>/gi, "").trim() ? clean : "";
}
