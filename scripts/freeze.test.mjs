import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../content.js', import.meta.url), 'utf8');

test('freeze isolates input, preserves scroll, and restores media and page listeners', () => {
  const window = new EventTarget();
  const nodes = new Map();
  const element = () => ({
    style: {}, setAttribute() {}, querySelector() { return null; },
    appendChild(child) { if (child.id) nodes.set(child.id, child); },
    remove() { nodes.delete(this.id); }
  });
  const media = [false, true].map(paused => ({
    paused, pause() { this.paused = true; }, async play() { this.paused = false; }
  }));
  const svg = {
    animationsPaused() { return !!this.paused; },
    pauseAnimations() { this.paused = true; },
    unpauseAnimations() { this.paused = false; }
  };
  const document = {
    documentElement: element(), createElement: element,
    getElementById: id => nodes.get(id), getAnimations: () => [],
    querySelectorAll: selector => ({ 'video, audio': media, svg: [svg] })[selector] || []
  };
  const context = { window, document };
  runInNewContext(source, context);
  const api = window.__penguinShotContent;
  runInNewContext(source, context);
  assert.equal(window.__penguinShotContent, api);
  let calls = 0;
  const types = ['pointerdown', 'click', 'keydown', 'submit', 'beforeinput', 'contextmenu', 'dragstart'];
  for (const type of [...types, 'wheel', 'scroll', 'touchmove']) {
    window.addEventListener(type, () => calls++, true);
  }
  const send = (type, key) => window.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { key }));
  assert.equal(send('click'), true);
  for (let cycle = 0; cycle < 2; cycle++) {
    const before = calls;
    api.freeze();
    assert.equal(api.freeze().alreadyFrozen, true);
    assert.equal(svg.paused, true);
    assert.deepEqual(media.map(m => m.paused), [true, true]);
    for (const type of types) assert.equal(send(type), false, type);
    for (const type of ['wheel', 'touchmove']) assert.equal(send(type), true, type);
    send('scroll');
    api.startPicker('element');
    assert.ok(nodes.has('__ps-picker__'));
    assert.equal(send('keydown', 'Escape'), false);
    assert.ok(!nodes.has('__ps-picker__'));
    assert.equal(send('click'), false);
    assert.equal(calls, before);
    api.unfreeze();
    assert.equal(svg.paused, false);
    assert.deepEqual(media.map(m => m.paused), [false, true]);
    assert.equal(send('click'), true);
    assert.equal(calls, before + 1);
  }
});
