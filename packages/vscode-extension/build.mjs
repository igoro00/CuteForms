import { build } from 'esbuild';
import { mkdirSync, copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

process.chdir(fileURLToPath(new URL('.', import.meta.url)));
mkdirSync('../../dist', { recursive: true });
const common = {absWorkingDir:process.cwd(),bundle: true, minify: true, target: 'es2022'};
await build({...common, entryPoints:['extension.ts'], outfile:'dist/extension.cjs', external:['vscode'], platform:'node', loader:{'.txt':'text'}});
await build({...common, entryPoints:['../designer/designer.ts'], outfile:'dist/designer.js'});
copyFileSync('../designer/designer.css', 'dist/designer.css');
copyFileSync(createRequire(import.meta.url).resolve('typescript/LICENSE.txt'), 'dist/LICENSE.typescript');
const fromSaxes = createRequire(createRequire(import.meta.url).resolve("saxes"));
copyFileSync(fromSaxes.resolve('xmlchars/LICENSE'), 'dist/LICENSE.xmlchars');
if (process.argv.includes('--package')) {
  mkdirSync('dist/bin', {recursive:true});
  for (const name of ['qtf-host','qtf-preview']) copyFileSync(`../../build/${name}`, `dist/bin/${name}`);
  execFileSync('bun', ['build','../cli/index.ts','--target=bun','--minify','--outfile=dist/bin/qtf.mjs'], {stdio:'inherit'});
  copyFileSync('../../LICENSE','dist/LICENSE.cuteforms');
}
