<script setup>
import { computed, ref } from "vue";

defineOptions({
  meta: {
    title: "首页",
    showAnchor: false,
    headerShadow: false,
  },
});

const roles = [
  {
    id: "ops",
    name: "电商运营",
    beforeTitle: "多个后台来回切换",
    before: [
      { app: "商家后台", task: "看待发货订单" },
      { app: "表格", task: "整理发货表" },
      { app: "退款后台", task: "核对超时退款" },
      { app: "商家后台", task: "标记已发货" },
      { app: "评价后台", task: "回复新增差评" },
    ],
    stats: ["切换 4 次", "登录 3 个后台", "手工搬运 3 次"],
    afterTitle: "一句话问清今天最急的事",
    gain: "多后台切换 → 一句话加一次审批",
    dialogue: [
      {
        from: "user",
        text: "看下今天待发货、待处理退款和新增差评，把最急的排前面。",
      },
      {
        from: "agent",
        text: "我先读取订单、退款和评价。",
        tools: ["读取订单", "读取退款", "读取评价"],
        text2: "今天有 12 单待发货、3 笔退款待处理、2 条新差评；其中 1 笔退款已超时。",
      },
      {
        from: "approval",
        text: "把超时退款置顶，并为 2 条差评生成回复草稿",
      },
      {
        from: "user",
        text: "允许",
      },
      {
        from: "agent",
        text: "已更新看板，最急的排在前面：",
        order: ["退款 3", "差评 2", "待发货 12"],
      },
      {
        from: "trace",
        text: "全程留痕：3 次读取 · 1 次写入 · 1 次确认",
      },
    ],
  },
  {
    id: "marketing",
    name: "市场投放",
    beforeTitle: "数据分散在多个后台",
    before: [
      { app: "广告后台", task: "看各渠道花费" },
      { app: "表格", task: "合并导出数据" },
      { app: "内容后台", task: "导出投放数据" },
      { app: "报表系统", task: "下载汇总表" },
      { app: "广告后台", task: "暂停异常计划" },
    ],
    stats: ["切换 4 次", "登录 3 个后台", "手工合并 3 份表"],
    afterTitle: "一句话拿到昨天的结论",
    gain: "导出拼接 → 直接看结论，操作可控",
    dialogue: [
      {
        from: "user",
        text: "汇总昨天各渠道花费和转化，把异常计划标出来。",
      },
      {
        from: "agent",
        text: "我先读取投放后台、内容后台和报表。",
        tools: ["读取投放", "读取内容", "读取报表"],
        text2: "昨天总花费上涨、转化下降；有 2 个计划消耗异常。",
      },
      {
        from: "approval",
        text: "暂停这 2 个异常计划，并调整预算",
      },
      {
        from: "user",
        text: "允许",
      },
      {
        from: "agent",
        text: "已更新看板：",
        order: ["异常计划 2", "渠道汇总", "内容数据"],
      },
      {
        from: "trace",
        text: "全程留痕：3 次读取 · 2 次写入 · 1 次确认",
      },
    ],
  },
  {
    id: "hr",
    name: "HR / 招聘",
    beforeTitle: "简历、邮件、表格三处看",
    before: [
      { app: "招聘网站", task: "翻本周候选人" },
      { app: "表格", task: "登记约面进度" },
      { app: "邮箱", task: "翻候选人回复" },
      { app: "招聘网站", task: "发面试邀请" },
      { app: "表格", task: "改约面时间" },
    ],
    stats: ["切换 4 次", "登录 3 个系统", "手工登记 2 次"],
    afterTitle: "一屏跟进本周约面",
    gain: "反复切换与手工登记 → 一屏跟进",
    dialogue: [
      {
        from: "user",
        text: "整理本周待安排的面试，按岗位排一下。",
      },
      {
        from: "agent",
        text: "我先读取招聘网站、邮箱和日程。",
        tools: ["读取招聘", "读取邮箱", "读取日程"],
        text2: "本周有 6 位候选人待约面，2 位已确认时间、4 位还没回复。",
      },
      {
        from: "approval",
        text: "给 4 位候选人发送面试邀请",
      },
      {
        from: "user",
        text: "允许",
      },
      {
        from: "agent",
        text: "已更新看板：",
        order: ["待约面 4", "已确认 2", "已面试 3"],
      },
      {
        from: "trace",
        text: "全程留痕：3 次读取 · 1 次写入 · 1 次确认",
      },
    ],
  },
  {
    id: "finance",
    name: "财务 / 行政",
    beforeTitle: "多套系统逐行核对",
    before: [
      { app: "支付平台", task: "导出付款记录" },
      { app: "发票系统", task: "导出发票明细" },
      { app: "报销单", task: "导出本月报销单" },
      { app: "表格", task: "逐行比对金额" },
      { app: "支付平台", task: "核对差异单据" },
    ],
    stats: ["切换 4 次", "登录 3 个系统", "手工比对 3 份表"],
    afterTitle: "先看差异，再处理",
    gain: "逐行比对 → 先看差异，写入留痕",
    dialogue: [
      {
        from: "user",
        text: "核对本月报销单和付款记录，列出对不上的。",
      },
      {
        from: "agent",
        text: "我先读取报销单、付款记录和发票。",
        tools: ["读取报销单", "读取付款记录", "读取发票"],
        text2: "本月 48 笔报销，发现 3 笔金额不一致、2 笔缺少发票。",
      },
      {
        from: "approval",
        text: "把 5 笔差异标记为待核对",
      },
      {
        from: "user",
        text: "允许",
      },
      {
        from: "agent",
        text: "已更新看板：",
        order: ["待核对 5", "已匹配 43", "缺少发票 2"],
      },
      {
        from: "trace",
        text: "全程留痕：3 次读取 · 1 次写入 · 1 次确认",
      },
    ],
  },
  {
    id: "support",
    name: "客服",
    beforeTitle: "工单散在多个窗口",
    before: [
      { app: "客服系统", task: "看新增工单" },
      { app: "表格", task: "按类型归类" },
      { app: "群消息", task: "翻用户反馈" },
      { app: "客服系统", task: "回复并关闭工单" },
      { app: "表格", task: "补录处理状态" },
    ],
    stats: ["切换 4 次", "登录 3 个窗口", "手工搬运 3 次"],
    afterTitle: "按优先级处理今天工单",
    gain: "翻多个窗口 → 按优先级处理",
    dialogue: [
      {
        from: "user",
        text: "把今天的工单按问题类型归类，列出还没回复的。",
      },
      {
        from: "agent",
        text: "我先读取工单和会话记录。",
        tools: ["读取工单", "读取会话记录"],
        text2: "今天 36 条工单，归为 4 类；有 7 条还没回复，其中 2 条超时。",
      },
      {
        from: "approval",
        text: "批量发送这 7 条工单的首次回复",
      },
      {
        from: "user",
        text: "允许",
      },
      {
        from: "agent",
        text: "已更新看板：",
        order: ["超时 2", "未回复 7", "已回复 27"],
      },
      {
        from: "trace",
        text: "全程留痕：2 次读取 · 1 次写入 · 1 次确认",
      },
    ],
  },
];

