/**
 * A small Excel (.xlsx) writer for report downloads (PRD: every report exports to Excel).
 * One sheet; amounts become real numbers with thousands separators so totals can be checked in
 * Excel, dates become real dates shown as DD/MM/YYYY, and everything else stays text, so a value
 * like "=SUM(…)" in a name is never run as a formula. No dependencies: the file is a zip of XML.
 */
import { deflateRawSync } from "node:zlib";

export type XlsxCell = string | number | null | undefined;

const AMOUNT = /^-?\d+\.\d{2}$/;
const DECIMAL = /^-?\d+\.\d+$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Style indexes in styles.xml. */
const STYLE = { text: 0, amount: 1, date: 2, number: 0 } as const;
const BOLD_OFFSET = 3;

type Typed =
  | { kind: "empty" }
  | { kind: "text"; text: string }
  | { kind: "amount" | "number"; value: string }
  | { kind: "date"; value: number; text: string };

const EXCEL_EPOCH = Date.UTC(1899, 11, 30);

function typed(value: XlsxCell): Typed {
  if (value === null || value === undefined || value === "") return { kind: "empty" };
  if (typeof value === "number") return Number.isFinite(value) ? { kind: "number", value: String(value) } : { kind: "text", text: String(value) };
  if (AMOUNT.test(value)) return { kind: "amount", value };
  if (DECIMAL.test(value)) return { kind: "number", value };
  const date = ISO_DATE.exec(value);
  if (date) {
    const time = Date.UTC(Number(date[1]), Number(date[2]) - 1, Number(date[3]));
    if (!Number.isNaN(time) && new Date(time).toISOString().startsWith(value)) {
      return { kind: "date", value: Math.round((time - EXCEL_EPOCH) / 86_400_000), text: `${date[3]}/${date[2]}/${date[1]}` };
    }
  }
  return { kind: "text", text: value };
}

/** Characters XML cannot hold at all: control characters other than tab and line breaks. */
const allowed = (ch: string) => {
  const code = ch.codePointAt(0) ?? 0;
  return code === 9 || code === 10 || code === 13 || (code >= 0x20 && code !== 0xfffe && code !== 0xffff);
};

const xml = (text: string) =>
  Array.from(text)
    .filter(allowed)
    .join("")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** Column letters: 0 → A, 25 → Z, 26 → AA. */
