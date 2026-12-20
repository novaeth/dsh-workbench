function pairsOf(text) {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .map((line) => {
      const at = line.indexOf('=');
      return [line.slice(0, at), line.slice(at + 1)];
    });
}

export const COLLOQUIAL = pairsOf(`
这一下=本次操作
这一块=这里
这一版=当前版本
这一趟=本次
这一跳=这一步
这一轮=本次
长这样=界面预览
点进去=打开
点一下=选择
点开=打开
点头=批准
上板=显示在看板
收工=结束
收尾=完成
在跑=运行中
跑完=已完成
跑一遍=运行一次
起不来=启动失败
盘上=已安装
装上=安装
造一个=创建一个
装好=安装完成
卸掉=卸载
换上=更新生效
粘到=粘贴到
弄好=处理完成
搞定=完成
就好=
就行=
帮你=
替你=
不用你点=
咱们=
我们=
自己动手=手动处理
装坏=安装损坏
跑在=运行在
没认出=无法识别
没跑通=未成功
拦下=阻止
重跑=重新运行
已拍=已截图
卡在=受阻于
半路=中途
真跑=实际运行
跑门禁=运行自动检查
跑起来=运行
跑一次=运行一次
跑通=运行成功
判红=判定失败
报红=判定失败
全绿=全部通过
落红=判定失败
手搓=手写
堆进=堆积在
漂了=不一致
别手改=不要手动修改
盖回去=覆盖
收口=统一
写死=固定
拍板=确定
塞进=写入
塞私货=写入未定义的键
铺齐=完整
多半=通常
`);
export const UI_COLLOQUIAL = pairsOf(`
看看=查看
能不能=是否
看不出=无法确认
还是不行=仍然失败
没能=未能
`);

export const INTERNAL_UI = pairsOf(`
profile=工作台配置
adapter=后台适配组件
schema=
payload=
bundle=
patch=
stderr=
probe=
daemon=
opencli=
套件=模块
宿主=
索引源=模块来源
适配器集合=后台适配组件
体检=启动检查
模块 id=模块标识
产物目录=打包文件位置
上下文=会话上下文
投影=数据
装配=初始化
收窄=限制
落盘=写入
兜底=默认处理
外壳=工作台
方言=规则集
门禁=自动检查
判据=检查项
执行缝=命令执行入口
门面=统一入口
契约=接口约定
棘轮=只减不增
豁免表=例外清单
归因=定位来源
生字段=未知字段
五态=五种状态
底稿=设计记录
空壳=空模板
`);

export const TERMINOLOGY = pairsOf(`
套件=模块
索引源=模块来源
模块 id=模块标识
产物目录=打包文件位置
体检=启动检查
适配器集合=后台适配组件
外壳=工作台
方言=规则集
空壳=空模板
五态=五种状态
底稿=设计记录
`);

export function matches(term, context) {
  if (/^[a-z]+$/.test(term)) return new RegExp('\\b' + term + '\\b').test(context);
  return context.includes(term);
}
