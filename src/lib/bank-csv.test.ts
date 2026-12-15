import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { parseBankStatement, parseStatementAmount, parseStatementDate, splitCsv } from "./bank-csv.ts";

describe("bank statement CSV", () => {
  test("cells with quotes, commas and CRLF", () => {
    assert.deepEqual(splitCsv('﻿a,"b, c","say ""hi"""\r\n1,2,3\r\n\r\n'), [
      ["a", "b, c", 'say "hi"'],
      ["1", "2", "3"],
    ]);
  });

  test("dates and amounts in the forms banks use", () => {
    assert.equal(parseStatementDate("15/12/2026"), "2026-12-15");
    assert.equal(parseStatementDate("05-12-26"), "2026-12-05");
    assert.equal(parseStatementDate("2026-12-15 10:31"), "2026-12-15");
    assert.equal(parseStatementDate("15-Dec-2026"), "2026-12-15");
    assert.equal(parseStatementDate("1 December 2026"), "2026-12-01");
    assert.equal(parseStatementDate("31/02/2026"), null);
    assert.equal(parseStatementDate("Opening"), null);
    assert.equal(parseStatementAmount("1,23,456.50"), 12345650n);
    assert.equal(parseStatementAmount("(500.00)"), -50000n);
    assert.equal(parseStatementAmount("-75"), -7500n);
    assert.equal(parseStatementAmount("1,000.00 Dr"), -100000n);
    assert.equal(parseStatementAmount("Tk. 250"), 25000n);
    assert.equal(parseStatementAmount(""), 0n);
    assert.equal(parseStatementAmount("abc"), null);
  });

  test("withdrawal and deposit columns, with lines above the heading and an opening row", () => {
    const csv = [
      "City Bank PLC,,,,,",
      "Account: 1503-xxxx,,,,,",
      "Txn Date,Particulars,Cheque No,Withdrawal,Deposit,Balance",
      ",Opening balance,,,,\"1,00,000.00\"",
      '02/12/2026,BEFTN Green Textiles,,,"10,000.00","1,10,000.00"',
      "05/12/2026,Cheque paid,000123,30000,,80000",
      "05/12/2026,Excise duty,,150,,79850",
      "xx/12/2026,Bad row,,1,,",
    ].join("\n");
    const parsed = parseBankStatement(csv);
    assert.deepEqual(parsed.rows, [
      { date: "2026-12-02", description: "BEFTN Green Textiles", reference: null, withdrawal: "0.00", deposit: "10000.00", balance: "110000.00" },
      { date: "2026-12-05", description: "Cheque paid", reference: "000123", withdrawal: "30000.00", deposit: "0.00", balance: "80000.00" },
      { date: "2026-12-05", description: "Excise duty", reference: null, withdrawal: "150.00", deposit: "0.00", balance: "79850.00" },
    ]);
    assert.deepEqual(parsed.errors, ['Line 8: "xx/12/2026" is not a date.']);
  });

  test("one signed amount column", () => {
    const parsed = parseBankStatement("Date,Description,Amount\n2026-12-02,Deposit,5000\n2026-12-03,Charge,-25\n");
    assert.deepEqual(parsed.rows.map((r) => [r.withdrawal, r.deposit]), [
      ["0.00", "5000.00"],
      ["25.00", "0.00"],
    ]);
    assert.match(parseBankStatement("foo,bar\n1,2").errors[0], /No heading row/);
  });
});
