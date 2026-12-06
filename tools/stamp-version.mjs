import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const versionFile = join(root, 'js/version.js');
const current = (readFileSync(versionFile, 'utf8').match(/VERSION = '([^']*)'/) || [])[1] || '0.0.0';
const version = (process.argv[2] || current).replace(/^v/, '');
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`バージョンは 0.0.0 の形で指定してください（${version}）`);

const pad = (n) => String(n).padStart(2, '0');
const d = new Date();
const build = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
const stamp = `${version}-${build}`;

writeFileSync(versionFile, `export const VERSION = '${version}';\nexport const BUILD = '${build}';\n`);

const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.m?js$/.test(name)) files.push(relative(root, p).split('\\').join('/'));
  }
};
walk(join(root, 'js'));
walk(join(root, 'vendor'));
files.sort();

const imports = Object.fromEntries(files.map((f) => [`./${f}`, `./${f}?v=${stamp}`]));
const block = `<script type="importmap">\n${JSON.stringify({ imports }, null, 2).replace(/^/gm, '  ')}\n  </script>`;

const indexPath = join(root, 'index.html');
let html = readFileSync(indexPath, 'utf8');
if (!/<script type="importmap">[\s\S]*?<\/script>/.test(html)) throw new Error('index.html に importmap がありません');
html = html.replace(/<script type="importmap">[\s\S]*?<\/script>/, block);
html = html.replace(/href="css\/style\.css(\?v=[^"]*)?"/, `href="css/style.css?v=${stamp}"`);
html = html.replace(/src="js\/main\.js(\?v=[^"]*)?"/, `src="js/main.js?v=${stamp}"`);
html = html.replace(/<span class="app-version"[^>]*>[^<]*<\/span>/, `<span class="app-version" id="appVersion" title="ビルド ${build}">v${version}</span>`);
writeFileSync(indexPath, html);
console.log(`v${version}（ビルド ${build}、${files.length} files）`);