export function columnName(index: number): string {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

/** Excel's rules for sheet names: at most 31 characters, none of []:*?/\ . */
export function sheetName(name: string): string {
  const clean = name.replace(/[[\]:*?/\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 31).trim();
  return clean || "Sheet1";
}

/** Width a value needs, roughly in characters, as Excel shows it. */
function shownLength(cell: Typed): number {
  switch (cell.kind) {
    case "empty":
      return 0;
    case "text":
      return Math.max(...cell.text.split("\n").map((line) => line.length));
    case "date":
      return 10;
    case "amount": {
      const digits = cell.value.replace(/^-/, "").split(".")[0].length;
      return cell.value.length + Math.floor((digits - 1) / 3);
    }
    case "number":
      return cell.value.length;
  }
}

/** Bold for headings, section titles and totals: rows with no figures, or rows that start "Total" or "Net". */
function isHeading(row: Typed[]): boolean {
  const filled = row.filter((c) => c.kind !== "empty");
  if (filled.length === 0) return false;
  if (filled.every((c) => c.kind === "text")) return true;
  const first = filled.find((c) => c.kind === "text");
  return first?.kind === "text" && /^(total|net )/i.test(first.text);
}

function worksheet(rows: Typed[][]): string {
  const columns = Math.max(1, ...rows.map((r) => r.length));
  // A title alone on its row spills into the next cells, so it does not widen its column.
  const sized = rows.filter((r) => r.filter((c) => c.kind !== "empty").length > 1);
  const widths = Array.from({ length: columns }, (_, i) => {
    const longest = Math.max(0, ...sized.map((r) => (r[i] ? shownLength(r[i]) : 0)));
    return Math.min(60, Math.max(8, longest + 2));
  });
  // Freeze the column headings: the first text-only row with two or more headings, near the top.
  const headerIndex = rows.slice(0, 3).findIndex((r) => r.filter((c) => c.kind !== "empty").length >= 2 && r.every((c) => c.kind === "text" || c.kind === "empty"));

  const body = rows
    .map((row, r) => {
      const bold = isHeading(row) ? BOLD_OFFSET : 0;
      const cells = row
        .map((cell, c) => {
          const ref = `${columnName(c)}${r + 1}`;
          switch (cell.kind) {
            case "empty":
              return "";
            case "text":
              return `<c r="${ref}" t="inlineStr" s="${STYLE.text + bold}"><is><t xml:space="preserve">${xml(cell.text)}</t></is></c>`;
            case "amount":
              return `<c r="${ref}" s="${STYLE.amount + bold}"><v>${cell.value}</v></c>`;
            case "number":
              return `<c r="${ref}" s="${STYLE.number + bold}"><v>${cell.value}</v></c>`;
            case "date":
              return `<c r="${ref}" s="${STYLE.date + bold}"><v>${cell.value}</v></c>`;
          }
        })
        .join("");
      return `<row r="${r + 1}">${cells}</row>`;
    })
    .join("");

  const pane =
    headerIndex >= 0
      ? `<pane ySplit="${headerIndex + 1}" topLeftCell="A${headerIndex + 2}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/>`
      : "";
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="15"/>` +
    `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` +
    `<sheetData>${body}</sheetData>` +
    `<pageMargins left="0.5" right="0.5" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>` +
    `</worksheet>`
  );
}

const STYLES =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
  `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
  `<numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/></numFmts>` +
  `<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>` +
  `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
  `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
  `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
  `<cellXfs count="6">` +
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
  `<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
  `<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
  `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>` +
  `<xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>` +
  `<xf numFmtId="165" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>` +
  `</cellXfs>` +
  `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
  `</styleSheet>`;

function workbook(name: string): string {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets><sheet name="${xml(sheetName(name))}" sheetId="1" r:id="rId1"/></sheets>` +
    `</workbook>`
  );
}

const CONTENT_TYPES =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
  `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
  `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
  `<Default Extension="xml" ContentType="application/xml"/>` +
  `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
  `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
  `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
  `</Types>`;

const ROOT_RELS =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
  `</Relationships>`;

const WORKBOOK_RELS =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
  `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
  `</Relationships>`;

export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** The spreadsheet as .xlsx bytes. `name` becomes the sheet's tab name. */
export function toXlsx(rows: readonly (readonly XlsxCell[])[], name: string): Uint8Array<ArrayBuffer> {
  const sheet = rows.map((row) => row.map(typed));
  return zip([
    ["[Content_Types].xml", CONTENT_TYPES],
    ["_rels/.rels", ROOT_RELS],
    ["xl/workbook.xml", workbook(name)],
    ["xl/_rels/workbook.xml.rels", WORKBOOK_RELS],
    ["xl/styles.xml", STYLES],
    ["xl/worksheets/sheet1.xml", worksheet(sheet)],
  ]);
}

// --- zip -------------------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** A zip archive of text files, deflated. Dates are fixed (1 Jan 1980) so the same report gives the same bytes. */
function zip(files: [string, string][]): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const DOS_DATE = (0 << 9) | (1 << 5) | 1;
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;

  for (const [path, content] of files) {
    const name = encoder.encode(path);
    const raw = encoder.encode(content);
    const data = new Uint8Array(deflateRawSync(raw));
    const crc = crc32(raw);

    const local = new Uint8Array(30 + name.length + data.length);
    const l = new DataView(local.buffer);
    l.setUint32(0, 0x04034b50, true);
    l.setUint16(4, 20, true);
    l.setUint16(6, 0x0800, true);
    l.setUint16(8, 8, true);
    l.setUint16(10, 0, true);
    l.setUint16(12, DOS_DATE, true);
    l.setUint32(14, crc, true);
    l.setUint32(18, data.length, true);
    l.setUint32(22, raw.length, true);
    l.setUint16(26, name.length, true);
    l.setUint16(28, 0, true);
    local.set(name, 30);
    local.set(data, 30 + name.length);

    const central = new Uint8Array(46 + name.length);
    const c = new DataView(central.buffer);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(10, 8, true);
    c.setUint16(12, 0, true);
    c.setUint16(14, DOS_DATE, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true);
    c.setUint32(24, raw.length, true);
    c.setUint16(28, name.length, true);
    c.setUint32(42, offset, true);
    central.set(name, 46);

    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }

  const centralSize = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, files.length, true);
  e.setUint16(10, files.length, true);
  e.setUint32(12, centralSize, true);
  e.setUint32(16, offset, true);

  const out = new Uint8Array(offset + centralSize + end.length);
  let at = 0;
  for (const part of [...locals, ...centrals, end]) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
