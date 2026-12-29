# 插件按钮

## 添加已有按钮

1. 打开 Chat Jumper 设置里的「插件按钮」。魔杖、顶栏、快捷回复、扩展设置和当前楼层等区域的入口会按需列出。其他插件刚加载时，可以点「刷新列表」。
2. 找不到时点「手动拾取」，再轻点原按钮。可以按 Esc 或点取消退出。按钮缺少稳定标识或有多个匹配项时，插件会放弃绑定。
3. 选择「目标悬浮条」或「目标轮盘格」后加入。已有动作的轮盘格需要确认替换，支持在编辑器里撤销。也可以只收藏，稍后再放置。
4. 默认跟随可识别的原图标。遇到复杂 SVG 或仅由样式绘制的图标时，可手动选择内置图标。轮盘格单独设置的图标优先。

快捷方式会触发原操作。快捷回复可能发送消息或执行命令，生图可能调用模型，请只添加可信按钮。原插件仍需启用。收藏保存在酒馆扩展设置，包含入口标识、名称和图标偏好。移除收藏后，原有轮盘格可另选动作。

## 消息按钮作用于哪一楼

- 从「推敲」和「柏宝绘」打开各自面板。要操作消息，请选择「前文透视」或「消息生图」。
- 触屏长按某楼呼出轮盘后，这两个消息按钮固定作用于按下的那一楼。滑选和松手后再点都有效。期间切换聊天、编辑消息、切换回复分支或原楼层被替换时，操作会取消。
- 悬浮条、快捷键与鼠标手势使用当前阅读楼层。楼号、回楼顶和回楼底按同一规则选择聊天区里可见高度最大的消息。高度相差不超过半个 CSS 像素时，优先选择可见部分更靠近聊天区中间的消息。上一楼、下一楼和区间恢复沿用原导航起点。

## 为其他扩展注册面板入口

在同一页面中调用 `attachPanel(openPanel)`，并在扩展卸载时调用它返回的清理函数。服务变更时会重新注册。回调不接收聊天正文、选区或配置，返回 `false` 可表示暂不可用。

```js
function attachPanel(openPanel) {
  const key = Symbol.for('st.chat-jumper.buttons.v1');
  const event = 'st:chat-jumper:buttons-changed';
  let off;
  function bind() {
    off?.();
    const api = window[key];
    off = api?.version === 1 ? api.register({
      id: 'ext-example', label: '示例', icon: 'layers', open: openPanel
    }) : undefined;
  }
  window.addEventListener(event, bind);
  bind();
  return function stop() {
    window.removeEventListener(event, bind);
    off?.();
  };
}
```

id 匹配 `^ext-[a-z][a-z0-9_-]{0,47}$`，全局唯一，标签限 40 个 UTF-16 单元。主界面沿用 ext-baibai 与 ext-tuiqiao，当前楼使用 ext-baibai-tag 与 ext-tuiqiao-lens。ext-local- 前缀留给本地收藏。合计最多 58 项，含最多 24 项收藏。icon 只能引用 constants.js 的静态 SVG 名称。list() 和 get(id) 返回只读条目信息，不含回调。设置页已打开时重新进入对应页面可刷新列表。隐藏或注销时保留已保存的位置。
