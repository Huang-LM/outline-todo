# Outline Todo

一个可以像写 Markdown 一样操作的本地待办应用。用回车把想到的事一项项记下来，用 Tab 把大任务拆成小步。每份清单都是一棵可以勾选、折叠和拖动的任务树。

![周末书会清单，展示三层待办和完成状态](docs/outline.png)

## 用法

- 在「随手记」里快速记一条，或点「我的清单」旁的加号创建清单。
- 编辑事项时，`Enter` 新增同级事项，`Tab` 把当前事项放到上一项下面，`Shift+Tab` 提升一级。
- 在事项输入框粘贴多行文字，可按缩进批量创建子事项。标题末尾的「明天 18:00」或「周五」可转成截止时间。
- 用事项菜单编辑备注或添加附件，也可以直接粘贴截图。点击左下角的键盘图标可查看导航和编辑快捷键。
- 拖动清单或任务调整顺序。右键菜单提供重命名、移动、归档等操作，已归档的清单可以恢复。
- 按 `⌘K` 搜清单名、任务标题或备注。结果会显示清单名和父项路径，回车或点击即可跳转。
- 在事项菜单里设置截止时间，在「排期」按日期查看各清单的待办。
- 「今天」汇总逾期、今天到期和手动加入的待办。可直接勾选完成并撤销，点标题即可回到原清单。
- 「稍后处理」可以把事项推到明天或下个工作日，保留原来的截止时间。工作日按周一至周五计算。
- 删除事项后可撤销。「清理已完成」只清理整棵都已完成的顶层事项，保留未完成分支的进度记录。
- 通过右上角的导入按钮把 Markdown 复选列表读成一棵任务树，导出按钮则把当前清单和截止时间保存为 Markdown。
- 点「主题」可在鼠尾草、海盐蓝、杏仁茶和夜航四种配色之间切换。

## 下载安装

本文介绍当前源码功能。预编译安装包的功能以各版本发布说明为准。

打开 [GitHub Releases](https://github.com/Huang-LM/outline-todo/releases/latest)，下载名称以 `macOS-universal.dmg` 结尾的安装包。双击打开，将 **Outline Todo** 拖入 **Applications（应用程序）**，再从「应用程序」启动。安装包支持 macOS 13 及以上版本，适配 Apple 芯片和 Intel，已内置 Python 运行时。

## 从源码构建

需要 macOS 13 或更新版本，以及 Xcode Command Line Tools（含 Swift 和系统 Python 3）。首次安装工具可运行 `xcode-select --install`。

```sh
git clone https://github.com/Huang-LM/outline-todo.git
cd outline-todo
python3 build_macos.py
open "build/Outline Todo.app"
```

运行 `python3 build_macos.py --dmg` 可重新制作通用安装包。构建脚本会下载并按 SHA-256 校验预编译的 Python 运行时，在 `build/` 生成 DMG。

桌面外壳使用 Swift 和 WebKit，本地数据服务使用 Python 标准库和 SQLite。数据库保存在 `~/Library/Application Support/Outline Todo/tasks.sqlite3`，关闭应用时服务随之退出。

## 在浏览器里试用

如果只想试用编辑器，也可以用 Python 3.9 或更新版本启动本地服务。从项目根目录运行以下命令，再用浏览器打开终端打印的地址。服务只监听本机回环地址，按 `Ctrl+C` 退出。

```sh
python3 app/server.py --db ./outline-todo.sqlite3 --port 0
```

## 运行测试

```sh
python3 -m unittest discover -s app -p 'test_*.py'
```

## 许可证

[MIT](LICENSE)
