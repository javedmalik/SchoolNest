"use client";
import { useEffect, useState } from "react";
import { IconCheck, IconDeviceDesktop, IconMoon, IconSun } from "@tabler/icons-react";
import { defaultTheme, palette, themeKey, parseTheme, normalizeTheme, applyTheme, resolveMode, type ThemePreferences } from "../lib/theme";

export function usePreviewTheme() {
  const [theme, setTheme] = useState(defaultTheme);
  const [systemDark, setSystemDark] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    let restored = defaultTheme;
    try { restored = parseTheme(localStorage.getItem(themeKey)); } catch { /* storage blocked */ }
    setTheme(restored);
    setSystemDark(query.matches);
    applyTheme(document.documentElement, restored, query.matches);
    const onSystem = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    const onStorage = (event: StorageEvent) => {
      if (event.key === themeKey || event.key === null) setTheme(parseTheme(event.key === null ? null : event.newValue));
    };
    query.addEventListener("change", onSystem);
    window.addEventListener("storage", onStorage);
    return () => { query.removeEventListener("change", onSystem); window.removeEventListener("storage", onStorage); };
  }, []);
  useEffect(() => { applyTheme(document.documentElement, theme, systemDark); }, [theme, systemDark]);
  function update(patch: Partial<ThemePreferences>) {
    const next = normalizeTheme({ ...theme, ...patch });
    setTheme(next);
    try { localStorage.setItem(themeKey, JSON.stringify(next)); } catch { /* preferences remain usable */ }
  }
  return { theme, update, effectiveMode: resolveMode(theme, systemDark) };
}

function Options<T extends string>({ label, value, choices, onChange }: {
  label: string; value: T; choices: readonly (readonly [T, string])[]; onChange: (value: T) => void;
}) {
  return <fieldset className="theme-field"><legend>{label}</legend><div className="theme-options">
    {choices.map(([key, name]) => <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}>{name}</button>)}
  </div></fieldset>;
}
export function ThemeControls({ theme, update }: { theme: ThemePreferences; update: (patch: Partial<ThemePreferences>) => void }) {
  const [custom, setCustom] = useState(theme.primary);
  useEffect(() => { setCustom(theme.primary); }, [theme.primary]);
  const valid = /^#[0-9a-f]{6}$/i.test(custom);
  const styles = [["default", "Default"], ["light", "Light"], ["dark", "Dark"], ["primary", "Primary"]] as const;
  return <div className="theme-controls">
    <fieldset className="theme-field"><legend>Appearance</legend><div className="theme-options">
      {([["light", "Light", IconSun], ["dark", "Dark", IconMoon], ["system", "System", IconDeviceDesktop]] as const).map(([mode, label, Icon]) =>
        <button key={mode} aria-pressed={theme.mode === mode} onClick={() => update({ mode })}><Icon size={18} aria-hidden />{label}</button>)}
    </div></fieldset>
    <fieldset className="theme-field"><legend>Primary colour</legend>
      <div className="theme-swatches">{palette.map(([name, hex]) =>
        <button key={hex} type="button" className="swatch" aria-label={name + " " + hex} title={name + " " + hex} aria-pressed={theme.primary === hex}
          style={{ background: hex }} onClick={() => update({ primary: hex })}>{theme.primary === hex && <IconCheck size={18} aria-hidden />}</button>)}</div>
      <label className="custom-label" htmlFor="custom-theme-color">Custom HEX colour</label>
      <form className="flex gap-2" onSubmit={event => { event.preventDefault(); if (valid) update({ primary: custom }); }}>
        <input type="color" aria-label="Choose custom colour" value={valid ? custom : theme.primary} onChange={e => setCustom(e.target.value)} />
        <input id="custom-theme-color" className="control min-w-0 flex-1" value={custom} maxLength={7} aria-invalid={!valid} onChange={e => setCustom(e.target.value)} placeholder="#3d5ee1" />
        <button className="primary-button" disabled={!valid}>Apply</button>
      </form>
      {!valid && <p className="theme-error" role="status">Enter # followed by six hexadecimal digits.</p>}
    </fieldset>
    <Options label="Sidebar colour" value={theme.sidebar} choices={styles} onChange={sidebar => update({ sidebar })} />
    <Options label="Header colour" value={theme.header} choices={styles} onChange={header => update({ header })} />
    <Options label="Desktop sidebar" value={theme.mini ? "mini" : "full"} choices={[["full", "Expanded"], ["mini", "Mini"]]} onChange={value => update({ mini: value === "mini" })} />
    <Options label="Density" value={theme.density} choices={[["compact", "Compact"], ["comfortable", "Comfortable"]]} onChange={density => update({ density })} />
    <Options label="Corners" value={theme.radius} choices={[["rounded", "Rounded"], ["square", "Square"]]} onChange={radius => update({ radius })} />
    <Options label="Content width" value={theme.width} choices={[["fluid", "Fluid"], ["boxed", "Boxed"]]} onChange={width => update({ width })} />
    <button type="button" className="outline-button w-full" onClick={() => update(defaultTheme)}>Reset to School Nest defaults</button>
    <p className="text-muted">Preferences are saved in this browser, not in your school account.</p>
  </div>;
}
