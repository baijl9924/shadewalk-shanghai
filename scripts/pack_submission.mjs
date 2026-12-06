import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const ZIP_OUT = path.resolve(ROOT, '../shadewalk-shanghai-submission.zip');

const FORBIDDEN = [
  /oc_sk_[A-Za-z0-9_]+/,
  /sk-ws-[A-Za-z0-9._\-]+/,
  /sk-[A-Za-z0-9]{20,}/,
  /AIza[0-9A-Za-z\-_]{35}/,
  /ghp_[A-Za-z0-9]{30,}/,
  /(?:AMAP_WEB_KEY|QWEATHER_API_KEY|DASHSCOPE_API_KEY)\s*=\s*['"][A-Za-z0-9._\-]{16,}['"]/,
];
const TEXT_EXTS = new Set(['.ts', '.tsx', '.js', '.mjs', '.json', '.geojson', '.md', '.html', '.css', '.bat', '.sh']);
const EXCLUDE_DIRS = new Set(['node_modules', '.git', 'verification_output']);
const EXCLUDE_FILES = new Set(['bund_osm_raw.json', 'oldcity_osm_raw.json']);

const secretHits = [];
function scanDir(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (EXCLUDE_DIRS.has(ent.name) || EXCLUDE_FILES.has(ent.name)) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) scanDir(full);
    else if (TEXT_EXTS.has(path.extname(ent.name).toLowerCase())) {
      const txt = fs.readFileSync(full, 'utf8');
      for (const re of FORBIDDEN) {
        if (re.test(txt)) secretHits.push(`${path.relative(ROOT, full)} matched ${re}`);
      }
    }
  }
}

scanDir(ROOT);
if (secretHits.length > 0) {
  console.error('[FAIL] Secret scan detected sensitive keys:\n' + secretHits.join('\n'));
  process.exit(1);
}
console.log('[OK] Secret scan passed (0 leaked keys).');

if (!fs.existsSync(path.join(ROOT, 'dist', 'index.html'))) {
  console.error('[FAIL] dist/index.html missing. Run `npm run build` before packing.');
  process.exit(1);
}

const pyScript = `
import os, zipfile
root = r"""${ROOT}"""
out_zip = r"""${ZIP_OUT}"""
exclude_dirs = {'node_modules', '.git', 'verification_output'}
exclude_files = {'bund_osm_raw.json', 'oldcity_osm_raw.json'}
if os.path.exists(out_zip):
    os.remove(out_zip)
count = 0
with zipfile.ZipFile(out_zip, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
    for dp, dns, fns in os.walk(root):
        dns[:] = [d for d in dns if d not in exclude_dirs]
        for fn in fns:
            if fn in exclude_files or fn.endswith('.log'):
                continue
            fp = os.path.join(dp, fn)
            arc = os.path.join('shadewalk-shanghai', os.path.relpath(fp, root))
            zf.write(fp, arc)
            count += 1
print(f"PACKED_COUNT={count}")
`;

const pyCmd = process.platform === 'win32' ? 'python' : 'python3';
const res = spawnSync(pyCmd, ['-c', pyScript], { encoding: 'utf8' });
if (res.status !== 0) {
  console.error('[FAIL] ZIP pack error:\n', res.stderr || res.stdout);
  process.exit(1);
}
const sizeBytes = fs.statSync(ZIP_OUT).size;
const sizeMB = Number((sizeBytes / (1024 * 1024)).toFixed(2));
console.log(`[OK] Packed offline submission ZIP: ${ZIP_OUT} (${sizeMB} MB, ${sizeBytes} bytes)`);
if (sizeMB > 100) {
  console.error(`[FAIL] ZIP exceeds 100 MB limit (${sizeMB} MB)`);
  process.exit(1);
}
console.log('[OK] Size gate passed (<= 100 MB).');
