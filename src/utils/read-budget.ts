// 部分页面在请求中会移除错误提示，按页面和读取目标保留退避次数，避免反复挂载绕开上限。
const budgets = new WeakMap<object, Map<string, number>>()
export function pageReadBudget() {
  const pages = getCurrentPages()
  const page = pages[pages.length - 1]
  if (!page) return new Map<string, number>()
  const budget = budgets.get(page) ?? new Map<string, number>()
  budgets.set(page, budget)
  return budget
}
