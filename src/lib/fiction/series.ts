export function seriesAnchor(name: string) {
  return `series-${name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "volumes"}`;
}

/** Address of a series page: all of one author's books in that series, in order. */
export function seriesUrl(authorId: string, name: string) {
  return `/books/series/${authorId}/${seriesAnchor(name).slice("series-".length)}`;
}
