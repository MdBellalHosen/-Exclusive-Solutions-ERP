import { test } from "node:test";
import assert from "node:assert/strict";
import { axisTicks, shortTaka, topParts } from "./chart.ts";
import { translator } from "./i18n.ts";

test("axis ticks are round and cover the data and zero", () => {
  assert.deepEqual(axisTicks(0, 100), [0, 25, 50, 75, 100]);
  const ticks = axisTicks(-30, 95);
  assert.ok(ticks[0] <= -30 && ticks.at(-1)! >= 95 && ticks.includes(0));
  assert.deepEqual(axisTicks(0, 0), [0, 1]);
});

test("short amounts use lakh and crore, in either language", () => {
  assert.equal(shortTaka(1250000, translator("en")), "৳12.5 lakh");
  assert.equal(shortTaka(-25000000, translator("en")), "-৳2.5 cr");
  assert.equal(shortTaka(1250000, translator("bn")), "৳12.5 লাখ");
});

test("small parts fold into Other and nothing is lost", () => {
  const parts = topParts([9, 8, 7, 6, 5, 4, 3, 0, -2].map((value, i) => ({ name: `p${i}`, value })), "Other");
  assert.equal(parts.length, 6);
  assert.deepEqual([parts[5].name, parts[5].value], ["Other", 7]);
});
