<script setup lang="ts">
import { computed, ref } from 'vue'
import { meta } from '../core/workspace'
import { useWorkspace, workspace } from '../store'
import { exportSplice } from '../core/exports'
import FieldInput from '../components/FieldInput.vue'
import SectionHead from '../components/SectionHead.vue'
import SpliceResultPanel from '../components/SpliceResultPanel.vue'
import {
  seedOriginal, seedPunch, seedTakeSettings, spliceGuardField, takeFields, toSpliceParameters,
} from '../domain/spliceRecords'
import type { Field, InputValue, Item, SplicePlan } from '../core/types'

const app = useWorkspace()

const originalItems = ref<Item[]>(structuredClone(seedOriginal))
const punchItems = ref<Item[]>(structuredClone(seedPunch))
const excludedOriginal = ref<string[]>([])
const excludedPunch = ref<string[]>([])

const guard = ref(seedTakeSettings.guard)
const original = ref({ ...seedTakeSettings.original })
const punch = ref({ ...seedTakeSettings.punch })

const originalFields: Field[] = takeFields('o')
const punchFields: Field[] = takeFields('p')

const error = ref('')
const pendingPlanId = ref('')
const selectedPlanId = ref('')
const note = ref('')

const parameters = computed(() => toSpliceParameters(guard.value, original.value, punch.value))
const selectedOriginal = computed(() => originalItems.value.filter(item => !excludedOriginal.value.includes(item.id)))
const selectedPunch = computed(() => punchItems.value.filter(item => !excludedPunch.value.includes(item.id)))

const currentPlan = computed<SplicePlan | undefined>(() =>
  app.state.splices.find(plan => plan.id === selectedPlanId.value) ?? app.state.splices[0])
const signed = computed(() => app.state.handoffs.find(handoff => handoff.runId === currentPlan.value?.id))

function toggle(list: 'o' | 'p', id: string) {
  const target = list === 'o' ? excludedOriginal : excludedPunch
  target.value = target.value.includes(id) ? target.value.filter(value => value !== id) : [...target.value, id]
}

function setField(prefix: 'o' | 'p', key: string, value: InputValue) {
  const numberValue = Number(value)
  if (key === prefix + 'Origin') (prefix === 'o' ? original : punch).value.origin = numberValue
  if (key === prefix + 'Scale') (prefix === 'o' ? original : punch).value.scale = numberValue
  if (key === prefix + 'CoverStart') (prefix === 'o' ? original : punch).value.coverStart = numberValue
  if (key === prefix + 'CoverEnd') (prefix === 'o' ? original : punch).value.coverEnd = numberValue
}

function compute() {
  error.value = ''
  if (!selectedOriginal.value.length || !selectedPunch.value.length) {
    error.value = '两轨都至少要保留一条参与换轨的记录。'
    return
  }
  // 同一轮反复计算/失败重试沿用固定 ID，避免保存失败后重复签发。
  if (!pendingPlanId.value) pendingPlanId.value = crypto.randomUUID()
  const { error: failed, planId } = workspace.computeSplice(
    parameters.value, selectedOriginal.value, selectedPunch.value, pendingPlanId.value)
  if (failed) {
    error.value = failed
    return
  }
  selectedPlanId.value = planId
  note.value = ''
}

function isStale(plan: SplicePlan) {
  return workspace.spliceStale(plan, selectedOriginal.value, selectedPunch.value, parameters.value)
}
function choose(plan: SplicePlan) {
  selectedPlanId.value = plan.id
  note.value = ''
  error.value = ''
}
function sign() {
  if (!currentPlan.value) return
  if (!currentPlan.value.result.solvable) {
    error.value = '无解方案已搁置，不能签发，请调整参数后重新计算。'
    return
  }
  if (isStale(currentPlan.value)) {
    error.value = '速度、零点或守护窗已修改，旧接缝失效，请重新计算后再交接。'
    return
  }
  error.value = workspace.signSplice(currentPlan.value.id, note.value)
}
function exportPlan() {
  if (currentPlan.value) exportSplice(currentPlan.value, signed.value)
}
</script>

