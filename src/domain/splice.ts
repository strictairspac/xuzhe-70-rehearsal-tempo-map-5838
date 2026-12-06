import type { Item, SpliceCandidate, SpliceCueRoute, SplicePlan, SpliceResult, SpliceTakeInput } from '../core/types'

const decimal = (n: number) => Number(n.toFixed(3))
const near = (a: number, b: number) => Math.abs(a - b) < 1e-8

/** 线性速度段内，从段首到 end 拍的理论演奏秒数（速度倍率已折算进 bpm）。 */
function segmentSeconds(first: number, last: number, spanBeats: number, endBeats: number, scale: number): number {
  const slope = (last - first) / spanBeats
  if (Math.abs(slope) < 1e-9) return 60 * endBeats / (first * scale)
  return 60 * Math.log1p((slope * endBeats) / first) / (slope * scale)
}

/** 按各轨自己的零点与渐变速度，把乐谱拍位换算成该轨录音时间轴上的秒数。 */
export function beatTime(take: SpliceTakeInput, beat: number): number | null {
  const ordered = [...take.tempo].sort((a, b) => a.start - b.start)
  let elapsed = 0
  for (const span of ordered) {
    if (beat < span.start) break
    if (beat <= span.end || near(beat, span.end)) {
      elapsed += segmentSeconds(span.first, span.last, span.end - span.start, beat - span.start, take.scale)
      return take.origin + elapsed
    }
    elapsed += segmentSeconds(span.first, span.last, span.end - span.start, span.end - span.start, take.scale)
  }
  return null
}

export function isActionGroup(group: string): boolean {
  return /(踏板|换气|止拍|动作)/.test(group)
}

export function buildTake(key: SpliceTakeInput['key'], label: string, items: Item[], origin: number, scale: number,
  coverStart: number, coverEnd: number): SpliceTakeInput {
  const tempo = items.filter(item => item.values.kind === '速度段').map(item => ({
    start: Number(item.values.start),
    end: Number(item.values.end),
    first: Number(item.values.bpmStart),
    last: Number(item.values.bpmEnd),
  })).sort((a, b) => a.start - b.start)
  const cues = items.filter(item => item.values.kind === '提示点').map(item => ({
    id: item.id,
    name: item.name,
    beat: Number(item.values.start),
    recorded: Number(item.values.recorded),
    group: item.group,
    action: isActionGroup(item.group),
  })).sort((a, b) => a.beat - b.beat)
  return { key, label, origin, scale, coverStart, coverEnd, tempo, cues }
}

/** 对参与换轨的输入与控制参数求指纹；速度、零点或守护窗一改，旧方案即失效。 */
export function spliceFingerprint(takes: SpliceTakeInput[], guard: number): string {
  const payload = {
    guard,
    takes: takes.map(take => ({
      key: take.key,
      origin: take.origin,
      scale: take.scale,
      coverStart: take.coverStart,
      coverEnd: take.coverEnd,
      tempo: take.tempo,
      cues: take.cues.map(cue => [cue.id, cue.beat, cue.recorded, cue.group]),
    })),
  }
  let hash = 5381
  const text = JSON.stringify(payload)
  for (let index = 0; index < text.length; index++) hash = ((hash << 5) + hash + text.charCodeAt(index)) | 0
  return (hash >>> 0).toString(36) + ':' + text.length
}

const integerBeats = (from: number, to: number) => {
  const beats: number[] = []
  for (let beat = Math.ceil(from); beat <= to + 1e-9; beat++) beats.push(beat)
  return beats
}

