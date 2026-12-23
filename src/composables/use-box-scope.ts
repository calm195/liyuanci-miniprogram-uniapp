import { onMounted, onUnmounted, watch } from 'vue'
import { onHide, onShow } from '@dcloudio/uni-app'
import { session } from '@/utils/session'

// 页面首次展示可能早于子组件挂载。每次切页和换号都使旧的读写回调失效。
export function useBoxScope(
  show: () => void,
  clear: () => void,
  picking: () => boolean = () => false,
) {
  let visible = false
  let mounted = false
  let hidden = false
  let generation = 0
  function enter() {
    if (visible || !mounted || hidden) return
    visible = true
    show()
  }
  function leave() {
    if (!visible) return
    visible = false
    generation++
    clear()
  }
  onMounted(() => {
    mounted = true
    enter()
  })
  onShow(() => {
    hidden = false
    enter()
  })
  onHide(() => {
    hidden = true
    if (!picking()) leave()
  })
  onUnmounted(() => {
    mounted = false
    leave()
  })
  watch(
    () => session.getEpoch(),
    () => {
      const resume = visible
      leave()
      if (resume) enter()
    },
    { flush: 'sync' },
  )
  return {
    active: () => {
      const run = generation
      const epoch = session.getEpoch()
      return () => visible && run === generation && epoch === session.getEpoch()
    },
    visible: () => visible,
  }
}
