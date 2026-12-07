export type AlipayNavigationAction =
  | { kind: 'allow' }
  | { kind: 'return' }
  | { kind: 'app'; appUrl: string; fallbackUrl: string | null }
  | { kind: 'block' };

const ALIPAY_CLIENT_PREFIX = /^alipay:\/\/alipayclient\/\?(.+)$/i;
const ALIPAY_SCHEME_PREFIX = /^alipays?:\/\//i;
const HTTP_SCHEME_PREFIX = /^https?:\/\//i;

export function rewriteAlipayReturnScheme(rawUrl: string, appScheme = 'tpaper'): string {
  const match = rawUrl.match(ALIPAY_CLIENT_PREFIX);
  if (!match) return rawUrl;

  try {
    const parsed = JSON.parse(decodeURIComponent(match[1])) as unknown;
    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      typeof (parsed as { fromAppUrlScheme?: unknown }).fromAppUrlScheme === 'string'
    ) {
      const updated = {
        ...(parsed as Record<string, unknown>),
        fromAppUrlScheme: appScheme,
      };
      return `alipay://alipayclient/?${encodeURIComponent(JSON.stringify(updated))}`;
    }
  } catch {
    return rawUrl;
  }

  return rawUrl;
}

export function parseAlipayNavigation(
  rawUrl: string,
  baseUrl: string,
  appScheme = 'tpaper',
): AlipayNavigationAction {
  if (typeof rawUrl !== 'string') return { kind: 'block' };
  const trimmed = rawUrl.trim();
  if (!trimmed) return { kind: 'block' };
  if (trimmed.toLowerCase() === 'about:blank') return { kind: 'allow' };

  const normalizedScheme = appScheme.replace(/:\/\/$/, '');
  const appPrefix = `${normalizedScheme}://`.toLowerCase();
  if (trimmed.toLowerCase().startsWith(appPrefix)) {
    return { kind: 'return' };
  }

  if (HTTP_SCHEME_PREFIX.test(trimmed)) {
    const normalizedBase = baseUrl.replace(/\/+$/, '');
    const returnPrefix = `${normalizedBase}/payment/alipay/return`;
    if (trimmed.startsWith(returnPrefix)) {
      const nextChar = trimmed.charAt(returnPrefix.length);
      if (nextChar === '' || nextChar === '?' || nextChar === '#' || nextChar === '/') {
        return { kind: 'return' };
      }
    }
    return { kind: 'allow' };
  }

  if (ALIPAY_SCHEME_PREFIX.test(trimmed)) {
    return {
      kind: 'app',
      appUrl: rewriteAlipayReturnScheme(trimmed, normalizedScheme),
      fallbackUrl: null,
    };
  }

  if (/^intent:\/\//i.test(trimmed)) {
    const hashIdx = trimmed.indexOf('#Intent;');
    if (hashIdx === -1) return { kind: 'block' };

    const body = trimmed.slice('intent://'.length, hashIdx);
    const meta = trimmed.slice(hashIdx + '#Intent;'.length);
    const schemeMatch = meta.match(/(?:^|;)scheme=([^;]+)/i);
    const targetScheme = schemeMatch?.[1]?.trim();
    if (!targetScheme || !/^alipays?$/i.test(targetScheme)) {
      return { kind: 'block' };
    }

    let fallbackUrl: string | null = null;
    const fallbackMatch = meta.match(/(?:^|;)S\.browser_fallback_url=([^;]+)/i);
    if (fallbackMatch?.[1]) {
      try {
        const decoded = decodeURIComponent(fallbackMatch[1]);
        if (HTTP_SCHEME_PREFIX.test(decoded)) {
          fallbackUrl = decoded;
        }
      } catch {
        fallbackUrl = null;
      }
    }

    const appUrl = rewriteAlipayReturnScheme(`${targetScheme.toLowerCase()}://${body}`, normalizedScheme);
    return { kind: 'app', appUrl, fallbackUrl };
  }

  return { kind: 'block' };
}
