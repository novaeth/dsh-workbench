import { defineConfig } from "@pagoda-cli/core";

export default defineConfig({
  name: "@dsh-workbench/docs",
  site: {
    headerTitle: "dsh-workbench",
    title: "dsh-workbench · Agent 工作台",
    subtitle: "一句话，定制你的个人工作流。AI 端到端做完。",
    description:
      "把多个平台上的日常流程集中到一块看板，一句话定制成你的工作流：agent 读取、整理、执行，写入前先审批，全程留痕。",
    defaultRoute: "index",
    icon: "/logo.svg",
    logoLink: "index",
    nav: [
      { title: "首页", view: "index" },
      {
        title: "指南",
        view: "guide",
        items: [
          { title: "总览", view: "index" },
          { title: "快速开始", view: "quickstart" },
          { title: "三种装法", view: "install" },
          { title: "面板与模块", view: "modules" },
          { title: "数据与设置", view: "data" },
        ],
      },
      { title: "常见问题", view: "faq" },
      { title: "更新日志", view: "changelog" },
      { title: "架构", view: "guide/architecture" },
    ],
    layout: {
      responsive: true,
      showAnchor: true,
      showSimulator: false,
    },
    build: {
      publicPath: "",
    },
  },
});
