<script setup>
import { onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api, setAuth, isLoggedIn } from '../api';
import { PASSWORD_HELP_TEXT, passwordValidationMessage } from '../password-policy';

const route = useRoute();
const router = useRouter();
const mode = ref('login'); // login | register | forgot
const email = ref('');
const password = ref('');
const password2 = ref('');
const code = ref('');
const name = ref('');
const company_name = ref('');
const source = ref('other');
const invite_code = ref('');
const msg = ref('');
const err = ref('');
const sending = ref(false);
const busy = ref(false);

onMounted(() => {
  if (isLoggedIn.value) {
    router.replace(route.query.redirect || '/listings');
  }
});

function switchMode(m) {
  mode.value = m;
  err.value = '';
  msg.value = '';
  code.value = '';
  password.value = '';
  password2.value = '';
}

async function sendOtp() {
  err.value = '';
  msg.value = '';
  const em = email.value.trim().toLowerCase();
  if (!em.includes('@')) {
    err.value = '请输入正确邮箱';
    return;
  }
  sending.value = true;
  try {
    const path =
      mode.value === 'forgot' ? '/customer/password/forgot-otp' : '/customer/register/otp';
    const res = await api(path, { method: 'POST', body: { email: em } });
    msg.value = res.data?.dev_otp
      ? `验证码已发送（开发环境：${res.data.dev_otp}）`
      : '验证码已发送，请查收邮箱';
  } catch (e) {
    err.value = e.message;
  } finally {
    sending.value = false;
  }
}

async function submitLogin() {
  err.value = '';
  busy.value = true;
  try {
    const account = email.value.trim();
    const body = /^1\d{10}$/.test(account)
      ? { phone: account, password: password.value }
      : { email: account.toLowerCase(), password: password.value };
    const res = await api('/customer/login', {
      method: 'POST',
      body,
    });
    setAuth(res.data.token, res.data.user);
    router.replace(route.query.redirect || '/listings');
  } catch (e) {
    err.value = e.message;
  } finally {
    busy.value = false;
  }
}

async function submitRegister() {
  err.value = '';
  const passwordError = passwordValidationMessage(password.value);
  if (passwordError) {
    err.value = passwordError;
    return;
  }
  if (password.value !== password2.value) {
    err.value = '两次密码不一致';
    return;
  }
  busy.value = true;
  try {
    const res = await api('/customer/register', {
      method: 'POST',
      body: {
        email: email.value.trim().toLowerCase(),
        password: password.value,
        code: code.value.trim(),
        name: name.value || undefined,
        company_name: company_name.value || undefined,
        source: source.value || 'other',
        invite_code: invite_code.value || undefined,
      },
    });
    setAuth(res.data.token, res.data.user);
    router.replace(route.query.redirect || '/listings');
  } catch (e) {
    err.value = e.message;
  } finally {
    busy.value = false;
  }
}

async function submitReset() {
  err.value = '';
  const passwordError = passwordValidationMessage(password.value);
  if (passwordError) {
    err.value = passwordError;
    return;
  }
  if (password.value !== password2.value) {
    err.value = '两次密码不一致';
    return;
  }
  busy.value = true;
  try {
    await api('/customer/password/reset', {
      method: 'POST',
      body: {
        email: email.value.trim().toLowerCase(),
        code: code.value.trim(),
        password: password.value,
      },
    });
    msg.value = '密码已重置，请登录';
    switchMode('login');
  } catch (e) {
    err.value = e.message;
  } finally {
    busy.value = false;
  }
}

function onSubmit() {
  if (mode.value === 'login') return submitLogin();
  if (mode.value === 'register') return submitRegister();
  return submitReset();
}
</script>

