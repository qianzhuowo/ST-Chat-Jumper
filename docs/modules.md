# 模块架构与扩展指南

## 启动与依赖方向

`index.js` 只导入宿主的 `messageFormatting`、`messageEdit`、`SWIPE_DIRECTION`，注入 `createApplication()` 后启动。浏览器直接运行原生 ES Modules，不需要打包器、第三方运行时或安装 npm 依赖。

```text
index.js → application.js → 功能工厂
                         → state.js → constants.js
功能工厂 → constants.js
```

功能工厂不互相 import，因此没有循环 ESM 依赖。每个文件导出：

- `requiredServices`：显式列出需要的其他功能服务。
- `createFeature({ state, dependencies, hostImports })`：只创建函数并返回服务，不在构造期间触发 DOM、监听、异步任务或其他功能调用。

`application.js` 是唯一组合根：先建立所有工厂，再检查服务重名和缺失，最后冻结服务表。每个工厂得到的 `dependencies` 是只包含该工厂声明服务的只读视图；getter 延迟读取已经链接的服务，不复制函数、不复制可变状态。跨功能回调可以互相调用，但不会形成模块加载环。`services` 是组合内部/测试接口，不是新增的浏览器全局 API。

宿主静态导入只在入口出现，测试可以直接 import 整个组合而不加载酒馆的 `script.js`。宿主专用动态导入仍保留原语义：收藏 regex 引擎使用绝对宿主路径，tt swipe hydration 的相对路径已补足 `src/` 这一层。

## 功能边界

| 文件 | 职责 |
| --- | --- |
| `constants.js` | DOM ID、存储键、默认值、图标/按钮定义；不放实例可变状态 |
| `state.js` | 每次组合创建全新的状态树、Map、Set、token；不注册副作用 |
| `settings.js` | localStorage、extensionSettings 读取、校验、默认合并和持久化 |
| `settings-ui.js` | 扩展设置入口、按需构建的设置对话框和分区导航 |
| `host.js` | 宿主上下文/事件名兼容、弹窗、聊天滚动容器、swipe/editor/chat-jump API、宿主样式恢复 |
| `navigation.js` | 视口锚点、楼层跳转、即时滚动、可见楼层观察器、快速翻页；`watchCurrentFloor` 是所有“当前楼层”实时展示的唯一订阅源 |
| `outline.js` | 楼层大纲面板、筛选、分页（只构建当前页的行）、跳转与气泡组原地预览（复用收藏预览的格式化/净化管线）、面板拖动/缩放与日间/夜间主题 |
| `action-search.js` | 轮盘、悬浮条、选区工具栏共用动作选择器；过滤候选快照，只回传选择，不执行业务动作 |
| `toolbar-editor.js` | 悬浮条实样编辑器，管理当前所选条和按钮，复用 toolbar 的布局，不绑定真实动作 |
| `toolbar-entry.js` | 快捷隐藏/显示悬浮条的便捷入口：按设置插入发送栏左/右侧或 Quick Reply 按钮栏，宿主重绘后重新插入；执行与设置按钮相同的 `toggleToolbarVisibility` |
| `swipe-previewer.js` | Swipe Previewer 扩展联动：检测其消息按钮是否存在，按“选中楼层 → 当前楼层”的同一规则点击对应楼层的原生按钮 |
| `range.js` | 楼层/区间解析、区间事务、前后翻段、恢复默认视图；守护 tt managed DOM 所有权 |
| `message-content.js` | 消息文本、swipe 分支和当前快照读取 |
| `frame-bridge.js` | 聊天输入面：`listenChatSurface` 同时监听宿主 document 与楼层内同源卡片 iframe（LittleWhiteBox / JS-Slash-Runner），把 iframe 事件换算为宿主坐标并归属到 iframe 元素；轮盘手势、点选收藏、快速编辑外部点击都只经此入口 |
| `selection.js` | 选中文字提取、楼层与正文快照校验、编辑框文本匹配、严格写入映射 |
| `selection-actions.js` | 订阅聊天输入面、合并视口测量、持有本次选区，向注册表分发动作，不自行写消息 |
| `selection-layout.js` / `selection-view.js` | 选区布局归一化与引用遍历；预览和实用工具栏共享行、按钮、分隔符、子菜单与提示浮层 |
| `selection-editor.js` | 按设备管理草稿、跨行拖放、撤回、保护未保存修改，预览仅定位草稿中的单元 |
| `scheme-store.js` | 统一管理轮盘动作、外观和选区布局三类方案，迁移、冲突改名、重新分配 ID 和备份绑定 |
| `editing.js` | 快速编辑生命周期、高亮定位、外部点击保存、宿主原生删除委托 |
| `actions.js` | 工具栏 action 分派，不放 UI 模板或持久化实现 |
| `toolbar.js` | 单一根容器下的 1–3 个 .stcj-bar、共享预览模板、每条定位/方向/折叠/拖动和动作绑定 |
| `favorite-store.js` | 收藏元数据格式、迁移、分支/消息匹配、索引、显式/延迟保存 |
| `favorite-preview.js` | 收藏文本格式化、regex、HTML 清理、iframe srcdoc 与消息高度协议 |
| `favorite-manager.js` | 收藏管理器、侧栏、详情页和异步预览渲染 |
| `favorite-panel.js` | 最近收藏列表、快捷菜单、面板位置/尺寸/拖动 |
| `favorite-actions.js` | 收藏备注/确认删除、跳转、点选收藏模式和输入监听 |
| `chat-lifecycle.js` | 聊天切换/消息失效监听、聊天观察兜底和临时状态重置 |
| `lifecycle.js` | 就绪等待、启动、热重载与统一销毁；就绪监听/重试任务也可取消 |
| `utilities.js`、`icons.js` | 提示/时间/数值工具和图标小函数 |

