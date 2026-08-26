# JSON Helper

一个 Manifest V3 Chrome 插件，用来格式化 JSON。打开返回 JSON 的接口页时，会自动用 JSON Helper 页面渲染；也可以点击图标手动粘贴、格式化和解析转义字符。

## 当前功能

- 共享核心库 `src/shared/json-helper-core.js`:把渲染、DOM 创建、剪贴板、转义解析等逻辑收拢到单一命名空间 `window.JSONHelper`
- 访问 GET 接口时保持原始地址栏路径不变，自动用 JSON Helper 页面渲染
- 点击插件图标也可打开 JSON Helper，手动粘贴 JSON
- JSON key、字符串、数字、布尔值、null 高亮
- 对象和数组折叠 / 展开
- 搜索 key、value、path，未匹配节点会被过滤
- 格式化 JSON 复制；Raw 模式复制原文
- Raw / Tree 视图切换
- 深色 / 浅色主题切换，并记住上次选择
- 字符串字段的转义解析与嵌套 JSON 解析
- 支持手动粘贴 JSON、JSON 字符串，以及包含转义字符的文本

## 安装调试

1. 打开 Chrome 的 `chrome://extensions/`
2. 开启右上角「开发者模式」
3. 点击「加载已解压的扩展程序」
4. 选择当前项目目录
5. 打开一个返回 JSON 的接口页面，确认自动渲染
6. 也可以直接点击插件图标，粘贴 JSON 后渲染

## 设计约束

- 不使用 `eval`，所有 JSON 解析都走 `JSON.parse`
- 渲染 JSON 值时使用 `textContent`，避免把响应内容当 HTML 执行
- 只接管纯 JSON 页面，避免误伤普通网页
- 不引入第三方依赖，第一版保持静态插件结构

## 后续可做

- 复制 path / 复制单个 value
- JSONPath 查询
- 大 JSON 虚拟滚动
- 配置页：站点白名单、默认主题、自动渲染阈值
- 更完整的错误定位和行列号提示