<template>
  <div class="login-page">
    <div class="login-card">
      <div class="login-brand">
        <span class="login-brand-mark" aria-hidden="true"></span>
        <span class="login-brand-name">CompriX</span>
      </div>
      <h1 class="login-title">
        {{ mode === 'login' ? '登录' : mode === 'register' ? '注册' : '重置密码' }}
      </h1>
      <p class="login-desc">
        {{
          mode === 'login'
            ? '支持邮箱或手机号及密码登录。'
            : '使用邮箱验证码完成注册或重置密码。'
        }}
      </p>

    <div class="login-tabs">
      <button
        type="button"
        :class="{ active: mode === 'login' }"
        @click="switchMode('login')"
      >
        登录
      </button>
      <button
        type="button"
        :class="{ active: mode === 'register' }"
        @click="switchMode('register')"
      >
        注册
      </button>
      <button
        type="button"
        :class="{ active: mode === 'forgot' }"
        @click="switchMode('forgot')"
      >
        忘记密码
      </button>
    </div>

    <form class="login-form space-y-4" @submit.prevent="onSubmit">
      <label class="field-label">
        {{ mode === 'login' ? '邮箱或手机号' : '邮箱' }}
        <input
          v-model="email"
          :type="mode === 'login' ? 'text' : 'email'"
          class="mt-1.5 w-full font-mono"
          autocomplete="username"
          required
        />
      </label>

      <label v-if="mode !== 'login'" class="field-label">
        验证码
        <div class="mt-1.5 flex flex-col gap-2 sm:flex-row">
          <input
            v-model="code"
            class="w-full min-w-0 font-mono"
            maxlength="6"
            inputmode="numeric"
            autocomplete="one-time-code"
            required
          />
          <button type="button" class="btn-secondary w-full shrink-0 sm:w-auto sm:!px-3" :disabled="sending" @click="sendOtp">
            {{ sending ? '发送中…' : '获取验证码' }}
          </button>
        </div>
      </label>

      <label class="field-label">
        {{ mode === 'forgot' ? '新密码' : '密码' }}
        <input
          v-model="password"
          type="password"
          class="mt-1.5 w-full"
          :autocomplete="mode === 'login' ? 'current-password' : 'new-password'"
          :minlength="mode === 'login' ? 1 : 12"
          :maxlength="mode === 'login' ? undefined : 72"
          required
        />
      </label>

      <p v-if="mode !== 'login'" class="text-xs text-slate-400">{{ PASSWORD_HELP_TEXT }}</p>

      <label v-if="mode !== 'login'" class="field-label">
        确认密码
        <input
          v-model="password2"
          type="password"
          class="mt-1.5 w-full"
          autocomplete="new-password"
          minlength="12"
          maxlength="72"
          required
        />
      </label>

      <template v-if="mode === 'register'">
        <label class="field-label">
          姓名（选填）
          <input v-model="name" class="mt-1.5 w-full" autocomplete="name" />
        </label>
        <label class="field-label">
          公司名称（选填）
          <input v-model="company_name" class="mt-1.5 w-full" autocomplete="organization" />
        </label>
        <label class="field-label">
          了解渠道
          <el-select v-model="source" class="mt-1.5 w-full">
            <el-option label="朋友推荐" value="friend" />
            <el-option label="合作伙伴" value="partner" />
            <el-option label="销售触达" value="sales" />
            <el-option label="活动/展会" value="event" />
            <el-option label="其他" value="other" />
          </el-select>
        </label>
        <label class="field-label">
          邀请码（选填）
          <input v-model="invite_code" class="mt-1.5 w-full font-mono" />
        </label>
      </template>

      <p v-if="msg" class="login-message" role="status">{{ msg }}</p>
      <p v-if="err" class="login-error" role="alert">{{ err }}</p>
      <button type="submit" class="btn-primary w-full" :disabled="busy">
        {{
          busy
            ? '提交中…'
            : mode === 'login'
              ? '登录'
              : mode === 'register'
                ? '注册并登录'
                : '重置密码'
        }}
      </button>
    </form>
    </div>
  </div>
</template>

<style scoped>
.login-page {
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 24px;
  background:
    radial-gradient(900px 420px at 20% 0%, rgba(37, 99, 235, 0.08), transparent 55%),
    radial-gradient(700px 360px at 90% 100%, rgba(245, 158, 11, 0.07), transparent 50%),
    linear-gradient(160deg, #eef1f6 0%, #e8edf5 45%, #f0f2f5 100%);
}
.login-card {
  width: min(400px, 100%);
  padding: 32px 28px 28px;
  border: 1px solid #ebeef5;
  border-radius: 8px;
  background: #fff;
  box-shadow: 0 16px 48px rgba(15, 23, 42, 0.1);
}
.login-brand { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; }
.login-brand-mark { width: 4px; height: 18px; border-radius: 1px; background: #f59e0b; }
.login-brand-name { color: #111827; font-family: 'IBM Plex Mono', ui-monospace, monospace; font-size: 15px; font-weight: 600; letter-spacing: .14em; }
.login-title { margin: 18px 0 6px; color: #111827; font-size: 22px; font-weight: 600; letter-spacing: -.02em; }
.login-desc { margin: 0 0 22px; color: #6b7280; font-size: 13px; line-height: 1.5; }
.login-tabs { display: flex; gap: 4px; margin-bottom: 20px; border-bottom: 1px solid #ebeef5; }
.login-tabs button { padding: 10px 12px; color: #6b7280; font-size: 14px; }
.login-tabs button.active { color: #2563eb; box-shadow: inset 0 -2px #2563eb; }
.login-form .field-label { color: #374151; font-size: 14px; font-weight: 400; text-transform: none; letter-spacing: normal; }
.login-message { color: #15803d; font-size: 14px; }
.login-error { color: #dc2626; font-size: 14px; }
@media (max-width: 480px) { .login-page { padding: 16px; } .login-card { padding: 28px 20px; } }
</style>

