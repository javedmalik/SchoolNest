export const themeKey = "schoolnest-preview-theme-v1";
export type ThemePreferences = {
  mode: "light" | "dark" | "system";
  primary: string;
  sidebar: "default" | "light" | "dark" | "primary";
  header: "default" | "light" | "dark" | "primary";
  mini: boolean;
  density: "compact" | "comfortable";
  radius: "rounded" | "square";
  width: "fluid" | "boxed";
};
export const defaultTheme: ThemePreferences = {
  mode: "light", primary: "#3d5ee1", sidebar: "default", header: "default",
  mini: false, density: "compact", radius: "rounded", width: "fluid",
};
export const palette = [
  ["PreSkool blue", "#3d5ee1"], ["Indigo", "#6366f1"], ["Purple", "#805ad5"],
  ["Teal", "#0d9488"], ["Green", "#15803d"], ["Rose", "#be185d"],
  ["Orange", "#b45309"], ["Slate", "#475569"],
] as const;

export function normalizeTheme(input: unknown): ThemePreferences {
  const v = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};
  const pick = <T extends string>(value: unknown, choices: readonly T[], fallback: T): T =>
    typeof value === "string" && (choices as readonly string[]).includes(value) ? value as T : fallback;
  return {
    mode: pick(v.mode, ["light", "dark", "system"], defaultTheme.mode),
    primary: typeof v.primary === "string" && /^#[0-9a-f]{6}$/i.test(v.primary) ? v.primary.toLowerCase() : defaultTheme.primary,
    sidebar: pick(v.sidebar, ["default", "light", "dark", "primary"], defaultTheme.sidebar),
    header: pick(v.header, ["default", "light", "dark", "primary"], defaultTheme.header),
    mini: v.mini === true,
    density: pick(v.density, ["compact", "comfortable"], defaultTheme.density),
    radius: pick(v.radius, ["rounded", "square"], defaultTheme.radius),
    width: pick(v.width, ["fluid", "boxed"], defaultTheme.width),
  };
}
export function parseTheme(raw: string | null): ThemePreferences {
  try { return normalizeTheme(raw === null ? null : JSON.parse(raw)); }
  catch { return normalizeTheme(null); }
}
export function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
    return .2126 * rgb[0]! + .7152 * rgb[1]! + .0722 * rgb[2]!;
  };
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
}
export function resolveMode(theme: ThemePreferences, systemDark: boolean) {
  return theme.mode === "system" ? (systemDark ? "dark" : "light") : theme.mode;
}
export function themeColors(primary: string, dark: boolean) {
  const surface = dark ? "#1e2232" : "#ffffff";
  const page = dark ? "#151826" : "#f6f8fb";
  const onPrimary = contrast(primary, "#ffffff") >= contrast(primary, "#000000") ? "#ffffff" : "#000000";
  const ink = Math.min(contrast(primary, surface), contrast(primary, page)) >= 4.5 ? primary : dark ? "#b7c7ff" : "#2946b6";
  return { onPrimary, ink };
}
export function applyTheme(root: HTMLElement, prefs: ThemePreferences, systemDark: boolean) {
  const mode = resolveMode(prefs, systemDark);
  const colors = themeColors(prefs.primary, mode === "dark");
  Object.assign(root.dataset, { mode, sidebar: prefs.sidebar, header: prefs.header, mini: String(prefs.mini),
    density: prefs.density, radius: prefs.radius, width: prefs.width });
  root.style.setProperty("--sn-primary", prefs.primary);
  root.style.setProperty("--sn-on-primary", colors.onPrimary);
  root.style.setProperty("--sn-primary-ink", colors.ink);
}