## 状态所有权

状态是实例级的，不是模块级 singleton；重载时不会复用旧 Map、Set、定时器或函数的 `.bound`/`.detach` 属性。

| 分支 | 主要所有者与允许的协作者 |
| --- | --- |
| `layout` | settings 初始化/保存 `settings`；toolbar 修改位置、缩放、折叠与拖动；面板读取布局 |
| `favorites` | store 管理记录/保存队列；preview 管理 regex promise、iframe token 与消息监听标记；manager/panel 管理其界面状态；actions 管理点选模式 |
| `editing` | editing 管理编辑快照、镜像和忙标记 |
| `range` | range 管理激活区间、事务忙标记与操作序号 |
| `navigation` | navigation 管理可见消息集合、DOM/可见性观察器与当前楼层订阅（最后一个订阅者退订时卸载滚动/DOM 监听） |
| `outline` | outline 管理面板 DOM、筛选词与匹配楼层、当前页、预览与其定时器/序号（每页条数与主题存在扩展设置 `outlinePageSize` / `outlineTheme`；面板位置与尺寸是浏览器布局设置 `layout.settings.outlineRx/outlineRy/outlineW/outlineH`，位置按空余空间的比例保存并按 `visualViewport` 计算；旧的 `outlineSide: 'right'` 迁移为 `outlineRx: 1`） |
| `host` | host 管理宿主样式写入/闪烁抑制；favorite-store 管理聊天内容索引，聊天切换时使其失效 |
| `lifecycle` | lifecycle/chat-lifecycle 管理实例、监听卸载函数、聊天引用与轮询；settings-ui 提供设置挂载 observer |

销毁/聊天切换属于跨域边界：允许 lifecycle 清理各分支的监听、observer、定时器和 DOM；允许 chat-lifecycle 重置编辑、导航、区间和收藏临时状态。普通业务修改优先调用拥有该状态的服务，不要直接新增跨域写入。不把 DOM 节点或 chatMetadata 的深拷贝当成新的独立真源。

`settings` 在所有服务链接后调用 `loadSettings()` 初始化，避免默认初始化阶段引用尚未创建的服务。

## 保持的兼容契约

- localStorage：`st_chat_jumper_settings_v1`；extensionSettings：`ST-Chat-Jumper`；chatMetadata：`stcjFavorites`，记录字段不变。
- 根 ID、按钮 action、iframe 协议 `stcj-favorites-preview-v1` 保持原样。日间模式只在 `.stcj-theme-light` 下覆盖配色（悬浮条主题存扩展设置 `toolbarTheme`，便捷入口位置存 `toolbarEntryPlacement`）。
- `window.__ST_CHAT_JUMPER_INSTANCE__` 与 `window.stcjCleanup` 保留；新实例先销毁旧实例；销毁幂等。
- tt managed 虚拟列表只委托单楼导航，绝不由插件重绘区间；静态聊天继续使用宿主 `addOneMessage`。
- Popup 数值返回、取消/空备注、异步保存失败、切换聊天保护与宿主 CSS 恢复语义保留。
- 额外补齐启动早期清理：销毁等待 APP_READY 的实例会取消其监听和等待计时器，防止旧实例在晚到事件后复活。

### 多悬浮条与选区

