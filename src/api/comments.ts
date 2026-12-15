import { request } from '@/utils/request'
import type { ModuleConfig, NicknameState, Tags } from '@/types/whispers'

export type Domain = 'wish' | 'whisper' | 'guide'
export type Capabilities = Record<
  Domain,
  { read: number; write: number; min_write: number; reconcile: number }
>
export type Candidates = {
  profile_version: number
  profile_nickname?: string
  hide_identity_tags: boolean
  avatar_url?: string
  profile_tags?: Tags
  grade_dictionary: ModuleConfig['grade_dictionary']
  anonymous: { state: string; label?: string }
  semi: { state: string }
  named: { state: string; active?: NicknameState['active'] }
}
export const commentCapabilities = () =>
  request<Capabilities>({ url: '/me/comment-capabilities', silent: true })
export const commentIdentities = () =>
  request<Candidates>({ url: '/me/comment-identities', silent: true })
export const ownWishComment = (id: string) =>
  request<import('@/types/interactions').WishComment>({
    url: '/me/wish-comments/' + encodeURIComponent(id),
    silent: true,
  })
