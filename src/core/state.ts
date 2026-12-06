import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { readState, writeState } from './storage'
import { evaluate } from '../domain/analysis'
import { buildTake, evaluateSplice, spliceFingerprint } from '../domain/splice'
import { spliceFields, fromSpliceParameters } from '../domain/spliceRecords'
import { validateFields } from './validation'
import type { Item, Parameters, Role, Snapshot, State, SplicePlan } from './types'

export function createWorkspace() {
  let current: State = readState() ?? { items: structuredClone(seedRecords), runs: [], handoffs: [], splices: [], role: 'operator' }
  const observers = new Set<() => void>()

  function commit(next: State) {
    const error = writeState(next)
    if (!error) {
      current = next
      for (const refresh of observers) refresh()
    }
    return error
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role) { return commit({ ...current, role }) },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      if (!item.id) return commit({ ...current, items: [...current.items, { ...item, id: crypto.randomUUID() }] })
      return commit({ ...current, items: current.items.map(existing => existing.id === item.id ? item : existing) })
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      return commit({ ...current, items: current.items.filter(item => item.id !== id) })
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      try {
        const run: Snapshot = {
          id: crypto.randomUUID(),
          at: new Date().toISOString(),
          scenario,
          parameters: { ...parameters },
          inputs: items.map(item => item.name + ' · ' + item.id),
          result: evaluate(items, parameters),
        }
        return commit({ ...current, runs: [run, ...current.runs] })
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },
    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      if (!current.runs.some(run => run.id === runId)) return '这份演算记录已经不存在。'
      if (current.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'
      const handoffs = [{ runId, at: new Date().toISOString(), note: note.trim(), kind: 'run' as const }, ...current.handoffs]
      return commit({ ...current, handoffs })
    },
    computeSplice(parameters: Record<string, number>, originalItems: Item[], punchItems: Item[], planId: string) {
      if (current.role === 'reader') return { error: '访客仅可查看已有结论。', planId }
      const error = validateFields(spliceFields, parameters)
      if (error) return { error, planId }
      try {
        const { guard, original, punch } = fromSpliceParameters(parameters)
        const originalTake = buildTake('original', '原轨', originalItems, original.origin, original.scale / 100, original.coverStart, original.coverEnd)
        const punchTake = buildTake('punch', '补录', punchItems, punch.origin, punch.scale / 100, punch.coverStart, punch.coverEnd)
        const result = evaluateSplice(originalTake, punchTake, guard)
        const fingerprint = spliceFingerprint([originalTake, punchTake], guard)
        const sources = [...originalItems, ...punchItems].map(item => item.name + ' · ' + item.id)
        const plan: SplicePlan = {
          id: planId,
          at: new Date().toISOString(),
          fingerprint,
          guard,
          takeSettings: {
            original: { origin: original.origin, scale: original.scale, coverStart: original.coverStart, coverEnd: original.coverEnd },
            punch: { origin: punch.origin, scale: punch.scale, coverStart: punch.coverStart, coverEnd: punch.coverEnd },
          },
          sources,
          result,
        }
        // 保存失败后重试复用同一 planId：按 id 覆盖，绝不重复签发或产生重复方案。
        const rest = current.splices.filter(existing => existing.id !== planId)
        const commitError = commit({ ...current, splices: [plan, ...rest] })
        return { error: commitError, planId }
      } catch {
        return { error: '换轨演算未完成，请检查两轨输入和参数。', planId }
      }
    },
    spliceStale(plan: SplicePlan, originalItems: Item[], punchItems: Item[], parameters: Record<string, number>) {
      const { guard, original, punch } = fromSpliceParameters(parameters)
      const originalTake = buildTake('original', '原轨', originalItems, original.origin, original.scale / 100, original.coverStart, original.coverEnd)
      const punchTake = buildTake('punch', '补录', punchItems, punch.origin, punch.scale / 100, punch.coverStart, punch.coverEnd)
      return plan.fingerprint !== spliceFingerprint([originalTake, punchTake], guard)
    },
    signSplice(planId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      const plan = current.splices.some(item => item.id === planId)
      if (!plan) return '这份换轨方案已经不存在。'
      if (current.handoffs.some(handoff => handoff.runId === planId)) return '这份换轨方案已签发。'
      const handoffs = [{ runId: planId, at: new Date().toISOString(), note: note.trim(), kind: 'splice' as const }, ...current.handoffs]
      return commit({ ...current, handoffs })
    },
  }
}

export const workspace = createWorkspace()
