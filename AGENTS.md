# Aurabot 插件 · 本机事实与操作手册

> 这个文件**不进 git**（已在 `.git/info/exclude` 里排除），是本机侧的运维笔记，别提交、别跟着上游 README 一起改。
> 上游自己的文档看同目录 `README.md` / `CHANGELOG.md`。
> 上层索引：`/root/DSH/AGENTS.md`。

## 1. 线上只有一份，其余是快照

| 位置 | 是什么 | 谁动它 |
| --- | --- | --- |
| `/root/.dsh/profiles/web/node_modules/dsh-aurabot-qq` | 线上真跑的——**soft link 到本目录**（见 §2） | 不手改，改本目录即可 |
| `/root/DSH/repos/dsh-aurabot-qq`（本目录） | **源码，且就是线上那份**（`beta` 分支） | 人或 agent |
| `/root/Backup/*.tgz` | `npm pack` 出来的快照，只用于换机/冻结版本/回滚，不是线上。**当前一个都没有**（11-27 核实） | 需要时 `npm pack` |
| `/root/Backup/workspace-docs-20261111-1910/checkout-feat-emoji-reactions-20261105/` | 旧的 11-05 检出（`feat/emoji-reactions`），**不是线上代码**，只作考古 | 别删——`repos/_live-patch` 这个 worktree 的 `.git` 指着它 |

线上宿主是 `dsh-web.service`，监听 `10.8.0.10:3301`（**不是** `127.0.0.1`，`curl 127.0.0.1:3301` 连不上）。

## 2. 依赖形态：link 到仓库（2026-11-25 起的唯一形态）

- **`/root/.dsh/profiles/web/package.json` 里写 `"dsh-aurabot-qq": "link:/root/DSH/repos/dsh-aurabot-qq"`**，`node_modules/dsh-aurabot-qq` 是指向仓库的软链（`ls -ld` 可验）。同一 profile 的 `dsh-plugin-autonomy` 早就是这个形态，`pnpm install` 不会覆盖 link。
- **改完源码的动作**：改仓库 → 宿主侧改动跑 `/root/DSH/bin/dsh-restart-safe`（唯一手段，禁绕 systemctl）；只改 `client/` 的话重载页面即可。**不再需要 `npm pack`、不再需要改 pin**——包与源码是同一份，不存在「忘重打就线上旧」。
- **为什么改掉 file: tgz**：tgz 时代线上是第三份拷贝，2026-11-25 00:11 那次崩（`hub.js` 引用 `hasSuspectTagShape`、`reply.js` 是旧版）就是混装出来的；link 之后这种事故从机制上消失。
- **代价（必须记牢）**：**线上 = 工作树**。未提交的改动会直接跑；切分支会瞬时改变线上代码。所以：改完先跑测试再重启；切分支前 `git status` 必须干净；回滚就是 `git checkout`。
- **不要在 `node_modules/dsh-aurabot-qq/` 里改代码**——那是软链，改它等于改仓库工作树，但会绕过 `git status` 的注意力。
- **什么时候还要 tgz**：要给别的机器装、要冻结某个历史版本、或要回滚到某次快照时，才 `npm pack --pack-destination /root/Backup` 再用 `file:` 临时钉；用完全部切回 link。
- **包内 `version` 字段不可信**：判断线上是哪份代码看内容特征（行数、函数名），不看版本号；1.3.0 只有开发型 rc/beta，npm 上没这个包。
- 历史坑（留档）：file: tgz 时代「改源码不重打」会让线上长期滞后（11-10 的 beta.1 撑到 11-22）；钉 git ref 只适合改动都已推远端的阶段；11-01/11-02 装插件触发的 `pnpm install` 曾把手工铺的代码冲回 1.1.24。
- tgz 时代的旧文件（`/root/Backup/aurabot/`、`/root/Backup/dsh-aurabot-qq/`）已清理——11-27 核实两个目录都不存在；要回滚到 tgz 形态按上面那条现打。

## 3. 改完怎么生效