const activeRole = ref("ops");
const current = computed(() => roles.find((role) => role.id === activeRole.value) ?? roles[0]);
const switchLabel = (steps, index) => {
  const app = steps[index].app;
  return steps.slice(0, index).some((step) => step.app === app) ? "切回" : "切到";
};
</script>

<template>
  <div class="home">
    <!-- ====== Hero 区域 ====== -->
    <section class="hero">
      <div class="hero-grid"></div>
      <div class="hero-glow hero-glow-1"></div>
      <div class="hero-glow hero-glow-2"></div>
      <div class="hero-glow hero-glow-3"></div>

      <div class="hero-inner">
        <div class="hero-logo">
          <img
            src="/logo.svg"
            alt=""
          />
          <span>dsh-workbench</span>
        </div>

        <h1 class="hero-title">
          <span class="line">一句话，</span>
          <span class="line">定制你的 <span class="grad">AI 工作流</span>。</span>
        </h1>

        <p class="hero-desc">
          把多个平台上的日常流程，集中到一块看板。<br />
          读取、整理、判断、执行，交给 agent 端到端做完。<br />
          写入之前先审批。
        </p>

        <div class="hero-cta">
          <a
            href="#/guide/quickstart"
            class="btn-primary"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"
            >
              <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line
                x1="12"
                y1="15"
                x2="12"
                y2="3"
              />
            </svg>
            快速开始
          </a>
          <PagodaDocLinkToView
            view="guide/modules"
            class="btn-ghost"
          >
            定制你的看板
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
            >
              <path d="M5 12h14" />
              <polyline points="12 5 19 12 12 19" />
            </svg>
          </PagodaDocLinkToView>
        </div>

        <div class="hero-meta">
          <div class="meta-item">
            <span
              class="meta-dot"
              style="--c: var(--purple)"
            ></span>
            Desktop 插件
          </div>
          <div class="meta-sep"></div>
          <div class="meta-item">
            <span
              class="meta-dot"
              style="--c: var(--cyan)"
            ></span>
            本地运行
          </div>
          <div class="meta-sep"></div>
          <div class="meta-item">
            <span
              class="meta-dot"
              style="--c: #10b981"
            ></span>
            MIT 开源
          </div>
        </div>
      </div>
    </section>

    <!-- ====== 场景对比 ====== -->
    <section class="scenarios">
      <div class="section-header">
        <span class="section-eyebrow">SCENARIOS</span>
        <h2>同一个任务，之前和之后。</h2>
        <p>左边是原来的工作流，右边是 AI 端到端。</p>
      </div>

      <div class="role-tabs">
        <button
          v-for="role in roles"
          :key="role.id"
          class="role-tab"
          :class="{ active: role.id === activeRole }"
          type="button"
          @click="activeRole = role.id"
        >
          {{ role.name }}
        </button>
      </div>

      <div class="scenario-grid">
        <div class="s-card">
          <span class="s-badge">之前 · 人工操作</span>
          <h3>{{ current.beforeTitle }}</h3>
          <ol class="s-steps">
            <li
              v-for="(step, index) in current.before"
              :key="step.app + step.task"
            >
              <span class="s-step-index">{{ index + 1 }}</span>
              <span
                v-if="index > 0"
                class="s-step-switch"
              >{{ switchLabel(current.before, index) }}</span>
              <span class="s-step-app">{{ step.app }}</span>
              <span class="s-step-task">{{ step.task }}</span>
            </li>
          </ol>
          <div class="s-pain-stats">
            <span
              v-for="stat in current.stats"
              :key="stat"
              class="s-pain-stat"
            >{{ stat }}</span>
          </div>
        </div>
        <div class="s-card after">
          <span class="s-badge brand">之后 · AI 端到端</span>
          <h3>{{ current.afterTitle }}</h3>
          <div class="s-chat">
            <template
              v-for="(msg, index) in current.dialogue"
              :key="index"
            >
              <div
                v-if="msg.from === 'user'"
                class="chat-row right"
              >
                <div class="chat-bubble user">{{ msg.text }}</div>
                <span class="chat-avatar user">你</span>
              </div>
              <div
                v-else-if="msg.from === 'agent'"
                class="chat-row left"
              >
                <span class="chat-avatar agent">AI</span>
                <div class="chat-bubble agent">
                  <span>{{ msg.text }}</span>
                  <div
                    v-if="msg.tools"
                    class="chat-tools"
                  >
                    <span
                      v-for="tool in msg.tools"
                      :key="tool"
                      class="chat-tool"
                    >{{ tool }}</span>
                  </div>
                  <span v-if="msg.text2">{{ msg.text2 }}</span>
                  <div
                    v-if="msg.order"
                    class="chat-order"
                  >
                    <template
                      v-for="(item, i) in msg.order"
                      :key="item"
                    >
                      <span
                        v-if="i > 0"
                        class="chat-arrow"
                      >→</span>
                      <span
                        class="chat-chip"
                        :class="{ focus: i === 0 }"
                      >{{ item }}</span>
                    </template>
                  </div>
                </div>
              </div>
              <div
                v-else-if="msg.from === 'approval'"
                class="chat-row left"
              >
                <span class="chat-avatar agent">AI</span>
                <div class="chat-approval">
                  <span class="chat-approval-label">需要你确认</span>
                  <span class="chat-approval-text">{{ msg.text }}</span>
                  <div class="chat-approval-actions">
                    <span class="mock-btn primary">允许</span>
                    <span class="mock-btn">取消</span>
                  </div>
                </div>
              </div>
              <div
                v-else
                class="chat-trace"
              >
                <span class="chat-trace-dot"></span>
                <span>{{ msg.text }}</span>
              </div>
            </template>
          </div>
        </div>
      </div>

      <div class="s-gain">
        <span class="s-gain-label">收益</span>
        <span class="s-gain-text">{{ current.gain }}</span>
      </div>
    </section>

    <!-- ====== 能力 ====== -->
    <section class="features">
      <div class="section-header">
        <span class="section-eyebrow">WHY</span>
        <h2>快速定制，端到端完成。</h2>
        <p>看板按你的工作来，操作交给 agent，确认权留给你。</p>
      </div>

      <div class="feature-grid">
        <div class="f-card">
          <div
            class="f-icon"
            style="--c: var(--purple)"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
            >
              <path d="M21 8l-9-5-9 5v8l9 5 9-5z" />
              <path d="M3 8l9 5 9-5M12 13v8" />
            </svg>
          </div>
          <h3>快速定制。</h3>
          <p>看板上装什么模块、怎么排序，说一句就行；缺少的视角，agent 现场创建。不需要等排期，也不需要写代码。</p>
        </div>
        <div class="f-card">
          <div
            class="f-icon"
            style="--c: var(--cyan)"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
            >
              <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
            </svg>
          </div>
          <h3>端到端。</h3>
          <p>读取、整理、判断、执行，agent 一路做完；看板只保留轻交互，写入前先审批。</p>
        </div>
        <div class="f-card">
          <div
            class="f-icon"
            style="--c: #10b981"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
            >
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            </svg>
          </div>
          <h3>可控可查。</h3>
          <p>账号、权限、数据留在原处，本地运行；谁改的、改了什么，对话里全程留痕。</p>
        </div>
      </div>
    </section>

    <!-- ====== 快速开始 ====== -->
    <section class="quickstart">
      <div class="section-header">
        <span class="section-eyebrow">GET STARTED</span>
        <h2>开始使用。</h2>
        <p>安装工作台、首次打开、定制你的第一块看板。遇到问题，也有答案。</p>
      </div>

      <div class="qs-entry">
        <div class="qs-card">
          <div
            class="qs-card-icon"
            style="--c: var(--purple)"
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
            >
              <path d="M2 3h6a4 4 0 014 4v14a3 3 0 00-3-3H2z" />
              <path d="M22 3h-6a4 4 0 00-4 4v14a3 3 0 013-3h7z" />
            </svg>
          </div>
          <h3>快速开始</h3>
          <p>在 Desktop 中安装并重新打开窗口；安装 OpenCLI 扩展后，面板才能读到数据。</p>
          <PagodaDocLinkToView
            view="guide/quickstart"
            class="qs-link"
          >查看步骤 →</PagodaDocLinkToView>
        </div>
        <div class="qs-card">
          <div
            class="qs-card-icon"
            style="--c: var(--indigo)"
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
            >
              <path d="M12 2l9 5-9 5-9-5z" />
              <path d="M3 12l9 5 9-5" />
              <path d="M3 17l9 5 9-5" />
            </svg>
          </div>
          <h3>定制你的看板</h3>
          <p>安装模块，在看板中启用、排序；缺少什么，让 agent 创建。</p>
          <PagodaDocLinkToView
            view="guide/modules"
            class="qs-link"
          >面板与模块 →</PagodaDocLinkToView>
        </div>
        <div class="qs-card">
          <div
            class="qs-card-icon"
            style="--c: var(--cyan)"
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
            >
              <circle
                cx="12"
                cy="12"
                r="10"
              />
              <path d="M9.09 9a3 3 0 015.83 1c0 2-3 3-3 3" />
              <line
                x1="12"
                y1="17"
                x2="12.01"
                y2="17"
              />
            </svg>
          </div>
          <h3>常见问题</h3>
          <p>启动失败、看板为空、Desktop 中没有反应？按症状查找答案。</p>
          <PagodaDocLinkToView
            view="faq"
            class="qs-link"
          >按症状查 →</PagodaDocLinkToView>
        </div>
      </div>

      <p class="qs-alt">
        安装一次，长期使用。
        <PagodaDocLinkToView
          view="guide/install"
          class="qs-alt-link"
        >安装与卸载 →</PagodaDocLinkToView>
      </p>
    </section>

    <!-- ====== 底部 ====== -->
    <section class="footer-cta">
      <div class="footer-cta-inner">
        <h2>从一句话开始。</h2>
        <p>安装在 Desktop 中，会话与项目沿用现有的那一份。账号与权限留在原处。不需要时，从插件页移除工作台，界面恢复原样。</p>
        <a
          href="#/guide/quickstart"
          class="btn-primary"
        >
          安装工作台
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.5"
          >
            <path d="M5 12h14" />
            <polyline points="12 5 19 12 12 19" />
          </svg>
        </a>
        <PagodaDocLinkToView
          view="guide/architecture"
          class="footer-dev"
        >给开发者：架构与门禁 →</PagodaDocLinkToView>
      </div>
    </section>
  </div>
