const assert = require("node:assert/strict");
const test = require("node:test");
const serialize = require("serialize-javascript");

test("function bodies cannot emit a literal closing script tag", () => {
  const source =
    "function f(x){ return x</script=+/ + '</script><img src=x onerror=alert(1)>' }";
  const fn = new Function("return " + source)();
  const output = serialize({ h: fn });
  assert.doesNotMatch(output, /<\/script(?:[\t\n\f\r />])/i);
  const restored = new Function("return (" + output + ")")();
  assert.equal(restored.h(1), fn(1));
});

test("JSON data remains safe to embed and round-trips", () => {
  const value = { message: "</script><img src=x onerror=alert(1)>" };
  const output = serialize(value, { isJSON: true });
  assert.doesNotMatch(output, /<\/script/i);
  assert.deepEqual(JSON.parse(output), value);
});