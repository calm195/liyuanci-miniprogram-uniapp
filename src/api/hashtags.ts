import { request, RequestError } from '@/utils/request'
import { matchesResourceSchema } from '@/utils/resource-schema'
import type { ResourceSchema } from '@/utils/resource-schema'
import type { HashtagItem } from '@/utils/hashtags'
const pageSchema: ResourceSchema = {
  type: 'object',
  required: ['items', 'next_cursor'],
  additionalProperties: false,
  properties: {
    next_cursor: { oneOf: [{ type: 'string', minLength: 1 }, { type: 'null' }] },
    items: {
      type: 'array',
      maxItems: 20,
      items: {
        type: 'object',
        required: ['kind', 'id', 'title', 'summary', 'author_label', 'published_at'],
        additionalProperties: false,
        properties: {
          kind: { enum: ['wish', 'whisper', 'story'] },
          id: { type: 'string', format: 'uuid' },
          title: { type: 'string' },
          summary: { type: 'string' },
          author_label: { type: 'string' },
          published_at: { type: 'string' },
        },
      },
    },
  },
}
export async function listHashtags(tag: string, cursor?: string) {
  const data = await request<unknown>({
    url:
      '/content/hashtags?tag=' +
      encodeURIComponent(tag) +
      '&limit=20' +
      (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
    publicRead: true,
    silent: true,
  })
  if (!matchesResourceSchema(pageSchema, data, {}))
    throw new RequestError('话题列表格式异常，请重新读取。', -3)
  const page = data as { items: HashtagItem[]; next_cursor: string | null }
  if (page.items.some((item) => !Number.isFinite(Date.parse(item.published_at))))
    throw new RequestError('话题公开时间异常，请重新读取。', -3)
  return page
}
