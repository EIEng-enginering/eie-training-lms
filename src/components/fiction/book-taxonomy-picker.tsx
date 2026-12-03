"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

type Group = { name: string; items: string[] };
type Props = {
  genreGroups: Group[]; tagGroups: Group[]; warnings: string[];
  initial: { genre: string; genres: string[]; tags: string[]; warnings: string[] };
  minTags: number; maxTags: number; maxExtraGenres: number;
};

const tidy = (value: string) => value.replace(/^#+/, "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 30);

/** Genre pickers, a tag box with suggestions, content warnings and a live "how it will look in browse" card. */
export function BookTaxonomyPicker({ genreGroups, tagGroups, warnings, initial, minTags, maxTags, maxExtraGenres }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [genre, setGenre] = useState(initial.genre);
  const [extra, setExtra] = useState<string[]>(Array.from({ length: maxExtraGenres }, (_, index) => initial.genres[index] ?? ""));
  const [tags, setTags] = useState<string[]>(initial.tags);
  const [draft, setDraft] = useState("");
  const [form, setForm] = useState({ title: "", series: "", status: "" });
  const allTags = useMemo(() => tagGroups.flatMap((group) => group.items), [tagGroups]);
  const suggestions = useMemo(() => {
    const needle = draft.trim().toLowerCase();
    if (!needle) return [];
    return allTags.filter((tag) => tag.toLowerCase().includes(needle) && !tags.some((chosen) => chosen.toLowerCase() === tag.toLowerCase())).slice(0, 8);
  }, [allTags, draft, tags]);

  function add(raw: string) {
    const value = tidy(raw);
    if (value.length < 2) return;
    // a typed name that matches a listed tag in a different case uses the listed spelling
    const listed = allTags.find((tag) => tag.toLowerCase() === value.toLowerCase()) ?? value;
    setTags((current) => current.some((tag) => tag.toLowerCase() === listed.toLowerCase()) || current.length >= maxTags ? current : [...current, listed]);
    setDraft("");
  }
  // Enter or leaving the box: a half-typed name that starts a listed tag completes to it, anything else is added as typed
  const commit = () => {
    const text = draft.trim();
    if (text.length < 2) return;
    const match = suggestions.find((tag) => tag.toLowerCase().startsWith(text.toLowerCase()));
    add(match ?? text);
  };
  const remove = (tag: string) => setTags((current) => current.filter((item) => item !== tag));

  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.setCustomValidity(tags.length < minTags && !draft.trim() ? `Add at least ${minTags} tags (${tags.length} so far).` : "");
  }, [tags, draft, minTags]);

  // the preview reads the title, series and status that the author types elsewhere in the same form
  useEffect(() => {
    const formEl = root.current?.closest("form");
    if (!formEl) return;
    const read = () => setForm({
      title: (formEl.elements.namedItem("title") as HTMLInputElement | null)?.value ?? "",
      series: (formEl.elements.namedItem("seriesName") as HTMLInputElement | null)?.value ?? "",
      status: (formEl.elements.namedItem("status") as HTMLSelectElement | null)?.value ?? "",
    });
    read();
    formEl.addEventListener("input", read);
    return () => formEl.removeEventListener("input", read);
  }, []);

  const genres = [genre, ...extra].filter(Boolean);
  const options = (skip: string[]) => genreGroups.map((group) => (
    <optgroup key={group.name} label={group.name}>{group.items.filter((item) => !skip.includes(item)).map((item) => <option key={item}>{item}</option>)}</optgroup>
  ));

  return (
    <div ref={root} className="fiction-taxonomy">
      <div className="fiction-field-grid">
        <label>Main genre<select name="genre" value={genre} onChange={(event) => setGenre(event.target.value)} required><option value="">Choose a genre</option>{options(extra)}</select></label>
        {extra.map((value, index) => (
          <label key={index}>Extra genre {index + 1} (optional)
            <select name="genres" value={value} onChange={(event) => setExtra((current) => current.map((item, at) => at === index ? event.target.value : item))}>
              <option value="">None</option>{options([genre, ...extra.filter((_, at) => at !== index)])}
            </select>
          </label>
        ))}
      </div>

      <div className="fiction-tag-entry">
        <label htmlFor={`${listId}-tag`}>Tags <span className="fiction-muted">({tags.length} of {minTags}–{maxTags})</span></label>
        <div className="fiction-tag-chips" aria-live="polite">
          {tags.map((tag) => <span key={tag} className="fiction-chip">{tag}<button type="button" onClick={() => remove(tag)} aria-label={`Remove tag ${tag}`}>×</button></span>)}
        </div>
        <input ref={input} id={`${listId}-tag`} value={draft} maxLength={30} autoComplete="off" placeholder={tags.length >= maxTags ? "Tag limit reached" : "Type a tag and press Enter, e.g. Found Family"} disabled={tags.length >= maxTags}
          onChange={(event) => { const value = event.target.value; if (value.endsWith(",")) add(value.slice(0, -1)); else setDraft(value); }}
          onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commit(); } else if (event.key === "Backspace" && !draft && tags.length) remove(tags[tags.length - 1]); }}
          onBlur={commit} />
        {suggestions.length > 0 && <div className="fiction-tag-suggest" role="listbox" aria-label="Tag suggestions">{suggestions.map((tag) => <button key={tag} type="button" role="option" aria-selected={false} onMouseDown={(event) => event.preventDefault()} onClick={() => add(tag)}>{tag}</button>)}</div>}
        <input type="hidden" name="tags" value={tags.join(",")} />
        <details className="fiction-tag-browse"><summary>Browse suggested tags</summary>
          {tagGroups.map((group) => (
            <div key={group.name}><strong>{group.name}</strong>
              <div className="fiction-tag-chips">{group.items.map((tag) => {
                const on = tags.some((chosen) => chosen.toLowerCase() === tag.toLowerCase());
                return <button key={tag} type="button" className={`fiction-chip pick${on ? " on" : ""}`} aria-pressed={on} onClick={() => on ? remove(tags.find((chosen) => chosen.toLowerCase() === tag.toLowerCase())!) : add(tag)}>{tag}</button>;
              })}</div>
            </div>
          ))}
        </details>
        <p className="fiction-muted">A tag that is not in the list is allowed. It is tidied to one spelling and shown as a browse filter once three books use it or an administrator approves it.</p>
      </div>

      <fieldset className="fiction-checks"><legend>Content warnings</legend>
        {warnings.map((warning) => <label key={warning}><input type="checkbox" name="warnings" value={warning} defaultChecked={initial.warnings.includes(warning)} /> {warning}</label>)}
      </fieldset>

      <aside className="fiction-preview" aria-label="How this book will look in browse">
        <strong>{form.title || "Your title"}</strong>
        <span className="fiction-card-meta"><span>{genres.length ? genres.join(" · ") : "Genre"}</span><span>{form.status === "COMPLETE" ? "Complete" : form.status === "HIATUS" ? "Hiatus" : "Ongoing"}</span></span>
        {form.series && <span className="fiction-card-series">{form.series}</span>}
        <span className="fiction-tag-chips">{tags.length ? tags.map((tag) => <span key={tag} className="fiction-chip">{tag}</span>) : <span className="fiction-muted">Tags appear here</span>}</span>
      </aside>
    </div>
  );
}
