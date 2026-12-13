import { build } from 'esbuild';
import { mkdirSync, copyFileSync, rmSync } from 'node:fs';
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
  // A platform-specific VSIX: Linux uses the system Qt, Windows ships Qt beside the tools.
  const windows = process.platform === 'win32';
  const exe = windows ? '.exe' : '';
  rmSync('dist/bin', {recursive:true, force:true});
  mkdirSync('dist/bin', {recursive:true});
  if (windows) copyFileSync('../cli/empty.toml', 'dist/bin/empty.toml');
  for (const name of ['qtf-host','qtf-preview']) copyFileSync(`../../build/${name}${exe}`, `dist/bin/${name}${exe}`);
  if (windows) execFileSync(process.env.QTF_WINDEPLOYQT ?? 'windeployqt', ['--no-translations', '--no-system-d3d-compiler',
    '--no-opengl-sw', '--compiler-runtime', 'dist/bin/qtf-host.exe', 'dist/bin/qtf-preview.exe'], {stdio:'inherit'});
  execFileSync('bun', ['build','../cli/index.ts','--target=bun','--minify','--outfile=dist/bin/qtf.mjs'], {stdio:'inherit'});
  copyFileSync('../../LICENSE','dist/LICENSE.cuteforms');
  const vsce = createRequire(import.meta.url).resolve('@vscode/vsce/vsce');
  execFileSync(process.execPath, [vsce, 'package', '--target', windows ? 'win32-x64' : 'linux-x64', '--allow-missing-repository',
    '--skip-license', '--no-dependencies', '-o', `../../dist/cuteforms${windows ? '-win32-x64' : ''}.vsix`], {stdio:'inherit'});
}
