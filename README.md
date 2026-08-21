# JSON Helper

一个 Manifest V3 Chrome 插件，用来在接口返回纯 JSON 时自动格式化展示，并提供完整工作台做手动格式化、压缩和转义字符解析。

## 当前功能

- 共享核心库 `src/shared/json-helper-core.js`:把渲染、DOM 创建、剪贴板、转义解析等逻辑收拢到单一命名空间 `window.JSONHelper`,供 content / workbench / auto-viewer 复用,消除跨文件重复代码。
- 自动识别纯 JSON 页面并替换成格式化视图
- 访问 GET 接口时保持原始地址栏路径不变，只接管当前页面渲染
- JSON key、字符串、数字、布尔值、null 高亮
- 对象和数组折叠 / 展开
- 搜索 key、value、path
- 格式化 JSON 复制
- Raw / Tree 视图切换
- 深色 / 浅色主题切换
- 字符串字段的转义解析与嵌套 JSON 解析
- 点击插件图标打开双栏工作台,左侧输入原始内容,右侧渲染 JSON Viewer
- 工作台支持手动格式化、压缩、解析转义字符
- 自动查看(URL 返回 JSON)与工作台(点图标)共用同一套顶部工具栏布局(`jh-toolbar`/`jh-brand`/`jh-search`/`jh-button`)与 `--jh-*` 配色变量,纯查看与编辑两种模式视觉一致

## 安装调试

1. 打开 Chrome 的 `chrome://extensions/`
2. 开启右上角「开发者模式」
3. 点击「加载已解压的扩展程序」
4. 选择当前项目目录：`/Users/bopomofo/project/jsonHelper`
5. 打开一个返回 JSON 的接口页面验证效果
6. 点击插件图标打开 JSON 工作台

## 设计约束

- 不使用 `eval`，所有 JSON 解析都走 `JSON.parse`
- 渲染 JSON 值时使用 `textContent`，避免把响应内容当 HTML 执行
- 只接管纯 JSON 页面，避免误伤普通网页
- 超过 2MB 的 JSON 不自动渲染，需要用户手动确认
- 不引入第三方依赖，第一版保持静态插件结构

## 后续可做

- 复制 path / 复制单个 value
- JSONPath 查询
- 大 JSON 虚拟滚动
- 配置页：站点白名单、默认主题、自动渲染阈值
- 更完整的错误定位和行列号提示
