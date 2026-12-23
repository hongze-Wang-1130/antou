<div align="center">

<img src="build/icon.png" width="104" alt="案头">

# 案头

**论文、毕业设计订单的登记、进度和文件归档，一个桌面程序全做完。**

把群聊截图贴进来就能登记新单，文件丢进文件夹会自动归类、改名。<br>
订单表用起来跟 WPS 一样，每一步都能撤销。数据全部存在本机，不联网。

<p>
<img alt="Windows 10 / 11" src="https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4?style=flat-square&logo=windows&logoColor=white">
<img alt="Electron 45" src="https://img.shields.io/badge/Electron-45-47848F?style=flat-square&logo=electron&logoColor=white">
<img alt="离线运行" src="https://img.shields.io/badge/%E6%95%B0%E6%8D%AE-%E5%85%A8%E9%83%A8%E5%9C%A8%E6%9C%AC%E6%9C%BA-2E7D32?style=flat-square">
<img alt="MIT" src="https://img.shields.io/badge/license-MIT-3B82F6?style=flat-square">
</p>

<a href="#功能">功能</a> ·
<a href="#截图">截图</a> ·
<a href="#安装">安装</a> ·
<a href="#归档长什么样">归档结构</a> ·
<a href="#开发">开发</a> ·
<a href="使用说明.md">使用说明</a>

<br><br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/table-dark.png">
  <img src="docs/screenshots/table.png" alt="订单表" width="92%">
</picture>

<sub>截图里的订单、姓名、学校、编号全部是编的演示数据</sub>

</div>

<br>

## 为什么做它

接论文单的日常大概是这样：学生在微信、企业微信群里发要求，开题报告要来回改三四版，任务书、PPT、程序包各有各的交付时间。以前每件事要记三遍：

1. 在 WPS 或飞书表格里登记一行；
2. 去 D 盘建文件夹，把文件一个个改名放进去；
3. 回到表格里勾进度，再翻聊天记录确认学生要的是哪一版。

**案头把这三步并成一步。** 一单只登记一次，文件夹、文件名、进度表都会自动跟着变。

<br>

## 功能

<table>
<tr>
<td width="50%" valign="top">

### 📸 截图登记
截下群名和约稿单，按 `Ctrl+V`。编号、学校、专业、题目、要交什么，程序会自动认出来填好，你只需要核对一遍。它分得清每句话是谁说的，会跳过引用的旧消息，「明天要」会换算成具体日期。

文字识别用的是 PaddleOCR，**完全在本机运行**，截图不会上传。

</td>
<td width="50%" valign="top">

### 🗂️ 文件自动归档
每一单一个文件夹：`专业类型/编号-专业-题目/开题报告/`。拖进来的文件会自动改名为 `1218-开题报告-题目.docx`。学校下发的模板保留原名，程序包整个文件夹只算一个文件。

直接在资源管理器里放文件、改名、挪位置，系统也会跟着同步。

</td>
</tr>
<tr>
<td valign="top">

### 🚦 按急不急排的工作台
工作台分五列：「紧急 / 最近一周 / 等回复 / 可以交付 / 要了东西还没标」。急不急标在**具体的某一样东西**上，比如开题明天要、论文月底给，各标各的，并且保留学生的原话。不会按倒计时自动变色。

</td>
<td valign="top">

### 📑 版本一目了然
开题报告改了几版、每版为什么改，都看得清楚。点「改新一版」会复制出一份今天日期的新文件，旧版保留。年报、查重报告这类资料不算版本；外文翻译里，PDF 原文和 Word 译文也会分开。

</td>
</tr>
<tr>
<td valign="top">

### 📊 像 WPS 一样的订单表
框选、复制粘贴、`Ctrl+D` 填充、查找替换、多列排序都有。排好序后改内容，行不会乱跳。拖动行号就能调整顺序，表格可以缩放，每列能单独设置对齐方式。还能导出 xlsx，也能从 WPS、Excel、飞书整块粘贴进来。

</td>
<td valign="top">

### ↩️ 不怕改错、删错
每一次改动都有记录，哪一页都能按 `Ctrl+Z` 撤销。几天前的某一步也能单独还原，不影响之后的改动。删除的东西进回收站，不会自动清空。另外有「今天的对账」和只读锁定，数据库每天自动备份一次。

</td>
</tr>
<tr>
<td valign="top">

### 👥 写手与检查
分给写手的订单整行用淡紫色底，表格底部统计分出去几单、做完了几单。「检查一轮」可以一键把今天的日期记到所有检查过的订单上。

</td>
<td valign="top">

### ⚙️ 按自己的习惯来
专业类型、字段、下拉选项、文件夹规则、一键复制的格式（比如 `专业-编号-题目`）都能自己设置。编号由销售来编，程序**从不替你生成编号**，只从编号里读出对接日期。

</td>
</tr>
</table>

<br>

## 截图

