import type { CountryNode } from './topologyEngine';

export interface ParsedTable {
  headers: string[];
  rows: Array<Record<string, string>>;
}

/**
 * Parse CSV, TSV, or JSON array of objects into a uniform table.
 */
export function parseTabularInput(raw: string): ParsedTable {
  const trimmed = raw.trim();
  if (!trimmed) return { headers: [], rows: [] };

  // JSON array support
  if (trimmed.startsWith('[')) {
    const arr = JSON.parse(trimmed) as Array<Record<string, unknown>>;
    if (!Array.isArray(arr) || arr.length === 0) return { headers: [], rows: [] };
    const headerSet = new Set<string>();
    for (const item of arr) {
      if (item && typeof item === 'object') {
        Object.keys(item).forEach((k) => headerSet.add(k));
      }
    }
    const headers = Array.from(headerSet);
    const rows = arr.map((item) => {
      const rec: Record<string, string> = {};
      for (const h of headers) {
        const val = item?.[h];
        rec[h] = val === null || val === undefined ? '' : String(val);
      }
      return rec;
    });
    return { headers, rows };
  }

  // Detect delimiter (tab vs comma)
  const firstLine = trimmed.split(/\r?\n/)[0] ?? '';
  const delim = (firstLine.match(/\t/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? '\t' : ',';

  const lines: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (inQuotes) {
      if (ch === '"' && trimmed[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && trimmed[i + 1] === '\n') i++;
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) lines.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) lines.push(row);

  if (lines.length < 2) return { headers: lines[0] ?? [], rows: [] };
  const headers = lines[0];
  const rows = lines.slice(1).map((vals) => {
    const rec: Record<string, string> = {};
    headers.forEach((h, idx) => {
      rec[h] = vals[idx] ?? '';
    });
    return rec;
  });

  return { headers, rows };
}

function normName(s: string): string {
  return s
    .toLowerCase()
    .replace(/['’.,()]/g, '')
    .replace(/&/g, 'and')
    .replace(/\s+/g, ' ')
    .trim();
}

// Common aliases & ISO-2/ISO-3 codes -> Natural Earth 110m country names
const COUNTRY_ALIASES: Record<string, string> = {
  us: 'United States of America',
  usa: 'United States of America',
  'united states': 'United States of America',
  uk: 'United Kingdom',
  gb: 'United Kingdom',
  gbr: 'United Kingdom',
  britain: 'United Kingdom',
  'great britain': 'United Kingdom',
  ru: 'Russia',
  rus: 'Russia',
  'russian federation': 'Russia',
  cn: 'China',
  chn: 'China',
  in: 'India',
  ind: 'India',
  br: 'Brazil',
  bra: 'Brazil',
  ca: 'Canada',
  can: 'Canada',
  au: 'Australia',
  aus: 'Australia',
  de: 'Germany',
  deu: 'Germany',
  fr: 'France',
  fra: 'France',
  it: 'Italy',
  ita: 'Italy',
  es: 'Spain',
  esp: 'Spain',
  jp: 'Japan',
  jpn: 'Japan',
  kr: 'South Korea',
  kor: 'South Korea',
  'republic of korea': 'South Korea',
  kp: 'North Korea',
  prk: 'North Korea',
  mx: 'Mexico',
  mex: 'Mexico',
  ar: 'Argentina',
  arg: 'Argentina',
  za: 'South Africa',
  zaf: 'South Africa',
  eg: 'Egypt',
  egy: 'Egypt',
  ng: 'Nigeria',
  nga: 'Nigeria',
  id: 'Indonesia',
  idn: 'Indonesia',
  tr: 'Turkey',
  tur: 'Turkey',
  turkiye: 'Turkey',
  sa: 'Saudi Arabia',
  sau: 'Saudi Arabia',
  ae: 'United Arab Emirates',
  are: 'United Arab Emirates',
  uae: 'United Arab Emirates',
  se: 'Sweden',
  swe: 'Sweden',
  no: 'Norway',
  nor: 'Norway',
  fi: 'Finland',
  fin: 'Finland',
  dk: 'Denmark',
  dnk: 'Denmark',
  nl: 'Netherlands',
  nld: 'Netherlands',
  be: 'Belgium',
  bel: 'Belgium',
  ch: 'Switzerland',
  che: 'Switzerland',
  at: 'Austria',
  aut: 'Austria',
  pl: 'Poland',
  pol: 'Poland',
  ua: 'Ukraine',
  ukr: 'Ukraine',
  cz: 'Czechia',
  cze: 'Czechia',
  'czech republic': 'Czechia',
  nz: 'New Zealand',
  nzl: 'New Zealand',
  vn: 'Vietnam',
  vnm: 'Vietnam',
  'viet nam': 'Vietnam',
  th: 'Thailand',
  tha: 'Thailand',
  ph: 'Philippines',
  phl: 'Philippines',
  pk: 'Pakistan',
  pak: 'Pakistan',
  bd: 'Bangladesh',
  bgd: 'Bangladesh',
  co: 'Colombia',
  col: 'Colombia',
  cl: 'Chile',
  chl: 'Chile',
  pe: 'Peru',
  per: 'Peru',
  ir: 'Iran',
  irn: 'Iran',
  iq: 'Iraq',
  irq: 'Iraq',
  il: 'Israel',
  isr: 'Israel',
  pt: 'Portugal',
  prt: 'Portugal',
  gr: 'Greece',
  grc: 'Greece',
  ie: 'Ireland',
  irl: 'Ireland',
  is: 'Iceland',
  isl: 'Iceland',
  ke: 'Kenya',
  ken: 'Kenya',
  et: 'Ethiopia',
  eth: 'Ethiopia',
  ma: 'Morocco',
  mar: 'Morocco',
  tz: 'Tanzania',
  tza: 'Tanzania',
  'dr congo': 'Dem. Rep. Congo',
  drc: 'Dem. Rep. Congo',
  'democratic republic of the congo': 'Dem. Rep. Congo',
  'ivory coast': "Côte d'Ivoire",
};

export function matchCountryRows(
  nodes: CountryNode[],
  rows: Array<Record<string, string>>,
  countryCol: string,
  valueCol: string
): {
  valuesByIndex: Map<number, number>;
  matchedCount: number;
  unmatched: string[];
  minVal: number;
  maxVal: number;
} {
  const lookup = new Map<string, number>();
  for (const node of nodes) {
    lookup.set(normName(node.name), node.index);
  }

  const valuesByIndex = new Map<number, number>();
  const unmatched: string[] = [];
  let minVal = Infinity;
  let maxVal = -Infinity;

  for (const r of rows) {
    const rawCountry = r[countryCol]?.trim();
    const rawVal = r[valueCol]?.replace(/[$,%\s,]/g, '');
    if (!rawCountry) continue;
    const num = Number(rawVal);
    if (!Number.isFinite(num)) continue;

    const key = normName(rawCountry);
    let idx = lookup.get(key);
    if (idx === undefined && COUNTRY_ALIASES[key]) {
      idx = lookup.get(normName(COUNTRY_ALIASES[key]));
    }
    if (idx === undefined) {
      unmatched.push(rawCountry);
      continue;
    }

    valuesByIndex.set(idx, num);
    if (num < minVal) minVal = num;
    if (num > maxVal) maxVal = num;
  }

  if (!Number.isFinite(minVal)) {
    minVal = 0;
    maxVal = 100;
  }

  return {
    valuesByIndex,
    matchedCount: valuesByIndex.size,
    unmatched,
    minVal,
    maxVal,
  };
}

export const SAMPLE_RENEWABLES_CSV = `Country,Renewable_Pct
Norway,98.5
Iceland,99.9
Brazil,84.8
Canada,67.9
Austria,78.2
Sweden,68.5
New Zealand,82.4
Switzerland,62.1
Denmark,81.0
Germany,51.8
Spain,50.4
United Kingdom,43.1
Italy,41.2
France,26.8
China,31.5
India,22.4
United States,21.4
Japan,22.9
Australia,35.2
Mexico,24.1
Argentina,31.8
South Africa,11.2
Russia,19.4
Saudi Arabia,1.2
Indonesia,14.5
Vietnam,44.2
Chile,55.6
Colombia,71.4
Kenya,86.7
Morocco,21.6
Turkey,42.3
Poland,26.4
Netherlands,45.8`;
