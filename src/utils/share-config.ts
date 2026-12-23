export const sections = {
  wish: { name: '心愿广场', icon: 'fish', text: '找搭子、发心愿，回应同学的期待' },
  whisper: { name: '悄悄话', icon: 'chat', text: '说说心事，给彼此一个抱抱' },
  guide: { name: '校园攻略', icon: 'book', text: '看同学整理的生活与学习经验' },
  story: { name: '还愿墙', icon: 'heart', text: '读一读心愿实现后的故事' },
}
type Section = keyof typeof sections
type Scene = Section | 'brand' | 'box'
export type ShareConfig = {
  schema: 1
  revision: number
  slogan: string
  intro: string
  home_label: string
  native_title: string
  native_cover: 'hero' | 'builtin'
  hero: { builtin?: 'pond' | 'pavilion'; image_asset_id?: string }
  sections: { key: Section; enabled: boolean; description?: string }[]
  posters: Record<Scene, boolean>
  excerpts: Record<'wish' | 'story', boolean>
}
const keys = Object.keys(sections) as Section[]
export const defaultShare: ShareConfig = {
  schema: 1,
  revision: 0,
  slogan: '在校园里，遇见同路人',
  intro: '找个搭子、说说心事，读一篇同学写的校园攻略。',
  home_label: '进入鲤愿池',
  hero: { builtin: 'pond' },
  native_title: '鲤愿池 · 在校园里，遇见同路人',
  native_cover: 'hero',
  sections: keys.map((key) => ({ key, enabled: true, description: sections[key].text })),
  posters: { brand: true, wish: true, box: true, story: true, guide: true, whisper: true },
  excerpts: { wish: false, story: false },
}
function record(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}
function line(v: unknown, max: number) {
  return (
    typeof v === 'string' &&
    Array.from(v).length <= max &&
    !!v.trim() &&
    v.trim() === v &&
    !/[<>{}\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/u.test(v) &&
    !Array.from(v).some((ch) => ch.charCodeAt(0) < 32) &&
    !/(?:[a-z][a-z0-9+.-]*:\/\/|www\.|(?:[a-z0-9-]+\.)+[a-z]{2,}\b|(?:\d{1,3}\.){3}\d{1,3}|javascript:|data:)/i.test(
      v,
    )
  )
}
function flags(v: unknown, expected: object) {
  return (
    record(v) &&
    Object.keys(v).length === Object.keys(expected).length &&
    Object.keys(expected).every((k) => typeof v[k] === 'boolean')
  )
}
export function validShareConfig(v: unknown): v is ShareConfig {
  if (
    !record(v) ||
    Object.keys(v).some((k) => !Object.prototype.hasOwnProperty.call(defaultShare, k)) ||
    v.schema !== 1 ||
    typeof v.revision !== 'number' ||
    !Number.isSafeInteger(v.revision) ||
    v.revision < 0 ||
    !line(v.slogan, 16) ||
    !line(v.intro, 48) ||
    !line(v.home_label, 10) ||
    !line(v.native_title, 32) ||
    (v.native_cover !== 'hero' && v.native_cover !== 'builtin') ||
    !record(v.hero) ||
    Object.keys(v.hero).length !== 1 ||
    !flags(v.posters, defaultShare.posters) ||
    !flags(v.excerpts, defaultShare.excerpts)
  )
    return false
  const h = v.hero
  if (
    h.builtin !== 'pond' &&
    h.builtin !== 'pavilion' &&
    !(
      typeof h.image_asset_id === 'string' &&
      (['koi', 'pavilion', 'home-hero-original'].includes(h.image_asset_id) ||
        /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(h.image_asset_id))
    )
  )
    return false
  const items: unknown[] = Array.isArray(v.sections) ? v.sections : []
  return (
    items.length === 4 &&
    items.every(
      (a) =>
        record(a) &&
        typeof a.enabled === 'boolean' &&
        Object.keys(a).every((k) => k === 'key' || k === 'description' || k === 'enabled') &&
        (a.enabled ? line(a.description, 24) : a.description === undefined),
    ) &&
    items.some((a) => record(a) && a.enabled) &&
    keys.every((k) => items.some((a) => record(a) && a.key === k))
  )
}
export function shareDirectory(v: ShareConfig) {
  return v.sections
    .filter((s) => s.enabled)
    .map((s) => ({ ...sections[s.key], key: s.key, text: s.description || sections[s.key].text }))
}
