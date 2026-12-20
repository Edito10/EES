const MAX_SVG_BYTES = 24000;

const DANGEROUS_ELEMENTS = [
  'script',
  'foreignObject',
  'iframe',
  'object',
  'embed',
  'link',
  'meta',
  'style',
  'audio',
  'video',
  'canvas',
  'form',
  'input',
  'button',
  'textarea',
  'select',
];

/**
 * Validates and sanitizes an LLM-generated SVG diagram string so it is safe to embed
 * as an isolated data URI (`data:image/svg+xml;charset=utf-8,...`), crisp in both
 * screen and print views, and compact enough for Firestore storage.
 */
export function sanitizeSvgDiagram(raw: string | undefined | null): string | null {
  if (!raw || typeof raw !== 'string') return null;

  let cleaned = raw
    .trim()
    .replace(/^```(?:svg|xml|html)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  // Extract first complete <svg ...>...</svg> block if extra prose slipped in
  const svgStart = cleaned.search(/<svg\b/i);
  const svgEnd = cleaned.search(/<\/svg\s*>/i);
  if (svgStart === -1 || svgEnd === -1 || svgEnd < svgStart) {
    return null;
  }
  const closingTagEnd = cleaned.indexOf('>', svgEnd);
  if (closingTagEnd === -1) return null;
  cleaned = cleaned.slice(svgStart, closingTagEnd + 1);

  // Strip XML comments and processing instructions
  cleaned = cleaned.replace(/<!--[\s\S]*?-->/g, '').replace(/<\?[\s\S]*?\?>/g, '');

  // Remove dangerous elements (paired and self-closing)
  for (const tag of DANGEROUS_ELEMENTS) {
    const paired = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi');
    const selfClosing = new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi');
    cleaned = cleaned.replace(paired, '').replace(selfClosing, '');
  }

  // Remove inline event handler attributes (on*="...", on*='...', on*=unquoted)
  cleaned = cleaned.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  // Remove javascript:/vbscript:/data: in href or xlink:href, and disallow external URLs
  cleaned = cleaned.replace(
    /\s+(?:xlink:)?href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (_match, q1, q2, q3) => {
      const val = String(q1 ?? q2 ?? q3 ?? '').trim();
      // Only permit local internal fragment references such as #arrowhead or #curve
      if (val.startsWith('#') && /^#[a-zA-Z0-9_.-]+$/.test(val)) {
        return ` href="${val}"`;
      }
      return '';
    },
  );

  // Strip any CSS url(...) referencing non-fragment external resources inside style attributes
  cleaned = cleaned.replace(
    /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi,
    (_match, q1, q2, q3) => {
      const val = String(q1 ?? q2 ?? q3 ?? '').trim();
      if (val.startsWith('#') && /^#[a-zA-Z0-9_.-]+$/.test(val)) {
        return `url(${val})`;
      }
      return 'none';
    },
  );

  // Reject any leftover dangerous protocol literals
  if (/javascript:|vbscript:/i.test(cleaned)) {
    return null;
  }

  // Ensure opening <svg> tag has xmlns="http://www.w3.org/2000/svg" and a viewBox
  const openTagMatch = cleaned.match(/^<svg\b([^>]*)>/i);
  if (!openTagMatch) return null;
  let openAttrs = openTagMatch[1];

  if (!/\bxmlns\s*=/i.test(openAttrs)) {
    openAttrs = ` xmlns="http://www.w3.org/2000/svg"${openAttrs}`;
  }
  if (!/\bviewBox\s*=/i.test(openAttrs)) {
    const widthMatch = openAttrs.match(/\bwidth\s*=\s*["']?(\d+(?:\.\d+)?)/i);
    const heightMatch = openAttrs.match(/\bheight\s*=\s*["']?(\d+(?:\.\d+)?)/i);
    const w = widthMatch ? Number(widthMatch[1]) : 560;
    const h = heightMatch ? Number(heightMatch[1]) : 320;
    openAttrs = `${openAttrs} viewBox="0 0 ${w} ${h}"`;
  }
  // Remove fixed oversized width/height so CSS scales the figure responsively via viewBox
  openAttrs = openAttrs
    .replace(/\s+width\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s+height\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  cleaned = `<svg${openAttrs}>${cleaned.slice(openTagMatch[0].length)}`;

  // Ensure the SVG actually draws something visible
  if (!/<(?:path|circle|ellipse|rect|line|polyline|polygon|text)\b/i.test(cleaned)) {
    return null;
  }

  if (Buffer.byteLength(cleaned, 'utf8') > MAX_SVG_BYTES) {
    return null;
  }

  return cleaned;
}
