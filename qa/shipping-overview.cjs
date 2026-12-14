const assert = require("node:assert/strict");
const { test } = require("node:test");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { transformFileSync } = require("@babel/core");
const { code } = transformFileSync(require.resolve("../src/components/management/ShippingOverview.jsx"), {
  presets: ["next/babel"], configFile: false, babelrc: false, caller: { name: "qa", supportsStaticESM: false }
});
const component = {};
new Function("exports", "require", code)(component, path => path.endsWith(".css") ? {} : require(path));
const render = overview => renderToStaticMarkup(React.createElement(component.default, { storeId: "abc", overview }));
const settings = { store: "abc", source: "SUPPLIER_DIRECT", state: "CONFIGURED",
  offers: 2, destinations: 1, feeCents: 350, taxBps: 525 };
test("hidden for missing or stale access", () => {
  assert.equal(render(undefined), "");
  assert.equal(render({ ...settings, store: "def" }), "");
});
test("missing and malformed settings do not look configured", () => {
  assert.match(render({ store: "abc", state: "UNSET" }), /not been set up/);
  assert.match(render({ ...settings, offers: 0 }), /need review/);
});
test("shows the right source, shipping fee and tax", () => {
  assert.match(render(settings), /Vendor ships directly.*\$3\.50.*5\.25%/);
  assert.match(render({ ...settings, source: "WAREHOUSE", feeCents: 0 }), /Chop Chow warehouse.*\$0\.00/);
});
