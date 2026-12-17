import { readFileSync } from 'node:fs'
import { loadRuntime } from './page-runtime.ts'
import { matchesResourceSchema, resourceId } from '../../src/utils/resource-schema.ts'
import { learningCommentStatuses } from '../../src/types/learning-comments.ts'
import * as commentUtils from '../../src/utils/learning-comments.ts'
import { whisperOperations, whisperSchemas } from '../../src/utils/whispers-contract-extensions.ts'
import { matchesSchema } from '../../src/utils/whispers-schema.ts'
import { contentSafetyMessage } from '../../src/utils/content-safety.ts'

// 本地联验只替换微信网络传输和临时学生会话。生产适配器、封装校验和业务解析按原样执行。
export async function liveExperienceApi(apiBaseUrl: string, bearer: string) {
  if (!/^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/api\/v1$/.test(apiBaseUrl))
    throw new Error('联验仅允许本机临时服务。')
  let token = bearer,
    epoch = 1
  const session = {
    getToken: () => token,
    getEpoch: () => epoch,
    clear: () => {
      epoch++
      token = ''
    },
  }
  const calls: { method: string; path: string; status: number }[] = []
  const uni = {
    $emit: () => {},
    async request(options: {
      url: string
      method?: string
      header: Record<string, string>
      data?: unknown
      success: (response: unknown) => void
      fail: (error: unknown) => void
    }) {
      try {
        const method = options.method || 'GET'
        const result = await fetch(options.url, {
          method,
          headers: options.header,
          redirect: 'error',
          body: options.data === undefined ? undefined : JSON.stringify(options.data),
          signal: AbortSignal.timeout(15000),
        })
        calls.push({ method, path: new URL(options.url).pathname, status: result.status })
        const body = await result.text()
        const header: Record<string, string> = {}
        result.headers.forEach((value, key) => {
          header[key] = value
        })
        options.success({ statusCode: result.status, header, data: body ? JSON.parse(body) : null })
      } catch {
        options.fail({ errMsg: 'request:fail' })
      }
    },
  }
  const read = (file: string) =>
    readFileSync(new URL('../../src/' + file + '.ts', import.meta.url), 'utf8')
  const { request, RequestError } = await loadRuntime(read('utils/request'), {
    config: { apiBaseUrl, isDev: true, useMock: false },
    session,
    uni,
    contentSafetyMessage,
  })
  const common = { request, RequestError, session }
  const modules = await Promise.all(
    ['comments', 'events', 'safety', 'deletion', 'learning-comments', 'whispers'].map((name) =>
      loadRuntime(read('api/' + name), {
        ...common,
        matchesResourceSchema,
        resourceId,
        learningCommentStatuses,
        ...commentUtils,
        whisperOperations,
        whisperSchemas,
        matchesSchema,
      }),
    ),
  )
  return { calls, request, ...Object.assign({}, ...modules) }
}
