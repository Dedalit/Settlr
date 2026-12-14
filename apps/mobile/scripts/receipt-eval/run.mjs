// Measures receipt reading on a folder of photos, on a Mac (macOS 26 or later, Xcode):
//
//   pnpm receipt-eval [folder] [--rows] [--today=YYYY-MM-DD]
//
// The folder is ~/Documents/settlr-receipts by default. It uses the app's own reader and parser. Prints
// what was found on every photo and, with an expected.json in the folder, how often that is right:
//
//   {
//     "IMG_0001.jpg": { "total": 12.5, "currency": "EUR", "date": "2026-12-03",
//                       "description": "Esselunga", "category": "groceries" },
//     "IMG_0002.jpg": { "total": null }
//   }
//
// null means "should stay empty", a list means "any of these", and what is left out isn't checked.
// --rows also prints the text as it was read, to find out why something went wrong.
//
// The photos are private and this repository is public: results only go to the terminal. Don't copy
// them into the repository, also not as a test. Invent a receipt with the same problem instead.

import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const app = join(here, '../..');

// Node runs TypeScript, but doesn't know "@/" or imports without an extension.
registerHooks({
  resolve(specifier, context, next) {
    const path = specifier.startsWith('@/')
      ? join(app, 'src', specifier.slice(2))
      : specifier.startsWith('.') && context.parentURL?.startsWith('file:')
        ? fileURLToPath(new URL(specifier, context.parentURL))
        : null;
    const file = path && [path, `${path}.ts`, join(path, 'index.ts')].find((name) => existsSync(name) && statSync(name).isFile());
    return file ? next(pathToFileURL(file).href, context) : next(specifier, context);
  },
});

const options = process.argv.slice(2).filter((arg) => arg.startsWith('--'));
const folder = process.argv.slice(2).find((arg) => !arg.startsWith('--')) ?? join(homedir(), 'Documents/settlr-receipts');
const now = new Date();
const today =
  options.find((option) => option.startsWith('--today='))?.slice(8) ??
  [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0')).join('-');

if (!existsSync(folder)) {
  console.error(`No folder ${folder}`);
  process.exit(1);
}
const photos = readdirSync(folder)
  .filter((name) => ['.jpg', '.jpeg', '.png', '.heic', '.heif', '.webp'].includes(extname(name).toLowerCase()))
  .sort();
const expectedFile = join(folder, 'expected.json');
const expected = existsSync(expectedFile) ? JSON.parse(readFileSync(expectedFile, 'utf8')) : {};

const { readReceipt } = await import('../../src/features/receipts/read-receipt.ts');
const { pageRows } = await import('../../src/features/receipts/parse/rows.ts');

const build = mkdtempSync(join(tmpdir(), 'receipt-eval-'));
process.on('exit', () => rmSync(build, { recursive: true, force: true }));
execFileSync('xcrun', [
  'swiftc', '-O', '-target', `${process.arch === 'arm64' ? 'arm64' : 'x86_64'}-apple-macos26.0`,
  join(here, 'main.swift'), join(app, 'modules/receipt-text/ios/ReceiptTextReader.swift'), '-o', join(build, 'reader'),
], { stdio: 'inherit' });

const reader = spawn(join(build, 'reader'), { stdio: ['pipe', 'pipe', 'inherit'] });
const answers = createInterface({ input: reader.stdout })[Symbol.asyncIterator]();

async function recognize(path, area) {
  reader.stdin.write(`${JSON.stringify({ path, area: area && [area.x, area.y, area.width, area.height] })}\n`);
  const { value } = await answers.next();
  const page = JSON.parse(value);
  if (page.error) throw new Error(page.error);
  return page;
}

const FIELDS = ['total', 'currency', 'date', 'description', 'category'];
const score = Object.fromEntries(FIELDS.map((field) => [field, { right: 0, empty: 0, wrong: 0 }]));
const times = [];

for (const photo of photos) {
  let lastPage = null;
  const started = performance.now();
  let receipt = null;
  let problem = '';
  try {
    receipt = await readReceipt([join(folder, photo)], async (path, area) => (lastPage = await recognize(path, area)), today);
    if (receipt === null) problem = 'not a receipt';
  } catch (error) {
    problem = error.message;
  }
  times.push(performance.now() - started);

  const found = { ...receipt, total: receipt?.total == null ? null : receipt.total / 100 };
  const wanted = expected[basename(photo)] ?? {};
  const marks = FIELDS.map((field) => {
    const value = found[field] ?? null;
    const result = field in wanted ? compare(wanted[field], value) : null;
    if (result) score[field][result]++;
    const note = result === null || result === 'right' ? '' : result === 'wrong' ? '  <- WRONG' : '  <- not found';
    return `  ${field.padEnd(12)} ${value ?? '-'}${note}`;
  });
  console.log([photo, ...marks, ...[problem, ...(receipt?.warnings ?? [])].filter(Boolean).map((text) => `  (${text})`)].join('\n'));
  if (options.includes('--rows') && lastPage) {
    for (const row of pageRows(lastPage)) console.log(`    | ${row.text}`);
  }
}
reader.stdin.end();

times.sort((a, b) => a - b);
console.log(`\n${photos.length} photos, ${Math.round(times[times.length >> 1] ?? 0)} ms each (median, on this Mac)`);
if (Object.keys(expected).length > 0) {
  console.table(score);
  console.log(`Wrong totals: ${score.total.wrong}. These are what matters most: an empty field is fine, a wrong one isn't.`);
}

function compare(wanted, value) {
  const values = Array.isArray(wanted) ? wanted : [wanted];
  if (values.some((one) => plain(one) === plain(value))) return 'right';
  return value === null ? 'empty' : 'wrong';
}

function plain(value) {
  return typeof value === 'string' ? value.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase() : value;
}