</template>

<style>
/* ====== 基础变量 ====== */
.home {
  width: 100%;
  max-width: 1200px;
  margin: 0 auto;
  padding: 0 32px;
  box-sizing: border-box;
  --bg: #0a0a14;
  --bg-elevated: #11111c;
  --border: rgba(255, 255, 255, 0.06);
  --border-hover: rgba(255, 255, 255, 0.12);
  --text-1: #f1f5f9;
  --text-2: #cbd5e1;
  --text-3: #94a3b8;
  --text-4: #64748b;
  --text-5: #475569;
  --purple: #b39aff;
  --indigo: #818cf8;
  --cyan: #06b6d4;
  --emerald: #10b981;
  --rose: #f43f5e;
  --amber: #f59e0b;
}

/* ====== Hero ====== */
.hero {
  position: relative;
  padding: 120px 0 100px;
  text-align: center;
  overflow: hidden;
  isolation: isolate;
  margin: 0 -32px;
}

.hero-grid {
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(rgba(255, 255, 255, 0.025) 1px, transparent 1px),
    linear-gradient(90deg, rgba(255, 255, 255, 0.025) 1px, transparent 1px);
  background-size: 64px 64px;
  mask-image: radial-gradient(ellipse 80% 60% at 50% 40%, #000 30%, transparent 80%);
  -webkit-mask-image: radial-gradient(ellipse 80% 60% at 50% 40%, #000 30%, transparent 80%);
  z-index: -2;
}

.hero-glow {
  position: absolute;
  border-radius: 50%;
  filter: blur(80px);
  z-index: -1;
  pointer-events: none;
}

.hero-glow-1 {
  width: 500px;
  height: 500px;
  background: var(--purple);
  top: -200px;
  left: 20%;
  opacity: 0.18;
}

.hero-glow-2 {
  width: 400px;
  height: 400px;
  background: var(--cyan);
  top: 50px;
  right: 15%;
  opacity: 0.12;
}

.hero-glow-3 {
  width: 350px;
  height: 350px;
  background: var(--indigo);
  bottom: -100px;
  left: 50%;
  transform: translateX(-50%);
  opacity: 0.15;
}

.hero-inner {
  position: relative;
  z-index: 1;
  max-width: 720px;
  margin: 0 auto;
  padding: 0 24px;
}

.hero-logo img {
  display: block;
  width: 22px;
  height: 22px;
}

.hero-logo {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 6px 16px 6px 8px;
  border-radius: 100px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.08);
  font-size: 13px;
  font-weight: 600;
  color: var(--text-2);
  margin-bottom: 32px;
}

.hero-title {
  font-size: clamp(40px, 6vw, 68px);
  font-weight: 800;
  line-height: 1.1;
  letter-spacing: -0.03em;
  margin: 0 0 28px;
  color: var(--text-1);
}

.hero-title .line {
  display: block;
}

.hero-title .grad {
  background: linear-gradient(135deg, var(--purple) 0%, var(--indigo) 40%, #22d3ee 80%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
  font-weight: 800;
  display: inline-block;
  padding: 0 0.15em;
  line-height: 1.3;
  margin: 0 -0.1em;
}

.hero-desc {
  font-size: 17px;
  line-height: 1.7;
  color: var(--text-3);
  max-width: 560px;
  margin: 0 auto 40px;
}

.hero-cta {
  display: flex;
  gap: 12px;
  justify-content: center;
  margin-bottom: 56px;
  flex-wrap: wrap;
}

.btn-primary {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 12px 24px;
  background: var(--text-1);
  color: #0a0a14;
  font-size: 14px;
  font-weight: 600;
  border-radius: 10px;
  text-decoration: none;
  transition: all 0.2s;
  border-bottom: none !important;
  box-shadow:
    0 1px 0 rgba(255, 255, 255, 0.1) inset,
    0 8px 24px rgba(255, 255, 255, 0.06);
}

.btn-primary:hover {
  transform: translateY(-1px);
  background: #fff;
  box-shadow:
    0 1px 0 rgba(255, 255, 255, 0.1) inset,
    0 12px 32px rgba(255, 255, 255, 0.12);
}

.btn-ghost {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 12px 22px;
  background: rgba(255, 255, 255, 0.04);
  color: var(--text-2);
  font-size: 14px;
  font-weight: 500;
  border-radius: 10px;
  text-decoration: none;
  transition: all 0.2s;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-bottom: 1px solid rgba(255, 255, 255, 0.08) !important;
}

.btn-ghost:hover {
  background: rgba(255, 255, 255, 0.08);
  color: var(--text-1);
  border-color: rgba(255, 255, 255, 0.15);
}

.hero-meta {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 20px;
  flex-wrap: wrap;
  font-size: 13px;
  color: var(--text-4);
}

.meta-item {
  display: flex;
  align-items: center;
  gap: 8px;
}

.meta-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--c);
  box-shadow: 0 0 8px var(--c);
}

