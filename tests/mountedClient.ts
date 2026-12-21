export {};
// Run the emitted module in its own process through React's first fetch.
// Supply only what the loading screen needs. Browser checks cover rendering.
const [entry, base] = process.argv.slice(2);
const location = new URL(base);
const noop = () => {};
const element = (tagName: string) => ({
  nodeType: 1,
  tagName,
  ownerDocument: document,
  style: {},
  relList: { supports: () => true },
  appendChild: noop,
  addEventListener: noop,
  setAttribute: noop,
  removeAttribute: noop,
});

Object.assign(globalThis, {
  document: {
    addEventListener: noop,
    createElement: element,
    createTextNode: element,
    getElementById: element,
  },
  window: { addEventListener: noop, location, HTMLIFrameElement: class {} },
  fetch(path: string) {
    console.log(new URL(path, location).href);
    process.exit(0);
  },
});
setTimeout(() => {
  throw new Error('Built client failed to request the mounted feed');
}, 5000);
await import(entry);
