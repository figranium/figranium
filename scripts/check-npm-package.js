'use strict';

const { spawnSync } = require('node:child_process');
const path = require('node:path');
const pkg = require('../package.json');

// Run after npm run build. Inspect the npm payload without installing it or
// launching browsers, servers, or any package lifecycle hooks.
const root = path.resolve(__dirname, '..');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const pack = spawnSync(npm, ['pack', '--dry-run', '--json', '--ignore-scripts', '--offline'], {
  cwd: root,
  encoding: 'utf8',
  shell: process.platform === 'win32',
});
if (pack.error || pack.status !== 0) {
  console.error(pack.error?.message || pack.stderr || 'Could not inspect npm package.');
  process.exit(1);
}

const [manifest] = JSON.parse(pack.stdout);
const paths = new Set(manifest.files.map(file => file.path));
const required = [
  pkg.bin.figranium,
  'server.js',
  'dist/index.html',
  'src/server/storage.js',
  'src/server/routes/health.js',
  'src/server/routes/tasks.js',
  'src/agent/execution-control.js',
  ...(pkg.main ? [pkg.main.replace(/^\.\//, '')] : []),
];
const missing = required.filter(file => !paths.has(file));
if (missing.length) {
  console.error('npm package is not ready to publish. Missing files:');
  for (const file of missing) console.error(`  - ${file}`);
  process.exitCode = 1;
} else {
  console.log(`${manifest.name}@${manifest.version}: npm package contains all checked release files.`);
}