.meta-sep {
  width: 1px;
  height: 12px;
  background: rgba(255, 255, 255, 0.08);
}

/* ====== 通用 Section ====== */
.scenarios,
.features,
.quickstart {
  padding: 80px 0;
  border-top: 1px solid rgba(255, 255, 255, 0.04);
}

.section-header {
  text-align: center;
  margin-bottom: 48px;
}

.section-eyebrow {
  display: inline-block;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-5);
  letter-spacing: 0.15em;
  margin-bottom: 12px;
}

.section-header h2 {
  font-size: 36px !important;
  font-weight: 700 !important;
  color: var(--text-1) !important;
  margin: 0 0 12px !important;
  letter-spacing: -0.02em;
}

.section-header p {
  font-size: 15px !important;
  color: var(--text-4) !important;
  margin: 0 !important;
}

/* ====== 场景对比 ====== */
.role-tabs {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
  margin-bottom: 32px;
}

.role-tab {
  padding: 8px 18px;
  border-radius: 100px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid var(--border);
  color: var(--text-3);
  font-size: 13.5px;
  font-weight: 500;
  font-family: inherit;
  cursor: pointer;
  transition: all 0.2s;
}

.role-tab:hover {
  color: var(--text-1);
  border-color: var(--border-hover);
}

.role-tab.active {
  color: var(--text-1);
  background: rgba(179, 154, 255, 0.12);
  border-color: rgba(179, 154, 255, 0.4);
}

