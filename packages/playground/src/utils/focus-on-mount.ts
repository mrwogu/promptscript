/** Use as `ref`. A stable function runs on mount only, so a render does not take the focus again. */
export function focusOnMount(element: HTMLElement | null): void {
  element?.focus();
}