- **`src/` 改动要重启宿主；`client/client.js` 改动只要重载页面**。
- inotify 只盯 `/root/.dsh/profiles/web` 下的 `package.json`、`cordis.patch.yml`、`skills`，**不盯 node_modules**，`touch cordis.patch.yml` 不会触发重载。
- `systemctl show dsh-web -p CanReload` 是 `no`，没有 `ExecReload`。
- 生效判据：日志出现 `Aurabot v<版本> 已加载` 且网关 `connected`。
  - 宿主日志 `/var/log/dsh-web.log`
  - 插件日志 `/root/.dsh/plugins-data/aurabot/logs/aurabot-YYYY-MM-DD.log`
  - 聊天流水 `/root/.dsh/plugins-data/aurabot/chatlog/YYYY-MM-DD.jsonl`

## 4. 线上与仓库的关系（2026-11-25 起：同一份）

- **线上不是副本**：`/root/.dsh/profiles/web/node_modules/dsh-aurabot-qq` 是软链 → 本目录，`node_modules` 里看到的行数、函数就是工作树的行数（`readlink -f` 可验）。
- 判断「线上跑的是什么」直接看本目录工作树 + `git status`：**未提交改动也会生效**（重启后）。
- 宿主要重启才读新代码（`client/` 除外，重载页面即可）；模块目录（`plugins-data/aurabot/modules/<id>/`）改文件约 10 秒热重载，不用重启。
- 旧记录（2026-11-22 17:51）：当时是 `file:` tgz 钉法规避的「三份拷贝」，线上 = pin = 仓库 HEAD 4194 行、`diff -rq` 0 处——那套已作废，仅作考古；11-25 00:11 的崩溃（`hub.js` 新、`reply.js` 旧混装）就是它留下的坑。
- 分支：`beta`（上游 `beta` + 本地 9 个提交）；其它分支作废已删，备份引用 `backup/fix-chatlog-20261125`、`backup/beta-20261125`。

## 5. 配置：改文件 ≠ 改运行中的宿主

`config.json` 在 `/root/.dsh/plugins-data/aurabot/`。`loadConfig()` 每次从文件读，但**宿主内存里的 `cfg` 只有 `setConfig()` 才更新** —— 直接改文件，运行中的进程看不到。要立刻生效就走面板保存接口（deepMerge，可只传局部）：

```bash
curl -s -X POST http://10.8.0.10:3301/aurabot/api/save \
  -H 'Content-Type: application/json' -d '{"chat":{"everyStep":true}}'
```

当前生效的聊天开关（面板「聊天设置」）：`chat.everyStep`（每段都发）、`chat.rescueFromThinking`（话写在思考里也捞出来），**两个都 true**。

连发合并参数在 `merge`：`{enabled:true, waitSec:2.5, maxSec:8, groupWaitSec:5, groupMaxSec:15}` —— **私聊也生效**，用 2.5s/8s；群里用 5s/15s。

## 5.1 面板远端访问（外网看面板 / 侧栏报「只允许本机访问」）

两道闸都在 `src/host.js`：①`panelNeedsLocal()` → `requestIsLocal()` 只信 socket 源地址（`X-Forwarded-For` 默认不信，配了 `security.trustedProxy` 才看最后一跳）；②`adminHostBlocked()` → Host 头白名单（回环 / `localhost` / `security.publicHostname`，防 DNS rebinding）。

- **SSH 隧道不管用**：`-L 3301:10.8.0.10:3301` 是让 sshd 从 `10.8.0.10` 发起连接，源地址不是回环；服务器本机 curl 该地址同样 403，而且宿主没监听 `127.0.0.1:3301`（`--host 10.8.0.10`）。
- 要开：`config.json` 里 `security.panelRemoteAccess=true` + `security.publicHostname=<本机公网地址>`（值就在同一个文件里，别抄进任何公开文本或截图），然后 `/root/DSH/bin/dsh-restart-safe`。验证：`/aurabot/api/state` 返回 200。
- 代价：管理接口对那个入口开放，前置只有 DSH 登录态；建议再叠云安全组或反代认证。
- 2026-11-11 复核：`panelRemoteAccess=true`、`publicHostname` 已设、`trustedProxy` 空。