.scenario-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.s-card {
  padding: 28px;
  border-radius: 16px;
  border: 1px solid var(--border);
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.03), rgba(255, 255, 255, 0.01));
}

.s-card.after {
  border-color: rgba(179, 154, 255, 0.28);
  background: rgba(179, 154, 255, 0.06);
}

.s-badge {
  display: inline-block;
  padding: 4px 10px;
  border-radius: 100px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-2);
  background: rgba(255, 255, 255, 0.08);
  margin-bottom: 16px;
}

.s-badge.brand {
  color: var(--purple);
  background: rgba(179, 154, 255, 0.14);
}

.s-card h3 {
  font-size: 17px !important;
  font-weight: 600 !important;
  color: var(--text-1) !important;
  margin: 0 0 14px !important;
  line-height: 1.35 !important;
}

.s-steps {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 10px;
}

.s-steps li {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 13.5px;
  line-height: 1.6;
  color: var(--text-2);
}

.s-step-index {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 1px solid var(--border);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text-4);
  font-size: 11px;
  font-weight: 600;
}

.s-step-switch {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-3);
}

.s-step-app {
  padding: 2px 8px;
  border-radius: 6px;
  border: 1px solid var(--border-hover);
  background: rgba(255, 255, 255, 0.05);
  color: var(--text-2);
  font-size: 12px;
  font-weight: 600;
}

