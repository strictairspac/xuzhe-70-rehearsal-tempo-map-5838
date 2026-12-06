import type { Field, Item } from '../core/types'

const tempo = (start: number, end: number, bpmStart: number, bpmEnd: number): Item['values'] =>
  ({ kind: '速度段', start, end, bpmStart, bpmEnd, recorded: 0 })
const cue = (start: number, recorded: number): Item['values'] => ({ kind: '提示点', start, end: 0, bpmStart: 0, bpmEnd: 0, recorded })

/** 原轨：整遍录音，覆盖第 0–64 拍，录音零点 0.055 s，原速。 */
export const seedOriginal: Item[] = [
  { id: 'O-S1', name: '原轨·开篇渐快', group: '原轨速度', values: tempo(0, 16, 82, 106), note: '弦乐从 82 bpm 推起。' },
  { id: 'O-S2', name: '原轨·中段平速', group: '原轨速度', values: tempo(16, 36, 106, 106), note: '主奏成型后维持 106 bpm。' },
  { id: 'O-S3', name: '原轨·桥尾渐慢', group: '原轨速度', values: tempo(36, 52, 106, 74), note: '小号尾句渐慢。' },
  { id: 'O-S4', name: '原轨·尾奏平速', group: '原轨速度', values: tempo(52, 64, 74, 74), note: '四拍还原落幕。' },
  { id: 'Cue-01', name: '第二句踏板', group: '琴组动作', values: cue(8, 5.51), note: '原轨第一遍换踏板。' },
  { id: 'Cue-02', name: '转场推灯', group: '灯光提示', values: cue(17.5, 11.4), note: '灯控声道打点。' },
  { id: 'Cue-03', name: '中段换气', group: '管组动作', values: cue(32, 19.44), note: '长音换气，仅原轨录到。' },
  { id: 'Cue-04', name: '尾句弱音', group: '管组动作', values: cue(47.5, 29.18), note: '弱音器接触瞬间标记。' },
  { id: 'Cue-06', name: '尾奏换踏板', group: '琴组动作', values: cue(56, 35.62), note: '尾奏中的整拍踏板动作。' },
  { id: 'Cue-05', name: '全员止拍', group: '尾奏动作', values: cue(64, 42.25), note: '尾奏衰减位置。' },
]

/** 补录：第三遍练习从渐慢起点接入，覆盖第 36–64 拍，自有录音零点与渐变速度。 */
export const seedPunch: Item[] = [
  { id: 'P-S1', name: '补录·桥尾渐慢', group: '补录速度', values: tempo(36, 52, 104, 72), note: '补录遍速度略收，104→72 bpm。' },
  { id: 'P-S2', name: '补录·尾奏平速', group: '补录速度', values: tempo(52, 64, 72, 72), note: '补录尾奏维持 72 bpm。' },
  { id: 'Cue-04', name: '尾句弱音', group: '管组动作', values: cue(47.5, 9.8), note: '补录轨弱音器接触标记。' },
  { id: 'Cue-06', name: '尾奏换踏板', group: '琴组动作', values: cue(56, 16.24), note: '补录轨同拍踏板动作。' },
  { id: 'Cue-05', name: '全员止拍', group: '尾奏动作', values: cue(64, 22.9), note: '补录轨止拍。' },
]

export type TakeSettings = { origin: number; scale: number; coverStart: number; coverEnd: number }

export const seedTakeSettings: { original: TakeSettings; punch: TakeSettings; guard: number } = {
  guard: 4,
  original: { origin: 0.055, scale: 100, coverStart: 0, coverEnd: 64 },
  punch: { origin: 2.4, scale: 100, coverStart: 36, coverEnd: 64 },
}

export const spliceGuardField: Field = { key: 'guard', label: '动作守护拍窗', type: 'number', min: 0, max: 16, step: 0.5, unit: '拍' }

export function takeFields(prefix: 'o' | 'p'): Field[] {
  return [
    { key: prefix + 'Origin', label: '录音零点', type: 'number', min: 0, max: 120, step: 0.001, unit: 's' },
    { key: prefix + 'Scale', label: '速度倍率', type: 'number', min: 30, max: 180, step: 1, unit: '%' },
    { key: prefix + 'CoverStart', label: '覆盖起始拍', type: 'number', min: 0, max: 3000, step: 0.25, unit: '拍' },
    { key: prefix + 'CoverEnd', label: '覆盖结束拍', type: 'number', min: 0, max: 3000, step: 0.25, unit: '拍' },
  ]
}

export const spliceFields: Field[] = [spliceGuardField, ...takeFields('o'), ...takeFields('p')]

export function toSpliceParameters(guard: number, original: TakeSettings, punch: TakeSettings): Record<string, number> {
  return {
    guard,
    oOrigin: original.origin, oScale: original.scale, oCoverStart: original.coverStart, oCoverEnd: original.coverEnd,
    pOrigin: punch.origin, pScale: punch.scale, pCoverStart: punch.coverStart, pCoverEnd: punch.coverEnd,
  }
}

export function fromSpliceParameters(parameters: Record<string, number>): { guard: number; original: TakeSettings; punch: TakeSettings } {
  return {
    guard: parameters.guard,
    original: { origin: parameters.oOrigin, scale: parameters.oScale, coverStart: parameters.oCoverStart, coverEnd: parameters.oCoverEnd },
    punch: { origin: parameters.pOrigin, scale: parameters.pScale, coverStart: parameters.pCoverStart, coverEnd: parameters.pCoverEnd },
  }
}
