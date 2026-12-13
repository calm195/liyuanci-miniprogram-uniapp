import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import * as markdown from '../src/utils/guide-markdown.ts'
import {
  guideRowFormat,
  guideRowInput,
  splitGuideParagraph,
} from '../src/utils/guide-block-editor.ts'
import { loadRuntime } from './support/page-runtime.ts'

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/guide-markdown-v8.json', import.meta.url), 'utf8'),
)
const sharedSource = new URL(
  '../../docs/contracts/community-optimization.v8.examples.json',
  import.meta.url,
)
const imageModule = () =>
  loadRuntime(readFileSync(new URL('../src/utils/guide-images.ts', import.meta.url), 'utf8'), {
    ...markdown,
    config: { apiBaseUrl: 'https://development.example/api/v1' },
    isAllowedApiBaseUrl: () => true,
  })

test('独立仓样例与 v8 共享契约一致', { skip: !existsSync(sharedSource) }, () => {
  const shared = JSON.parse(readFileSync(sharedSource, 'utf8'))
  const { version, ids, documents, limits } = shared
  const writes = shared.writes.filter(
    ({ response }: { response: { data: object } }) => 'saved_version' in response.data,
  )
  assert.deepEqual(fixture, { version, ids, documents, limits, writes })
})

test('攻略 Markdown 的编辑、回填与摘要使用三端共享样例', () => {
  for (const sample of fixture.documents) {
    const blocks = markdown.parseGuideBody(sample.source, sample.image_ids)
    assert.deepEqual(blocks, sample.expect.body_blocks, sample.id)
    assert.equal(markdown.serializeGuideBody(blocks), sample.expect.body, sample.id)
    assert.equal(markdown.guideExcerpt(blocks), sample.expect.excerpt, sample.id)
    assert.deepEqual(
      markdown.guideTail(blocks, sample.image_ids),
      sample.expect.tail_image_ids,
      sample.id,
    )
    assert.equal(markdown.guideProjection(blocks, sample.image_ids), true, sample.id)
    assert.equal(markdown.guideBodyMatchesProjection(sample.source, blocks, sample.image_ids), true)
    assert.equal(
      markdown.guideVisibleText(blocks.map(markdown.guideText).join('\n')),
      sample.expect.body_valid,
      sample.id,
    )
    if (sample.editor_text)
      assert.equal(markdown.guidePlainText(sample.editor_text), sample.expect.body, sample.id)
  }
  for (const { id, generate, image_ids, expect } of fixture.limits) {
    const text = generate
      ? (generate.prefix ?? '') + generate.repeat.repeat(generate.count) + (generate.suffix ?? '')
      : ''
    const title = generate?.field === 'title' ? text : ''
    const body = generate?.field === 'body' ? text : ''
    const expected = expect.save
      ? undefined
      : {
          error_code: expect.error_code,
          ...('block_index' in expect ? { block_index: expect.block_index } : {}),
          ...('image_position' in expect ? { image_position: expect.image_position } : {}),
        }
    assert.deepEqual(markdown.checkGuideDraft(title, body, image_ids), expected, id)
    if (expect.excerpt)
      assert.equal(markdown.guideExcerpt(markdown.parseGuideBody(body, image_ids)), expect.excerpt)
  }
  assert.equal(
    markdown.guideExcerpt([{ type: 'paragraph', spans: [{ text: '\ufeff正文', bold: false }] }]),
    '\ufeff正文',
  )
  assert.equal(markdown.checkGuideDraft('甲\t乙', '', [])?.error_code, 'GUIDE_MARKDOWN_INVALID')
  assert.equal(markdown.checkGuideDraft('😀'.repeat(120), 'a'.repeat(12000), []), undefined)
  assert.deepEqual(markdown.checkGuideDraft('', 'a'.repeat(12000) + '\n', []), {
    error_code: 'GUIDE_BODY_LIMIT',
    block_index: 1,
  })
  assert.deepEqual(markdown.checkGuideDraft('', '\n'.repeat(500), []), {
    error_code: 'GUIDE_BLOCK_LIMIT',
    block_index: 500,
  })
  const id = fixture.ids.A
  const reference = '![' + '😀'.repeat(120) + '](guide-image:' + id + ')'
  assert.equal(markdown.checkGuideDraft('', Array(30).fill(reference).join('\n'), [id]), undefined)
  assert.deepEqual(markdown.checkGuideDraft('', Array(31).fill(reference).join('\n'), [id]), {
    error_code: 'GUIDE_REFERENCE_LIMIT',
    block_index: 30,
    image_position: 0,
  })
  assert.deepEqual(
    markdown.checkGuideDraft('', '![' + '😀'.repeat(121) + '](guide-image:' + id + ')', [id]),
    { error_code: 'GUIDE_CAPTION_LIMIT', block_index: 0, image_position: 0 },
  )
})

