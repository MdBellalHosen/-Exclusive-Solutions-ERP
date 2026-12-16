/** A report or tax book as a download: Excel (.xlsx) or CSV. */
import { toCsv } from "./csv.ts";
import { toXlsx, XLSX_TYPE, type XlsxCell } from "./xlsx.ts";

export type SpreadsheetFormat = "xlsx" | "csv";

export function readFormat(value: string | null | undefined): SpreadsheetFormat {
  return value === "xlsx" ? "xlsx" : "csv";
}

/** `file` names the download; `sheet` names the Excel tab. */
export function spreadsheetResponse(rows: readonly (readonly XlsxCell[])[], file: string, sheet: string, format: SpreadsheetFormat): Response {
  const safe = file.replace(/[^\w.-]/g, "_");
  const headers = { "Cache-Control": "private, no-store" };
  if (format === "xlsx") {
    return new Response(toXlsx(rows, sheet), {
      headers: { ...headers, "Content-Type": XLSX_TYPE, "Content-Disposition": `attachment; filename="${safe}.xlsx"` },
    });
  }
  return new Response(toCsv(rows), {
    headers: { ...headers, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${safe}.csv"` },
  });
}
