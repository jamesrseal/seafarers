// Text that changes, drawn so the browser's own Translate keeps up with it.
//
// A translator works asynchronously: it reads a text node, asks for the
// translation, and writes it back later. If React rewrites the node in the
// meantime, the late translation of the old text lands on top of the new one.
// On the live site, translated, the case count first read "0 cases", the
// placeholder before the data arrived, and stayed that way.
//
// So each value gets an element of its own, keyed on the text: a new value is
// a new element, translated afresh, and a translation still in flight for the
// old one lands on a node that is no longer on the page.
export default function Live({ as: Tag = 'span', text, ...props }) {
  return <Tag key={text} {...props}>{text}</Tag>;
}
