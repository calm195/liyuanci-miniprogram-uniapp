import { RequestError, request } from '@/utils/request'
import { isPublicContent } from '@/utils/story'
import { matchesSchema } from '@/utils/whispers-schema'
import { whisperSchemas } from '@/utils/whispers-contract-extensions'
import type { HotContentKind } from '@/types/content'
import type { WishPublicContent } from '@/types/wish'
import type { PublicPost } from '@/types/whispers'

export type HotContentEntry =
  | { id: string; kind: 'wish'; content: WishPublicContent }
  | { id: string; kind: 'whisper'; content: PublicPost }

export async function listHotContent(kind: HotContentKind): Promise<HotContentEntry[]> {
  const result = await request<{ items: unknown[] }>({
    url: '/content/hot?kind=' + kind,
    publicRead: true,
    silent: true,
  })
  const items = result?.items
  if (Array.isArray(items) && items.length <= 10) {
    if (kind === 'wish' && items.every((item) => isPublicContent(item as WishPublicContent))) {
      return (items as WishPublicContent[]).map((content) => ({ id: content.id, kind, content }))
    }
    if (
      kind === 'whisper' &&
      items.every((item) =>
        matchesSchema({ $ref: '#/components/schemas/PublicPost' }, item, whisperSchemas),
      )
    ) {
      return (items as PublicPost[]).map((content) => ({ id: content.id, kind, content }))
    }
  }
  throw new RequestError('热点榜返回格式不符合约定，请刷新后重试', -3)
}