.s-step-task {
  color: var(--text-2);
}

.s-pain-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 18px;
  padding-top: 16px;
  border-top: 1px dashed rgba(255, 255, 255, 0.08);
}

.s-pain-stat {
  padding: 4px 10px;
  border-radius: 100px;
  border: 1px solid var(--border);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text-3);
  font-size: 12px;
  font-weight: 600;
}

.s-gain {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-top: 20px;
  padding: 14px 20px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: rgba(255, 255, 255, 0.02);
  font-size: 14px;
}

.s-gain-label {
  color: var(--text-5);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.12em;
}

.s-gain-text {
  color: var(--text-1);
  font-weight: 500;
}

/* ====== 对话演示 ====== */
.s-chat {
  display: grid;
  gap: 12px;
}

.chat-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.chat-row.right {
  justify-content: flex-end;
}

.chat-row.left {
  justify-content: flex-start;
}

.chat-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  font-size: 11px;
  font-weight: 600;
}

.chat-avatar.user {
  border: 1px solid var(--border-hover);
  background: rgba(255, 255, 255, 0.06);
  color: var(--text-2);
}

.chat-avatar.agent {
  border: 1px solid rgba(179, 154, 255, 0.35);
  background: rgba(179, 154, 255, 0.12);
  color: var(--purple);
}

