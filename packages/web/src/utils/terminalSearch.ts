export interface ScrollbackSearchOptions {
  caseSensitive?: boolean;
  regex?: boolean;
}

export function findScrollbackMatches(
  lines: string[],
  query: string,
  options: ScrollbackSearchOptions = {},
): { matches: number[]; invalidRegex: boolean } {
  const trimmed = query.trim();
  if (!trimmed) return { matches: [], invalidRegex: false };

  const caseSensitive = options.caseSensitive ?? false;
  const regexMode = options.regex ?? false;
  const matches: number[] = [];

  if (regexMode) {
    try {
      const expr = new RegExp(trimmed, caseSensitive ? 'g' : 'gi');
      for (let i = 0; i < lines.length; i++) {
        expr.lastIndex = 0;
        if (expr.test(lines[i] || '')) matches.push(i);
      }
      return { matches, invalidRegex: false };
    } catch {
      return { matches: [], invalidRegex: true };
    }
  }

  const normalizedNeedle = caseSensitive ? trimmed : trimmed.toLowerCase();
  for (let i = 0; i < lines.length; i++) {
    const haystack = caseSensitive ? lines[i] || '' : (lines[i] || '').toLowerCase();
    if (haystack.includes(normalizedNeedle)) matches.push(i);
  }
  return { matches, invalidRegex: false };
}
