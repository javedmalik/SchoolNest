import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { filterStudents, students } from "../src/lib/preview-data.ts";
test("all fixture records are synthetic", () => {
  assert.equal(students.length, 4);
  assert.ok(students.every((s) => s.id.startsWith("DEMO-") && s.name.startsWith("Demo ")));
});
test("search handles case, whitespace, class, id and no results", () => {
  assert.equal(filterStudents(" demo student a ", "All").length, 1);
  assert.equal(filterStudents("VIII-A", "All").length, 1);
  assert.equal(filterStudents("DEMO-003", "All").length, 1);
  assert.equal(filterStudents("missing", "All").length, 0);
});
test("status filtering intersects with search", () => {
  assert.equal(filterStudents("", "Active").length, 3);
  assert.equal(filterStudents("DEMO-003", "Active").length, 0);
  assert.equal(filterStudents("DEMO-003", "Pending").length, 1);
});
test("approved palette and compact typography are present in shared design tokens", () => {
  const css = readFileSync(new globalThis.URL("../../../packages/design-tokens/tokens.css", import.meta.url), "utf8");
  for (const token of ["--sn-primary: #3d5ee1", "--sn-secondary: #6fccd8", "--sn-body: .75rem", "--sn-mobile-body: .875rem", "--sn-sidebar: 252px", "--sn-sidebar-collapsed: 72px"]) {
    assert.ok(css.includes(token));
  }
});
