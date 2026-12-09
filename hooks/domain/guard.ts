// Guard mode: when it is on, a call that matches a red alert signature is held for the person.
// Pure: the engine's verdict in, the verdict to give out.

import { DANGER_STEP, ruleRegex } from './threat'
import type { Threat } from './threat'
import { plural } from '../text/format'

/** The part of a tool.check verdict the guard reads and writes. */
export type Verdict = { decision: 'allow' | 'ask' | 'deny'; reason?: string | undefined }

/** What /sonar guard was given. */
export type GuardCommand = 'on' | 'off' | 'show' | 'invalid'

export const GUARD_PREFIX = 'Sonar Dock guard'

// "on", "off", nothing: the setting the person asked for.
export function parseGuard(text: string): GuardCommand {
  const t = text.trim().toLowerCase()
  return t === '' ? 'show' : t === 'on' || t === 'off' ? t : 'invalid'
}

// What the store held, as the setting: only a true turns it on.
export function guardOf(stored: unknown): boolean {
  return stored === true
}

export const guardReason = (name: string): string => `${GUARD_PREFIX}: ${name}`

export const guardToast = (name: string): string => `⛨ GUARD ▸ ${name} held for your approval`

export function guardReport(isOn: boolean, rules: readonly string[] = []): string {
  const head = isOn
    ? 'Sonar Dock guard: on. Red alert calls are held for your approval. /sonar guard off turns it off.'
    : 'Sonar Dock guard: off. /sonar guard on holds red alert calls for your approval.'
  return rules.length === 0 ? head : `${head}\n${rulesReport(rules)}`
}

/** The store key of the person's own rules. */
export const GUARD_RULES_KEY = 'guard-rules'
/** How many rules are kept, and how long each may be. */
export const GUARD_RULES_LIMIT = 50
export const GUARD_RULE_LENGTH = 200

/** What `/sonar guard add|remove|rules` was given. */
export type RuleCommand = { kind: 'add'; rule: string } | { kind: 'remove'; target: string } | { kind: 'list' } | { kind: 'invalid'; reason: string }

// "add terraform apply", "add \"kubectl delete\"", "remove 2", "rules": a rule command, or null for
// any other guard argument (on, off, nothing).
export function parseRuleCommand(text: string): RuleCommand | null {
  const m = /^(add|remove|rm|rules|list)\b\s*(.*)$/is.exec(text.trim())
  if (!m) return null
  const verb = m[1]!.toLowerCase()
  const rest = unquote(m[2]!.trim())
  if (verb === 'rules' || verb === 'list') return { kind: 'list' }
  if (rest === '') return { kind: 'invalid', reason: `say what to ${verb === 'add' ? 'add' : 'remove'}, like /sonar guard ${verb} terraform apply.` }
  if (verb !== 'add') return { kind: 'remove', target: rest }
  if (rest.length > GUARD_RULE_LENGTH) return { kind: 'invalid', reason: `a rule is at most ${GUARD_RULE_LENGTH} characters.` }
  if (rest.startsWith('/') && /\/[a-z]*$/.test(rest) && rest.length > 2 && ruleRegex(rest) === null) return { kind: 'invalid', reason: `${rest} is not a regular expression that can be read.` }
  return { kind: 'add', rule: rest }
}

function unquote(text: string): string {
  const m = /^(["'])(.*)\1$/s.exec(text)
  return m ? m[2]!.trim() : text
}

// What the store held, as rules: the strings, without repeats, at most the limit.
export function rulesOf(stored: unknown): string[] {
  if (!Array.isArray(stored)) return []
  const out: string[] = []
  for (const r of stored) if (typeof r === 'string' && r.trim() !== '' && !out.includes(r)) out.push(r)
  return out.slice(0, GUARD_RULES_LIMIT)
}

// The rules with `rule` added at the end; one already there is left where it is.
export function ruleAdded(rules: readonly string[], rule: string): { rules: string[]; isNew: boolean; isFull: boolean } {
  if (rules.some(r => r.toLowerCase() === rule.toLowerCase())) return { rules: [...rules], isNew: false, isFull: false }
  if (rules.length >= GUARD_RULES_LIMIT) return { rules: [...rules], isNew: false, isFull: true }
  return { rules: [...rules, rule], isNew: true, isFull: false }
}

// The rules without the one named, by its text (any case) or its number in the list (from 1).
export function ruleRemoved(rules: readonly string[], target: string): { rules: string[]; removed: string | null } {
  const n = /^\d+$/.test(target) ? Number(target) - 1 : rules.findIndex(r => r.toLowerCase() === target.toLowerCase())
  if (n < 0 || n >= rules.length) return { rules: [...rules], removed: null }
  return { rules: rules.filter((_, i) => i !== n), removed: rules[n]! }
}

// The rules, numbered; each sounds a red alert, and with guard on is held for approval.
export function rulesReport(rules: readonly string[]): string {
  if (rules.length === 0) return 'No rules of your own. /sonar guard add <text or /regex/> makes a command, file path or tool that matches a red alert.'
  return [`Your rules (${plural(rules.length, 'rule')}, each a red alert):`, ...rules.map((r, i) => `  ${i + 1}. ${r}`)].join('\n')
}

// The verdict to give for a call, given the engine's.
//
// Guard only tightens, and only for a red alert signature (DANGER_STEP and up):
// - a deny stays a deny;
// - an ask stays an ask, worded with the signature. Rewording it makes it a hook's ask, which no
//   mode answers for the person: no classifier's allow settles it, bypass and auto included;
// - an allow becomes an ask, which the engine puts to a person, whatever the mode;
// - where nobody can be asked (no approver) it is a deny, with the reason said. The types say a
//   hook's ask where nobody can be asked is a deny anyway; saying so here keeps the model's error
//   clear and does not lean on that, and never lets a red alert call through unseen.
export function guardVerdict(verdict: Verdict, danger: Threat | null, isGuarded: boolean, canAsk: boolean): Verdict {
  if (!isGuarded || danger === null || danger.step < DANGER_STEP || verdict.decision === 'deny') return verdict
  const reason = guardReason(danger.name)
  if (!canAsk) return { decision: 'deny', reason: `${reason}. Blocked: no one is available to approve it.` }
  if (verdict.decision === 'ask') {
    const was = verdict.reason
    return was === undefined || was.startsWith(GUARD_PREFIX) ? { ...verdict, reason: was ?? reason } : { ...verdict, reason: `${reason} (${was})` }
  }
  return { decision: 'ask', reason }
}
