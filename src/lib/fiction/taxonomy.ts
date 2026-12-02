// The starting genre, tag and content-warning lists for Books & Web Novels, and the pure helpers that clean what authors type.
// The database table FictionTerm is the live source (an administrator can add, rename, merge and hide terms);
// these lists only seed that table the first time it is used, so they are safe to extend later.

export type TermKind = "GENRE" | "TAG";
export type TermSeed = { name: string; group: string };

export const MAX_EXTRA_GENRES = 2;
export const MIN_TAGS = 3;
export const MAX_TAGS = 10;
/** A free-typed tag appears as a browse filter once this many books use it (or an administrator approves it). */
export const TAG_FILTER_THRESHOLD = 3;

export const DEFAULT_GENRES: TermSeed[] = [
  ...["Fantasy", "Epic Fantasy", "Urban Fantasy", "Portal Fantasy", "Historical Fantasy", "Science Fantasy", "Dark Fantasy"].map((name) => ({ name, group: "Fantasy" })),
  ...["LitRPG", "Progression Fantasy", "Cultivation", "GameLit"].map((name) => ({ name, group: "Games and Progression" })),
  ...["Science Fiction", "Hard Science Fiction", "Space Opera", "Military Science Fiction", "Cyberpunk", "Dystopian", "Post-Apocalyptic"].map((name) => ({ name, group: "Science Fiction" })),
  ...["Romance", "Romantic Comedy", "Drama"].map((name) => ({ name, group: "Romance and Drama" })),
  ...["Thriller", "Mystery", "Horror", "Adventure"].map((name) => ({ name, group: "Suspense and Adventure" })),
  ...["Historical Fiction", "Literary Fiction", "Contemporary Fiction", "Slice of Life", "Faith and Spirituality"].map((name) => ({ name, group: "Realistic and Historical" })),
  ...["Comedy", "Satire"].map((name) => ({ name, group: "Humour" })),
  ...["Non-fiction", "History", "Science and Technology", "Philosophy", "Business and Entrepreneurship", "Self-Help and Personal Growth", "Biography and Memoir", "Politics and Society", "Education and Reference"].map((name) => ({ name, group: "Non-fiction" })),
];

const list = (group: string, names: string[]): TermSeed[] => names.map((name) => ({ name, group }));
export const DEFAULT_TAGS: TermSeed[] = [
  ...list("Setting", ["Alternate History", "Ancient World", "Medieval", "Modern Day", "Near Future", "Far Future", "Space", "Dungeon", "Underground", "School", "Small Town", "Island", "Ocean", "Wilderness", "Desert", "Empire", "Kingdom", "City", "Another World", "Virtual World", "Workplace", "Ancient Egypt", "Ancient Greece", "Ancient Rome", "Biblical World", "Western Australia"]),
  ...list("Themes", ["Political Intrigue", "Coming of Age", "Found Family", "Friendship", "Family Drama", "Faith", "Redemption", "Survival", "War", "Revenge", "Rise to Power", "Court Politics", "Second Chances", "Identity", "Community", "Resistance", "Diplomacy", "Prophecy", "Immortality", "Time Travel", "Reincarnation", "Isekai", "Exploration", "First Contact", "Artificial Intelligence", "Wish Fulfilment", "Social Commentary", "Personal Growth", "Dating and Relationships", "Slow Burn Romance", "Enemies to Lovers", "Forbidden Love", "Marriage and Family", "Grief and Loss", "Revolution", "Espionage", "Heist", "Quest", "Rags to Riches", "Training and Mentorship", "Business and Trade", "Cross-cultural Relationships", "Social Media", "Mythology"]),
  ...list("Characters", ["Strong Female Lead", "Male Lead", "Female Lead", "Anti-Hero", "Villain Protagonist", "Clever Protagonist", "Underdog", "Overpowered Protagonist", "Non-human Protagonist", "Multiple Perspectives", "Ensemble Cast", "Young Adult", "Gamer", "Engineer", "Merchant", "Warrior", "Mage", "Animal Companion", "Male Rarity", "Royalty", "Reincarnated Protagonist"]),
  ...list("Tone", ["Lighthearted", "Dark", "Gritty", "Humorous", "Wholesome", "Inspirational", "Fast-paced", "Slow Burn", "Cozy", "Epic Scale", "Tragic", "Hopeful", "Thought-provoking", "Suspenseful", "Satirical"]),
  ...list("Magic and Systems", ["Magic System", "Rune Magic", "Magical Engineering", "Crafting", "Alchemy", "Cultivation System", "Level System", "Skill System", "Dungeon Core", "Base Building", "Summoning", "Necromancy", "Dragons", "Elves", "Gods and Religion", "Artifacts", "Monsters", "Superpowers", "Mathematical Magic", "Technology and Magic", "Spaceships", "Mechs", "Robots and AI"]),
  ...list("Science and Ideas", ["Cosmology", "Quantum Physics", "Relativity", "Astronomy", "Neuroscience", "Thermodynamics", "Black Holes", "Engineering", "Entrepreneurship", "Philosophy of Science", "Popular Science", "Mathematics", "Biology", "Psychology", "Economics", "Climate and Environment", "Technology", "Space Exploration"]),
  ...list("History and Faith", ["Ancient History", "Classical History", "Religious History", "Biblical History", "Old Testament", "Latter-day Saint History", "Latter-day Saint Scripture", "Military History", "Biography", "American Politics", "Myth Retelling", "Retelling"]),
  ...list("Format", ["Complete Story", "Standalone", "Series", "Epic Length", "Short Chapters", "Based on Real Events", "Educational"]),
];

