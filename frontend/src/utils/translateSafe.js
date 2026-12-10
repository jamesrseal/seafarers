// Keeps the app running while a browser translates the page.
//
// Chrome's and Edge's built-in Translate replace each text node with <font>
// elements holding the translation. React still holds the original node, so
// when it later removes that node, or inserts something before it, the DOM
// throws "NotFoundError: Failed to execute 'removeChild' on 'Node'" and the
// whole page goes blank. This is React's long-standing issue
// https://github.com/facebook/react/issues/11538, and the guard below is the
// workaround suggested there.
//
// Nothing changes for a node that is where React left it: both calls fall
// through to the browser's own. Only a node a translator has moved away is
// handled differently:
// - removing it is a no-op (it's no longer in this parent);
// - inserting before it appends instead, so the new content is still shown
//   rather than lost.
//
// The other half of the fix is in the components: text that changes is
// rendered as one string, so React updates it through textContent, which
// replaces the translator's <font>s instead of writing to a detached node.

export function installTranslateGuard(proto = globalThis.Node?.prototype) {
  if (!proto || proto.removeChild.translateGuard) return;

  const removeChild = proto.removeChild;
  const guardedRemove = function (child) {
    if (child.parentNode !== this) return child;
    return removeChild.apply(this, arguments);
  };
  guardedRemove.translateGuard = true;
  proto.removeChild = guardedRemove;

  const insertBefore = proto.insertBefore;
  proto.insertBefore = function (newNode, referenceNode) {
    if (referenceNode && referenceNode.parentNode !== this) {
      return insertBefore.call(this, newNode, null);
    }
    return insertBefore.apply(this, arguments);
  };
}
