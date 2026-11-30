import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const ROOT = process.cwd();

function readClientFile(relPath) {
  return fs.readFileSync(path.join(ROOT, 'client', 'src', relPath), 'utf8');
}

describe('Module 10: Design tokens, layouts, accessibility, and screens', () => {
  it('defines CSS variables and mobile-first responsive rules', () => {
    const tokens = readClientFile('styles/tokens.css');
    const globalCss = readClientFile('styles/global.css');
    const componentsCss = readClientFile('styles/components.css');

    assert.match(tokens, /--ds-bg:/);
    assert.match(tokens, /--ds-surface:/);
    assert.match(tokens, /--ds-primary:/);
    assert.match(tokens, /--ds-tap-min:\s*44px/);

    assert.match(globalCss, /:focus-visible/);
    assert.match(globalCss, /\.ds-skip-link/);
    assert.match(globalCss, /prefers-reduced-motion/);
    assert.match(globalCss, /@media \(min-width: 768px\)/);

    assert.match(componentsCss, /\.ds-bottom-nav/);
    assert.match(componentsCss, /\.ds-tablet-nav/);
    assert.match(componentsCss, /\.ds-sidebar/);
    assert.match(componentsCss, /@media \(min-width: 768px\)/);
    assert.match(componentsCss, /@media \(min-width: 1024px\)/);
    assert.match(componentsCss, /\.ds-mic-btn/);
  });

  it('includes reusable UI primitives and responsive layouts', () => {
    const primitives = [
      'components/Button.jsx',
      'components/Card.jsx',
      'components/Badge.jsx',
      'components/StateBanner.jsx',
      'components/FormField.jsx',
      'layouts/AuthLayout.jsx',
      'layouts/AppShell.jsx',
      'features/settings/SettingsView.jsx',
    ];

    for (const rel of primitives) {
      assert.equal(
        fs.existsSync(path.join(ROOT, 'client', 'src', rel)),
        true,
        `Missing client/src/${rel}`
      );
    }
  });

  it('wires Dukaan Saathi brand, all 4 navigation views, and stores no sensitive data in localStorage', () => {
    const appSrc = readClientFile('App.jsx');
    const shellSrc = readClientFile('layouts/AppShell.jsx');
    const authLayoutSrc = readClientFile('layouts/AuthLayout.jsx');
    const mainSrc = readClientFile('main.jsx');

    assert.match(authLayoutSrc, /Dukaan Saathi/);
    assert.match(shellSrc, /Dukaan Saathi/);
    assert.match(shellSrc, /Skip to main content/);
    assert.match(appSrc, /activeView === 'settings'/);
    assert.match(appSrc, /activeView === 'dashboard'/);
    assert.match(appSrc, /activeView === 'customers'/);
    assert.match(appSrc, /AuthLayout/);
    assert.match(appSrc, /AppShell/);
    assert.match(mainSrc, /components\.css/);

    const srcRoot = path.join(ROOT, 'client', 'src');
    const files = fs.readdirSync(srcRoot, { recursive: true });
    for (const rel of files) {
      if (typeof rel !== 'string' || !/\.(js|jsx)$/.test(rel)) continue;
      const content = fs.readFileSync(path.join(srcRoot, rel), 'utf8');
      assert.equal(
        content.includes('localStorage'),
        false,
        `localStorage must not be used in ${rel}`
      );
    }
  });
});