/** Fixed content-warning list (an author ticks them; readers can exclude books by them). */
export const CONTENT_WARNINGS = ["Graphic Violence", "Profanity", "Sexual Content", "Sensitive Content", "Traumatising Content", "Religious Content", "Substance Use", "Self-harm", "Death of a Main Character"];

type AliasTarget = string | string[]; // [main genre, ...extra genres or tags]
/** Genre spellings and neighbours that should become one genre (key: lower case; first name is the genre, the rest are extra tags to add). */
export const GENRE_ALIASES: Record<string, AliasTarget> = {
  "fiction": "Contemporary Fiction", "general fiction": "Contemporary Fiction", "speculative fiction": ["Science Fiction"],
  "psychological fiction": "Literary Fiction", "wish-fulfilment fantasy": ["Fantasy", "Wish Fulfilment"], "wish fulfilment fantasy": ["Fantasy", "Wish Fulfilment"],
  "comedy fantasy": ["Fantasy", "Humorous"], "comic fantasy": ["Fantasy", "Humorous"], "political comedy": ["Satire", "Political Intrigue"],
  "science fiction romance": ["Science Fiction", "Slow Burn Romance"], "historical mystery": ["Mystery", "Ancient World"],
  "biblical fiction": ["Historical Fiction", "Biblical World"], "sci-fi": "Science Fiction", "scifi": "Science Fiction", "sf": "Science Fiction", "sci fi": "Science Fiction",
  "romcom": "Romantic Comedy", "rom-com": "Romantic Comedy", "litrpg": "LitRPG", "lit rpg": "LitRPG", "game lit": "GameLit", "xianxia": "Cultivation", "wuxia": "Cultivation",
  "nonfiction": "Non-fiction", "non fiction": "Non-fiction", "post apocalyptic": "Post-Apocalyptic", "apocalyptic": "Post-Apocalyptic", "dystopia": "Dystopian",
  "religion": "Faith and Spirituality", "spirituality": "Faith and Spirituality", "religion and spirituality": "Faith and Spirituality", "inspirational": "Faith and Spirituality",
  "slice-of-life": "Slice of Life", "action": "Adventure", "action and adventure": "Adventure", "crime": "Mystery", "detective": "Mystery", "suspense": "Thriller",
  "historical": "Historical Fiction", "contemporary": "Contemporary Fiction", "literary": "Literary Fiction", "humor": "Comedy", "humour": "Comedy", "science": "Science and Technology",
};