export function evaluateSplice(original: SpliceTakeInput, punch: SpliceTakeInput, guard: number): SpliceResult {
  const validGuard = Number.isFinite(guard) && guard >= 0
  const settingsReady = validGuard && [original, punch].every(take =>
    Number.isFinite(take.origin) && take.origin >= 0 && Number.isFinite(take.scale) && take.scale > 0 &&
    Number.isFinite(take.coverStart) && Number.isFinite(take.coverEnd) && take.coverEnd > take.coverStart &&
    take.tempo.length > 0)

  const findings: SpliceResult['findings'] = []
  const candidates: SpliceCandidate[] = []
  if (!settingsReady) {
    return {
      solvable: false, seam: null, candidates, routes: [],
      headline: '换轨参数待补全',
      summary: '请确认两轨的录音零点、速度倍率、覆盖区间和至少一个速度段，并填写非负守护拍窗。',
      metrics: [
        { label: '候选整拍', value: '—', detail: '两轨共同覆盖区间内的整数拍' },
        { label: '可行接缝', value: '—', detail: '通过全部约束的整拍' },
        { label: '补录保留', value: '—', detail: '接缝后仍由补录承担的拍数' },
      ],
      findings: [{ id: 'splice-config', title: '换轨设置不完整', detail: '参数未通过校验，暂不计算接缝。', value: '待补全', tone: 'warn' }],
      plot: { title: '各候选整拍距最近动作的拍数', unit: '拍', variant: 'bars', marks: [] },
    }
  }

  // 只在两遍都录到的整拍接入：取两轨覆盖区间的交集。
  const overlapFrom = Math.max(original.coverStart, punch.coverStart)
  const overlapTo = Math.min(original.coverEnd, punch.coverEnd)
  const beats = integerBeats(overlapFrom, overlapTo)

  // 同拍也要分清动作：两轨在同一整拍都录到动作声，该拍不能接缝。
  const originalActionBeats = new Set(original.cues.filter(cue => cue.action).map(cue => cue.beat))
  const punchActionBeats = new Set(punch.cues.filter(cue => cue.action).map(cue => cue.beat))
  const clashingBeats = new Set([...originalActionBeats].filter(beat => punchActionBeats.has(beat)))

  const cueIndex = new Map<string, { original?: typeof original.cues[number]; punch?: typeof punch.cues[number] }>()
  for (const cue of original.cues) {
    const entry = cueIndex.get(cue.id) ?? {}
    entry.original = cue
    cueIndex.set(cue.id, entry)
  }
  for (const cue of punch.cues) {
    const entry = cueIndex.get(cue.id) ?? {}
    entry.punch = cue
    cueIndex.set(cue.id, entry)
  }
  const cueIds = [...cueIndex.keys()]

  for (const beat of beats) {
    const reasons: string[] = []
    const nearestOriginal = original.cues.filter(cue => cue.action).reduce(
      (best, cue) => Math.min(best, Math.abs(cue.beat - beat)), Infinity)
    const nearestPunch = punch.cues.filter(cue => cue.action).reduce(
      (best, cue) => Math.min(best, Math.abs(cue.beat - beat)), Infinity)
    const originalActionDistance = Number.isFinite(nearestOriginal) ? nearestOriginal : null
    const punchActionDistance = Number.isFinite(nearestPunch) ? nearestPunch : null

    if (clashingBeats.has(beat)) reasons.push('两轨在本拍都有动作声，无法分清动作')
    if (originalActionDistance !== null && originalActionDistance < guard) reasons.push(`距原轨动作仅 ${decimal(originalActionDistance)} 拍，小于守护窗 ${decimal(guard)} 拍`)
    if (punchActionDistance !== null && punchActionDistance < guard) reasons.push(`距补录动作仅 ${decimal(punchActionDistance)} 拍，小于守护窗 ${decimal(guard)} 拍`)

    // 接缝前用原轨、接缝后用补录：原轨承担 < beat，补录承担 >= beat。
    let coverageOk = true
    for (const id of cueIds) {
      const entry = cueIndex.get(id)!
      const onOriginal = entry.original && entry.original.beat < beat - 1e-9
      const onPunch = entry.punch && entry.punch.beat >= beat - 1e-9
      const chosen = onOriginal ? entry.original! : onPunch ? entry.punch! : undefined
      if (!chosen) {
        coverageOk = false
        reasons.push(`提示「${entry.original?.name ?? entry.punch?.name}」在接缝两侧缺少任一轨录音`)
        continue
      }
      if (!Number.isFinite(chosen.recorded) || chosen.recorded < 0) {
        coverageOk = false
        reasons.push(`提示「${chosen.name}」缺少有效录音标记时间`)
      }
    }
    if (!coverageOk) reasons.push('接缝前后合并后无法让每个谱上提示恰好响一次')

    const seamOriginal = beatTime(original, beat)
    const seamPunch = beatTime(punch, beat)
    const retained = punch.coverEnd - beat
    const distances = [originalActionDistance, punchActionDistance].filter((value): value is number => value !== null)
    const safety = distances.length ? Math.min(...distances) : null
    candidates.push({
      beat,
      viable: reasons.length === 0,
      originalActionDistance,
      punchActionDistance,
      safety,
      seamOriginal: seamOriginal === null ? null : decimal(seamOriginal),
      seamPunch: seamPunch === null ? null : decimal(seamPunch),
      retained: decimal(retained),
      reasons: [...new Set(reasons)],
    })
  }

  const viable = candidates.filter(candidate => candidate.viable)
  // 接早些能多留一段补录：可行候选里取最小整拍；同拍再以最大安全余量兜底。
  const chosen = viable.sort((a, b) => a.beat - b.beat || (b.safety ?? -1) - (a.safety ?? -1))[0] ?? null

  const routes: SpliceCueRoute[] = chosen ? cueIds.map(id => {
    const entry = cueIndex.get(id)!
    const name = entry.original?.name ?? entry.punch!.name
    const group = entry.original?.group ?? entry.punch!.group
    const beatPosition = entry.original?.beat ?? entry.punch!.beat
    const side: SpliceCueRoute['side'] = entry.original && entry.original.beat < chosen.beat - 1e-9 ? 'original' : 'punch'
    const used = side === 'original' ? entry.original! : entry.punch!
    return {
      id, name, group, beat: beatPosition, side, covered: true,
      detail: `第 ${beatPosition} 拍 · 由${side === 'original' ? '原轨' : '补录'}承担 · 录音 ${decimal(used.recorded)} s`,
    }
  }) : []

  if (chosen) {
    for (const route of routes) {
      findings.push({
        id: route.id,
        title: route.name,
        detail: route.detail,
        value: route.side === 'original' ? '原轨·接缝前' : '补录·接缝后',
        tone: 'good',
      })
    }
    const clashCount = candidates.filter(candidate => clashingBeats.has(candidate.beat)).length
    if (clashCount) {
      findings.push({ id: 'splice-clash', title: '同拍动作避让', detail: `${clashCount} 个整拍因两轨同拍都有动作声被排除。`, value: `${clashCount} 拍回避`, tone: 'warn' })
    }
  } else if (!beats.length) {
    findings.push({ id: 'splice-overlap', title: '没有共同整拍', detail: `两轨覆盖区间交集为第 ${decimal(overlapFrom)}–${decimal(overlapTo)} 拍，其中没有可接入的整拍。`, value: '搁置', tone: 'warn' })
  } else {
    findings.push({ id: 'splice-none', title: '无可行接缝', detail: `${beats.length} 个共同整拍均未通过守护窗、同拍动作或提示覆盖校验，本次换轨搁置。`, value: '搁置', tone: 'warn' })
  }

  const retainedBest = chosen ? chosen.retained : null
  const marks = candidates.slice(0, 12).map(candidate => ({
    label: `第 ${candidate.beat} 拍`,
    value: Math.round((candidate.safety ?? 0) * 100) / 100,
    limit: guard,
    group: candidate.viable ? '可行' : '排除',
  }))

  return {
    solvable: Boolean(chosen),
    seam: chosen ? chosen.beat : null,
    headline: chosen ? `建议在第 ${chosen.beat} 整拍换轨` : '无解，本次换轨搁置',
    summary: chosen
      ? `共同覆盖第 ${decimal(overlapFrom)}–${decimal(overlapTo)} 拍，${viable.length} 个可行整拍；取最早的第 ${chosen.beat} 拍，补录保留 ${chosen.retained} 拍，接缝两侧最近动作余量 ${chosen.safety === null ? '无动作标记' : decimal(chosen.safety) + ' 拍'}。`
      : `共同覆盖第 ${decimal(overlapFrom)}–${decimal(overlapTo)} 拍，共 ${beats.length} 个整拍，无一满足全部约束。`,
    metrics: [
      { label: '候选整拍', value: `${beats.length}`, detail: '两轨共同覆盖区间内的整数拍' },
      { label: '可行接缝', value: `${viable.length}`, detail: '通过守护窗、同拍动作与提示覆盖校验' },
      { label: '补录保留', value: retainedBest === null ? '—' : `${retainedBest} 拍`, detail: '接缝后仍由补录承担的拍数' },
      { label: '原轨接缝点', value: chosen?.seamOriginal === undefined || chosen?.seamOriginal === null ? '—' : `${chosen.seamOriginal} s`, detail: '按原轨零点与渐变速度换算' },
      { label: '补录接缝点', value: chosen?.seamPunch === undefined || chosen?.seamPunch === null ? '—' : `${chosen.seamPunch} s`, detail: '按补录零点与渐变速度换算' },
    ],
    findings,
    candidates,
    routes,
    plot: { title: '各候选整拍距最近动作的拍数', unit: '拍', variant: 'bars', marks },
  }
}

export function planFingerprintStale(plan: SplicePlan, original: SpliceTakeInput, punch: SpliceTakeInput, guard: number): boolean {
  return plan.fingerprint !== spliceFingerprint([original, punch], guard)
}
