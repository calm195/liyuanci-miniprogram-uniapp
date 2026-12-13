import { ref, shallowRef, watch } from 'vue'
import { onHide, onPullDownRefresh, onShow, onUnload } from '@dcloudio/uni-app'
import type { GuidePage } from '@/api/guides'
import { session } from '@/utils/session'
import { mergeLocated } from '@/composables/use-comment-location'

export function useGuideList<T extends { id: string }>(
  read: (cursor?: string) => Promise<GuidePage<T>>,
  canRead: () => boolean = () => true,
) {
  const items = shallowRef<T[]>([])
  const error = ref('')
  const busy = ref(false)
  const cursor = ref<string>()
  let generation = 0
  let visible = false

  async function load(more = false) {
    if (!visible || !canRead() || (more && (busy.value || !cursor.value))) return
    const here = ++generation
    const epoch = session.getEpoch()
    busy.value = true
    error.value = ''
    try {
      const page = await read(more ? cursor.value : undefined)
      if (here !== generation || epoch !== session.getEpoch()) return
      if (more && page.next_cursor === cursor.value) throw new Error('分页位置未更新。')
      items.value = mergeLocated(more ? items.value : [], page.items)
      cursor.value = page.next_cursor || undefined
    } catch {
      if (here === generation && epoch === session.getEpoch())
        error.value = '暂时无法读取攻略，请重试。'
    } finally {
      if (here === generation) busy.value = false
    }
  }

  function clear() {
    generation++
    items.value = []
    busy.value = false
    error.value = ''
    cursor.value = undefined
  }
  watch(
    () => session.getEpoch(),
    () => {
      clear()
      void load()
    },
  )
  onShow(() => {
    visible = true
    void load()
  })
  function leave() {
    visible = false
    clear()
  }
  onHide(leave)
  onUnload(leave)
  onPullDownRefresh(async () => {
    try {
      await load()
    } finally {
      uni.stopPullDownRefresh()
    }
  })
  return { items, error, busy, cursor, load, clear }
}
