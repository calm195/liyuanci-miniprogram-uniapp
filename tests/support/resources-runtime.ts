import { pageTicket } from '../../src/utils/page-scope.ts'
import { readFileSync } from 'node:fs'
import { reactive } from 'vue'
import { createPinia, defineStore } from 'pinia'
import { session } from '../../src/utils/session.ts'
import { resourceOperations } from '../../src/utils/resource-contract.ts'
import { resourceSchemas } from '../../src/utils/resource-contract-extensions.ts'
import * as schema from '../../src/utils/resource-schema.ts'
import * as helpers from '../../src/utils/resources.ts'
import * as learningTypes from '../../src/types/learning.ts'
import * as learningUtils from '../../src/utils/learning.ts'
import * as applications from '../../src/utils/learning-application.ts'
import * as commentUtils from '../../src/utils/learning-comments.ts'
import { beijingTime } from '../../src/utils/capsules.ts'
import { loadRuntime, pageScript, settle } from './page-runtime.ts'
import type { UserInfo } from '../../src/types/api.ts'
import type { RequestResponse } from '../../src/utils/request.ts'
export type Input = {
  url: string
  method: string
  data?: Record<string, unknown>
  header?: Record<string, string>
}
export const fixture = JSON.parse(
  readFileSync(new URL('../fixtures/resources.json', import.meta.url), 'utf8'),
)
export const resourceId = 'ac230000-0000-4000-8000-000000000001'
export const categoryId = 'ac230000-0000-4000-8000-000000000002'
export function sample(operation: string) {
  const wire = structuredClone(
    fixture.exchanges.find((e: { operation_id: string }) => e.operation_id === operation).body.data,
  )
  const binding = {
    course_id: null,
    offering_id: null,
    kind: null,
    course_name: null,
    teacher_name: null,
    college_name: null,
  }
  const summary = {
    content_version: 2,
    total: 0,
    valid: 0,
    link_invalid: 0,
    outdated: 0,
    incomplete: 0,
  }
  if (operation === 'resourceCategoriesList')
    wire.items = wire.items.map((c: object) => ({ ...c, is_course: false }))
  if (operation === 'resourcesList')
    wire.items = wire.items.map((r: { category: object }) => ({
      ...r,
      ...binding,
      category: { ...r.category, is_course: false },
      feedback_summary: summary,
    }))
  if (operation === 'resourceDetail')
    return {
      ...wire,
      ...binding,
      category: { ...wire.category, is_course: false },
      my_feedback_version: wire.my_feedback?.version ?? 0,
      feedback_summary: { ...summary, valid: 1, total: 1 },
    }
  return wire
}
export function feedbackReceipt(kind: string | null, version = 1) {
  const original = sample('resourceFeedbackPut')
  const summary = {
    valid: 0,
    link_invalid: 0,
    outdated: 0,
    incomplete: 0,
    total: kind ? 1 : 0,
    content_version: original.content_version,
    ...(kind ? { [kind]: 1 } : {}),
  }
  return {
    resource_id: original.resource_id,
    content_version: original.content_version,
    my_feedback: kind ? { ...original, kind, version } : null,
    my_feedback_version: version,
    feedback_summary: summary,
  }
}
export function envelope(data: unknown, statusCode = 200) {
  return {
    statusCode,
    data: { code: 0, message: '合成成功', data, request_id: 'synthetic-response' },
    header: { 'Cache-Control': 'no-store' },
  }
}
export function learningEnvelope(data: unknown, statusCode = 200) {
  const response = envelope(data, statusCode)
  return { ...response, header: { ...response.header, 'X-Learning-Version': '2.2' } }
}
export async function resourcesRuntime(transport: (input: Input) => Promise<RequestResponse>) {
  const calls: Input[] = []
  const runtime = await loadRuntime(
    readFileSync(new URL('../../src/utils/request.ts', import.meta.url), 'utf8'),
    {
      config: { apiBaseUrl: 'https://synthetic.invalid/api/v1', useMock: false, isDev: false },
      session,
      uni: {
        request(
          options: Input & { success: (response: RequestResponse) => void; fail: () => void },
        ) {
          calls.push(
            structuredClone({
              url: options.url,
              method: options.method,
              data: options.data,
              header: options.header,
            }),
          )
          void transport(options).then(options.success, options.fail)
        },
        $emit() {},
        showToast() {},
      },
    },
  )
  const api = await loadRuntime(
    readFileSync(new URL('../../src/api/resources.ts', import.meta.url), 'utf8'),
    {
      ...runtime,
      session,
      resourceOperations,
      resourceSchemas,
      ...schema,
    },
  )
  const learning = await loadRuntime(
    readFileSync(new URL('../../src/api/learning.ts', import.meta.url), 'utf8'),
    { ...runtime, session, ...schema, ...learningTypes },
  )
  return { ...api, ...learning, ...runtime, calls }
}
export async function setupResourcePage(
  name: 'index' | 'detail' | 'course' | 'results' | 'application-form',
  verification: UserInfo['verification'] | 'guest' = 'verified',
  query = { id: resourceId } as Record<string, string>,
) {
  session.clear()
  if (verification !== 'guest') session.setToken('synthetic-resource-session')
  const user = reactive({
    user:
      verification === 'guest'
        ? null
        : ({
            id: 'synthetic-owner',
            version: 1,
            verification,
            allowed_actions: name === 'application-form' ? ['postLearningApplications'] : [],
          } as UserInfo | null),
    validated: verification !== 'guest',
    isLoggedIn: verification !== 'guest',
    async refresh() {
      this.validated = true
    },
  })
  let detail = { ...sample('resourceDetail'), my_feedback: null, my_feedback_version: 0 }
  let transport: (input: Input) => Promise<RequestResponse> = async (input) => {
    const path = input.url.split('/api/v1')[1]!
    if (path.startsWith('/learning/')) return learningEnvelope({ items: [], next_cursor: null })
    if (path.startsWith('/resource-categories')) return envelope(sample('resourceCategoriesList'))
    if (path.startsWith('/resources?')) return envelope(sample('resourcesList'))
    if (path.includes('/download-info')) return envelope(sample('resourceDownloadInfo'))
    if (input.method === 'PUT') {
      const feedback = feedbackReceipt(
        input.data?.kind as string | null,
        Number(input.data?.expected_feedback_version) + 1,
      )
      detail = {
        ...detail,
        my_feedback: feedback.my_feedback,
        my_feedback_version: feedback.my_feedback_version,
        feedback_summary: feedback.feedback_summary,
      }
      return envelope(feedback)
    }
    return envelope(detail)
  }
  const api = await resourcesRuntime((input) => transport(input))
  const hooks = {
    show: [] as (() => void)[],
    hide: [] as (() => void)[],
    unload: [] as (() => void)[],
    pullDown: [] as (() => void | Promise<void>)[],
  }
  const events = {
    onShow: (fn: () => void) => hooks.show.push(fn),
    onHide: (fn: () => void) => hooks.hide.push(fn),
    onUnload: (fn: () => void) => hooks.unload.push(fn),
    onLoad: (fn: (q: Record<string, string>) => void) => fn(query),
    onPullDownRefresh: (fn: () => void | Promise<void>) => hooks.pullDown.push(fn),
  }
  const composable = await loadRuntime(
    readFileSync(new URL('../../src/composables/use-resource-page.ts', import.meta.url), 'utf8'),
    {
      ...events,
      config: { useMock: false },
      session,
      RequestError: api.RequestError,
      ResourceEntryUnavailable: api.ResourceEntryUnavailable,
      pageTicket,
      useUserStore: () => user,
      ...helpers,
    },
  )
  const list = await loadRuntime(
    readFileSync(new URL('../../src/composables/use-learning-list.ts', import.meta.url), 'utf8'),
    { ...helpers, RequestError: api.RequestError },
  )
  let loginRefresh: (() => Promise<void>) | undefined
  const screen = await loadRuntime(
    readFileSync(new URL('../../src/composables/use-learning-screen.ts', import.meta.url), 'utf8'),
    {
      ...events,
      ...composable,
      useLoginRefresh: (refresh: () => Promise<void>) => {
        loginRefresh = refresh
      },
      onPageScroll: () => {},
      uni: { pageScrollTo() {}, stopPullDownRefresh() {} },
    },
  )
  const vote = await loadRuntime(
    readFileSync(new URL('../../src/stores/learning-votes.ts', import.meta.url), 'utf8'),
    { defineStore, session, useUserStore: () => user },
  )
  const voteStore = vote.useLearningVotes(createPinia())
  const comments =
    name === 'course'
      ? await loadRuntime(
          readFileSync(
            new URL('../../src/composables/use-learning-comments.ts', import.meta.url),
            'utf8',
          ),
          {
            ...commentUtils,
            getLearningComments: async () => ({
              items: [],
              total: 0,
              next_cursor: null,
              my_comment: null,
              can_publish: true,
              can_withdraw: false,
            }),
          },
        )
      : null
  const appStore =
    name === 'application-form'
      ? (
          await loadRuntime(
            readFileSync(
              new URL('../../src/stores/learning-applications.ts', import.meta.url),
              'utf8',
            ),
            { defineStore, session, useUserStore: () => user },
          )
        ).useLearningApplicationCommands(createPinia())
      : null

  let clipboard = ''
  let rejectClipboard = false
  let clipboardCallback: (() => void) | undefined
  let delayClipboard = false
  const mount = () =>
    loadRuntime(
      pageScript(new URL(`../../src/pages/resources/${name}.vue`, import.meta.url)) +
        '\nexport { page, ' +
        (name === 'application-form'
          ? 'draft,ctx,teachers,courses,teacherOptions,courseOptions,send,confirmed,stale,pending,fieldError,commandScope,creditCourse,courseCreditOptions,refreshCredit,lockedOffering,choose'
          : name === 'index'
            ? 'switchTab, categories, category, keyword, search, results, more, contribution, openContribution, changeZone, courses, changeCreditCategory, changeType, creditOptions, changeCredits, courseDraft, searchCourse, clearCourseFilters'
            : name === 'course'
              ? 'course,offering,selected,choose,vote,pending,courseComments,comments,confirmLeave'
              : name === 'results'
                ? 'list, entry, more'
                : 'load, detail, pending, writing, copy, submit, downloadFile, downloaded') +
        ' }',
      {
        ...events,
        ...api,
        ...composable,
        ...list,
        ...screen,
        ...comments,
        ...learningTypes,
        ...learningUtils,
        ...(name === 'application-form'
          ? applications
          : { parseCredits: applications.parseCredits }),
        useLearningApplicationCommands: () => appStore,
        useLearningVotes: () => voteStore,
        ...helpers,
        ...schema,
        session,
        wx: {},
        beijingTime,
        findSavedResourceFile: async () => null,
        saveResourceFile: async () => '/synthetic/saved.pdf',
        downloadResourceFile: () => ({
          promise: Promise.resolve('/synthetic/download.pdf'),
          cancel() {},
        }),
        uni: {
          stopPullDownRefresh() {},
          pageScrollTo() {},
          setNavigationBarTitle() {},
          setClipboardData(options: { data: string; success: () => void; fail: () => void }) {
            clipboard = options.data
            clipboardCallback = rejectClipboard ? options.fail : options.success
            if (!delayClipboard) clipboardCallback()
          },
        },
      },
    )
  const runtime = await mount()
  async function show() {
    hooks.show.forEach((fn) => fn())
    await settle()
  }
  function hide() {
    hooks.hide.forEach((fn) => fn())
  }
  await show()
  return {
    runtime,
    mount,
    user,
    api,
    show,
    hide,
    loginReady: () => loginRefresh?.(),
    pullDown: async () => Promise.all(hooks.pullDown.map((fn) => fn())),
    detail: () => detail,
    setDetail: (v: unknown) => {
      detail = v
    },
    transport: (fn: typeof transport) => {
      transport = fn
    },
    clipboard: () => clipboard,
    failClipboard: () => {
      rejectClipboard = true
    },
    delayClipboard: () => {
      delayClipboard = true
    },
    finishClipboard: () => clipboardCallback?.(),
  }
}
