# zsh-opencode-mini 仓库指南

把 opencode（mini 模式）接进 zsh 的插件：shell 侧记录命令历史与状态，opencode 侧的
companion 插件消费它们（`zom_context`、失败感知、recipe 提示、扩展宿主）。

## 结构

- `zsh-opencode-mini.plugin.zsh`：zsh 侧全部逻辑。配置解析（TOML）、launcher
  argv、opencode 侧产物安装（`__zom_install_opencode_parts`）。
- `companion.js`：opencode 侧唯一装进 `~/.config/opencode/plugins/` 的文件。
  事件循环、notices/outbox 通道、扩展宿主（`loadExtensions` + host 服务
  `report`/`onUsageDelta`/`storage`）。根目录直放，`opencode-plugin/` 这类中间
  目录名已被否掉，不要恢复。
- `extensions/*.js`：纯策略模块。宿主管机制（事件、落盘、报告），扩展只做判断。
  新增扩展不需要改安装器——安装器镜像整个目录（含删除），loader 扫到即加载。
  加载失败不回滚成默认值：上一份能跑的版本留在 `ext-good/<name>.<hash>.js`，
  失败的新版本被隔离（同一份 hash 不再重试），坏字节存 `<name>.broken`，错误经
  context 钩子注入 mini，让它自己修。`[companion] devPath` 让 loader 直接读工作区的
  `extensions/`，改完下次重载生效，不用跑安装器。
  扩展拿到的 ctx 只有 `session.hook`；事件是只读副本（system 与 messages 冻结），
  唯一写入口是 `host.inject(event, text)`（进会话尾部，不碰缓存前缀）。context
  钩子只收到 `event.agent === shell.agent` 的请求——这是宿主的门，不是扩展的自觉。
- `agent.example.md`：agent 提示词模板，安装时只在 `<配置目录>/agent.md` 缺失时落地一次；
  运行读的是用户那份，不是仓库这份。agent 本身由 `companion.js` 在 setup 里注册。
- `config.example.toml`：逐键注释的配置模板，是配置面的权威文档。

## 不变量

- 宿主只提供能力，扩展只做判断。`companion.js` 里可以出现 hook 注册、文件解析、存储、上报、
  工具注册这类「怎么做」；凡是「什么时候」「什么条件」「什么文案」都属于扩展，写回
  `extensions/`。扩展表达不了的时候，往宿主补**能力**（一条解析好的记录、一个事件），
  不补策略分支。回滚与加载是唯一必须留在宿主的东西——扩展没法回滚自己。

- 双侧解析同一份 `config.toml`，都用 python `tomllib`（`__zom_python()` 挑解释器），
  不引入第二种 TOML 方言。
- 安装器只做真实复制（cmp 后刷新），不软链：opencode 的配置不能耦合到可能
  正在编辑或被删除的检出。目的地从 `XDG_CONFIG_HOME:-~/.config` 推导，与
  companion 的查找规则同源。
- 落盘有界：新文件要么滚动（history-*.jsonl）、要么截尾（outbox.jsonl）、
  要么覆盖（last-failure.json）；往数据目录加东西必须自带盖子，并在
  `extensions/state-watch.js` 或插件内登记清理路径。
- zsh 侧函数一律 `__zom_` 前缀；插件会在用户的交互 shell 里运行，写代码按
  `nounset`/`err_return` 存活的标准来（参数展开带 `:-`，glob 带 `(N)`）。

## 升级各机

插件与 fork 二进制的升级只有一个入口：在目标机器上跑 `zom-update`
（`zsh-opencode-mini.plugin.zsh` 里定义）。它依次检查插件 checkout 无改动、`git fetch`、
`merge --ff-only`（`devPath` 若指向另一份 git checkout，也快进到同一上游；它可以是
脏工作树，git 只拒绝会覆盖本地改动的合并）、重新 source 插件，再调
`scripts/install-zom-binary.sh`：后者拿 `releases/latest/download` 资产的 Last-Modified
对账已装二进制的 mtime，资产更新才下载，下载后先运行确认是 zom 构建，没问题才替换。

```zsh
ssh -o ConnectTimeout=8 <host> 'zsh -ic zom-update'   # fedora / omarchy 同样
```

- 不要手工 scp 二进制，也不要绕过 `install-zom-binary.sh` 自己拼下载与替换：绕开会丢掉
  对账、先跑再换这两道保护，还会在远端留下半截 `.opencode-zom.new`。
- 下载约 250 MB，用后台命令运行，不占用终端。
- 替换二进制不会打断正在跑的进程，要生效得重启对应的 `opencode-zom serve`，这会结束它
  承载的会话，重启前先问 owner。
- 只改 `extensions/` 的变更不需要新二进制：各机 `devPath` 直读工作区，`zom-update`
  会把插件 clone 和 `devPath` 工作树都拉到最新，再更新 opencode 侧镜像。
- 升级后的核对：`ssh <host> '~/.local/bin/opencode-zom --version'`，与 Release 的版本一致。

## 验证

```zsh
zsh -n zsh-opencode-mini.plugin.zsh          # 语法
node --check companion.js && node --check extensions/*.js
node tests/companion.test.mjs                # companion 单测（mock ctx）
tests/run.zsh                                # 集成套件 S1-S17（沙箱 zsh + mock opencode）
```

改安装器后用 `XDG_CONFIG_HOME=$(mktemp -d)` 沙箱跑一遍安装，验证产物落点与
目录镜像（含孤儿文件清理），不要直接往真实 `~/.config` 里打。

## 提交

一行式 message，`<scope>: <中文摘要>`；插件与 fork（opencode-zom）是两个仓，
跨仓联动的改动各自提交、各自说明。push 与发版前先问 owner。
