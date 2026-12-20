'use strict'
const fs = require('node:fs')
const assert = require('node:assert/strict')
const { PNG } = require('pngjs')
const { checkSize } = require('../../mobile/ios-simulator.cjs')

// A successful MKDirections result alone does not mean the base map has drawn.
// Reject near-solid backgrounds even with the route overlay. Still review by eye.
function inspect(raw, group) {
  const size = checkSize(group, raw)
  const {width, height, data} = PNG.sync.read(raw)
  const bins = new Uint32Array(4096)
  let peak = 0, green = 0, pixels = 0
  const top = Math.floor(height * 0.23) * width * 4
  const bottom = Math.floor(height * 0.86) * width * 4
  for (let i = 0; i < data.length; i += 4) {
    assert.equal(data[i + 3], 255, 'Transparent pixel in simulator screenshot')
    if (i < top || i >= bottom) continue
    const r = data[i], g = data[i + 1], b = data[i + 2]
    const bin = (r >> 4) * 256 + (g >> 4) * 16 + (b >> 4)
    peak = Math.max(peak, ++bins[bin])
    if (r > 110 && g > 200 && b < 100) green++
    pixels++
  }
  assert(peak / pixels < 0.75, 'Base map appears blank')
  assert(green / pixels > 0.001, 'Route overlay is missing')
  return {width, height, data, size}
}

function pack(raw, group) {
  const image = inspect(raw, group)
  // No crop, resizing or compositing. Strip metadata and the unused alpha channel.
  const rgb = PNG.sync.write(image, {colorType: 2, inputColorType: 6})
  assert.equal(rgb[25], 2)
  assert.equal(checkSize(group, rgb), image.size)
  assert(PNG.sync.read(rgb).data.equals(image.data), 'Screenshot pixels changed')
  return rgb
}

if (require.main === module) {
  const [group, source, target] = process.argv.slice(2)
  const rgb = pack(fs.readFileSync(source), group)
  fs.writeFileSync(target, rgb, {flag: 'wx'})
  console.log('PASS opaque RGB and identical pixels for', group, checkSize(group, rgb))
}
module.exports = {inspect, pack}
