// Bundles the UI (src/ui/main.ts and what it imports) into public/app.js, a classic script.
// public/app.js is generated: it is git-ignored. npm run dev and npm run deploy build it first.
// Usage: node scripts/build-ui.mjs [--watch]
import * as esbuild from 'esbuild';

const options = {
  entryPoints: [new URL('../src/ui/main.ts', import.meta.url).pathname],
  outfile: new URL('../public/app.js', import.meta.url).pathname,
  bundle: true,
  format: 'iife',
  target: 'es2022',
  charset: 'utf8',
  logLevel: 'warning'
};

export async function buildUi() {
  await esbuild.build(options);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv.includes('--watch')) {
    const ctx = await esbuild.context({ ...options, logLevel: 'info' });
    await ctx.watch();
    console.log('Watching src/ui/ → public/app.js');
  } else {
    await buildUi();
    console.log('public/app.js ready');
  }
}
