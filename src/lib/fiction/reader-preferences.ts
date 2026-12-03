// Shared by the server-rendered reader and the client controls so the chosen theme,
// typography and layout apply on first paint without a flash of the default theme.
// "auto" follows the device light/dark setting through CSS, so guests get no flash either.
export const readerThemes = ["auto", "light", "sepia", "sage", "slate", "dark", "night", "black", "contrast"] as const;
export type ReaderTheme = typeof readerThemes[number];
export const readerFonts = ["serif", "classic", "sans", "legible"] as const;
export type ReaderFont = typeof readerFonts[number];
export const readerWidths = ["narrow", "standard", "wide"] as const;
export type ReaderWidth = typeof readerWidths[number];

export type ReaderPreferences = {
  theme: ReaderTheme; size: number; spacing: number; font: ReaderFont;
  width: ReaderWidth; justify: boolean; indent: boolean; bold: boolean; gestures: boolean;
};
export const readerDefaults: ReaderPreferences = {
  theme: "auto", size: 20, spacing: 1.75, font: "serif", width: "standard", justify: false, indent: false, bold: false, gestures: false,
};
export const readerCookie = "eie-fiction-reader";
export const readerSizes = { min: 14, max: 32 } as const;
export const readerSpacing = { min: 1.3, max: 2.4 } as const;

export const themeDetails: Record<ReaderTheme, { label: string; description: string; background: string; color: string }> = {
  auto: { label: "Match device", description: "Light or Dark, following your device setting", background: "linear-gradient(135deg, #f8f5ee 50%, #182321 50%)", color: "#192722" },
  light: { label: "Paper", description: "Warm paper with dark ink", background: "#f8f5ee", color: "#192722" },
  sepia: { label: "Sepia", description: "Soft sepia with brown ink", background: "#f0e4c9", color: "#362b1c" },
  sage: { label: "Sage", description: "Pale green, gentle on the eyes", background: "#e3ebdd", color: "#1d2a21" },
  slate: { label: "Slate", description: "Charcoal with silver text", background: "#2a2f33", color: "#dde1e4" },
  dark: { label: "Forest dark", description: "Deep forest green with light text", background: "#182321", color: "#f1efe4" },
  night: { label: "Night", description: "Warm amber on near black, very low blue light", background: "#120e09", color: "#d6b582" },
  black: { label: "Black", description: "True black for OLED screens", background: "#000000", color: "#d4d4d4" },
  contrast: { label: "High contrast", description: "Black on white, maximum contrast", background: "#ffffff", color: "#000000" },
};
// Browser toolbar colour per theme. "auto" is handled with media queries.
export const fontDetails: Record<ReaderFont, { label: string; stack: string }> = {
  serif: { label: "Book serif", stack: '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif' },
  classic: { label: "Classic", stack: 'Charter, "Bitstream Charter", Cambria, Georgia, "Times New Roman", serif' },
  sans: { label: "Sans serif", stack: 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif' },
  legible: { label: "Easy read", stack: '"Atkinson Hyperlegible", Verdana, Tahoma, "Trebuchet MS", sans-serif' },
};
export const widthDetails: Record<ReaderWidth, string> = { narrow: "Narrow", standard: "Standard", wide: "Wide" };
export const themeChrome: Record<Exclude<ReaderTheme, "auto">, string> = {
  light: "#f8f5ee", sepia: "#f0e4c9", sage: "#e3ebdd", slate: "#2a2f33", dark: "#182321", night: "#120e09", black: "#000000", contrast: "#ffffff",
};

const flag = (value: string | undefined, fallback: boolean) => value === "1" ? true : value === "0" ? false : fallback;
const pick = <T extends string>(list: readonly T[], value: string | undefined, fallback: T) => list.includes(value as T) ? value as T : fallback;

export function parseReaderPreferences(value: string | undefined): ReaderPreferences {
  const [theme, size, spacing, font, width, justify, indent, bold, gestures] = (value ?? "").split("|");
  const textSize = Number(size);
  const lineSpacing = Number(spacing);
  return {
    theme: pick(readerThemes, theme, readerDefaults.theme),
    size: Number.isInteger(textSize) && textSize >= readerSizes.min && textSize <= readerSizes.max ? textSize : readerDefaults.size,
    spacing: Number.isFinite(lineSpacing) && lineSpacing >= readerSpacing.min && lineSpacing <= readerSpacing.max ? Math.round(lineSpacing * 100) / 100 : readerDefaults.spacing,
    font: pick(readerFonts, font, readerDefaults.font),
    width: pick(readerWidths, width, readerDefaults.width),
    justify: flag(justify, readerDefaults.justify),
    indent: flag(indent, readerDefaults.indent),
    bold: flag(bold, readerDefaults.bold),
    gestures: flag(gestures, readerDefaults.gestures),
  };
}

export function serializeReaderPreferences(preferences: ReaderPreferences) {
  const bit = (value: boolean) => value ? "1" : "0";
  return [preferences.theme, preferences.size, preferences.spacing, preferences.font, preferences.width,
    bit(preferences.justify), bit(preferences.indent), bit(preferences.bold), bit(preferences.gestures)].join("|");
}

// Data attributes and CSS variables rendered on the reader element by the server and updated by the client.
export function readerAttributes(preferences: ReaderPreferences) {
  return {
    "data-theme": preferences.theme, "data-font": preferences.font, "data-width": preferences.width,
    "data-justify": preferences.justify ? "on" : "off", "data-indent": preferences.indent ? "on" : "off", "data-bold": preferences.bold ? "on" : "off",
  } as const;
}