<template>
  <main>
    <SectionHead title="尾奏补录换轨" hint="原轨与补录按各自零点和渐变速度换算，在两轨共同覆盖的整拍选择接缝。" />
    <div class="work-grid">
      <form class="panel" novalidate @submit.prevent="compute">
        <h2>换轨参数</h2>
        <FieldInput :field="spliceGuardField" :value="guard" @change="guard = Number($event)" />
        <h3 class="take-heading">原轨</h3>
        <div class="form-grid compact">
          <FieldInput v-for="field in originalFields" :key="field.key" :field="field"
            :value="parameters[field.key]" @change="setField('o', field.key, $event)" />
        </div>
        <fieldset class="checklist">
          <legend>原轨输入记录</legend>
          <label v-for="item in originalItems" :key="item.id">
            <input type="checkbox" :checked="!excludedOriginal.includes(item.id)" @change="toggle('o', item.id)" />{{ item.name }}
          </label>
        </fieldset>

        <h3 class="take-heading">补录</h3>
        <div class="form-grid compact">
          <FieldInput v-for="field in punchFields" :key="field.key" :field="field"
            :value="parameters[field.key]" @change="setField('p', field.key, $event)" />
        </div>
        <fieldset class="checklist">
          <legend>补录输入记录</legend>
          <label v-for="item in punchItems" :key="item.id">
            <input type="checkbox" :checked="!excludedPunch.includes(item.id)" @change="toggle('p', item.id)" />{{ item.name }}
          </label>
        </fieldset>

        <div class="actions">
          <AppButton primary type="submit" :disabled="app.state.role === 'reader'">计算换轨拍位</AppButton>
        </div>
        <p v-if="error" class="feedback" role="alert">{{ error }}</p>
      </form>

      <div class="result-stack">
        <section v-if="app.state.splices.length" class="panel">
          <h2>换轨方案历史</h2>
          <div class="run-list">
            <button v-for="plan in app.state.splices" :key="plan.id" type="button" class="run-choice"
              :aria-pressed="currentPlan?.id === plan.id" @click="choose(plan)">
              <strong>{{ plan.result.headline }}</strong>
              <small>
                {{ plan.result.seam === null ? '搁置' : '第 ' + plan.result.seam + ' 拍' }}
                · {{ plan.sources.length }} 条输入
                <StatusPill v-if="isStale(plan)" tone="warn">已失效</StatusPill>
                <StatusPill v-else-if="app.state.handoffs.some(h => h.runId === plan.id)" tone="good">已签发</StatusPill>
              </small>
            </button>
          </div>
        </section>

        <SpliceResultPanel v-if="currentPlan" :result="currentPlan.result" />
        <section v-else class="panel">
          <h2>等待换轨演算</h2>
          <p>两轨按各自零点与渐变速度独立换算；只在两遍都录到的整拍接入，接早些能多留补录，接缝须远离换气与踏板。</p>
        </section>

        <section v-if="currentPlan" class="panel">
          <div class="actions">
            <h2>换轨交接</h2>
            <StatusPill :tone="signed ? 'good' : 'neutral'">{{ signed ? '已签发' : '待签发' }}</StatusPill>
            <StatusPill v-if="isStale(currentPlan)" tone="warn">旧接缝已失效</StatusPill>
          </div>
          <p v-if="signed" class="signed-note">{{ signed.note }}<br /><small>{{ signed.at }}</small></p>
          <label v-else class="field">
            <span>交接说明</span>
            <textarea v-model="note" rows="3" :disabled="app.state.role !== 'reviewer'" />
          </label>
          <div class="actions action-row">
            <AppButton v-if="!signed" primary :disabled="app.state.role !== 'reviewer' || isStale(currentPlan) || !currentPlan.result.solvable" @click="sign">
              {{ meta.handoff }}
            </AppButton>
            <AppButton :disabled="!signed || app.state.role === 'reader'" @click="exportPlan">导出换轨凭证</AppButton>
          </div>
          <p v-if="isStale(currentPlan)" class="feedback" role="alert">速度、零点或守护窗已修改，旧接缝失效，重新计算后才能交接。</p>
          <p v-else-if="!currentPlan.result.solvable" class="feedback" role="alert">本方案无解已搁置，不能签发。</p>
          <p v-else-if="!signed && app.state.role !== 'reviewer'">请切换到复核员签发。</p>
        </section>
      </div>
    </div>
  </main>
</template>
