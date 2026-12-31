// Builds one self-contained file: dist/PongBase.html, plus the same page as dist/site/index.html for Cloudflare. Run: npm run build
import { build } from 'esbuild'; import { readFileSync as rd, writeFileSync, mkdirSync } from 'node:fs';
const run = async o => (await build({ bundle: true, write: false, format: 'iife', charset: 'utf8', ...o })).outputFiles[0].text.replaceAll('</script', '<\\/script');
const three = await run({ entryPoints: ['src/three-entry.js'], globalName: 'THREE', minify: true, legalComments: 'inline' });
const game = await run({ entryPoints: ['src/main.js'] });
const face = (n, w, f) => `@font-face{font-family:'${n}';font-weight:${w};src:url(data:font/woff2;base64,${rd('node_modules/@fontsource/' + f).toString('base64')}) format('woff2')}`;
const fonts = [face('Graduate', 400, 'graduate/files/graduate-latin-400-normal.woff2'), ...[500, 600, 700].map(w => face('Barlow Semi Condensed', w, `barlow-semi-condensed/files/barlow-semi-condensed-latin-${w}-normal.woff2`))].join('\n');
const html = rd('src/index.html', 'utf8').replace('/*FONTS*/', () => fonts).replace('<!--INN-->', Array.from({ length: 9 }, (_, i) => `<th class="inn">${i + 1}</th>`).join('')).replace('<!--SCRIPTS-->', () => `<script>${three}</script>\n<script>\n${game}</script>`);
mkdirSync('dist/site', { recursive: true }); writeFileSync('dist/PongBase.html', html); writeFileSync('dist/site/index.html', html); console.log('dist/PongBase.html', (html.length / 1024).toFixed(0) + ' KB');
