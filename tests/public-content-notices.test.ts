import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { compile, createSSRApp } from 'vue'
import { parse } from 'vue/compiler-sfc'
import { renderToString } from 'vue/server-renderer'

test('故事和悄悄话的实际模板只渲染一次有效提示，当前版本人工通过后连提示容器一起移除', async () => {
  for (const [file, noticeClass] of [
    ['PublicContent', 'content-notices'],
    ['WhisperContent', 'ui-state'],
  ] as const) {
    const source = readFileSync(
      new URL('../src/components/' + file + '.vue', import.meta.url),
      'utf8',
    )
    const template = parse(source).descriptor.template!.content
    const render = compile(template, { isCustomElement: () => true })
    async function renderNotice(notice_text: string | null) {
      return renderToString(
        createSSRApp({
          render,
          setup: () => ({
            content: { school_related: true, notice_text, body: '公开内容', title: '合成标题' },
            compact: true,
            readOnly: true,
            kind: 'story',
            range: 1,
            preview: true,
            feed: true,
            linkedTags: true,
            article: { title: '合成标题', body: '公开内容', tags: [] },
            displayedBody: '公开内容',
            storyFeed: false,
            topics: [],
          }),
        }),
      )
    }
    const before = await renderNotice('未经证实')
    assert.equal(before.split('未经证实').length - 1, 1, file)
    assert.ok(before.includes(noticeClass), file)
    const reviewed = await renderNotice(file === 'PublicContent' ? '' : null)
    assert.ok(!reviewed.includes('未经证实') && !reviewed.includes(noticeClass), file)
  }
})
