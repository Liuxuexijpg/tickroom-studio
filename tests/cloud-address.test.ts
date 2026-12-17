import test from 'node:test'
import assert from 'node:assert/strict'
import { cloudAddress } from '../src/domain/cloudAddress.ts'
test('独立云窗口仅接受无凭据的 HTTPS 站点根地址', () => {
  assert.equal(cloudAddress('https://example.org/'), 'https://example.org')
  assert.equal(cloudAddress('https://192.0.2.1:8443'), 'https://192.0.2.1:8443')
  for (const value of [
    'http://example.org',
    'https://user@host',
    'https://host/#secret',
    'https://host?q',
    'https://host/app',
    'file:///home',
    'https://host\\other',
    'https://host/../',
    'https://',
  ])
    assert.throws(() => cloudAddress(value))
})
