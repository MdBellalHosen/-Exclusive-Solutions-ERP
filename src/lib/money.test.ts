import { test } from "node:test";
import assert from "node:assert/strict";
import {
  amountInWords,
  formatTaka,
  fromPaisa,
  groupLakh,
  sumAmounts,
  toPaisa,
} from "./money.ts";

test("toPaisa reads strings and numbers exactly", () => {
  assert.equal(toPaisa("1234567.50"), 123456750n);
  assert.equal(toPaisa("12,34,567.5"), 123456750n);
  assert.equal(toPaisa("100"), 10000n);
  assert.equal(toPaisa(".75"), 75n);
  assert.equal(toPaisa(0.1 + 0.2), 30n);
  assert.equal(toPaisa(-250.25), -25025n);
});

test("toPaisa rounds half away from zero at the third decimal", () => {
  assert.equal(toPaisa("1.005"), 101n);
  assert.equal(toPaisa(1.005), 101n);
  assert.equal(toPaisa("1.0049"), 100n);
  assert.equal(toPaisa("-1.005"), -101n);
  assert.equal(toPaisa("-0.001"), 0n);
});

test("toPaisa rejects text that is not an amount", () => {
  assert.throws(() => toPaisa("abc"), TypeError);
  assert.throws(() => toPaisa(""), TypeError);
  assert.throws(() => toPaisa("."), TypeError);
  assert.throws(() => toPaisa("1.2.3"), TypeError);
  assert.throws(() => toPaisa(Number.NaN), RangeError);
});

test("fromPaisa gives a plain decimal string", () => {
  assert.equal(fromPaisa(123456750n), "1234567.50");
  assert.equal(fromPaisa(5n), "0.05");
  assert.equal(fromPaisa(-25025n), "-250.25");
  assert.equal(fromPaisa(0n), "0.00");
});

test("sumAmounts adds without floating-point error", () => {
  assert.equal(sumAmounts(["0.10", "0.20"]), "0.30");
  assert.equal(sumAmounts([118000, "289000.00", -7000.5]), "399999.50");
  assert.equal(sumAmounts([]), "0.00");
});

test("groupLakh uses lakh and crore grouping", () => {
  assert.equal(groupLakh("0"), "0");
  assert.equal(groupLakh("999"), "999");
  assert.equal(groupLakh("1000"), "1,000");
  assert.equal(groupLakh("100000"), "1,00,000");
  assert.equal(groupLakh("1234567"), "12,34,567");
  assert.equal(groupLakh("123456789"), "12,34,56,789");
});

test("formatTaka shows the Taka sign, lakh grouping and paisa", () => {
  assert.equal(formatTaka("620000"), "৳6,20,000.00");
  assert.equal(formatTaka(1234567.5), "৳12,34,567.50");
  assert.equal(formatTaka("17400", { symbol: false }), "17,400.00");
  assert.equal(formatTaka("118000.49", { decimals: 0 }), "৳1,18,000");
  assert.equal(formatTaka("118000.50", { decimals: 0 }), "৳1,18,001");
});

test("formatTaka shows negatives with a minus sign or brackets", () => {
  assert.equal(formatTaka("-1500"), "-৳1,500.00");
  assert.equal(formatTaka("-1500", { negative: "brackets" }), "(৳1,500.00)");
  assert.equal(formatTaka("-0.40", { decimals: 0 }), "৳0");
});

test("amountInWords writes Taka in lakh and crore", () => {
  assert.equal(amountInWords("0"), "Taka Zero Only");
  assert.equal(amountInWords("17400"), "Taka Seventeen Thousand Four Hundred Only");
  assert.equal(amountInWords("620000"), "Taka Six Lakh Twenty Thousand Only");
  assert.equal(
    amountInWords("1234567.50"),
    "Taka Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven and Fifty Paisa Only",
  );
  assert.equal(amountInWords("10000000"), "Taka One Crore Only");
  assert.equal(
    amountInWords("1250000000.05"),
    "Taka One Hundred Twenty Five Crore and Five Paisa Only",
  );
  assert.equal(amountInWords("101"), "Taka One Hundred One Only");
  assert.equal(amountInWords("-90"), "Minus Taka Ninety Only");
});