- `#stcj-root` 是共同的事件和生命周期边界。`toolbar.js` 对每条使用相同的 `createBar` / `applyBarLayout`；`createToolbarPreview` 仅渲染、不执行动作。条与预览内用 `data-button-id` 标识可排序项，`data-action` 标识实际动作，收藏组仍是一个可排序项。只供悬浮条用的入口标为 `toolbarOnly`，不向轮盘注册自呼出动作。
- `settings.js` 从浏览器的 `st_chat_jumper_settings_v1` 读取 `toolbarCount` 和 `bars[0..2]`，沿用原键并将旧平铺字段读入第一条。酒馆扩展配置保存 `toolbarButtons[index]`，首次编辑时迁入原 `buttons`。减少数量不删除任何槽。
- 选区工具栏配置在 `extensionSettings['ST-Chat-Jumper'].selectionActions`（`enabled`、`inEditor`、`highlight` 及 `pc/mobile: {scheme, mode}`，空方案 ID 表示内建默认布局；设备按 `(pointer: coarse)` 区分）。布局存入 `stcj-radial-schemes.json` 的 `selections`，每个方案含 `rows: [{line?, items}]`；单元是 `{separator:true}`、动作 `{type,id,name?,iconId?}` 或独立菜单 `{children,name?,iconId?}`，只接受一层子项。旧 `items/iconsOnly` 仅在方案文件写入成功后改为双端绑定。`selection-schemes.js` 负责两页共用的方案操作。工具栏只在启用时挂载，拖选结束后读取选区，按下按钮保留原生选区，「更多」打开共用选择器后沿用快照。`copySelection`、`replaceSelection` 与其他动作一样进入注册表。替换与脚本标点处理共用 `replaceSelectedText`：等待输入后校验快照、严格映射原文，消息事件返回后复核目标再继续刷新和保存；快编进入酒馆编辑器后只核对楼层来源，不再要求旧正文 DOM 存在。
- 共享订阅和菜单只挂一次；重用同一收藏面板，打开时移到来源条。动作入口 `handleAction(action, { index, selectionInfo })`：轮盘通过 `toolbarTarget` 解析目录默认值和动作引用的 `target`（从 0 开始或 `all`），当前设备未启用的条不执行。`hiddenBars` 从旧 `globalHidden` 迁移，全局隐藏由已启用条的状态推导。未传选区的直接动作读取实时选区，轮盘的 null 表示触发时确实未选字。涉及选区的轮盘动作在执行前核验消息来源，过期时拒绝操作。

## 添加功能

1. 先判断现有模块是否应拥有该能力。不要把新实现都塞进 toolbar 或 application。
2. 需要新状态时在 `createState()` 的相应分支添加初值，并明确创建、重置、销毁责任；不要在文件顶层放可变集合/计时器。
3. 将跨功能调用列入 `requiredServices`，通过 `dependencies.name()` 使用；同文件内部调用保持普通函数调用。
4. 新模块在 `application.js` 导入并加入 `features`。工厂只返回服务，实际监听/异步工作在 start/显式操作里进行。
5. 涉及按钮时同时更新 `CONFIGURABLE_BUTTONS`、`createBar` 的按钮标识与动作分派；保留已存按钮顺序的合并逻辑。
6. 新监听必须返回卸载函数，或挂到其专属服务的 `.detach`；在统一 teardown 接入。异步 UI 写入必须继续使用操作序号/聊天引用校验。
7. 添加实际 import 模块的行为测试，不用函数源码切片模拟运行时。

## 测试

```sh
npm test
# 等价，不需要 npm install
node --test tests/compatibility.test.cjs tests/instant-navigation.test.cjs tests/modules.test.cjs
```

既有两组回归测试已改为真实模块工厂调用；`module-harness.cjs` 只在功能边界注入 mock，不截取或拼接生产源码。新增测试覆盖完整 ESM 图链接、依赖声明、状态路径、实例隔离、存储兼容、区间解析、早期取消、重复重载清理和宿主样式恢复。

真实宿主（ST / tt）上的冒烟验证使用本机 CDP 脚本，依赖本机端口与路径，属于本地工具，不随仓库发布（见 `.gitignore`）。


## 手势轮盘与独立设置

轮盘新增 `radial-config`、`action-registry`、`radial`、`radial-settings` feature；仍使用 `createFeature` 与 `requiredServices`，不引入构建依赖或全局服务查找器。几何/归一化纯函数与实例服务同模块导出，旧测试工厂枚举保持兼容。`toolbar.buildUI` 安装手势，`lifecycle` 销毁手势与 dialog，`chat-lifecycle` 在聊天切换时取消待执行轮盘。`settings-ui` 扩展设置入口只打开独立原生 dialog。

动作目录条目可声明 `live: 'floor'`：悬浮条按钮与轮盘格子都以实时楼层徽章代替图标。悬浮条通过 `watchCurrentFloor` 订阅（仅在按钮启用时），轮盘在打开时读取一次 `getCurrentFloor()` 并以 `liveValues` 传给 `createRadialView`；设置预览未传值时显示示例数字。

动作 provider 仅经 `registerShortcutAction` 注册，轮盘调用分发服务，不依赖可见悬浮条按钮。目录条目可声明 `requires`（如 `swipePreview` 需要 Swipe Previewer）：`isShortcutActionAvailable` 是唯一可用性判定，轮盘动作选择器与悬浮条按钮设置将不可用的动作标为禁用，保留已有绑定。来源变化时统一通过 `refreshActionProviders` 刷新悬浮条和打开的编辑器，关闭过期候选列表。[完整契约与参数说明](radial-menu.md)。


### v2 可视化设置与渲染边界

`radial-view.js` 提供原创极坐标扇区几何、共享菜单视图和有效内径计算，设置预览与真实轮盘使用同一实现。`radial-config.js` 管理 v1→v2 迁移、配色 / 每菜单覆盖 / 命名方案归一化；主菜单覆盖提升到唯一全局外观，子菜单可继承或独立。`radial-settings.js` 管理设置分区内的配置编辑、方案快照及安全 JSON 导入，其 ResizeObserver 由 `destroyRadialSettings` 清理。设置外观样式在独立原创 `radial.css`，从 `style.css` 顶部导入；TT 内存验证需同时拦截该资源。
