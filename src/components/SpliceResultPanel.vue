<script setup lang="ts">
import type { SpliceResult } from '../core/types'
import PlotPanel from './PlotPanel.vue'
import MetricsStrip from './MetricsStrip.vue'

defineProps<{ result: SpliceResult }>()
</script>

<template>
  <div class="result-stack" data-testid="splice-result">
    <section class="panel">
      <h2>{{ result.headline }}</h2>
      <p>{{ result.summary }}</p>
      <MetricsStrip :metrics="result.metrics" />
    </section>
    <section class="panel">
      <h2>候选整拍</h2>
      <div class="table-scroll">
        <table aria-label="换轨候选整拍">
          <thead>
            <tr>
              <th scope="col">接缝拍</th>
              <th scope="col">是否可行</th>
              <th scope="col">原轨动作余量</th>
              <th scope="col">补录动作余量</th>
              <th scope="col">补录保留</th>
              <th scope="col">原轨接缝点</th>
              <th scope="col">补录接缝点</th>
              <th scope="col">排除原因</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="candidate in result.candidates" :key="candidate.beat" :class="{ 'row-chosen': result.seam === candidate.beat }">
              <th scope="row">第 {{ candidate.beat }} 拍</th>
              <td><StatusPill :tone="candidate.viable ? 'good' : 'warn'">{{ candidate.viable ? (result.seam === candidate.beat ? '选用' : '可行') : '排除' }}</StatusPill></td>
              <td>{{ candidate.originalActionDistance === null ? '—' : candidate.originalActionDistance + ' 拍' }}</td>
              <td>{{ candidate.punchActionDistance === null ? '—' : candidate.punchActionDistance + ' 拍' }}</td>
              <td>{{ candidate.retained === null ? '—' : candidate.retained + ' 拍' }}</td>
              <td>{{ candidate.seamOriginal === null ? '—' : candidate.seamOriginal + ' s' }}</td>
              <td>{{ candidate.seamPunch === null ? '—' : candidate.seamPunch + ' s' }}</td>
              <td><small>{{ candidate.reasons.length ? candidate.reasons.join('；') : '满足全部约束' }}</small></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
    <section class="panel">
      <PlotPanel :plot="result.plot" />
      <h2>提示归属（接缝前后恰好响一次）</h2>
      <ul class="findings">
        <li v-for="route in result.routes" :key="route.id">
          <div><h3>{{ route.name }}</h3><p>{{ route.detail }}</p></div>
          <StatusPill :tone="route.side === 'original' ? 'neutral' : 'good'">{{ route.side === 'original' ? '原轨·接缝前' : '补录·接缝后' }}</StatusPill>
        </li>
        <li v-for="finding in result.findings.filter(item => item.id.startsWith('splice-'))" :key="finding.id">
          <div><h3>{{ finding.title }}</h3><p>{{ finding.detail }}</p></div>
          <StatusPill :tone="finding.tone">{{ finding.value }}</StatusPill>
        </li>
      </ul>
    </section>
  </div>
</template>