/** Tag spellings and near-repeats that should become one standard tag, or move to genres (a "genre:" target). */
export const TAG_ALIASES: Record<string, string> = {
  "progression": "genre:Progression Fantasy", "portal adventure": "genre:Portal Fantasy", "portal litrpg": "genre:LitRPG", "dungeon adventure": "Dungeon", "dungeon fantasy": "Dungeon", "dungeon exploration": "Dungeon",
  "sci-fi": "genre:Science Fiction", "sci fi": "genre:Science Fiction", "science fiction thriller": "genre:Thriller", "near future science fiction": "Near Future", "political science fiction": "Political Intrigue", "speculative fiction": "genre:Science Fiction",
  "fantasy romance": "genre:Romance", "romantic adventure": "genre:Romance", "contemporary romance": "genre:Romance", "comic litrpg": "Humorous", "comic fantasy": "Humorous", "social comedy": "Humorous", "romantic comedy": "genre:Romantic Comedy",
  "political thriller": "genre:Thriller", "political fiction": "Political Intrigue", "political fantasy": "Political Intrigue", "political satire": "Satirical", "social satire": "Satirical", "satire": "Satirical", "imperial politics": "Court Politics", "imperial intrigue": "Court Politics", "institutional intrigue": "Political Intrigue", "intrigue": "Political Intrigue",
  "dark fantasy": "genre:Dark Fantasy", "military fantasy": "War", "military adventure": "War", "military science fiction": "genre:Military Science Fiction", "dystopian fiction": "genre:Dystopian", "survival adventure": "Survival", "space adventure": "Space", "cosmic exploration": "Space Exploration", "space exploration": "Space Exploration",
  "magic": "Magic System", "magical adventure": "Magic System", "magical research": "Magic System", "magical technology": "Technology and Magic", "technology magic": "Technology and Magic", "magical engineering": "Magical Engineering", "rune magic": "Rune Magic", "craftsmanship": "Crafting", "system fantasy": "Level System", "progression system": "Level System", "cultivation": "Cultivation System",
  "family saga": "Family Drama", "family": "Family Drama", "relationship drama": "Dating and Relationships", "relationships": "Dating and Relationships", "dating culture": "Dating and Relationships", "psychological drama": "Thought-provoking", "psychological suspense": "Suspenseful", "suspense": "Suspenseful", "mystery thriller": "Suspenseful", "scientific mystery": "Suspenseful", "supernatural mystery": "Suspenseful",
  "social commentary": "Social Commentary", "social change": "Social Commentary", "personal autonomy": "Identity", "personal growth": "Personal Growth", "coming of age": "Coming of Age", "friendship": "Friendship", "found family": "Found Family",
  "quantum gravity": "Quantum Physics", "quantum field theory": "Quantum Physics", "particle physics": "Quantum Physics", "theoretical physics": "Quantum Physics", "mathematical physics": "Mathematics", "general relativity": "Relativity", "special relativity": "Relativity", "astrophysics": "Astronomy", "dyson sphere": "Space", "scientific discovery": "Popular Science", "science": "Popular Science",
  "latter-day saint": "Latter-day Saint History", "lds": "Latter-day Saint History", "book of mormon": "Latter-day Saint Scripture", "scripture": "Latter-day Saint Scripture", "biblical fantasy": "Biblical World", "biblical fiction": "Biblical World", "bible": "Biblical History", "ancient civilisations": "Ancient History", "ancient civilizations": "Ancient History", "ancient egypt": "Ancient Egypt", "egypt": "Ancient Egypt", "greece": "Ancient Greece", "rome": "Ancient Rome", "myth retelling": "Myth Retelling", "american politics": "American Politics", "spiritual fantasy": "Faith", "religion": "Faith", "spirituality": "Faith",
  "ai": "Artificial Intelligence", "a.i.": "Artificial Intelligence", "machine learning": "Artificial Intelligence", "wealth fantasy": "Business and Trade", "business": "Entrepreneurship", "startups": "Entrepreneurship", "social media": "Social Media", "superhero fantasy": "Superpowers", "superheroes": "Superpowers", "superpowers": "Superpowers",
  "animal companion": "Animal Companion", "male rarity": "Male Rarity", "overpowered": "Overpowered Protagonist", "op protagonist": "Overpowered Protagonist", "strong female lead": "Strong Female Lead", "anti hero": "Anti-Hero", "antihero": "Anti-Hero", "ya": "Young Adult", "fast paced": "Fast-paced", "slow-burn": "Slow Burn", "lighthearted": "Lighthearted", "light-hearted": "Lighthearted", "feel good": "Wholesome", "feel-good": "Wholesome", "wholesome": "Wholesome",
  "isekai": "Isekai", "transported to another world": "Isekai", "reborn": "Reincarnation", "rebirth": "Reincarnation", "time-travel": "Time Travel", "first contact": "First Contact", "space opera": "genre:Space Opera", "hard science fiction": "genre:Hard Science Fiction", "hard sf": "genre:Hard Science Fiction",
  "urban fantasy": "genre:Urban Fantasy", "epic fantasy": "genre:Epic Fantasy", "portal fantasy": "genre:Portal Fantasy", "progression fantasy": "genre:Progression Fantasy", "science fantasy": "genre:Science Fantasy", "historical fantasy": "genre:Historical Fantasy", "historical fiction": "genre:Historical Fiction", "literary fiction": "genre:Literary Fiction", "contemporary fiction": "genre:Contemporary Fiction",
  "slice of life": "genre:Slice of Life", "mystery": "genre:Mystery", "horror": "genre:Horror", "adventure": "genre:Adventure", "comedy": "genre:Comedy", "romance": "genre:Romance", "thriller": "genre:Thriller", "litrpg": "genre:LitRPG", "gamelit": "genre:GameLit", "cyberpunk": "genre:Cyberpunk", "post-apocalyptic": "genre:Post-Apocalyptic", "dystopia": "genre:Dystopian",
};

const SMALL_WORDS = new Set(["and", "of", "the", "to", "in", "a", "for", "on", "or", "vs"]);

