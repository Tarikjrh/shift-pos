// ----------------------------------------------------------------------
// CSV (RFC 4180): quoted fields, "" escapes, CRLF or LF, UTF-8 BOM.
// ----------------------------------------------------------------------

/** Parses CSV text into rows of strings. Skips completely empty lines. */
export function parseCsv(text) {
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;

  const endField = () => {
    row.push(field);
    field = '';
  };
  const endRow = () => {
    endField();
    if (row.some((cell) => cell !== '')) rows.push(row);
    row = [];
  };

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (quoted) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"' && field === '') {
      quoted = true;
    } else if (char === ',') {
      endField();
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[i + 1] === '\n') i += 1;
      endRow();
    } else {
      field += char;
    }
  }
  if (field !== '' || row.length) endRow();

  return rows;
}

/** Rows (arrays) -> objects keyed by the header row (headers trimmed, lower-cased). */
export function csvToObjects(rows) {
  const [header = [], ...body] = rows;
  const keys = header.map((h) => h.trim().toLowerCase());
  return {
    columns: keys,
    rows: body.map((cells) => Object.fromEntries(keys.map((k, i) => [k, (cells[i] ?? '').trim()]))),
  };
}

// Spreadsheet apps run cells starting with these as formulas.
const FORMULA = /^[=+\-@\t\r]/;

function csvCell(value) {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (typeof value === 'string' && FORMULA.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Objects -> CSV text with a header row, in `columns` order. Starts with a BOM for Excel. */
export function toCsv(columns, objects) {
  const lines = [
    columns.map(csvCell).join(','),
    ...objects.map((o) => columns.map((c) => csvCell(o[c])).join(',')),
  ];
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/** Saves text as a file in the browser. */
export function downloadText(filename, text, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
