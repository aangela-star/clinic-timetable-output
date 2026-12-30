// Offline, simulated cross-origin signage frame. No calls to FarBar or production.
const {chromium} = require(process.env.MANUAL_PUBLISH_PLAYWRIGHT || 'playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
;(async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({viewport:{width:1080,height:1920}})
    await page.clock.install()
    const samples = process.argv.slice(2).map(file => fs.readFileSync(file))
    if (!samples.length) {
      for (const color of ['red','blue']) {
        await page.setContent('<body style="background:'+color+'">')
        samples.push(await page.screenshot({clip:{x:0,y:0,width:992,height:1402}}))
      }
    }
    let version = 0
    const requests = []
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.hostname === 'player.test') return route.fulfill({contentType:'text/html',
        body:'<iframe style="position:fixed;inset:0;width:100%;height:100%;border:none" src="https://display.test/farbar-display.html'+url.search+'"></iframe>'})
      if (url.pathname === '/farbar-display.html') return route.fulfill({path:path.join(__dirname,'../farbar-display.html')})
      if (url.pathname !== '/api/publish-image') return route.abort()
      requests.push(url.search)
      return route.fulfill(version < 0 ? {status:404} : {contentType:'image/png',body:samples[version]})
    })
    await page.goto('https://player.test/?clinic=bad')
    const frame = page.frameLocator('iframe')
    await frame.getByText('請指定門診表院別').waitFor()
    assert.equal(requests.length,0)
    await page.goto('https://player.test/?clinic=jin')
    const img = frame.locator('img')
    await img.waitFor()
    const before = await page.screenshot({clip:{x:0,y:200,width:1080,height:1500}})
    for (const [width,height] of [[1080,1920],[540,828],[1080,1401]]) {
      await page.setViewportSize({width,height})
      assert.deepEqual(await img.evaluate(e=>[e.clientWidth,e.clientHeight,getComputedStyle(e).objectFit]),[width,height,'contain'])
    }
    await page.setViewportSize({width:1080,height:1920})
    version = -1
    await page.clock.fastForward(300001)
    await frame.locator('aside').waitFor()
    assert.equal(await img.count(),1)
    version = 1
    await page.clock.fastForward(30001)
    await frame.locator('aside').waitFor({state:'hidden'})
    assert.notDeepEqual(await page.screenshot({clip:{x:0,y:200,width:1080,height:1500}}),before)
    assert.deepEqual(requests,Array(3).fill('?channel=jinan-website'))
    await page.goto('https://player.test/?clinic=yi')
    await img.waitFor()
    assert.equal(await frame.locator('header').innerText(),'毅安診所｜雙院門診時間')
    assert.equal(requests.at(-1),'?channel=yian-website')
    console.log('PASS sizing, refresh, 404 fallback, recovery, clinic routing')
  } finally { await browser.close() }
})()
