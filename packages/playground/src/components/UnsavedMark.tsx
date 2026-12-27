import { selectIsUnsaved, usePlaygroundStore } from '../store';

export function UnsavedMark({ path }: { readonly path: string }) {
  const unsaved = usePlaygroundStore(selectIsUnsaved(path));
  if (!unsaved) return null;

  return (
    <span className="ml-1 text-yellow-400" title="Not saved to disk">
      <span aria-hidden="true">●</span>
      <span className="sr-only"> (unsaved)</span>
    </span>
  );
}