<table>
<tr>
<td width="50%"><img src="docs/screenshots/board.png" alt="工作台"><p align="center"><sub><b>工作台</b>：按急不急排，每张卡片上的编号和题目可以直接划选复制</sub></p></td>
<td width="50%"><img src="docs/screenshots/detail.png" alt="订单详情"><p align="center"><sub><b>订单详情</b>：学生要了什么、每样文件第几版、为什么改</sub></p></td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/data.png" alt="数据"><p align="center"><sub><b>数据</b>：接单量、结算，按学校、平台、写手等维度统计</sub></p></td>
<td width="50%"><img src="docs/screenshots/table-dark.png" alt="深色模式"><p align="center"><sub><b>深色模式</b>：跟随系统，也能手动切换</sub></p></td>
</tr>
</table>

<br>

## 安装

适用于 **Windows 10 / 11（64 位）**，不需要另外安装其他东西。

**[⬇ 下载最新安装包](https://github.com/hongze-Wang-1130/antou/releases/latest)**：在 Releases 页面下载 `AnTou-Setup-<版本>.exe`，双击后一路下一步即可。

安装包没有代码签名，Windows 可能会提示「已保护你的电脑」，点「更多信息」→「仍要运行」就行。

<details>
<summary>也可以从源码自己打包</summary>

```bash
git clone https://github.com/hongze-Wang-1130/antou.git
cd antou
npm install
npm run dist        # 生成 dist/案头-安装包-<版本>.exe
```

</details>

第一次打开时选一个**归档目录**。如果已经有按专业分好的订单文件夹，直接选那一层：旧订单可以一键登记，文件不会被移动或改名。详细用法见 [使用说明](使用说明.md)。

<br>

## 归档长什么样

```text
D:\订单归档
├─ 文科类
│  └─ K261117A-会计学-论文题目
│     ├─ 下发文件      学校发的模板、通知，保留原名
│     ├─ 开题报告      1018-开题报告-论文题目.docx
│     │                1102-开题报告-论文题目.docx   ← 第 2 版
│     ├─ 数据          年报、查重报告，保留原名
│     └─ 毕业设计      程序包，原样放着
├─ 计算机类
├─ _回收站             删掉的订单和文件，可以恢复
└─ _系统数据           数据库和每天的自动备份
```

订单、设置和文件全部放在归档目录里，**备份时把整个目录拷一份就行**。换电脑时把目录拷过去，第一次打开程序时选它即可。

<br>

## 数据与隐私

- 程序只监听 `127.0.0.1`，别的电脑连不进来，也不会往外发任何请求。
- 截图识别、数据库、文件监视都在本机运行。
- 微信和企业微信没有开放读取聊天的接口，所以需要你自己截图，程序不会读取聊天记录。

<br>

## 开发

需要 Node.js 22.13 以上（用到 `node:sqlite`）。

```bash
npm install
npm start                 # 打开桌面程序
npm test                  # 规则、识别、服务端测试，用 Electron 自带的 Node 跑
npm run test:desktop -- dist/win-unpacked/AnTou.exe   # 真实启动一遍打包后的程序
npm run dist              # 打 Windows 安装包
node test/demo.js         # 用虚构数据开一个演示服务：http://localhost:8799
node server/cli.js --root ./订单归档 --port 8765      # 单独运行服务端（先设 ORDERDESK_PASSWORD）
```

想先看看效果、又不想动自己的数据，可以设置环境变量 `ANTOU_DATA=<任意空目录>` 再运行 `npm start`，程序会用一份单独的配置启动。

### 目录结构

```text
desktop/   Electron 主进程：窗口、托盘、全局快捷键、首次设置
server/    本机服务：SQLite（node:sqlite）、文件监视、改动记录与撤销、xlsx 导出
ui/        界面：Preact + htm，不需要构建，直接用 ES Module
  rules.js   前后端共用的规则：文件夹命名、编号解析、版本排序……
  recognize.js  聊天截图 → 订单和要求
  ocr/       离线文字识别模型
test/      测试和演示数据（全部是编的）
build/     图标
```

### 技术栈

| | |
|---|---|
| 桌面 | Electron 45，[koffi](https://koffi.dev/) 调用 Win32（认出前台的聊天窗口、把文件放进剪贴板） |
| 数据 | Node 内置 `node:sqlite`，WAL 模式，每天自动备份 |
| 界面 | [Preact](https://preactjs.com/) + [htm](https://github.com/developit/htm)，没有构建步骤 |
| 识别 | [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) PP-OCRv4 + [ONNX Runtime Web](https://github.com/microsoft/onnxruntime)（WebAssembly） |

<br>

## 第三方组件

| 组件 | 许可 | 用途 |
|---|---|---|
| PaddleOCR PP-OCRv4 中文模型（经由 `@gutenye/ocr-models`） | Apache-2.0 | `ui/ocr/det.onnx`、`rec.onnx`、`keys.txt` |
| ONNX Runtime Web 1.31.1 | MIT | `ui/ocr/ort*.mjs`、`ort*.wasm` |
| Preact、htm | MIT | `ui/vendor/preact.js` |
| Electron、koffi | MIT | 桌面程序 |

<br>

## 许可

[MIT](LICENSE)。可以随意使用、修改和分发。
