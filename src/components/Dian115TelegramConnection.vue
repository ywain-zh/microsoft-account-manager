<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue';
import { NButton, NFormItem, NInput } from 'naive-ui';
import SecretInput from './SecretInput.vue';
import { api } from '../api';
import type { Dian115TelegramStatus } from '../types';

const props = defineProps<{ accountId?: number; connected?: boolean; phone?: string }>();
const emit = defineEmits<{ changed: []; 'update:phone': [value: string] }>();
const status = ref<Dian115TelegramStatus>({
  step: 'disconnected',
  username: null,
  userId: null,
  retryAt: null,
});
const phone = computed({ get: () => props.phone || '', set: value => emit('update:phone', value) });
const code = ref('');
const password = ref('');
const busy = ref(false);
const error = ref('');
const now = ref(Date.now() / 1000);
const timer = setInterval(() => {
  now.value = Date.now() / 1000;
}, 1000);
onUnmounted(() => {
  clearInterval(timer);
  code.value = '';
  password.value = '';
});
const waiting = computed(() => Boolean(status.value.retryAt && status.value.retryAt > now.value));
const expired = computed(() => Boolean(status.value.expiresAt && status.value.expiresAt <= now.value));
const stateLabel = computed(
  () =>
    ({ disconnected: '尚未连接', code: '等待验证码', password: '等待两步验证', connected: '已连接' })[
      status.value.step
    ],
);
function dateLabel(value: number) {
  return new Date(value * 1000).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
}
async function refresh() {
  if (!props.accountId) return;
  try {
    status.value = await api.getDian115TelegramStatus(props.accountId);
    if (!phone.value && status.value.phone) phone.value = status.value.phone;
  } catch (e) {
    error.value = e instanceof Error ? e.message : '读取连接状态失败';
  }
}
watch(
  () => props.accountId,
  () => {
    code.value = '';
    password.value = '';
    error.value = '';
    void refresh();
  },
  { immediate: true },
);
watch(
  () => props.connected,
  () => {
    void refresh();
  },
);
async function login(step: 'start' | 'code' | 'password') {
  if (!props.accountId || busy.value || waiting.value) return;
  busy.value = true;
  error.value = '';
  try {
    const result = await api.loginDian115Telegram(
      props.accountId,
      step,
      step === 'start'
        ? { phone: phone.value }
        : step === 'code'
          ? { code: code.value }
          : { password: password.value },
    );
    status.value = result;
    if (result.ok === false) error.value = result.message || '登录失败';
    if (result.step === 'connected') {
      emit('changed');
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : '登录失败';
  } finally {
    code.value = '';
    password.value = '';
    busy.value = false;
  }
}
async function disconnect() {
  if (!props.accountId || busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    status.value = await api.disconnectDian115Telegram(props.accountId);
    emit('changed');
  } catch (e) {
    error.value = e instanceof Error ? e.message : '断开失败';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="connection" aria-label="Telegram 个人账号连接" :aria-busy="busy">
    <div class="connection-heading">
      <h3>连接个人 Telegram 账号</h3>
      <span>{{ stateLabel }}</span>
    </div>
    <p v-if="!accountId">先保存 API 配置，再完成一次登录。验证码通常出现在 Telegram 官方会话中。</p>
    <template v-else>
      <p v-if="status.step === 'connected'">
        当前账号：{{ status.username }}。签到目标固定为 @madowchat_bot。
      </p>
      <p v-else>
        使用已绑定 MADREEL 的个人 Telegram 账号。连接使用已保存的 API
        配置；修改后请先保存。验证码与两步验证密码不会保存。
      </p>
      <p v-if="waiting" role="status">
        Telegram 要求等待至 {{ dateLabel(status.retryAt!) }}（北京时间），届时再操作。
      </p>
      <p v-if="expired" role="status">此次登录已过期，请重新连接。</p>
      <p v-else-if="status.expiresAt">登录流程有效至 {{ dateLabel(status.expiresAt) }}（北京时间）。</p>
      <p v-if="error" class="connection-error" role="alert">{{ error }}</p>
      <template v-if="status.step === 'disconnected' || status.step === 'connected' || expired">
        <n-form-item label="Telegram 手机号（含国际区号）"
          ><n-input
            v-model:value="phone"
            placeholder="例如 +86…"
            :disabled="busy"
            :input-props="{ autocomplete: 'off', inputmode: 'tel' }"
        /></n-form-item>
        <n-button :loading="busy" :disabled="waiting || !phone.trim()" @click="login('start')">{{
          status.step === 'connected' ? '重新授权 Telegram' : '连接 Telegram'
        }}</n-button>
      </template>
      <template v-else-if="status.step === 'code'">
        <n-form-item label="Telegram 登录验证码"
          ><n-input
            v-model:value="code"
            placeholder="查看 Telegram 官方消息"
            :disabled="busy"
            :input-props="{ autocomplete: 'off', inputmode: 'numeric' }"
            @keydown.enter.prevent="login('code')"
        /></n-form-item>
        <n-button :loading="busy" :disabled="waiting || !code" @click="login('code')">提交验证码</n-button>
      </template>
      <template v-else-if="status.step === 'password'">
        <n-form-item label="Telegram 两步验证密码"
          ><SecretInput
            v-model:value="password"
            :input-props="{ autocomplete: 'new-password' }"
            placeholder="你在 Telegram 中设置的两步验证密码"
        /></n-form-item>
        <n-button :loading="busy" :disabled="waiting || !password" @click="login('password')"
          >完成授权</n-button
        >
      </template>
      <div class="connection-actions">
        <n-button :disabled="busy" @click="refresh">刷新连接状态</n-button>
        <n-button v-if="status.step !== 'disconnected'" :disabled="busy" @click="disconnect">{{
          status.step === 'connected' ? '断开本地授权' : '取消登录'
        }}</n-button>
      </div>
      <p v-if="status.step === 'connected'">
        断开会清除工具箱保存的会话并关闭自动签到。若要撤销 Telegram 端授权，可到 Telegram「设置 →
        设备」结束对应会话。
      </p>
    </template>
  </section>
</template>

<style scoped>
.connection {
  padding: 16px;
  margin: 16px 0;
  border: 1px solid var(--border-color, #e5e7eb);
  border-radius: 12px;
}
.connection-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
h3 {
  font-size: 15px;
  margin: 0;
}
.connection p {
  font-size: 13px;
  line-height: 1.65;
  margin: 12px 0;
}
.connection-error {
  color: var(--error-color, #d03050);
}
.connection-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 12px;
}
.connection :deep(.n-button) {
  min-height: 40px;
}
</style>