.chat-bubble {
  max-width: 84%;
  padding: 12px 16px;
  border-radius: 14px;
  font-size: 13.5px;
  line-height: 1.65;
  box-sizing: border-box;
}

.chat-bubble.user {
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid var(--border);
  color: var(--text-1);
}

.chat-bubble.agent {
  display: grid;
  gap: 10px;
  background: rgba(255, 255, 255, 0.02);
  border: 1px solid var(--border);
  color: var(--text-2);
}

.chat-tools {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.chat-tool {
  padding: 3px 10px;
  border-radius: 100px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid var(--border);
  color: var(--text-4);
  font-size: 12px;
}

.chat-order {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.chat-chip {
  padding: 4px 10px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid var(--border);
  color: var(--text-2);
  font-size: 12px;
  font-weight: 500;
}

.chat-chip.focus {
  color: var(--purple);
  border-color: rgba(179, 154, 255, 0.4);
}

.chat-arrow {
  color: var(--text-5);
  font-size: 12px;
}

.chat-approval {
  display: grid;
  gap: 10px;
  max-width: 88%;
  padding: 16px 18px;
  border-radius: 14px;
  border: 1px solid rgba(179, 154, 255, 0.35);
  background: rgba(179, 154, 255, 0.06);
  box-sizing: border-box;
}

.chat-approval-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--purple);
}

.chat-approval-text {
  font-size: 13.5px;
  color: var(--text-1);
  font-weight: 500;
  line-height: 1.6;
}

.chat-approval-actions {
  display: flex;
  gap: 8px;
}

.mock-btn {
  padding: 6px 14px;
  border-radius: 8px;
  font-size: 12.5px;
  font-weight: 600;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid var(--border);
  color: var(--text-2);
}

.mock-btn.primary {
  background: var(--purple);
  border-color: var(--purple);
  color: #0a0a14;
}

.chat-trace {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding-top: 14px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
  color: var(--text-4);
  font-size: 12.5px;
}

.chat-trace-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--purple);
}

/* ====== 特性卡片 ====== */
.feature-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 1px;
  background: var(--border);
  border: 1px solid var(--border);
  border-radius: 16px;
  overflow: hidden;
}

.f-card {
  position: relative;
  padding: 32px 28px;
  background: var(--bg);
  transition: background 0.3s;
}

