/** Splits a command line into words; double and single quotes group words ("a b" stays one word). */
export function splitCommand(line: string): string[] {
  const out: string[] = []
  for (const m of line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)) out.push(m[1] ?? m[2] ?? m[3])
  return out
}
