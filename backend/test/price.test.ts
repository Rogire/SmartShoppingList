import assert from 'node:assert/strict'
import test from 'node:test'

import { parsePrice } from '../src/price.ts'

test('parsePrice converts Brazilian currency formatting to a number', () => {
  assert.equal(parsePrice('R$ 1.299,00'), 1299)
})

test('parsePrice accepts international separator formatting', () => {
  assert.equal(parsePrice('1,299.00'), 1299)
})

test('parsePrice ignores installment counts when a currency marker exists', () => {
  assert.equal(parsePrice('12x de R$ 10,00'), 10)
})

test('parsePrice returns null when there is no usable amount', () => {
  assert.equal(parsePrice('sem valor'), null)
})