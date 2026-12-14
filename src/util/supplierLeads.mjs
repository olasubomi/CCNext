import Papa from "papaparse";

const columns = {
  supplier: ["supplier", "seller as recorded", "vendor"],
  product: ["product", "item"],
  platform: ["platform", "source"],
  email: ["email", "supplier email"],
  url: ["url", "historical url"],
};
const clean = value => String(value ?? "").trim();
const normalize = value => clean(value).replace(/\s+/g, " ").toLowerCase();
export const keyFor = lead => JSON.stringify([lead.supplier, lead.product, lead.platform].map(normalize));

function problem(lead) {
  if (!lead.supplier || !lead.product || normalize(lead.product) === "product missing") return "Enter a supplier and product.";
  if (Object.values(lead).some(value => value.length > 2000 || /[\x00-\x1f]/.test(value))) return "Check field length and line breaks.";
  if (lead.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lead.email)) return "Check the supplier email.";
  if (lead.url) {
    try {
      const url = new URL(lead.url);
      if (url.protocol !== "https:" || url.username || url.password) throw new Error();
    } catch { return "Use an HTTPS listing URL without credentials."; }
  }
}

export function review(rows, existing) {
  const seen = new Set(existing.map(keyFor));
  const accepted = [], issues = [];
  for (const { lead, row } of rows) {
    const key = keyFor(lead);
    const reason = problem(lead) || (seen.has(key) && "Duplicate supplier, product and platform.");
    if (reason) issues.push({ row, reason });
    else {
      seen.add(key);
      accepted.push(lead);
    }
  }
  if (seen.size > 500) throw new Error("Use at most 500 leads per review.");
  return { accepted, issues };
}

export function mapRows(matrix) {
  const header = matrix.slice(0, 10).findIndex(row => ["supplier", "product"].every(field =>
    row.some(value => columns[field].includes(normalize(value)))));
  if (header < 0) throw new Error("Include Supplier and Product headings in the first ten rows.");
  const names = matrix[header].map(normalize);
  const indexes = Object.entries(columns).map(([field, aliases]) => {
    const matches = names.flatMap((name, i) => aliases.includes(name) ? [i] : []);
    if (matches.length > 1) throw new Error("Remove duplicate " + field + " columns.");
    return [field, matches[0]];
  });
  const rows = [];
  for (let i = header + 1; i < matrix.length; i++) {
    const cells = matrix[i];
    if (!cells.some(clean)) continue;
    const lead = Object.fromEntries(indexes.map(([field, index]) => [field, clean(cells[index])]));
    if (columns.supplier.includes(normalize(lead.supplier)) && columns.product.includes(normalize(lead.product))) {
      throw new Error("Import one table at a time.");
    }
    rows.push({ row: i + 1, lead });
    if (rows.length > 500) throw new Error("Import up to 500 rows at a time.");
  }
  if (!rows.length) throw new Error("No supplier rows found.");
  return rows;
}

export function csvRows(text) {
  const result = Papa.parse(text, { delimiter: ",", preview: 2001 });
  if (result.errors.length || result.meta.truncated) throw new Error("Check CSV quotes and remove extra rows.");
  return mapRows(result.data);
}

export function exportLeads(rows) {
  return Papa.unparse({
    fields: ["Supplier", "Product", "Platform", "Email", "URL", "Status"],
    data: rows.map(r => [r.supplier, r.product, r.platform, r.email, r.url, "Unverified"]),
  }, { escapeFormulae: true });
}

export async function fileRows(file) {
  if (file.size > 3 * 1024 * 1024) throw new Error("Choose a file under 3 MB.");
  if (/\.csv$/i.test(file.name)) return csvRows(await file.text());
  if (!/\.xlsx$/i.test(file.name)) throw new Error("Choose an XLSX or CSV file.");
  let matrix;
  try {
    const { unzipSync } = await import("fflate");
    let total = 0;
    // Check the declared expanded size before handing the workbook to the reader.
    unzipSync(new Uint8Array(await file.arrayBuffer()), { filter(entry) {
      total += entry.originalSize;
      if (total > 16 * 1024 * 1024) throw new Error();
      return false;
    } });
    const { default: readExcel } = await import("read-excel-file");
    matrix = await readExcel(file);
  } catch { throw new Error("Could not read this workbook. Export its first sheet as CSV and retry."); }
  return mapRows(matrix);
}
