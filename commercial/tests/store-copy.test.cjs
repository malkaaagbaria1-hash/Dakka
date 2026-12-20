'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {validateKeywords, drafts} = require('./store-copy.cjs')

test('both shipping drafts fit their localized keyword byte budgets', () => {
  for (const lang of ['HE','EN']) validateKeywords(drafts[lang].keywords)
})

test('count UTF-8 bytes including separators at the Apple boundary', () => {
  validateKeywords('א'.repeat(50))
  assert.throws(() => validateKeywords('א'.repeat(25) + ',' + 'ב'.repeat(25)), /100 UTF-8 bytes/)
  assert.throws(() => validateKeywords('משלוחים,שליחים,שיבוץ,מעקב,מסעדות,שליח,הזמנות,ניהול משלוחים,מסירה'), /100 UTF-8 bytes/)
})

test('empty, short and duplicate terms are rejected', () => {
  for (const list of ['test,', 'test,אב', 'test, TEST', 'משלוח,משלוח']) {
    assert.throws(() => validateKeywords(list))
  }
})
