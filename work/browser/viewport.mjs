import assert from 'node:assert/strict';

export async function assertInput(page, phone, state) {
  const { match, actual } = await page.evaluate(touch => {
    const query = touch ? '(pointer:coarse) and (hover:none)' : '(pointer:fine) and (hover:hover)';
    const actual = ['pointer:coarse', 'pointer:fine', 'pointer:none', 'hover:hover', 'hover:none']
      .filter(rule => matchMedia('(' + rule + ')').matches);
    return { match: matchMedia(query).matches, actual };
  }, phone);
  assert.ok(match, state + ': unexpected input media ' + actual.join(', '));
}

// Avoid changing the emulated device to capture content below the viewport.
export async function captureViewport(page, phone, path, options = {}) {
  const { top, height, end } = await page.evaluate(() => ({
    top: scrollY, height: innerHeight, end: Math.max(0, document.documentElement.scrollHeight - innerHeight),
  }));
  const position = y => page.evaluate(offset => new Promise(resolve => {
    scrollTo(0, offset);
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  }), y);
  try {
    for (let i = 0; i <= Math.ceil(end / height); i++) {
      await position(Math.min(i * height, end));
      const file = i ? path.replace(/\.png$/, '-part' + (i + 1) + '.png') : path;
      await assertInput(page, phone, 'before ' + file);
      await page.screenshot({ ...options, path: file, fullPage: false, scale: 'css' });
      await assertInput(page, phone, 'after ' + file);
    }
  } finally { await position(top); }
}
