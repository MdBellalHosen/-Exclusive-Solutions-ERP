import { test } from "node:test";
import assert from "node:assert/strict";
import { toCsv } from "./csv.ts";

test("CSV quotes what needs quoting and keeps formulas as text", () => {
  const csv = toCsv([
    ["Name", "Amount"],
    ['Rahman "& Sons", Ltd', "-1500.00"],
    ["=HYPERLINK(\"x\")", 12],
  ]);
  assert.equal(csv, '﻿Name,Amount\r\n"Rahman ""& Sons"", Ltd",-1500.00\r\n"\'=HYPERLINK(""x"")",12\r\n');
});
