import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installTranslateGuard } from '../src/utils/translateSafe.js';

// Just enough of a DOM node: children in order, and the browser's errors when
// a node isn't where the call says it is.
class FakeNode {
  constructor(name) { this.name = name; this.parentNode = null; this.children = []; }
  appendChild(child) { return this.insertBefore(child, null); }
  removeChild(child) {
    const i = this.children.indexOf(child);
    if (i < 0) throw new Error('NotFoundError: removeChild');
    this.children.splice(i, 1);
    child.parentNode = null;
    return child;
  }
  insertBefore(child, ref) {
    if (child.parentNode) child.parentNode.removeChild(child);
    const i = ref == null ? this.children.length : this.children.indexOf(ref);
    if (i < 0) throw new Error('NotFoundError: insertBefore');
    this.children.splice(i, 0, child);
    child.parentNode = this;
    return child;
  }
  // What Chrome's Translate does to a text node: puts a <font> in its place.
  translate(child) {
    const font = new FakeNode('font');
    this.insertBefore(font, child);
    this.removeChild(child);
    font.appendChild(new FakeNode(`translated ${child.name}`));
    return font;
  }
}
installTranslateGuard(FakeNode.prototype);

const names = node => node.children.map(c => c.name);

test('without a translator, removeChild and insertBefore behave as before', () => {
  const p = new FakeNode('p');
  const a = p.appendChild(new FakeNode('a'));
  const c = p.appendChild(new FakeNode('c'));
  p.insertBefore(new FakeNode('b'), c);
  assert.deepEqual(names(p), ['a', 'b', 'c']);
  assert.equal(p.removeChild(a), a);
  assert.deepEqual(names(p), ['b', 'c']);
});

test('removing a node a translator has replaced does not throw', () => {
  const p = new FakeNode('p');
  const text = p.appendChild(new FakeNode('text'));
  p.translate(text);
  assert.equal(p.removeChild(text), text);
  assert.deepEqual(names(p), ['font']);
});

test('inserting before a replaced node appends rather than throwing or losing it', () => {
  const p = new FakeNode('p');
  const text = p.appendChild(new FakeNode('text'));
  p.translate(text);
  p.insertBefore(new FakeNode('new'), text);
  assert.deepEqual(names(p), ['font', 'new']);
});

test('the guard installs once', () => {
  const guarded = FakeNode.prototype.removeChild;
  installTranslateGuard(FakeNode.prototype);
  assert.equal(FakeNode.prototype.removeChild, guarded);
});
