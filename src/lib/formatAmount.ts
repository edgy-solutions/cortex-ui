/**
 * Compact amount formatting, shared by every surface that must show a quantity in a small space.
 *
 * Lifted out of ChartWidget when a SECOND consumer appeared (ShortfallGrid). Two copies of a
 * formatting rule is a defect in its own right: the copies agree on the day they are written and
 * diverge on the day one of them is fixed.
 *
 * Ruling (Chris, 2026-12-06): "A unit is shown exactly as declared. No currency symbol is
 * substituted and no scale is dropped."
 *
 * The unit is the producer's declaration (`value_unit`) and cortex prints it as given: the
 * trimmed text, verbatim, after one space, following the K/M/B magnitude. No case change, no
 * symbol, no scale handling. When a payload declares none, the surface reports magnitude only.
 */

export function formatAmount(v: number | string, unit?: string): string {
  // An empty/blank string coerces to 0, which would print a ZERO the payload never sent —
  // a fabricated value is worse than a blank cell. Echo it instead.
  if (typeof v === "string" && v.trim() === "") return v;
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return String(v);
  const abs = Math.abs(n);
  const declared = unit === undefined ? "" : unit.trim();
  // The declared unit goes after the magnitude, verbatim: -1.5M USD.
  const withUnit = (body: string) => (declared === "" ? body : `${body} ${declared}`);
  // Trim a trailing ".0" so 1.0M reads 1M, but keep 1.5M.
  const compact = (scaled: number, suffix: string) =>
    `${scaled.toFixed(1).replace(/\.0$/, "")}${suffix}`;
  if (abs >= 1e9) return withUnit(compact(n / 1e9, "B"));
  if (abs >= 1e6) return withUnit(compact(n / 1e6, "M"));
  if (abs >= 1e3) return withUnit(compact(n / 1e3, "K"));
  // Below 1000 the raw value already fits, and rounding it would destroy precision the reader
  // can still use.
  return withUnit(String(n));
}
