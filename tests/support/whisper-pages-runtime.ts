import { editableArticle } from '../../src/utils/topic-editor.ts'
import { pageTicket } from '../../src/utils/page-scope.ts'
import { readFileSync } from 'node:fs'
import { reactive } from 'vue'
import { defineStore, createPinia } from 'pinia'
import { session } from '../../src/utils/session.ts'
import * as capsules from '../../src/utils/capsules.ts'
import * as content from '../../src/utils/whisper-content.ts'
import { matchesSchema } from '../../src/utils/whispers-schema.ts'
import { whisperSchemas } from '../../src/utils/whispers-contract-extensions.ts'
import { loadRuntime, pageScript, settle } from './page-runtime.ts'
import { whispersRuntime, WhisperTestError as RequestError } from './whispers-runtime.ts'
import { whisperExcerpt } from '../../src/utils/whisper-card.ts'
import {
  brandFriendShare,
  nativeShareQuery,
  shareReference,
  ShareSourceChanged,
} from '../../src/utils/share.ts'
const fixture = JSON.parse(
  readFileSync(new URL('../fixtures/whispers.json', import.meta.url), 'utf8'),
) as { fixtures: { schema: string; valid: boolean; body: unknown }[] }
export function sample(schema: string) {
  return structuredClone(
    fixture.fixtures.find((item) => item.schema === schema && item.valid)!.body,
  ) as Record<string, unknown>
}
export const postId = '6c500000-0000-4000-8000-000000000001'
export const commentId = '6c500000-0000-4000-8000-000000000002'
type Input = {
  url: string
  method: string
  data?: Record<string, unknown>
  header?: Record<string, string>
  auth?: boolean
}
export async function setup(
  name: string,
  query: Record<string, string> = {},
  guest = false,
  browseOnly = false,
) {
  const pinia = createPinia()
  if (guest) session.clear()
  else session.setToken('synthetic-whisper-pages')
  const user = reactive<{
    user: { id: string; verification?: string; penalty_notice?: string } | null
    validated: boolean
    refresh: () => Promise<void>
  }>({
    user: guest ? null : { id: 'synthetic-owner', verification: 'verified' },
    validated: true,
    refresh: async () => {},
  })
  const policy = reactive({ whisper: true, comment: false })
  const useContentPublishingPolicyStore = () => ({
    requiresVerification: (kind: 'whisper' | 'comment') => policy[kind],
    refresh: async () => {},
  })
  const calls: Input[] = []
  const config = { useMock: false, apiBaseUrl: 'https://synthetic.invalid/api/v1' }
  const preferenceStorage = new Map<string, string>()
  const preference = await loadRuntime(
    readFileSync(new URL('../../src/utils/whisper-comment-preference.ts', import.meta.url), 'utf8'),
    {
      ...content,
      config,
      matchesSchema,
      whisperSchemas,
      uni: {
        getStorageSync: (key: string) => preferenceStorage.get(key) ?? '',
        setStorageSync: (key: string, value: string) => preferenceStorage.set(key, value),
      },
    },
  )
  const moduleConfig = {
    ...sample('ModuleConfig'),
    server_now: String(sample('ModuleConfig').server_now),
    enabled: true,
    semi_available: true,
    grade_dictionary: { version: 4, items: [{ code: 'first', label: '合成年级' }] },
    report_types: [{ code: 'unsafe', label: '合成举报类型' }],
  }
  const workspace = {
    ...sample('Workspace'),
    verification: 'verified',
    write_restricted: false,
    allowed_actions: ['whisperPostCreate', 'interactionBlockCreate'],
  }
  let owner = {
    ...sample('OwnerPost'),
    id: postId,
    version: 8,
    content_version: 3,
    status: 'draft',
    title: '合成旧标题',
    body: '合成旧正文',
    identity_input: { mode: 'anonymous' },
    allowed_actions: [
      'whisperPostUpdate',
      'whisperPostSubmit',
      'whisperPostWithdraw',
      'whisperCommentsSetting',
    ],
  }
  let publicPost = {
    ...sample('PublicPost'),
    id: postId,
    version: 8,
    content_version: 3,
    comments_epoch: 2,
    comments_open: true,
    viewer_is_author: true,
    allowed_actions: ['whisperReportCreate', 'interactionBlockCreate', 'whisperCommentCreate'],
  }
  let nickname = {
    ...sample('NicknameState'),
    version: 5,
    active: { nickname_version: 3, label: '合成旧昵称' },
    candidate: {
      nickname_version: 4,
      label: '合成待审昵称',
      status: 'review_pending',
      review_result: null,
    },
    allowed_actions: ['whisperNicknameSet'],
  }
  const comment = {
    ...sample('PublicComment'),
    id: commentId,
    post_id: postId,
    parent_content_version: 3,
    allowed_actions: ['whisperReportCreate', 'interactionBlockCreate'],
  }
  let ownerComment: Record<string, unknown> = {
    ...sample('OwnerComment'),
    id: commentId,
    post_id: postId,
    version: 12,
    content_version: 5,
    status: 'published',
    body: '合成已审暖评',
    identity_input: { mode: 'anonymous' },
    parent_content_version: 3,
    recovery_body: null,
    allowed_actions: ['whisperCommentUpdate', 'whisperCommentWithdraw'],
  }
  let notification: Record<string, unknown> = {
    ...sample('Notification'),
    id: '6c500000-0000-4000-8000-000000000003',
    version: 15,
    kind: 'whisper_comment',
    target_kind: 'post',
    target_id: postId,
    comment_id: commentId,
    read: false,
    allowed_actions: ['whisperNotificationRead'],
  }
  const routes: string[] = []
  let transport: (input: Input) => Promise<unknown> = async (input) => {
    const path = input.url.split('?')[0]
    if (path === '/whispers/config') return structuredClone(moduleConfig)
    if (path === '/me/whispers') return structuredClone(workspace)
    if (path === '/me/whispers/nickname') {
      if (input.method === 'PUT')
        nickname = {
          ...nickname,
          version: nickname.version + 1,
          candidate: { ...nickname.candidate, label: String(input.data?.label) },
        }
      return structuredClone(nickname)
    }
    if (path === '/me/whispers/posts' && input.method === 'POST') {
      owner = {
        ...owner,
        version: owner.version + 1,
        title: String(input.data?.title ?? '未命名悄悄话'),
        body: String(input.data?.body),
        ...(input.data?.topics
          ? {
              topics: structuredClone(input.data.topics),
              title_topics: structuredClone(input.data.title_topics),
            }
          : {}),
        identity_input: input.data?.identity as { mode: string },
      }
      return structuredClone(owner)
    }
    if (path === `/me/whispers/posts/${postId}`) {
      if (input.method === 'PUT')
        owner = {
          ...owner,
          version: owner.version + 1,
          title: String(input.data?.title ?? '未命名悄悄话'),
          body: String(input.data?.body),
          ...(input.data?.topics
            ? {
                topics: structuredClone(input.data.topics),
                title_topics: structuredClone(input.data.title_topics),
              }
            : {}),
          identity_input: input.data?.identity as { mode: string },
        }
      return structuredClone(owner)
    }
    if (path === `/me/whispers/posts/${postId}/submit`) {
      owner = { ...owner, version: owner.version + 1, status: 'scanning' }
      return structuredClone(owner)
    }
    if (path === `/me/whispers/posts/${postId}/withdraw`) {
      owner = { ...owner, version: owner.version + 1, status: 'withdrawn' }
      return structuredClone(owner)
    }
    if (path === `/me/whispers/posts/${postId}/comments-setting`) {
      owner = {
        ...owner,
        version: owner.version + 1,
        comments_open: input.data?.comments_open,
      } as typeof owner
      return structuredClone(owner)
    }
    if (path === '/whispers/posts')
      return { items: [structuredClone(publicPost)], next_cursor: null }
    if (path === `/whispers/posts/${postId}`) return structuredClone(publicPost)
    if (path === `/whispers/posts/${postId}/comments` && input.method === 'POST') {
      ownerComment = {
        ...ownerComment,
        body: input.data?.body,
        identity_input: input.data?.identity,
        status: 'scanning',
        version: 13,
      }
      return structuredClone(ownerComment)
    }
    if (path === `/me/whispers/comments/${commentId}`) {
      if (input.method === 'PUT')
        ownerComment = {
          ...ownerComment,
          body: input.data?.body,
          identity_input: input.data?.identity,
          status: 'scanning',
          version: Number(ownerComment.version) + 1,
        }
      return structuredClone(ownerComment)
    }
    if (path === '/me/whispers/notifications')
      return { items: [structuredClone(notification)], next_cursor: null }
    if (path === `/me/whispers/notifications/${notification.id}/read`) {
      notification = { ...notification, version: Number(notification.version) + 1, read: true }
      return structuredClone(notification)
    }
    if (path === `/whispers/posts/${postId}/hugs`)
      return {
        post_id: postId,
        hug_count: input.data?.active ? 6 : 5,
        my_hug: {
          active: input.data?.active,
          version: Number(input.data?.expected_hug_version) + 1,
        },
      }
    if (path === `/whispers/posts/${postId}/comments`)
      return { items: [structuredClone(comment)], next_cursor: null }
    if (path === '/me/whispers/posts') return { items: [structuredClone(owner)], next_cursor: null }
    if (path === '/me/whispers/comments')
      return {
        items: [
          {
            ...sample('OwnerComment'),
            id: commentId,
            post_id: postId,
            status: 'context_changed',
            body: null,
            recovery_body: null,
          },
        ],
        next_cursor: null,
      }
    if (path === '/whispers/help')
      return { status: 'unavailable', version: null, verified_at: null, items: [] }
    if (path === '/whispers/reports') return { id: postId, status: 'pending' }
    if (path === '/me/interaction-blocks') return { accepted: true }
    throw new Error('未配置的合成路径：' + input.url)
  }
  const api = await whispersRuntime(async (options) => {
    const input = options as Input
    calls.push(structuredClone(input))
    return transport(input)
  }, session)
  const hooks: Record<string, ((query?: Record<string, string>) => unknown)[]> = {
    show: [],
    hide: [],
    unload: [],
    load: [],
    refresh: [],
  }
  let friend: ((event: unknown) => ReturnType<typeof brandFriendShare>) | undefined
  const platform = {
    onShareAppMessage: (callback: NonNullable<typeof friend>) => {
      friend = callback
    },
    onShow: (fn: () => unknown) => hooks.show!.push(fn),
    onHide: (fn: () => unknown) => hooks.hide!.push(fn),
    onUnload: (fn: () => unknown) => hooks.unload!.push(fn),
    onLoad: (fn: () => unknown) => hooks.load!.push(fn),
    onPullDownRefresh: (fn: () => unknown) => hooks.refresh!.push(fn),
  }
  const storeRuntime = await loadRuntime(
    readFileSync(new URL('../../src/stores/whispers.ts', import.meta.url), 'utf8'),
    { defineStore, session, useUserStore: () => user, callWhisper: api.callWhisper },
  )
  const module = storeRuntime.useWhispersStore(pinia)
  module.anonymousName = '小鲤鱼aB1234'
  const controller = await loadRuntime(
    readFileSync(new URL('../../src/composables/use-whisper-page.ts', import.meta.url), 'utf8'),
    {
      ...platform,
      config,
      session,
      pageTicket,
      useUserStore: () => user,
      RequestError,
      createWhisperScope: api.createWhisperScope,
      uni: { stopPullDownRefresh() {} },
    },
  )
  const draftStorage = new Map<string, unknown>()
  const postEditor = await loadRuntime(
    readFileSync(
      new URL('../../src/composables/use-whisper-post-editor.ts', import.meta.url),
      'utf8',
    ),
    {
      ...api,
      ...content,
      editableArticle,
      uni: { showModal: async () => ({ confirm: true }) },
      config,
      session,
      useUserStore: () => user,
      draftStorage: {
        get: (key: string) => draftStorage.get(key),
        set: (key: string, value: unknown) =>
          draftStorage.set(key, JSON.parse(JSON.stringify(value))),
        remove: (key: string) => draftStorage.delete(key),
      },
      useWhispersStore: () => module,
      useContentPublishingPolicyStore,
      useWhisperPage: controller.useWhisperPage,
    },
  )
  const commentEditor = await loadRuntime(
    readFileSync(
      new URL('../../src/composables/use-whisper-comment-editor.ts', import.meta.url),
      'utf8',
    ),
    {
      ...platform,
      ...api,
      ...content,
      ...preference,
      uni: { navigateTo: ({ url }: { url: string }) => routes.push(url) },
      useUserStore: () => user,
      session,
      useWhispersStore: () => module,
      useContentPublishingPolicyStore,
      useWhisperPage: controller.useWhisperPage,
    },
  )
  const readyListeners = new Set<() => void>()
  const eventBus = {
    $on: (_event: string, fn: () => void) => readyListeners.add(fn),
    $off: (_event: string, fn: () => void) => readyListeners.delete(fn),
    $emit: (event: string) => {
      if (event === 'auth:ready') for (const fn of readyListeners) fn()
    },
  }
  const entryModule = await loadRuntime(
    readFileSync(new URL('../../src/stores/entry.ts', import.meta.url), 'utf8'),
    {
      defineStore,
      session,
      RequestError,
      useUserStore: () => user,
      uni: eventBus,
      getModuleGuide: async () => ({ version: 0, modules: [], acknowledged_version: 0 }),
      acknowledgeGuide: async () => ({}),
    },
  )
  const entry = entryModule.useEntryStore(pinia)
  const login = await loadRuntime(
    readFileSync(new URL('../../src/composables/use-login.ts', import.meta.url), 'utf8'),
    {
      ...platform,
      onUnmounted: () => {},
      useEntryStore: () => entry,
      session,
      useUserStore: () => user,
      uni: eventBus,
    },
  )
  const hugs = await loadRuntime(
    readFileSync(new URL('../../src/composables/use-whisper-hug.ts', import.meta.url), 'utf8'),
    { ...api, session, useLogin: login.useLogin },
  )
  const feed = await loadRuntime(
    readFileSync(new URL('../../src/composables/use-whisper-feed.ts', import.meta.url), 'utf8'),
    {
      ...platform,
      ...api,
      RequestError,
      session,
      uni: { pageScrollTo() {} },
      useWhispersStore: () => module,
      useWhisperPage: controller.useWhisperPage,
      mergeWhisperPage: content.mergeWhisperPage,
      useLoginRefresh: login.useLoginRefresh,
      useWhisperHug: hugs.useWhisperHug,
    },
  )
  const exports: Record<string, string> = {
    'capsules/index': 'items,cursor,ready,load,page',
    'capsules/create': 'body,date,time,second,accepted,receipt,canCreate,load,submit,page',
    'capsules/detail': 'id,record,allowed,load,command,page',
    editor:
      'id,record,title,body,topics,titleTopics,imageIds,imagesPicking,mode,tags,nickname,identityNotice,canSave,changed,identityNeedsConfirmation,confirmIdentity,load,save,submit,submitDraft,draftMessage,withdraw,commentsSetting,page',
    nickname: 'state,label,canSave,load,save,page',
    mine: 'posts,cursor,ready,load,page',
    settings:
      'tab,state,label,canSave,comments,cursor,ready,load,switchTab,withdraw,openComment,save,page,identities',
    detail:
      'requestShare,share,post,ownerPost,comments,cursor,commentsError,load,block,hug,hugCelebrating,edit,cancelEdit,editing,editor,page,openComment,commentEditor,unavailable',
    'comment-editor':
      'id,postId,record,post,body,mode,tags,nickname,canSubmit,load,submit,saveIdentity,page',
    notifications: 'items,cursor,ready,capsule,capsuleNotice,unread,load,markRead,open,page',
    help: 'directory,load,page',
    report: 'target,typeCode,load,submit,page',
    index:
      'items,cursor,ready,busy,error,load,search,hug,retryReady,retry,nextBatch,recheckFailed,retryRecheck',
  }
  let source =
    pageScript(
      new URL(
        `../../src/pages/${name.startsWith('capsules/') ? name : 'whispers/' + name}.vue`,
        import.meta.url,
      ),
    ) + `\nexport { ${exports[name]} }`
  if (name === 'comment-editor')
    source = `import { ref } from 'vue'
const lastAccepted = ref(); const editor = useWhisperCommentEditor(undefined, (result) => { lastAccepted.value = result }); const { ${exports[name]}, open, close, expanded, rootId, replyId } = editor; onLoad((query) => { id.value = query.id ?? ''; postId.value = query.postId ?? ''; rootId.value = query.rootId ?? ''; replyId.value = query.replyId ?? ''; }); onShow(() => { void load(); }); export { lastAccepted, ${exports[name]}, open, close, expanded, rootId, replyId };`
  if (name === 'editor')
    source =
      source.replace('const { id, page, load } = editor', `const { ${exports[name]} } = editor`) +
      '\nexport { openPublishingVerification }'
  const auth = await loadRuntime(
    readFileSync(new URL('../../src/stores/comment-identity.ts', import.meta.url), 'utf8'),
    {
      ...content,
      ...preference,
      defineStore,
      session,
      config,
      useUserStore: () => user,
      commentCapabilities: async () => ({
        wish: { read: 1, write: 1, min_write: 0, reconcile: 1 },
        whisper: { read: 1, write: 1, min_write: 0, reconcile: 1 },
        guide: { read: 1, write: 1, min_write: 0, reconcile: 1 },
      }),
      commentIdentities: async () => ({
        profile_version: 1,
        grade_dictionary: moduleConfig.grade_dictionary,
        profile_tags: { campus: 'wushan', grade: 'first' },
        named: { state: 'ready', active: nickname.active },
        semi: { state: 'ready' },
        anonymous: { state: 'ready', label: '小鲤鱼a1bc23' },
      }),
    },
  )
  const sharing =
    name === 'detail'
      ? await loadRuntime(
          readFileSync(
            new URL('../../src/composables/use-whisper-share.ts', import.meta.url),
            'utf8',
          ),
          {
            ...platform,
            ...api,
            useUserStore: () => user,
            session,
            brandArt: { value: {} },
            uni: eventBus,
            whisperExcerpt,
            nativeShareQuery,
            brandFriendShare,
            ShareSourceChanged,
          },
        )
      : undefined
  const runtime = await loadRuntime(source, {
    ...(name === 'settings' ? { useCommentIdentity: () => auth.useCommentIdentity(pinia) } : {}),
    ...platform,
    uni: {
      $emit: eventBus.$emit,
      showModal: async () => ({ confirm: true }),
      navigateTo: ({ url }: { url: string }) => routes.push(url),
    },
    ...api,
    ...content,
    ...preference,
    useUserStore: () => user,
    ...(name.startsWith('capsules/') ? capsules : {}),

    session,
    RequestError,
    useWhispersStore: () => module,
    useContentPublishingPolicyStore,
    useWhisperPage: controller.useWhisperPage,
    useWhisperFeed: feed.useWhisperFeed,
    useWhisperHug: hugs.useWhisperHug,
    useLogin: login.useLogin,
    useLoginRefresh: login.useLoginRefresh,
    useWhisperPostEditor: postEditor.useWhisperPostEditor,
    useWhisperCommentEditor: commentEditor.useWhisperCommentEditor,
    isShareBrowseOnly: () => browseOnly,
    prepareSharedContentBackStack: async () => false,
    sharedContentPath: () => '/pages/whispers/detail',
    onShareTimeline: () => {},
    useWhisperShare: sharing?.useWhisperShare,
    nativeShareQuery,
    brandFriendShare,
    shareReference,
  })
  for (const fn of hooks.load!) fn(query)
  for (const fn of hooks.show!) fn()
  await settle()
  return {
    runtime,
    friendShare: (id: string) => friend?.({ from: 'button', target: { dataset: { postId: id } } }),
    preference,
    preferenceStorage,
    entry,
    routes,
    calls,
    setComment: (value: Record<string, unknown>) => {
      ownerComment = value
    },
    comment: () => ownerComment,
    setNotification: (value: Record<string, unknown>) => {
      notification = value
    },
    notification: () => notification,
    user,
    module,
    moduleConfig,
    workspace,
    policy,
    config,
    owner: () => owner,
    publicPost: () => publicPost,
    nickname: () => nickname,
    setOwner: (value: typeof owner) => {
      owner = value
    },
    setPublic: (value: Record<string, unknown>) => {
      publicPost = value as typeof publicPost
    },
    transport: (fn: typeof transport) => {
      transport = fn
    },
    defaultTransport: () => transport,
    show: async () => {
      for (const fn of hooks.show!) fn()
      await settle()
    },
    refresh: async () => {
      for (const fn of hooks.refresh!) await fn()
      await settle()
    },
    hide: () => {
      for (const fn of hooks.hide!) fn()
    },
    unload: () => {
      for (const fn of hooks.unload!) fn()
    },
  }
}
