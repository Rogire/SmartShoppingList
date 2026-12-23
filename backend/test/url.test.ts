import assert from 'node:assert/strict'
import test from 'node:test'

import { safeHttpUrl } from '../src/url.ts'

test('safeHttpUrl accepts public HTTP(S) URLs', () => {
  const result = safeHttpUrl('https://loja.exemplo/produto/123')
  assert.equal(result?.href, 'https://loja.exemplo/produto/123')
})

test('safeHttpUrl rejects non-HTTP schemes', () => {
  assert.equal(safeHttpUrl('file:///etc/passwd'), null)
  assert.equal(safeHttpUrl('javascript:alert(1)'), null)
  assert.equal(safeHttpUrl('ftp://loja.exemplo/produto/123'), null)
})

test('safeHttpUrl rejects localhost, private IPs and cloud metadata endpoints', () => {
  for (const value of [
    'http://localhost:3001/api/extract',
    'http://127.0.0.1/',
    'http://[::1]/',
    'http://192.168.1.10/',
    'http://10.0.0.5/',
    'http://172.16.0.2/',
    'http://169.254.169.254/latest/meta-data/',
    'http://0.0.0.0/',
  ]) {
    assert.equal(safeHttpUrl(value), null, value)
  }
})

test('safeHttpUrl rejects URLs with embedded credentials', () => {
  assert.equal(
    safeHttpUrl('https://user:password@loja.exemplo/produto/123'),
    null,
  )
})