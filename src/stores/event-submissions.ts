import { reactive, watch } from 'vue'
import { defineStore } from 'pinia'
import { submitEvent, type EventSubmission, type SubmissionInput } from '@/api/events'
import { RequestError } from '@/utils/request'
import { session } from '@/utils/session'
import { operationWasNotSent, pendingOperationMessage } from '@/utils/operation-feedback'

type SubmissionCommand = { key: string; data: SubmissionInput }

type ActivityDraft = SubmissionInput & {
  eventTitle?: string
  command?: SubmissionCommand
  receipt?: EventSubmission
  sending?: boolean
  failureMessage?: string
}

export const useEventSubmissions = defineStore('event-submissions', () => {
  const drafts = reactive<Record<string, ActivityDraft>>({})

  function draftFor(id: string): ActivityDraft {
    return (drafts[id] ??= { title: '', body: '' })
  }

  function reset(id: string) {
    delete drafts[id]
  }

  async function verify(id: string) {
    const draft = drafts[id]
    if (!draft?.command || draft.sending || !session.getToken()) return
    const { key, data } = draft.command
    const epoch = session.getEpoch()
    const hasUnconfirmedAttempt = !!draft.failureMessage
    draft.sending = true
    try {
      const receipt = await submitEvent(id, data, key)
      if (epoch !== session.getEpoch()) return
      if (!receipt?.id || !receipt.receipt_no || !receipt.accepted_at || receipt.event_id !== id)
        throw new RequestError('投稿回执不完整。', -2)
      draft.receipt = receipt
      draft.command = undefined
      draft.failureMessage = ''
      draft.title = ''
      draft.body = ''
      return receipt
    } catch (failure) {
      if (epoch !== session.getEpoch()) return
      if (
        isFinalSubmissionFailure(failure) ||
        (!hasUnconfirmedAttempt && operationWasNotSent(failure))
      ) {
        draft.command = undefined
        draft.failureMessage = ''
      } else {
        draft.failureMessage = pendingOperationMessage(
          failure,
          '投稿',
          '核实本次投稿，避免重复提交',
        )
      }
      throw failure
    } finally {
      draft.sending = false
    }
  }

  watch(
    () => session.getEpoch(),
    () => {
      for (const id of Object.keys(drafts)) delete drafts[id]
    },
    { flush: 'sync' },
  )
  return { drafts, draftFor, reset, verify }
})

export function isFinalSubmissionFailure(failure: unknown): failure is RequestError {
  // 网关的普通 4xx 无法证明原稿未受理，两个核实入口都必须继续使用原键和原文。
  return (
    failure instanceof RequestError &&
    failure.businessError &&
    failure.statusCode >= 400 &&
    failure.statusCode < 500 &&
    ![408, 429].includes(failure.statusCode)
  )
}
