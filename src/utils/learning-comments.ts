// 与 Go 的 strings.TrimSpace 一致，计数按 Unicode 码点而非 UTF-16 单元。
const space =
  '[\\u0009-\\u000d\\u0020\\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]'
const edgeSpace = new RegExp(`^${space}+|${space}+$`, 'gu')

export const learningCommentLimit = 500
export const trimLearningComment = (body: string) => body.replace(edgeSpace, '')
export const learningCommentLength = (body: string) => Array.from(trimLearningComment(body)).length
export const learningCommentPreviewSize = 5
export const learningCommentPageSize = 20
