/// <reference lib="dom" />
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { setupClient } from '../../../flowx/tests/dom.ts'
import { waitFor } from '../../../flowx/tests/helpers.ts'

test('language changes update navigation, presets and node metadata without clearing a search', async t => {
  const start = setupClient(t)
  t.mock.method(globalThis, 'fetch', async () => Response.json({}))
  const kernel = await start(['ui-shell', {
    name: 'flowx-city-weather', url: new URL('../client.js', import.meta.url).href,
  }], { locale: 'en', lastPage: 'city-weather' })
  const locale = kernel.get('locale')
  const title = () => document.querySelector('[data-nav=city-weather] .fx-nav-item-label')!.textContent
  const input = document.querySelector<HTMLInputElement>('.cw-side input')!
  input.value = 'Hangzhou'
  await waitFor(() => document.querySelector('.cw-page h2'))
  assert.equal(title(), 'Weather')
  assert.equal(document.querySelector('.cw-choices button')!.textContent, 'Beijing')
  assert.equal(locale.translator('flowx-city-weather')('查询城市天气'), 'City weather')
  const manifest = JSON.parse(readFileSync(new URL('../plugin.json', import.meta.url), 'utf8'))
  assert.match(locale.translator(manifest.name)(manifest.description), /seven-day forecast/)
  await locale.set('zh')
  assert.equal(title(), '天气')
  assert.equal(document.querySelector('.cw-page h2')!.textContent, '先绑定一座城市')
  assert.equal(document.querySelector('.cw-choices button')!.textContent, '北京')
  assert.equal(document.querySelector('.cw-side input'), input)
  assert.equal(input.value, 'Hangzhou')
  assert.equal(locale.translator('flowx-city-weather')('查询城市天气'), '查询城市天气')
})