/** Normal form used to compare spellings: lower case, accents and punctuation removed. */
export function termKey(input: string): string {
  return input.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/&/g, " and ").replace(/['’`]/g, "").replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

/** What the author typed, tidied: no leading #, one space between words, sensible capitals, at most 30 characters. */
export function cleanTerm(input: string): string {
  const text = input.trim().replace(/^#+/, "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 30).trim();
  return text.split(" ").map((word, index) => {
    if (!word) return word;
    if (/[A-Z]/.test(word.slice(1)) || /^[A-Z0-9]{2,5}$/.test(word)) return word; // keep LitRPG, AI, GameLit as typed
    const lower = word.toLowerCase();
    if (index > 0 && SMALL_WORDS.has(lower)) return lower;
    return lower.split("-").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("-");
  }).join(" ");
}

export type TermRow = { kind: TermKind; name: string; key: string; status: "ACTIVE" | "PENDING" | "HIDDEN"; aliasOf: string | null };

export type Resolution = { name: string; known: boolean; term?: TermRow };

/** Look a typed name up against the live terms (a name or an alias). Unknown names come back cleaned, with known = false. */
export function resolveTerm(terms: TermRow[], kind: TermKind, input: string): Resolution | null {
  const cleaned = cleanTerm(input);
  const key = termKey(cleaned);
  if (!key) return null;
  const hit = terms.find((term) => term.kind === kind && term.key === key);
  if (!hit) return { name: cleaned, known: false };
  if (hit.aliasOf) return { name: hit.aliasOf, known: true, term: hit };
  return { name: hit.name, known: true, term: hit };
}

/** Genres: one main (required) plus up to two more. Returns the standard spelling of each, no repeats. */
export function resolveGenres(terms: TermRow[], main: string, extra: string[]): { genre: string; genres: string[]; unknown: string[] } {
  const seen = new Set<string>();
  const out: string[] = [];
  const unknown: string[] = [];
  for (const raw of [main, ...extra]) {
    const hit = resolveTerm(terms, "GENRE", raw);
    if (!hit) continue;
    if (!hit.known) { unknown.push(hit.name); continue; }
    if (seen.has(hit.name)) continue;
    seen.add(hit.name); out.push(hit.name);
  }
  return { genre: out[0] ?? "", genres: out.slice(1, 1 + MAX_EXTRA_GENRES), unknown };
}

/** Tags: standard spelling, no repeats, between 0 and MAX_TAGS. Names not yet in the list are returned as `fresh`. */
export function resolveTags(terms: TermRow[], raw: string[]): { tags: string[]; fresh: string[] } {
  const seen = new Set<string>();
  const tags: string[] = [];
  const fresh: string[] = [];
  for (const item of raw) {
    // a "tag" that is really a genre belongs in the genre fields, so it is left out here
    if (resolveTerm(terms, "GENRE", item)?.known || TAG_GENRE_KEYS.has(termKey(cleanTerm(item)))) continue;
    const hit = resolveTerm(terms, "TAG", item);
    if (!hit || hit.name.length < 2) continue;
    const key = termKey(hit.name);
    if (seen.has(key)) continue;
    seen.add(key); tags.push(hit.name);
    if (!hit.known) fresh.push(hit.name);
  }
  return { tags: tags.slice(0, MAX_TAGS), fresh };
}

/** The rows that seed the FictionTerm table: every default term, plus an alias row for each spelling above. */
export function seedRows(): { kind: TermKind; name: string; key: string; group: string | null; status: "ACTIVE"; aliasOf: string | null }[] {
  const rows: { kind: TermKind; name: string; key: string; group: string | null; status: "ACTIVE"; aliasOf: string | null }[] = [];
  const keys = new Set<string>();
  const push = (kind: TermKind, name: string, group: string | null, aliasOf: string | null) => {
    const key = termKey(name);
    const id = `${kind}:${key}`;
    if (!key || keys.has(id)) return;
    keys.add(id);
    rows.push({ kind, name, key, group, status: "ACTIVE", aliasOf });
  };
  for (const genre of DEFAULT_GENRES) push("GENRE", genre.name, genre.group, null);
  for (const tag of DEFAULT_TAGS) push("TAG", tag.name, tag.group, null);
  // aliases only apply where they point at a single standard name; multi-target genre aliases are used by the re-tag script
  for (const [alias, target] of Object.entries(GENRE_ALIASES)) if (typeof target === "string") push("GENRE", alias, null, target);
  for (const [alias, target] of Object.entries(TAG_ALIASES)) {
    if (target.startsWith("genre:")) continue; // handled when a tag is really a genre: see retagFromAlias
    push("TAG", alias, null, target);
  }
  return rows;
}

const TAG_GENRE_KEYS = new Set(Object.entries(TAG_ALIASES).filter(([, target]) => target.startsWith("genre:")).map(([alias]) => termKey(alias)));
export const isGenreAlias = (target: string) => target.startsWith("genre:");
