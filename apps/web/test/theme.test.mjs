import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultTheme, normalizeTheme, parseTheme, resolveMode, palette, themeColors, contrast, applyTheme } from "../src/lib/theme.ts";

test("defaults and stored settings round-trip without unrelated keys", () => {
  const custom = { ...defaultTheme, mode: "dark", primary: "#ABCDEF", mini: true, density: "comfortable" };
  assert.deepEqual(parseTheme(JSON.stringify(custom)), { ...custom, primary: "#abcdef" });
  assert.deepEqual(parseTheme(null), defaultTheme);
  assert.deepEqual(normalizeTheme({ ...defaultTheme, unrelated: "ignored" }), defaultTheme);
});
test("malformed or injected values fail closed", () => {
  for (const value of ["not JSON", "[]", "null", "true"]) assert.deepEqual(parseTheme(value), defaultTheme);
  assert.deepEqual(normalizeTheme({ mode: "bad", primary: "#fff;url(x)", sidebar: "bad", header: "bad", mini: "true", radius: "bad", density: "bad", width: "bad" }), defaultTheme);
});
test("system resolution changes dynamically but explicit selection is stable", () => {
  assert.equal(resolveMode({ ...defaultTheme, mode: "system" }, true), "dark");
  assert.equal(resolveMode({ ...defaultTheme, mode: "system" }, false), "light");
  assert.equal(resolveMode(defaultTheme, true), "light");
});
test("each palette and custom extreme has accessible foreground and surface ink", () => {
  for (const primary of [...palette.map(([, p]) => p), "#ffffff", "#000000", "#777777", "#ffff00", "#ff00ff"]) {
    for (const dark of [true, false]) {
      const { onPrimary, ink } = themeColors(primary, dark);
      assert.ok(contrast(primary, onPrimary) >= 4.5);
      assert.ok(contrast(ink, dark ? "#1e2232" : "#ffffff") >= 4.5);
      assert.ok(contrast(ink, dark ? "#151826" : "#f6f8fb") >= 4.5);
    }
  }
});
test("root application uses semantic attributes and validated colour variables", () => {
  const styles = {};
  const root = { dataset: {}, style: { setProperty: (key, value) => { styles[key] = value; } } };
  const settings = normalizeTheme({ mode: "system", primary: "#FFFFFF", header: "dark", sidebar: "primary", width: "boxed", mini: true, radius: "square" });
  applyTheme(root, settings, true);
  assert.equal(root.dataset.mode, "dark");
  assert.equal(root.dataset.width, "boxed");
  assert.equal(root.dataset.mini, "true");
  assert.equal(root.dataset.radius, "square");
  assert.equal(root.dataset.header, "dark");
  assert.equal(root.dataset.sidebar, "primary");
  assert.equal(styles["--sn-primary"], "#ffffff");
  assert.equal(styles["--sn-on-primary"], "#000000");
});
