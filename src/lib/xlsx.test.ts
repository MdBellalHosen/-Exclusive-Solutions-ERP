import { test } from "node:test";
import assert from "node:assert/strict";
import { inflateRawSync } from "node:zlib";
import { columnName, crc32, sheetName, toXlsx } from "./xlsx.ts";

/** Reads the files back out of the zip through its central directory. */
function unzip(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    assert.equal(view.getUint32(at, true), 0x02014b50);
    const size = view.getUint32(at + 20, true);
    const crc = view.getUint32(at + 16, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = new Uint8Array(inflateRawSync(bytes.subarray(start, start + size)));
    assert.equal(crc32(raw), crc, `${name} checksum`);
    files.set(name, new TextDecoder().decode(raw));
    at += 46 + nameLength;
  }
  return files;
}

test("helpers", () => {
  assert.deepEqual([0, 25, 26, 51, 52, 701, 702].map(columnName), ["A", "Z", "AA", "AZ", "BA", "ZZ", "AAA"]);
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  assert.equal(sheetName("Trial balance: 2026/27 [draft]"), "Trial balance 2026 27 draft");
  assert.equal(sheetName("mushak-6.1-purchase-book-2026-07-01-to-2026-12-31"), "mushak-6.1-purchase-book-2026-0");
  assert.equal(sheetName(" / "), "Sheet1");
});

test("a report becomes a workbook with real amounts and dates, text kept as text", () => {
  const bytes = toXlsx(
    [
      ["1130 Bank account (main)"],
      ["Date", "Voucher", "Details", "Debit", "Credit", "Balance"],
      ["2026-12-05", "PV-2627-00001", "Rent & service charge <Banani>", "45000.00", null, "-45000.00"],
      ["2026-12-06", "RV-2627-00002", "=HYPERLINK(\"x\")", null, "1250000.50", "1205000.50"],
      ["Total", null, null, "45000.00", "1250000.50", null],
      [34, "VAT on supplies", "12.5", "2026-02-30", "bell\u0007 rings", undefined],
    ],
    "ledger-1130",
  );
  const files = unzip(bytes);
  assert.deepEqual([...files.keys()], [
    "[Content_Types].xml",
    "_rels/.rels",
    "xl/workbook.xml",
    "xl/_rels/workbook.xml.rels",
    "xl/styles.xml",
    "xl/worksheets/sheet1.xml",
  ]);
  assert.match(files.get("xl/workbook.xml")!, /<sheet name="ledger-1130" sheetId="1" r:id="rId1"\/>/);
  const sheet = files.get("xl/worksheets/sheet1.xml")!;

  // The headings (row 2) stay on screen while scrolling.
  assert.match(sheet, /<pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"\/>/);
  // Headings and totals are bold (styles 3–5); the account title row too.
  assert.match(sheet, /<c r="A1" t="inlineStr" s="3"><is><t xml:space="preserve">1130 Bank account \(main\)<\/t><\/is><\/c>/);
  assert.match(sheet, /<c r="D2" t="inlineStr" s="3">/);
  // Dates are Excel dates (days since 1899-12-30) shown DD/MM/YYYY; amounts are numbers.
  assert.match(sheet, /<c r="A3" s="2"><v>46361<\/v><\/c>/);
  assert.match(sheet, /<c r="D3" s="1"><v>45000.00<\/v><\/c>/);
  assert.match(sheet, /<c r="F3" s="1"><v>-45000.00<\/v><\/c>/);
  assert.match(sheet, /<c r="E4" s="1"><v>1250000.50<\/v><\/c>/);
  assert.match(sheet, /<c r="D5" s="4"><v>45000.00<\/v><\/c>/);
  // Text is escaped, and a formula-looking name stays text.
  assert.match(sheet, /Rent &amp; service charge &lt;Banani&gt;/);
  assert.match(sheet, /<c r="C4" t="inlineStr" s="0"><is><t xml:space="preserve">=HYPERLINK\(&quot;x&quot;\)<\/t>/);
  assert.doesNotMatch(sheet, /<f>/);
  // Plain numbers, other decimals, an impossible date and a control character.
  assert.match(sheet, /<c r="A6" s="0"><v>34<\/v><\/c>/);
  assert.match(sheet, /<c r="C6" s="0"><v>12.5<\/v><\/c>/);
  assert.match(sheet, /<c r="D6" t="inlineStr" s="0"><is><t xml:space="preserve">2026-02-30<\/t>/);
  assert.match(sheet, /bell rings/);
  // Empty cells are left out; columns are sized to their contents.
  assert.doesNotMatch(sheet, /r="E3"/);
  assert.match(sheet, /<col min="5" max="5" width="14" customWidth="1"\/>/);
});

test("the same rows give the same file", () => {
  const rows = [["Code", "Account"], ["4400", "O&M income"]];
  assert.deepEqual(toXlsx(rows, "a"), toXlsx(rows, "a"));
});
