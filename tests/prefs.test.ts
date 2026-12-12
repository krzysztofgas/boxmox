import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePrefs } from "../src/prefs.ts";

const defaults = { layout: "grid", motion: "full", stars: true, refreshSeconds: 3, welcomed: false };

test("prefs defaults", () => {
  assert.deepEqual(parsePrefs(null), defaults);
  assert.deepEqual(parsePrefs("not json"), defaults);
  assert.deepEqual(parsePrefs("[1,2]"), defaults);
  assert.deepEqual(parsePrefs("null"), defaults);
});

test("prefs valid values", () => {
  assert.deepEqual(
    parsePrefs(JSON.stringify({ layout: "list", motion: "reduced", stars: false, refreshSeconds: 10, welcomed: true })),
    { layout: "list", motion: "reduced", stars: false, refreshSeconds: 10, welcomed: true },
  );
});

test("prefs invalid values fall back", () => {
  assert.deepEqual(
    parsePrefs(JSON.stringify({ layout: "table", motion: 1, stars: "no", refreshSeconds: 4, welcomed: "yes" })),
    defaults,
  );
  assert.equal(parsePrefs(JSON.stringify({ refreshSeconds: "5" })).refreshSeconds, 3);
});
