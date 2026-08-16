/**
 * Self-contained zh/en copy.
 *
 * DSH ships a locale service (`ctx.locale.register`) and using it would be the
 * idiomatic choice, but `@deepseek-ai/dsh-client-locale` cannot currently be
 * installed from npm — its dependency `@deepseek-ai/dsh-settings` pulls
 * `@deepseek-ai/dsh-compact`, which is unpublished. Declaring that service's
 * type surface by hand would mean guessing an API no compiler here can check,
 * so the copy lives in this file instead and the active language is read from
 * the document. See README "Known limitations".
 */

/** Dictionary keys. */
export type CopyKey =
  | 'trigger.aria'
  | 'trigger.count'
  | 'panel.title'
  | 'panel.empty'
  | 'panel.hiddenBlank'
  | 'panel.cycle'
  | 'node.current'
  | 'node.running'
  | 'node.subagent'
  | 'node.forkCount'
  | 'node.open'
  | 'node.rootHint'

/** One complete dictionary. */
export type Dictionary = Readonly<Record<CopyKey, string>>

/** English copy (the fallback for any language that is not Chinese). */
export const en: Dictionary = {
  'trigger.aria': 'Conversation branches: {count} sessions in this lineage',
  'trigger.count': '{count} branches',
  'panel.title': 'Conversation branches',
  'panel.empty': 'This conversation has no forks yet.',
  'panel.hiddenBlank': '{count} empty session(s) hidden',
  'panel.cycle': '{count} session(s) had a broken parent chain and are shown as roots',
  'node.current': 'current',
  'node.running': 'running',
  'node.subagent': 'subagent',
  'node.forkCount': 'forks into {count}',
  'node.open': 'Open session: {title}',
  'node.rootHint': 'root',
}

/** Chinese copy. */
export const zh: Dictionary = {
  'trigger.aria': '对话分支：该血缘共 {count} 个会话',
  'trigger.count': '{count} 个分支',
  'panel.title': '对话分支树',
  'panel.empty': '这个对话还没有分支。',
  'panel.hiddenBlank': '已隐藏 {count} 个空会话',
  'panel.cycle': '{count} 个会话的父级链断裂，已按根节点显示',
  'node.current': '当前',
  'node.running': '运行中',
  'node.subagent': '子代理',
  'node.forkCount': '分出 {count} 条',
  'node.open': '打开会话：{title}',
  'node.rootHint': '根',
}

/** Translate one key, substituting `{name}` placeholders. */
export type Translate = (key: CopyKey, params?: Readonly<Record<string, string | number>>) => string

/**
 * Resolve the dictionary for a BCP-47-ish language tag.
 * @param language - a tag such as `zh-CN`, `en`, or an empty string.
 * @returns the matching dictionary, English by default.
 */
export function dictionaryFor(language: string): Dictionary {
  return /^zh\b/i.test(language.trim()) ? zh : en
}

/** Read the page's language, tolerating a non-browser context. */
function currentLanguage(): string {
  if (typeof document !== 'undefined') {
    const declared = document.documentElement.lang
    if (declared !== '') return declared
  }
  if (typeof navigator !== 'undefined' && typeof navigator.language === 'string') {
    return navigator.language
  }
  return 'en'
}

/**
 * Substitute `{name}` placeholders. An unknown placeholder is left verbatim so
 * a copy/params mismatch is visible rather than silently blank.
 * @param template - the dictionary string.
 * @param params - substitution values.
 * @returns the rendered string.
 */
export function format(template: string, params?: Readonly<Record<string, string | number>>): string {
  if (params === undefined) return template
  return template.replaceAll(/\{(\w+)\}/g, (whole, name: string) => {
    const value = params[name]
    return value === undefined ? whole : String(value)
  })
}

/**
 * Build a translate function that re-reads the document language on every call,
 * so switching the app language is reflected on the next render without the
 * plugin having to subscribe to anything.
 * @returns the translate function.
 */
export function createTranslate(): Translate {
  return (key, params) => format(dictionaryFor(currentLanguage())[key], params)
}
