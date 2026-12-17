// A tiny fake DOM for Node tests: enough for view.js and main.js.
export class FakeNode {}
export class FakeText extends FakeNode {
  constructor(text) { super(); this.text = String(text); }
  get textContent() { return this.text; }
}
export class FakeElement extends FakeNode {
  constructor(tag, id = null) {
    super();
    Object.assign(this, { tag, id, children: [], attrs: {}, style: { setProperty(k, v) { this[k] = v; } }, dataset: {}, listeners: {},
      hidden: false, className: "", value: "", title: "",
      // a fixed 100x100 viewport for the scrolling code (no layout here)
      scrollTop: 0, scrollLeft: 0, clientWidth: 100, clientHeight: 100 });
  }
  setAttribute(k, v) { this.attrs[k] = v; }
  removeAttribute(k) { delete this.attrs[k]; }
  getAttribute(k) { return this.attrs[k] ?? null; }
  get scrollHeight() { return this.clientHeight * 2; }
  get classList() {
    const list = () => this.className.split(" ").filter(Boolean);
    const set = (names) => { this.className = names.join(" "); };
    return {
      add: (c) => { if (!list().includes(c)) set([...list(), c]); },
      remove: (c) => set(list().filter((x) => x !== c)),
      toggle: (c, on = !list().includes(c)) => { if (on) set([...new Set([...list(), c])]); else set(list().filter((x) => x !== c)); return on; },
      contains: (c) => list().includes(c),
    };
  }
  scrollTo({ top, left } = {}) { if (top != null) this.scrollTop = Math.min(top, this.scrollHeight - this.clientHeight); if (left != null) this.scrollLeft = left; }
  append(...nodes) { for (const n of nodes) if (n && typeof n === "object") n.parentNode = this; this.children.push(...nodes); }
  replaceChildren(...nodes) { for (const n of nodes) if (n && typeof n === "object") n.parentNode = this; this.children = [...nodes]; }
  insertBefore(node, ref) {
    node.parentNode = this;
    const i = this.children.indexOf(ref);
    if (i < 0) this.children.push(node); else this.children.splice(i, 0, node);
    return node;
  }
  replaceWith(node) {
    const p = this.parentNode;
    if (!p) return;
    p.children = p.children.map((c) => (c === this ? node : c));
    node.parentNode = p; this.parentNode = null;
  }
  remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((c) => c !== this); this.parentNode = null; }
  addEventListener(ev, fn) { (this.listeners[ev] ??= []).push(fn); }
  get textContent() { return this.children.map((c) => c.textContent).join(""); }
  set textContent(v) { this.children = [new FakeText(v)]; }
  findAll(pred, out = []) {
    for (const c of this.children) if (c instanceof FakeElement) { if (pred(c)) out.push(c); c.findAll(pred, out); }
    return out;
  }
}

// Installs the globals; `ids` are the elements reachable with getElementById.
export function installFakeDom(ids = []) {
  const byId = Object.fromEntries(ids.map((id) => [id, new FakeElement("div", id)]));
  globalThis.Node = FakeNode;
  globalThis.document = {
    documentElement: { lang: "" },
    createElement: (tag) => new FakeElement(tag),
    createElementNS: (ns, tag) => Object.assign(new FakeElement(tag), { ns }),
    createTextNode: (text) => new FakeText(text),
    getElementById: (id) => byId[id] ?? null,
    querySelectorAll: () => [],
  };
  return byId;
}
