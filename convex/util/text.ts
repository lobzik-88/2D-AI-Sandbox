// Safe string truncation for LLM/user text persisted in Convex args/documents.
// JS .slice() counts UTF-16 code units and can cut an emoji surrogate pair in
// half; a lone surrogate then makes the Convex JSON transport fail with
// "Received invalid json: unexpected end of hex escape". Trim by code points.
export function safeSlice(text: string, max: number): string {
  if (max <= 0) return '';
  if (text.length <= max) return text;
  let end = max;
  const code = text.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  return text.slice(0, end);
}

/** Remove any unpaired UTF-16 surrogates from a string. */
export function stripLoneSurrogates(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += text[i] + text[i + 1];
        i += 1;
      }
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      // unpaired low surrogate — drop
    } else {
      out += text[i];
    }
  }
  return out;
}
