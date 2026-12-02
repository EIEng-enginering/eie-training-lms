"use client";

/** Ticks or clears every book checkbox (name="ids") in the same form. */
export function SelectAll({ label = "Select all books" }: { label?: string }) {
  return <input type="checkbox" aria-label={label} onChange={(event) => {
    const form = event.currentTarget.form;
    const checked = event.currentTarget.checked;
    form?.querySelectorAll<HTMLInputElement>('input[name="ids"]').forEach((box) => { box.checked = checked; });
  }} />;
}
