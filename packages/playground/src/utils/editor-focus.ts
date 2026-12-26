interface FocusTarget {
  focus(): void;
  getModel?(): { getValue(): string } | null;
}

let editor: FocusTarget | null = null;

export function setFocusTarget(target: FocusTarget | null): void {
  editor = target;
}

/** Back to the editor, for example after a button of a message which closes. */
export function focusEditor(): void {
  editor?.focus();
}

/** Whether the editor shows this text, so that it can undo a change of it. */
export function isInEditor(text: string | undefined): boolean {
  return text !== undefined && editor?.getModel?.()?.getValue() === text;
}
