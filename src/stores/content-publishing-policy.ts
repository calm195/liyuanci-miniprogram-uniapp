import { ref } from 'vue'
import { defineStore } from 'pinia'
import { config } from '@/config'
import { request, RequestError } from '@/utils/request'

type PublishingPolicy = {
  version: number
  whisper_requires_verification: boolean
  wish_requires_verification: boolean
  comment_requires_verification: boolean
  guide_requires_verification?: boolean
}

const defaults = {
  whisper_requires_verification: true,
  wish_requires_verification: true,
  comment_requires_verification: false,
  guide_requires_verification: false,
}

export const useContentPublishingPolicyStore = defineStore('contentPublishingPolicy', () => {
  const current = ref<PublishingPolicy | null>(null)
  let reading: Promise<void> | undefined

  function requiresVerification(kind: 'whisper' | 'wish' | 'comment' | 'guide') {
    const key = `${kind}_requires_verification` as const
    return current.value?.[key] ?? defaults[key]
  }

  function refresh() {
    if (config.useMock) return Promise.resolve()
    if (reading) return reading
    reading = request<PublishingPolicy>({
      url: '/content-publishing-policy?version=2',
      method: 'GET',
      auth: false,
      publicRead: true,
      silent: true,
    })
      .then((result) => {
        if (
          !result ||
          !Number.isSafeInteger(result.version) ||
          result.version < 1 ||
          typeof result.whisper_requires_verification !== 'boolean' ||
          typeof result.wish_requires_verification !== 'boolean' ||
          typeof result.comment_requires_verification !== 'boolean' ||
          (result.guide_requires_verification !== undefined &&
            typeof result.guide_requires_verification !== 'boolean')
        )
          return
        current.value = result
      })
      .catch((failure: unknown) => {
        // 回退到旧服务时采用原有规则。短暂读取失败保留上次明确的策略。
        if (failure instanceof RequestError && failure.statusCode === 404) current.value = null
      })
      .finally(() => {
        reading = undefined
      })
    return reading
  }

  return { current, requiresVerification, refresh }
})
