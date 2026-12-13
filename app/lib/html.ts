export const looksLikeHtml = (value: string) => /<\/?[a-z][\s\S]*?>/i.test(value);
