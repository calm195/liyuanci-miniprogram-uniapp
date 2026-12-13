// 写入未取得有效回执时，提示实际可判断的原因和核实动作。错误正文不直接展示。
export function pendingOperationMessage(
  failure: unknown,
  operation: string,
  next: string,
  completed?: string,
) {
  const error = failure as
    { error_code?: string; code?: number; statusCode?: number } | null | undefined
  const code = error?.error_code
  const status = error?.statusCode
  let reason: string
  if (status === 429) reason = '操作太频繁，请稍后再试。'
  else if (
    status === 408 ||
    status === 504 ||
    code === 'REQUEST_TIMEOUT' ||
    code === 'UPLOAD_TIMEOUT'
  )
    reason = `等待${operation}回复超时。`
  else if (code === 'REQUEST_TRANSPORT_FAILED' || code === 'UPLOAD_TRANSPORT_FAILED')
    reason = `${operation}时连接异常，没有收到有效回复。`
  else if (status && status >= 500) reason = `${operation}服务暂时不可用。`
  else if (error?.code === -2 || error?.code === -3 || code === 'INVALID_RECEIPT')
    reason = `${operation}回执不完整。`
  else reason = `没有收到${operation}的有效回复。`
  return (
    (completed ?? '') +
    reason +
    `请${status === 429 || (status && status >= 500) ? '稍后' : ''}${next}。`
  )
}

export function operationWasNotSent(failure: unknown) {
  const code = (failure as { error_code?: string } | undefined)?.error_code
  return (
    code === 'REQUEST_NOT_SENT' ||
    code === 'UPLOAD_FILE_UNREADABLE' ||
    code === 'UPLOAD_DOMAIN_NOT_ALLOWED'
  )
}
