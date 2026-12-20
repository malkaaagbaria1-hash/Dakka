'use strict'
const assert = require('node:assert/strict')
const test = require('node:test')
const { PNG } = require('pngjs')
const { pack } = require('./check.cjs')

// In-memory pixel patterns only. Never exported as app evidence.
function fixture(flat, line, alpha = 255) {
  const image = new PNG({width: 1206, height: 2622})
  for (let i = 0; i < image.data.length; i += 4) {
    const x = (i / 4) % image.width
    const color = line && x < 12 ? 0xaaff14ff : flat || x < 600 ? 0x282a2bff : 0x535781ff
    image.data.writeUInt32BE(color, i)
  }
  image.data[3] = alpha
  return PNG.sync.write(image)
}
test('reject a line over an empty map', () =>
  assert.throws(() => pack(fixture(true, true), 'medium'), /blank/))
test('reject missing line and transparent pixels', () => {
  assert.throws(() => pack(fixture(false, false), 'medium'), /missing/)
  assert.throws(() => pack(fixture(false, true, 0), 'medium'), /Transparent/)
})
test('preserve all pixels and reject the wrong group', () => {
  const raw = fixture(false,true)
  assert.equal(pack(raw, 'medium')[25], 2)
  assert.throws(() => pack(raw, 'large'), /Unexpected/)
})