test('保留合法 Markdown 源文，按块语义核对相邻加粗、换行和空白', () => {
  const a = fixture.ids.A
  const source = ' **甲****乙**\r\n![](guide-image:' + a + ')\r\n\\*正文\\* '
  const projected = markdown.parseGuideBody(' **甲乙**\n![](guide-image:' + a + ')\n\\*正文\\* ', [
    a,
  ])
  assert.equal(markdown.guideBodyMatchesProjection(source, projected, [a]), true)
  assert.equal(markdown.guideBodyMatchesProjection(source, projected.slice(1), [a]), false)
  assert.equal(markdown.guideBodyMatchesProjection(source, projected, []), false)
  assert.equal(markdown.guideBodyMatchesProjection(source.trim(), projected, [a]), false)
})

test('同文与表情的插图位置使用选区偏移，格式变化保留文字', () => {
  const [line] = markdown.parseGuideBody('甲😀甲', [])
  assert.deepEqual(
    splitGuideParagraph(line!, 3).map((block) => block && markdown.guideText(block)),
    ['甲😀', '甲'],
  )
  assert.equal(markdown.serializeGuideBody([guideRowFormat(line!, 'bold', 1, 3)]), '甲**😀**甲')
  const [step] = markdown.parseGuideBody('1. 从这里', [])
  assert.equal(markdown.serializeGuideBody(guideRowInput(step!, '从这里\n')), '1. 从这里\n2. ')
  const [emptyStep] = markdown.parseGuideBody('1. ', [])
  assert.equal(markdown.serializeGuideBody(guideRowInput(emptyStep!, '\n')), '')
  assert.equal(
    markdown.serializeGuideBody(guideRowInput(line!, '<img>\n![](file:///fake)')),
    '\\<img\\>\n\\!\\[\\]\\(file:///fake\\)',
  )
})

test('下载严格使用当前攻略范围、图片、规格和原始清单', async () => {
  const { guideImageUrl } = await imageModule()
  const { A, B, guide } = fixture.ids
  const owner = { kind: 'owner' }
  const reader = { kind: 'public', guideId: guide }
  const path = '/api/v1/guide-images/' + A + '/preview'
  assert.equal(
    guideImageUrl({ id: A, preview_url: path }, 'preview', owner, [A]),
    'https://development.example' + path,
  )
  const url = path + '?guide_id=' + guide
  assert.equal(
    guideImageUrl({ id: A, preview_url: url }, 'preview', reader, [A, B]),
    'https://development.example' + url,
  )
  for (const value of [
    path,
    url + '&x=1',
    url + '#x',
    url.replace(A, B),
    url.replace('/preview', '/original'),
    'https://development.example' + url,
    url.replace(/-/g, '%2D'),
  ])
    assert.equal(guideImageUrl({ id: A, preview_url: value }, 'preview', reader, [A, B]), '', value)
  assert.equal(guideImageUrl({ id: A, preview_url: url }, 'preview', reader, [B]), '')
})

test('保存核实比对协议样例中当前版本、原保存版本和内容', async () => {
  const images = await imageModule()
  const { guideSaveResult } = await loadRuntime(
    readFileSync(new URL('../src/utils/guide-commands.ts', import.meta.url), 'utf8'),
    { ...markdown, ...images },
  )
  for (const sample of fixture.writes.filter(
    (item: { response: { data: object } }) => 'saved_version' in item.response.data,
  )) {
    const { input, response, key, intent } = sample
    const action = {
      action: 'save',
      key,
      id: sample.method === 'POST' ? '' : fixture.ids.guide,
      version: input.expected_version,
      submitAfter: intent === 'submit',
      ready: true,
      input: { ...input, title: markdown.guideTitle(input.title) },
    }
    const conflict = response.data.saved_version !== response.data.version
    assert.equal(guideSaveResult(action, response.data), conflict ? 'conflict' : 'saved', sample.id)
    assert.equal(
      guideSaveResult(action, { ...response.data, saved_version: undefined }),
      'unknown',
      sample.id,
    )
    assert.equal(
      guideSaveResult(action, { ...response.data, submit_blockers: undefined }),
      'unknown',
      sample.id,
    )
  }
})
