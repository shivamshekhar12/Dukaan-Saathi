import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = process.cwd();

test('Module 11: .env.example documents every EnvSchema variable', () => {
  const envJs = fs.readFileSync(path.join(ROOT, 'server', 'src', 'config', 'env.js'), 'utf8');
  const envExample = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');

  const schemaKeys = Array.from(envJs.matchAll(/^\s{2}([A-Z0-9_]+):/gm)).map((m) => m[1]);
  assert.ok(schemaKeys.length >= 25, 'Expected all EnvSchema variables to be extracted');

  for (const key of schemaKeys) {
    assert.match(
      envExample,
      new RegExp(`^${key}=`, 'm'),
      `.env.example must document ${key}`
    );
  }
});

test('Module 11: Dockerfile runs as non-root node user and Compose defines named SQLite volume', () => {
  const dockerfile = fs.readFileSync(path.join(ROOT, 'Dockerfile'), 'utf8');
  const compose = fs.readFileSync(path.join(ROOT, 'docker-compose.yml'), 'utf8');
  const gitignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');

  assert.match(dockerfile, /^\s*USER\s+node\b/m);
  assert.match(dockerfile, /\/app\/data/);
  assert.match(compose, /dukaan_data:\/app\/data/);
  assert.match(compose, /^\s*volumes:\s*\n\s*dukaan_data:/m);
  assert.match(gitignore, /^\.env$/m);
});

test('Module 11: no hardcoded provider secrets or API keys leak into built frontend assets', () => {
  const distDir = path.join(ROOT, 'client', 'dist');
  assert.equal(fs.existsSync(path.join(distDir, 'index.html')), true, 'client/dist/index.html must exist');

  const secretPatterns = [
    /AIzaSy[0-9A-Za-z_-]{20,}/,
    /GOCSPX-[0-9A-Za-z_-]{10,}/,
  ];

  const checkDirs = [
    path.join(ROOT, 'client', 'src'),
    path.join(ROOT, 'server', 'src'),
    path.join(ROOT, 'client', 'dist'),
    path.join(ROOT, 'docs'),
  ];

  for (const dir of checkDirs) {
    if (!fs.existsSync(dir)) continue;
    for (const rel of fs.readdirSync(dir, { recursive: true })) {
      const full = path.join(dir, rel);
      if (!fs.statSync(full).isFile()) continue;
      if (!/\.(js|jsx|css|html|md|json)$/.test(full)) continue;
      const content = fs.readFileSync(full, 'utf8');
      for (const rx of secretPatterns) {
        assert.equal(rx.test(content), false, `Potential secret leaked in ${full}`);
      }
    }
  }

  // Ensure server-only secret env variable names are not referenced in client bundle
  const distAssetsDir = path.join(distDir, 'assets');
  if (fs.existsSync(distAssetsDir)) {
    for (const file of fs.readdirSync(distAssetsDir)) {
      if (!file.endsWith('.js')) continue;
      const bundle = fs.readFileSync(path.join(distAssetsDir, file), 'utf8');
      assert.equal(bundle.includes('GEMINI_API_KEY'), false);
      assert.equal(bundle.includes('WISPR_FLOW_API_KEY'), false);
      assert.equal(bundle.includes('GOOGLE_CLIENT_SECRET'), false);
      assert.equal(bundle.includes('SESSION_SECRET'), false);
    }
  }
});
