const URL_SCHEME = /^[a-z][a-z0-9+.-]+:\/\//i;

/**
 * Converts separators to `/`, drops the query / fragment, collapses repeated
 * slashes and removes trailing slashes.
 *
 * For URLs with a scheme, everything from the first `?` or `#` is dropped.
 * Otherwise `?` always starts a query, while `#` starts a fragment only in
 * the last segment or after a segment that already has an extension, so that
 * directories such as `C#/` survive but `index.html#/about` is still cut.
 */
function stripFragment(p: string): string {
  for (
    let hash = p.indexOf("#");
    hash !== -1;
    hash = p.indexOf("#", hash + 1)
  ) {
    const inLastSegment = p.indexOf("/", hash) === -1;
    const segment = p.slice(p.lastIndexOf("/", hash) + 1, hash);
    if (inLastSegment || segment.includes(".")) return p.slice(0, hash);
  }
  return p;
}

export function normalizePath(input: string): string {
  let p = input.replace(/\\/g, "/");
  if (URL_SCHEME.test(p)) {
    const cut = p.search(/[?#]/);
    if (cut !== -1) p = p.slice(0, cut);
  } else {
    const query = p.indexOf("?");
    if (query !== -1) p = p.slice(0, query);
    p = stripFragment(p);
  }
  p = p.replace(/\/{2,}/g, "/");
  if (p.length > 1 && p.endsWith("/")) p = p.slice(0, -1);
  return p;
}

export function getBasename(p: string): string {
  const slash = p.lastIndexOf("/");
  return slash === -1 ? p : p.slice(slash + 1);
}

export function getParentName(p: string): string {
  const slash = p.lastIndexOf("/");
  if (slash === -1) return "";
  const upTo = p.slice(0, slash);
  const prevSlash = upTo.lastIndexOf("/");
  return prevSlash === -1 ? upTo : upTo.slice(prevSlash + 1);
}

/**
 * Returns extension candidates from longest to shortest, lowercase, no leading dot.
 * `page.test.tsx` → ["test.tsx", "tsx"]
 * `.gitignore` → ["gitignore"]
 */
export function getExtensionCandidates(basename: string): string[] {
  const lower = basename.toLowerCase();
  const parts = lower.split(".");
  const candidates: string[] = [];
  for (let i = 1; i < parts.length; i++) {
    const piece = parts.slice(i).join(".");
    if (piece.length > 0) candidates.push(piece);
  }
  return candidates;
}
