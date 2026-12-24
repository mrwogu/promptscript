/** Lists which keep an inherited `items` map last. */
export const retainedLists = new WeakSet<unknown[]>();
/** Copies the mark of a retained list from `source` to `copy`. */
export const carryMark = <T>(source: readonly unknown[], copy: T): T => {
  if (retainedLists.has(source as unknown[]) && Array.isArray(copy)) retainedLists.add(copy);
  return copy;
};
