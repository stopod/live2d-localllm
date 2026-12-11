import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const output = new URL('../assets/viewer/', import.meta.url);
const model = process.argv[2] || process.env.VRM_MODEL_PATH || new URL('../assets/avatar.vrm', import.meta.url);

await mkdir(output, { recursive: true });
try {
  await copyFile(model, new URL('avatar.vrm', output));
} catch (error) {
  throw new Error('VRM ファイルを読み込めません。assets/avatar.vrm に配置するか、VRM_MODEL_PATH で指定してください。', {
    cause: error,
  });
}

const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('../viewer/main.js', import.meta.url))],
  bundle: true,
  format: 'iife',
  legalComments: 'inline',
  target: 'chrome100',
  minify: true,
  write: false,
});

const script = outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = `<!doctype html>
<html lang="ja">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy"
  content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline';
    connect-src file: blob: data:; img-src blob: data:">
<style>html,body{margin:0;height:100%;overflow:hidden;background:#e8eff7}canvas{display:block}</style>
<body><script>${script}</script></body>
</html>`;

await writeFile(new URL('index.html', output), html);
