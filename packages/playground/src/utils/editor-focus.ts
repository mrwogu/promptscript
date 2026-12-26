let editor: { focus(): void } | null = null;

export function setFocusTarget(target: { focus(): void } | null): void {
  editor = target;
}

/** Back to the editor, for example after a button of a message which closes. */
export function focusEditor(): void {
  editor?.focus();
}
