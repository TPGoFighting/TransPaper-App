const tags = new Set(
  'div span p strong em b i br pre code small h2 h3 h4 caption table thead tbody tfoot tr th td colgroup col svg g defs desc title path line rect circle ellipse polygon polyline text tspan marker clipPath mask linearGradient radialGradient stop pattern'.toLowerCase().split(' '),
);
const attributes = new Set(
  'class id role aria-label viewBox preserveAspectRatio width height x y x1 x2 y1 y2 dx dy cx cy r rx ry d points transform opacity fill fill-opacity fill-rule stroke stroke-opacity stroke-width stroke-dasharray stroke-dashoffset stroke-linecap stroke-linejoin text-anchor dominant-baseline font-family font-size font-weight marker-start marker-mid marker-end markerWidth markerHeight markerUnits refX refY orient clip-path clip-rule mask clipPathUnits maskUnits maskContentUnits vector-effect gradientUnits gradientTransform offset stop-color stop-opacity fx fy patternUnits patternContentUnits patternTransform colspan rowspan scope span'.toLowerCase().split(' '),
);
const svgReferences = /^(?:fill|stroke|clip-path|mask|marker-start|marker-mid|marker-end)$/i;

// Rebuild static HTML/SVG from the supported elements and attributes before
// inserting it into either the app's DOM or the native WebView.
export function sanitizeVisualHtml(html: string) {
  const tag = /<!--[\s\S]*?-->|<\/?([a-z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'"<>])*)>/gi;
  let output = '';
  let end = 0;
  for (const match of html.matchAll(tag)) {
    output += html.slice(end, match.index).replaceAll('<', '&lt;');
    end = match.index + match[0].length;
    const [, name, body] = match;
    if (!name || !tags.has(name.toLowerCase())) continue;
    if (match[0].startsWith('</')) {
      output += '</' + name + '>';
      continue;
    }

    const safe: string[] = [];
    const values = /\s+([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
    for (const [, attribute, double, single, unquoted] of body.matchAll(values)) {
      const value = double ?? single ?? unquoted;
      if (!attributes.has(attribute.toLowerCase())) continue;
      if (svgReferences.test(attribute) && !/^(?:[-#%\w.,\s]+|(?:rgb|rgba|hsl|hsla)\([%\d.,\s]+\)|url\(#[\w.-]+\))$/i.test(value)) continue;
      safe.push(' ' + attribute + '="' + value.replaceAll('"', '&quot;') + '"');
    }
    output += '<' + name + safe.join('') + (body.trimEnd().endsWith('/') ? '/>' : '>');
  }
  return output + html.slice(end).replaceAll('<', '&lt;');
}

export const VISUAL_CSS = `
  .tp-visual { display: flow-root; min-width: 0; color: var(--tp-visual-ink, #0F172A); overflow-x: auto; }
  .tp-visual .figure-card { padding: 8px; border: 1px solid var(--tp-visual-border, #E2E8F0); border-radius: 10px; background: var(--tp-visual-surface, #fff); }
  .tp-visual--dark svg { color: #0F172A; filter: invert(1) hue-rotate(180deg); }
  .tp-visual svg { width: 100%; height: auto; display: block; }
  .tp-visual .figure-caption { margin-top: 5px; color: var(--tp-visual-secondary, #475569); text-align: center; font-size: 0.875em; }
  .tp-visual code { font: 400 13px ui-monospace, Menlo, Consolas, monospace; white-space: pre-wrap; overflow-wrap: anywhere; background: var(--tp-visual-subtle, #F8FAFC); border-radius: 4px; padding: 1px 3px; }
  .tp-visual .sql-tables-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr)); gap: 8px; }
  .tp-visual .sql-table-box { min-width: 0; overflow-x: auto; border: 1px solid var(--tp-visual-border, #E2E8F0); border-radius: 8px; }
  .tp-visual .sql-table-title { padding: 7px 9px; font-weight: 700; }
  .tp-visual table { width: 100%; border-collapse: collapse; text-align: left; font-size: 12px; }
  .tp-visual :is(th, td) { padding: 6px 8px; border: 1px solid var(--tp-visual-border, #E2E8F0); white-space: nowrap; }
  .tp-visual th { background: var(--tp-visual-subtle, #F8FAFC); }
`;
