import { test } from "node:test";
import assert from "node:assert/strict";
import { BN, toLang, translator } from "./i18n.ts";
import { NAV_GROUPS, NAV_ITEMS } from "./navigation.ts";

test("every menu link and heading has a Bangla name", () => {
  for (const name of [...NAV_GROUPS, ...NAV_ITEMS.map((item) => item.label)]) assert.ok(BN[name], name);
});

test("translations keep the placeholders of the English text", () => {
  const holes = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
  for (const [en, bn] of Object.entries(BN)) assert.deepEqual(holes(bn), holes(en), en);
});

test("an unknown text stays in English, and placeholders are filled", () => {
  assert.equal(translator("bn")("Not translated"), "Not translated");
  assert.equal(translator("en")("The last {n} days", { n: 30 }), "The last 30 days");
  assert.equal(toLang("fr"), "en");
});
