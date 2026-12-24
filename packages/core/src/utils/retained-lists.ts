export const retainedLists = new WeakSet<unknown[]>();
export const carryMark = <T>(from: readonly unknown[], to: T): T =>
  Array.isArray(to) && retainedLists.has(from as unknown[]) ? (retainedLists.add(to), to) : to;
export function retainMap(values: readonly unknown[], map: unknown): unknown[] {
  const key = (value: unknown): string => `${typeof value}:${JSON.stringify(value)}`;
  const seen = new Set([key(map)]);
  const list = values.filter((value) => !seen.has(key(value)) && !!seen.add(key(value)));
  list.push(map);
  retainedLists.add(list);
  return list;
}
