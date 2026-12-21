/** Find's own search field, once Find is on screen: takes focus (the field is the only search input there). */
export function focusFindField(): boolean {
  const field = document.querySelector<HTMLInputElement>('#main [data-find] input[type="search"]');
  field?.focus();
  return field !== null;
}
