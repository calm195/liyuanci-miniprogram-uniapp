import { request } from '@/utils/request'

export type BannerTarget =
  | { kind: 'event'; event_id: string }
  | { kind: 'article'; article_url: string }
  | { kind: 'profile'; original_id: string }

export type HomeBanner = {
  id: string
  version: number
  title: string
  image_url: string
  target: BannerTarget
}

export type HomeHeroCrop = { x: number; y: number; scale: number }

export type HomeHero = {
  version: number
  image_url: string
  kicker: string
  title: string
  subtitle: string
  crop?: HomeHeroCrop
}

export type CollectionEvent = {
  id: string
  title: string
  intro: string
  mode: 'internal' | 'external' | 'info'
  opens_at: string
  closes_at: string
  version: number
  phase: 'upcoming' | 'open' | 'closed' | 'paused' | 'unavailable'
  can_submit: boolean
  external_url?: string
}

export type SubmissionInput = { title: string; body: string }

export type EventSubmission = SubmissionInput & {
  id: string
  event_id: string
  receipt_no: string
  accepted_at: string
  event_title_at_accept: string
  status: 'pending' | 'processing' | 'accepted' | 'rejected'
  version: number
}

const eventPath = (id: string) => '/events/' + encodeURIComponent(id)
export const getHomeBanners = () =>
  request<{ items: HomeBanner[] }>({ url: '/home/banners', publicRead: true, silent: true })

function cropInRange(value: number | undefined, min: number, max: number) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

export async function getHomeHero(): Promise<HomeHero | null> {
  const result = await request<unknown>({ url: '/home/hero', publicRead: true, silent: true })
  if (!result || typeof result !== 'object' || !('mode' in result) || result.mode !== 'custom')
    return null
  const { version, image_url, kicker, title, subtitle, crop } = result as Partial<HomeHero>
  if (
    typeof version !== 'number' ||
    !Number.isSafeInteger(version) ||
    version < 1 ||
    typeof image_url !== 'string' ||
    !/^\/(api\/v1\/)?home\/banner-assets\/[a-z0-9_-]+$/i.test(image_url) ||
    typeof kicker !== 'string' ||
    !kicker.trim() ||
    typeof title !== 'string' ||
    !title.trim() ||
    typeof subtitle !== 'string' ||
    !subtitle.trim()
  )
    return null
  const adjusted =
    crop &&
    cropInRange(crop.x, 0, 100) &&
    cropInRange(crop.y, 0, 100) &&
    cropInRange(crop.scale, 1, 3)
  return { version, image_url, kicker, title, subtitle, ...(adjusted ? { crop } : {}) }
}
export const getHomeBanner = (id: string) =>
  request<HomeBanner>({
    url: '/home/banners/' + encodeURIComponent(id),
    publicRead: true,
    silent: true,
  })
export const getCollectionEvent = (id: string) =>
  request<CollectionEvent>({ url: eventPath(id), publicRead: true, silent: true })
export const getExternalTarget = (id: string) =>
  request<CollectionEvent>({
    url: eventPath(id) + '/external-target',
    publicRead: true,
    silent: true,
  })
export const submitEvent = (id: string, data: SubmissionInput, key: string) =>
  request<EventSubmission>({
    url: eventPath(id) + '/submissions',
    method: 'POST',
    data,
    header: { 'Idempotency-Key': key },
    silent: true,
  })
export const listMyEventSubmissions = (cursor?: string | null) =>
  request<{ items: EventSubmission[]; next_cursor?: string | null }>({
    url: '/me/event-submissions?limit=20' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
    silent: true,
  })
export const getMyEventSubmission = (id: string) =>
  request<EventSubmission>({
    url: '/me/event-submissions/' + encodeURIComponent(id),
    silent: true,
  })
