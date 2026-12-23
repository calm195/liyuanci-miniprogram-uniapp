import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { contentSafetyMessage } from '../../src/utils/content-safety.ts'
import * as imageUpload from '../../src/utils/image-upload.ts'
import * as feedRound from '../../src/utils/feed-round.ts'
import { canExpandReplies, mergePublicComments } from '../../src/utils/comment-order.ts'
import * as operationFeedback from '../../src/utils/operation-feedback.ts'

// 执行实际页面脚本及API适配器，仅替换平台、会话与传输边界。
export async function loadRuntime(source: string, context: Record<string, unknown>) {
  if (source.includes("from '@/composables/use-content-draft'") && !context.useContentDraft) {
    const drafts = await loadRuntime(
      readFileSync(new URL('../../src/composables/use-content-draft.ts', import.meta.url), 'utf8'),
      { config: context.config, session: context.session, storage: context.draftStorage },
    )
    context = { useContentDraft: drafts.useContentDraft, ...context }
  }
  if (source.includes("from '@/utils/share-poster'")) {
    const helpers = await loadRuntime(
      readFileSync(new URL('../../src/utils/share-poster.ts', import.meta.url), 'utf8'),
      { uni: context.uni, wx: context.wx },
    )
    context = { ...helpers, ...context }
  }
  if (
    source.includes('const recovery = useWishCommentCommands()') &&
    !context.useWishCommentCommands
  ) {
    const { createPinia, defineStore } = await import('pinia')
    const module = await loadRuntime(
      readFileSync(new URL('../../src/stores/wish-comment-commands.ts', import.meta.url), 'utf8'),
      { defineStore, session: context.session, useUserStore: context.useUserStore },
    )
    const store = module.useWishCommentCommands(createPinia())
    context.useWishCommentCommands = () => store
  }
  if (source.includes("from '@/composables/use-comment-location'") && !context.useCommentLocation) {
    const location = await loadRuntime(
      readFileSync(
        new URL('../../src/composables/use-comment-location.ts', import.meta.url),
        'utf8',
      ),
      {
        session: context.session,
        request: context.request ?? (async () => ({ state: 'pending' })),
        RequestError: context.RequestError ?? Error,
        uni: context.uni,
      },
    )
    context = { ...location, ...context }
  }
  if (source.includes("from '@/stores/comment-recovery'") && !context.useCommentRecovery) {
    const { createPinia, defineStore } = await import('pinia')
    const module = await loadRuntime(
      readFileSync(new URL('../../src/stores/comment-recovery.ts', import.meta.url), 'utf8'),
      { defineStore, session: context.session },
    )
    const store = module.useCommentRecovery(createPinia())
    context = { useCommentRecovery: () => store, ...context }
  }
  context = {
    ...(source.includes("from '@/api/share'")
      ? { restoreBrand: () => {}, pauseShareRefresh: () => {}, refreshShareConfig: async () => {} }
      : {}),
    ...(source.includes("from '@/utils/operation-feedback'") ? operationFeedback : {}),
    ...(source.includes("from '@/utils/feed-round'") ? feedRound : {}),
    ...(source.includes("from '@/utils/comment-order'")
      ? { canExpandReplies, mergePublicComments }
      : {}),
    ...(source.includes('const whispers = useWhispersStore()') && !context.useWhispersStore
      ? {
          useWhispersStore: () => ({ loadAnonymousName: async () => {} }),
          session: { getEpoch: () => 1, getToken: () => '' },
        }
      : {}),
    ...(source.includes('import { contentSafetyMessage }') ? { contentSafetyMessage } : {}),
    ...(source.includes("from '@/utils/image-upload'") ? imageUpload : {}),
    ...(source.includes("from '@/api/content-image-status'")
      ? { readImageReviewStatus: async () => 'approved' }
      : {}),
    ...(source.includes('const recordView = useContentView')
      ? { useContentView: () => async () => {} }
      : {}),
    ...(source.includes('export const useUnreadStore')
      ? {}
      : { useUnreadStore: () => ({ refresh: async () => {} }) }),
    ...(source.includes('export function useLogin')
      ? {}
      : { useLoginRefresh: () => {}, useLogin: () => ({ requestLogin() {} }) }),
    ...(source.includes('import { restoreHashtagOrigin }')
      ? { restoreHashtagOrigin: async () => {} }
      : {}),
    ...(source.includes('import { restoreFeedHashtagOrigin }')
      ? { restoreFeedHashtagOrigin: async () => false }
      : {}),
    ...(source.includes('useCommentIdentity()')
      ? {
          useCommentIdentity: () => ({
            preference: { mode: 'anonymous' },
            warning: '',
            refresh: async () => {},
            ready: async () => false,
            upgrade: () => false,
          }),
        }
      : {}),
    ...(source.includes('function scopedKey(') ? { setTimeout: () => undefined } : {}),
    defineExpose: () => {},
    getCurrentInstance: () => undefined,
    onUnmounted: () => {},
    onHide: () => {},
    onUnload: () => {},
    onPullDownRefresh: () => {},
    onLoad: () => {},
    onShow: () => {},
    onPageScroll: () => {},
    ...context,
  }
  const key = `runtime_${Math.random().toString(36).slice(2)}`
  Object.assign(globalThis, { [key]: context })
  const body = source.replace(/^import\s[\s\S]*?from\s+'([^']+)'\n/gm, (_all, name) =>
    name === 'vue'
      ? `import { computed, nextTick, reactive, ref, shallowRef, toRaw, watch } from '${import.meta.resolve('vue')}'\n`
      : '',
  )
  const compiled = ts.transpileModule(
    `const { ${Object.keys(context).join(', ')} } = globalThis[${JSON.stringify(key)}];\n${body}`,
    {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
    },
  ).outputText
  try {
    return await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
  } finally {
    Reflect.deleteProperty(globalThis, key)
  }
}
export function pageScript(url: URL) {
  return readFileSync(url, 'utf8').split('<script setup lang="ts">')[1]!.split('</script>')[0]!
}
export async function settle() {
  for (let i = 0; i < 25; i++) await Promise.resolve()
}

export async function actionRecoveryStore(
  user: { user: { id: string } | null; validated: boolean },
  session: { getEpoch: () => number; getToken: () => string },
) {
  const { createPinia, defineStore } = await import('pinia')
  const module = await loadRuntime(
    readFileSync(new URL('../../src/stores/action-recovery.ts', import.meta.url), 'utf8'),
    { defineStore, useUserStore: () => user, session },
  )
  return module.useActionRecoveryStore(createPinia())
}

export async function profileDraftStore(context?: {
  session: { getEpoch: () => number; getToken: () => string }
  user: { user: { id: string } | null }
}) {
  const { createPinia, defineStore } = await import('pinia')
  const pinia = createPinia()
  const store = await loadRuntime(
    readFileSync(new URL('../../src/stores/profile-drafts.ts', import.meta.url), 'utf8'),
    {
      defineStore,
      session: context?.session ?? { getEpoch: () => 1, getToken: () => 'synthetic-token' },
      useUserStore: () => context?.user ?? { user: { id: 'synthetic-owner' } },
    },
  )
  return () => store.useProfileDraftStore(pinia)
}