## 6. 模块：内置 vs 市场

- **内置 16 个**在 `src/modules/index.js` 的 `BUILTINS`：stickers、voice、mood、memory、qq-tools、qq-api、imagegen、diary、qzone-social、speakup、purpose、bili、song、profile、contacts、video。改不动，只能开关。
- **市场清单**来自 `src/core/community.js` 的 `REGISTRY_URL`（`aureth-labs/dsh-aurabot-qq-mods`），当前 6 个：douyin、dsh-persona、group-admin、heybox、pet、tieba-reader。**没有 B站**，在市场搜「b站」必然空，这是正常的。
- 面板「模块市场」页只渲染市场模块；内置和自写的在「已安装」页。页签按 flag 隐藏，例如 `client/client.js` 的 `{ id: 'bili', label: 'B站', flag: 'bili.enabled' }`，配置 false 时页签根本不渲染。
- 模块启停看 `modules.<id>.enabled`（`isEnabled = modCfg(id).enabled !== false`），模块系统每 3 秒 sync 一次，改完不用重启。
- 查实时状态：`curl -s http://10.8.0.10:3301/aurabot/api/modules`，看每项 `running`（`builtin` / `user` / `null`）。
- **用户模块**放 `/root/.dsh/plugins-data/aurabot/modules/<id>/index.mjs`，插件升级不会动；同名会顶替内置实现（导出名要和内置一致）。已接管 `modules/memory/index.mjs`；其他自写模块 `mc-inject`、`qq-peek`。
- **新能力优先做成外置模块**，不要图省事塞进内置。外置：热重载（约 10 秒）、升级不覆盖、面板「已安装」里能开关。内置要多维护两份（`node_modules` 与仓库 `repos/dsh-aurabot-qq`），而且**模块系统不扫目录**——必须手动登记进 `src/modules/index.js` 的 `import` 和 `BUILTINS`，只放文件不登记不等于写进去了。

### 6.1 `memory` 与 `mc-inject` 的分工（2026-11-19 起）

- `api.use('memory')` 里的字符串是**模块 id**，不是目录名。`modules.mc-inject` 的 id 是 `mc-inject`，所以 `api.use('memory')` 永远取不到它——能代替召回的**功能**，代替不了这个**id**。
- `memory` 现在只做三件事：给 `memoryOf()` 一个非空对象（`src/modules/purpose/index.js:41` `memory: () => api.use('memory')`）、把 `addEvent` 直写 MC 的 `memory_fragments`、保留面板接口与 `remember` 工具。
- 召回**全在 `mc-inject`**。`memory` 里已删掉 `api.context()`、`api.on('prompt')`、`api.every(tick)`：前两个会和 MC 召回重复注入，`tick` 是本地 consolidate（每分钟调一次模型），且整理出的本地记忆已无召回路径。
- 外部连接直写 `memory_fragments` 必须自己注册 `splitCJK`（`db.function('splitCJK', ...)`），否则 INSERT 会因 FTS 触发器抛 `no such function: splitCJK`。原实现在 `services/memoryLegacyFts.js:10`。
- 改 `modules/<id>/` 下的文件会触发模块热重载（日志 `[modules] 模块「memory」文件改了，重新加载`），不用重启宿主。

## 7. 语音：五级兜底决定她能不能听懂

`src/chat/hub.js:1913` 的 `transcribe()` 逐级试，全失败才回「[发来一条语音，没听清]」（2026-11-11 按代码复核，顺序别再照旧的三层说法）：