.f-card:hover {
  background: var(--bg-elevated);
}

.f-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: 10px;
  color: var(--c);
  background: color-mix(in srgb, var(--c) 12%, transparent);
  margin-bottom: 24px;
}

.f-card h3 {
  font-size: 15px !important;
  font-weight: 600 !important;
  color: var(--text-1) !important;
  margin: 0 0 8px !important;
  letter-spacing: -0.01em;
}

.f-card p {
  font-size: 13.5px !important;
  color: var(--text-4) !important;
  line-height: 1.6 !important;
  margin: 0 !important;
}

/* ====== 快速开始 ====== */
.qs-entry {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 20px;
  max-width: 980px;
  margin: 0 auto;
}

.qs-card {
  position: relative;
  padding: 32px 28px;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.02);
  border: 1px solid rgba(255, 255, 255, 0.06);
  display: flex;
  flex-direction: column;
  transition: all 0.3s;
}

.qs-card:hover {
  border-color: rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.04);
}

.qs-card-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 12px;
  color: var(--c);
  background: color-mix(in srgb, var(--c) 12%, transparent);
  margin-bottom: 20px;
}

.qs-card h3 {
  font-size: 16px !important;
  font-weight: 600 !important;
  color: var(--text-1) !important;
  margin: 0 0 8px !important;
}

.qs-card p {
  font-size: 14px !important;
  color: var(--text-3) !important;
  line-height: 1.6 !important;
  margin: 0 0 20px !important;
}

.qs-link {
  margin-top: auto;
  color: var(--text-2) !important;
  font-size: 13.5px;
  text-decoration: none !important;
  border-bottom: none !important;
  transition: color 0.2s;
}

.qs-link:hover {
  color: var(--purple) !important;
}

.qs-alt {
  margin: 24px auto 0;
  text-align: center;
  font-size: 13.5px;
  color: var(--text-4);
}

.qs-alt code {
  padding: 2px 6px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.06);
  font-size: 12.5px;
}

.qs-alt-link {
  color: var(--text-2) !important;
  text-decoration: none !important;
  border-bottom: none !important;
  transition: color 0.2s;
}

.qs-alt-link:hover {
  color: var(--purple) !important;
}

/* ====== 底部 CTA ====== */
.footer-cta {
  padding: 100px 0 80px;
  text-align: center;
  border-top: 1px solid rgba(255, 255, 255, 0.04);
  position: relative;
  overflow: hidden;
}

.footer-cta::before {
  content: "";
  position: absolute;
  top: 0;
  left: 50%;
  width: 600px;
  height: 300px;
  background: radial-gradient(ellipse, rgba(168, 85, 247, 0.1), transparent 60%);
  transform: translate(-50%, -50%);
  z-index: -1;
}

.footer-cta-inner h2 {
  font-size: 32px !important;
  font-weight: 700 !important;
  color: var(--text-1) !important;
  line-height: 1.3 !important;
  margin: 0 0 12px !important;
  letter-spacing: -0.02em;
}

.footer-cta-inner p {
  font-size: 15px !important;
  color: var(--text-4) !important;
  margin: 0 0 28px !important;
}

.footer-dev {
  display: block;
  width: fit-content;
  margin: 28px auto 0;
  font-size: 13px;
  color: var(--text-5) !important;
  text-decoration: none !important;
  border-bottom: none !important;
  transition: color 0.2s;
}

.footer-dev:hover {
  color: var(--text-2) !important;
}

/* ====== 响应式 ====== */
@media (max-width: 1024px) {
  .feature-grid {
    grid-template-columns: repeat(2, 1fr);
  }
}

@media (max-width: 900px) {
  .scenario-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 768px) {
  .home {
    padding: 0 16px;
  }

  .hero {
    padding: 80px 0 60px;
    margin: 0 -16px;
  }

  .hero-title {
    font-size: 40px;
  }

  .feature-grid {
    grid-template-columns: 1fr;
  }

  .qs-entry {
    grid-template-columns: 1fr;
  }

  .section-header h2 {
    font-size: 28px !important;
  }

  .chat-bubble,
  .chat-approval {
    max-width: 100%;
  }
}
</style>
