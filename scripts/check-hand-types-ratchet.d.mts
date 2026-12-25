export const COUNT_FILE: string;
export function compare(
  base: { total: number; byName: Record<string, number> },
  head: { total: number; byName: Record<string, number> },
): string[];