1. `localApi.active('asr')` —— 自建识别服务接管时最先试（当前没装）；
2. **若 `voice.asrApi.prefer === 'cloud'` 就提前走云端** `transcribeAudio()`（`src/voice/asr.js`：硅基 SenseVoiceSmall / OpenAI whisper-1 / 任意兼容接口，面板「语音识别」页配）；
3. `onebot.call('fetch_ptt_text')` —— 让 NapCat 要 QQ 官方转写（默认主力，快且免费。现用镜像 v4.18.1 有这 API；旧记录写的「4.18.42」是过时版本号。**QQ 服务器不给这个号出转写**，报「获取语音转文字结果失败」，实际会落到下一级）；
4. 云端 ASR 兜底（`prefer` 不是 cloud 时排在 QQ 之后）；
5. `localTranscribe(rec, suppliedWav)` → `dsh.get('speechToText')` —— DSH 本地 SenseVoiceSmall INT8，模型在 `/root/.dsh/speech-to-text/sensevoice/models/sensevoice-onnx`（229MB），worker 按需起、空闲退出；模型还没备好时这条算「没听清」并顺手触发下载。

- **群语音现在已经会转写**（本地改动，不在上游）：`groupEntry.voicePromise = transcribe(msg)`，不再要求那条语音本身 @ 她。**上游 main 没有这段（issue #197 仍 OPEN）**，换回上游包就退回旧行为。

## 8. 其它已知坑

- **`add_custom_face` 收藏表情**：NapCat v4.18.1 有这 action（旧记录写 4.18.42，是过时版本号），但上游第一行是 `stat(payload.file)`，要**本地文件路径**；我们 `src/features/stickers.js:143`、`:186` 传的是 `base64://…`，所以仍失败（面板「最近动态」那两条黄字）。要修得先落临时文件再传路径。
- **群聊发文件**：`qq_send_file` 群里也挂，但 `execute` 第一道判 `hub.turnSendersAllOwner(sessionId)` —— 只有「这一轮开口的全是主人」才放行。图片走 `sendImage` 显示成图，超 `files.imageMaxMB`（当前 20MB）转文件发。
- **她正文里的 markdown 图片本来就能直发**（`src/chat/reply.js` 解析 `![](路径)` → `deliver` → `sendImage`），不需要她调工具。她说「没有发图通道」时先看这条。

## 9. 上游与 PR

- 上游 `aureth-labs/dsh-aurabot-qq`（原 `accomplish07zrh-eng`，已重定向）。gh 账号 `devil233-ui` 对上游只读，只能 fork + PR。
- **PR #171**（图片按路径直发 + 群聊发文件仅主人）已于 2026-11-01T11:25:04Z 合并（`d886d8a`）。
- **PR #214**（`chat.everyStep` 分条发 + `chat.rescueFromThinking` 从思考捞回）：OPEN，head `devil233-ui:feat/split-replies-pr`，最新 `015b33a`，base `release/1.2.0`。已按 review 改过两处，全量 1244/1239/0/5。
- 本地分支：**`advance/local-130`(7b317ad，线上就是它，未推 fork)** / `feat/split-replies-pr`(015b33a) / `feat/split-replies`(5e8ac18，旧基线) / `feat/interim-messages`(c8fe386，已被 #214 取代) / `local/1.2.0-live`(3894979) / `local/1.2.0-clean`(905b939) / `fix/169-image-by-path-and-group-file`(29a20fd)。
- issue：**#349**（2026-11-11 提：网关短暂断开时发送被判"不确定"，不重试不留痕，一轮回复后半截静默丢失；上游 main 有同样逻辑）、#327（补发队列重放不留痕）、**#162**（QQ 通道审批无人应答）、**#197**（群语音不转写；本地已用 `groupEntry.voicePromise` 绕过，上游未合）OPEN；#169 已随 PR #171 关闭、#241（合并转发展开）已于 2026-11-07 合入 `release/1.3.0`，线上源码里已有。
- **历史补丁对账**：`/root/DSH/reports/aurabot-1.3.0-upgrade-notes.md`（2026-11-06 写，1.2.0-beta.2 → 1.3.0）。结论：当时四类本地补丁已被上游收进 1.3.0，只剩「合并转发展开」（#241，2026-11-07 已合）。报告里「要重打合并转发」「glob 测试会卡住」两条现在都过时了，别再照抄。
- **#205 是上游已知问题**（一轮多 step 只发最后一条），`everyStep` 正是绕它；关掉开关就回到上游行为。

## 10. 测试与打包

- 仓库零依赖，`npm test` 就是 `node --test "test/**/*.test.js"`，全量 1244 项、约 3 分钟。
- 打包：`npm pack --pack-destination /root/Backup`，产物 `dsh-aurabot-qq-<version>.tgz`（版本取 `package.json`）。**现在只在换机/冻结版本/回滚时用**；日常上线就是改本目录 + `dsh-restart-safe`（见 §2）。`rsync -a --delete <解包目录>/package/ /root/.dsh/profiles/web/node_modules/dsh-aurabot-qq/` 只在「tgz 还没重打、要立刻验一个改动」时临时用，且下次任何 `pnpm install` 都会把它冲掉（先 `cp -a` 备份到 `/root/Backup/`）。

## 11. 断线窗口丢回复（2026-11-11 定位，issue #349）

现象：一轮回复拆成 4 条气泡（文字/表情/长文/表情），网关崩溃重启的十几秒里，第 3、4 条发出失败后再没回来；用户只看到前半截，流水里却记着全文。

链路（上游 `main` 与本地一致，行号取自 `main`）：

1. `src/onebot/client.js:21-28` `isDefiniteFailure()` 只认「连不上」五种码；`:78` 把「连接已建立后被 RST/EPIPE」标 `uncertain: true`；
2. `src/chat/hub.js:654-658` 失败只 `log.warn` + `failStore`，不重试不排队；
3. `src/chat/hub.js:998-1024` 气泡循环不因前一条失败而停，后续每条各自撞墙、各自被判 uncertain 丢弃；
4. `hub.js:1024` 只在「一条都没发出去」时跳过流水，部分失败仍走到 `:1033 logChat(...)` 记下**打算发的全文**；
5. 本地 `src/onebot/outbox.js` 的 `add()` 拒收媒体段，表情/图片永远进不了补发队列。

**已落地（2026-11-12 14:36，commit `e33e86b`，分支 `advance/local-130`）**：

- `client.js` 新增 `linkBroken` 标记（`ECONNRESET`/`EPIPE`/`UND_ERR_SOCKET`… 与超时区分；WS 断开时拒绝的调用也算）；
- `hub.js` `sendSegments`：本轮**第一次**断链仍按 `uncertain` 丢弃（那一条确实说不清，重发会变重复），从第二条起——发送前就知道链路断了、可以确定没发出去——直接进补发队列（`outbox.add`）；
- `outbox.js` 允许媒体段入队（体积仍受 `maxBytes`/TTL 约束），表情和语音不再被拒收；
- 新增 `test/outbox-link-break.test.js`（媒体段入队、断链后剩余气泡入队），相关 28 条测试全绿；
- 部署方式：`cp` 三个文件进 `/root/.dsh/profiles/web/node_modules/dsh-aurabot-qq/src/…` + `systemctl restart dsh-web`（远程宿主是 systemd 服务，`dsh_hot_reload` 只作用于本机实例）；备件在 `/root/Backup/aurabot/aurabot-linkbreak-20261112-1428/`。

**残留**：断链时正在飞的那一条仍可能丢（OneBot 没有幂等键，补发就可能重复）；要彻底消除得让网关侧提供去重 id。

最初的最小改法备忘：某条因 transport 级错误失败后，把**尚未尝试的后续条目**按「确定未发」处理（重连后补发或入队），失败那条本身不补。验证方法：多气泡回复发到一半 `docker restart napcat-fish`，看后面几条是否补回来、流水是否只在真的发出去后才记。：某条因 transport 级错误失败后，把**尚未尝试的后续条目**按「确定未发」处理（重连后补发或入队），失败那条本身不补。验证方法：多气泡回复发到一半 `docker restart napcat-fish`，看后面几条是否补回来、流水是否只在真的发出去后才记。（注意：网关那个 `--disable-gpu` 补丁**没止住崩溃**——2026-11-11 19:07 又崩一次，见 `/root/DSH/AGENTS.md` §2，所以插件侧兜底仍然值得做。）

### 11.1 第二条静默截断：群里「一段最多 3 条」（2026-11-16）

`hub.js` 的 `deliverTurn` 里有一句防刷屏：`if (inGroup && items.length > 3) items = items.slice(0, 3)`（上游 `64b1ee7` 带进来，`origin/main:675-676` 也有）。它不合并、不打日志，超出的整段就没了。

现场：20:53 那轮模型输出 219 字，`parseReply` 拆 5 条（「翻了，三格：」/①/左边/②/③+结尾），群里上限 3 条 → ②③ 全丢，QQ 只收到三条。与 #349 那条断链无关：当天 `发到 … 失败` 0 条、`outbox` 没生成、容器 `StartedAt` 仍是 11-12 14:38。

改法（commit `1d22203`）：超上限时把这一段文字整段并成一条发（条数仍是 1 ≤ 3，内容不丢），非文字段保持原样，仍超 3 条才截断；私聊不走上限分支。回归测试 `test/group-bubble-merge.test.js` 用那轮真实原文锁住。

复现：`node --test test/group-bubble-merge.test.js`，或拿 `parseReply` + `slice(0,3)` 跟流水里 bot 那行逐字比对。

### 9.1 提 PR 的目标分支是 `beta`，不是 `main`（2026-11-16 记）

仓库的默认分支 `main` 落后 `beta` 636 个提交，**不是开发主线**：最近合并的 PR（#451–#462）全部打向 `beta`。`main` 只是默认展示分支。

规矩：从 `upstream/beta` 切分支（不要从 `main`），PR 一并 `--base beta`。2026-11-16 我把 #464 开在 `main` 上，被用户当场指出，已 force-push 重做基线并改目标分支。

## 12. 市场模块「私人日记」本地补丁（2026-11-20）

- 现象：面板同时开了「每天自动写」和「第二天早上补写昨天」，7–9 点从不补写，`plugins-data/aurabot/diary/` 一直是空的。
- 根因：`modules/local-diary/index.mjs:262` 的 `if (没过 at 点) return` 排在 `:265` 的 `catchUp` 判断之前；早上 7–9 点换成分钟恒小于默认 `at`（23:30），那段补写代码不可达。
- 补丁：把 `catchUp` 整块提前到早退之前，其余逻辑（含 `state.last`、目录、镜像、注入）未动。
- 备份：`/root/Backup/aurabot/aurabot-local-diary-20261120/`（`index.mjs`/`module.json`/`package.json`/`README.md`，改前 md5 `20b816d007f29486751c713caa16f88a`）。
- 生效方式：改模块文件约 10 秒热重载（日志 `模块「local-diary」文件改了，重新加载`），不要重启宿主。
- 验证：假时钟跑模块 `tick` —— 旧版 07:30 不写、新版写 `昨天.md`；23:40 写当天；22:40 不写；次日 08:10 补前一天。
- 上游：`aureth-labs/dsh-aurabot-qq-mods` **issue #280**；模块市场更新会整目录覆盖，重装后要重打（同 §2 的依赖钉法一个道理）。

## 13. 2026-12-03 ~ 12-06 缓存、群聊、出站与瘦身演进（详表见根目录 `DEVLOG.md`）

- **`tools.restrict` 必须逐个降级**（`54a25e3b`）：DSH 对未注册的全局工具名（如 `team_task_*`、`spawn_teammate`）执行批量 `restrict({ deny })` 会整批抛错失效；`hub.js` 已改成先批量试，失败时逐个 `restrict({ deny: [name] })`。
- **群聊非点名门控与排队清理**（`94e5d005`）：`groupPrompt` 中非点名轮（`interject` / `engaged`）末尾强制「默认只输出 `[沉默]`」；`silenceTurn` 会在 `[沉默]` 后清理纯 `engaged` 排队队列（不取消 `must` / `interject` / `retryContent`）。
- **出站长文拆条与上限**（`369594dd` / `2312928e`）：`reply.js` 中 `MAX_OUTBOUND_CHARS = 3500`、`MAX_BUBBLE_CHARS = 1000`；非代码块超 1000 字按空行/换行/标点拆成多条气泡，且 `capBubbles` 合并时保护不重新粘超 1000 字。
- **DSH 缓存与提示词边界（实测）**：改 `system/message`（人格卡、`personas.js`、模块 `api.rule()`）走 `systemPromptUpdate: "in-history"` 追加，**老会话下一轮自动生效且不打穿前面几十万前缀缓存**；但 `deepseek-official` 下工具声明走 `addition-only`，**修改已有工具定义或移除工具会打穿前缀缓存**。
- **市场模块不可直接手改**：9 个来自模块市场的模块（`little-notes`、`webdig`、`nickname-memory`、`file-inbox`、`history-vault`、`meme-wiki`、`room3d`、`local-diary`、`persona-lab`）升级会被整目录覆盖；只有自研模块（`mc-inject`、`qq-peek`、`memory`、`room` 等）可直接改。

## 14. 2026-12-07 ~ 12-14 关键修复与面板演进

- **群聊时间线与引用加固**（`6ef1b3a1` / `b9e35797` / `3e5d6250`，上游 PR #733 已合并）：本号群回执记入 `groupBuf` 且仅作背景时间线（`backgroundOnly`，不占编号与 `refs`）；`quotedInfo()` 放宽 `get_msg` 超时至 10s + 重试 1 次 + 本地回退链（`quoteFromHistory` → `groupBuf` → 近 3 天 `chatlog`），且不再缓存 `{ ok: false }`。
- **桥接发送回执校验**（`77ed2ccb`）：`bridge.ops.send()` 检查 `hub.deliver()` 返回的实际投递状态（区分已发送 / 部分成功 / 已排队 / 失败），不再把未送达或仅排队的消息误报成功。
- **每轮人格对照提醒与去重时间**（`af34c8a4` / `80792e65`）：关闭重复的 `【当前本机时间】` 注入（已有 `@deepseek-ai/dsh-time-context`），改为 QQ 私聊/群聊每轮末尾注入可配置 `chat.personaReminder`（面板「一条消息怎么变成回复」可开关与编辑文案）。
- **隐藏未精简「原稿」折叠条**（`92c6d744`）：`client/client.js` 的 `ReplyDraftStatus` 对 `state !== 'edited' && reason === 'not-edited'` 返回 `null`，仅在经过改写或有明确跳过/失败原因时显示。
- **忽略 `crematorCopy` 压缩回放事件**（`3cee1a22`）：`cremator-dsh` 压缩上下文时会重放保留的历史消息并附带 `event.data.crematorCopy: true` 与当前 `turn` 号；现已在 `src/host.js`、`src/chat/hub.js`、`src/core/reply-status.js` 入口统一跳过，防止历史回复被当成本轮正文拼进出站。
- **回合 `chatId` 快照定址**（`3ebde624`，同步上游 #687）：`pushToSession` 在回合开始时记录 `st.chatId`，`onSessionEvent` 按「本轮快照 > 内存映射 > `sessions.json`」优先级反查，防中途映射变动导致丢消息或发串。
- **面板思考强度补齐 7 档**（`6faf7fee`，已提上游 PR #756）：`client/client.js`、`src/core/config.js`（`VISION_EFFORTS`）、`src/chat/chat-model.js`（`CHAT_MODEL_EFFORTS`）补齐 `off / minimal / low / medium / high / xhigh / max` 全部 7 档，底层 `pickReasoningEffort` 仍按模型能力元数据自动收敛。
- **其他**：`readBody` 改为整块 `Buffer.concat` UTF-8 解码修乱码并放宽消息合并滑块上限（`df89a1fc`）；「工作间」文案改称「小房间」（`autotelic` 保留「工作间」，`27bf5015` / `b1aa5e12`）；上游仓库在 GitHub 已迁址 `aureth-labs/dsh-aurabot`。
