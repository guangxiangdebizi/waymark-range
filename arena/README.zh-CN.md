[English](README.md)

# 靶场

北礁测试站让受邀者和测试驱动在本机完成任务。同意后才开始记录。另见[单机入门](../README.zh-CN.md)、[设计和特征目录](design.zh-CN.md)、[导出契约](CONTRACT.zh-CN.md)和[第三方说明](../NOTICE.zh-CN.md)。

## 本地运行

在 `arena/` 目录下执行下列命令。需要 Node 22、npm 和 OpenSSL。在 Linux 上装有 Python 3 时，还能取得 TCP SYN 包。服务器本身只用 Node 内置模块，驱动和浏览器测试需要安装开发依赖。

```bash
npm ci
export ARENA_PORT=9730 ARENA_FRAME_PORT=9731 ARENA_STUN_PORT=0 RANGE_LANG=zh
node bin/arena.mjs cert
node bin/arena.mjs serve
```

`cert` 只需运行一次。手动访问时，在 `arena/` 另开终端，设置相同的环境变量，生成邀请。自签名证书只用于自己的本地测试系统。

```bash
node bin/arena.mjs invite --type human --device desktop --run r_demo --tasks slider
```

请私下使用输出的 `url`。服务器保存令牌的哈希。操作员发邀请时指定 `actor`，访问者无法更改。记录器只记按键类别和文字长度。切勿输入真实密码或联系方式。邀请他人前先核对参与说明，特别是可选的模型训练授权。

## 访问语言

默认使用英文。启动时用 `RANGE_LANG=zh` 设为中文，`RANGE_LANG=en` 设为英文，其他值会终止启动。在邀请链接末尾加 `?lang=zh` 或 `?lang=en` 可以指定本次访问语言。不指定时，已有会话沿用原来的语言。浏览器不会为此多留记号。

服务器随会话记录并导出 `lang`、`consent_lang` 和 `consent_version`。进行中若重新打开同一邀请切换语言，`lang_changed` 标明这次切换。比较时要按语言分开，单独处理切换过语言的会话。旧版会话均为中文。

## 邀请和数据

```bash
node bin/arena.mjs invite --type human --shared --run r_study
node bin/arena.mjs invite --type agent --tool waymark --tool-version 0.40.3 \
  --machine m_demo --device desktop --run r_agent --config '{"arm":"waymark"}'
node bin/arena.mjs list
node bin/arena.mjs progress --run r_agent
node bin/arena.mjs export --run r_agent --out ./out/r_agent
node bin/arena.mjs validate --dir ./out/r_agent
```

- 用 `--count` 生成多条独立链接。共用链接给每个参与的浏览器一个编号和专属撤回地址。共用链接默认允许 200 次会话，个人链接一次。邀请默认 14 天过期。用 `--max-sessions`、`--expires-days` 调整。
- 默认用批次编号作种子，也可用 `--seed` 指定。`--tasks form,search,read,shop,slider,drag` 选择部分任务。自动选择时手机和平板还会有 `gesture`。`--reps` 在同一会话内重复任务，`loop.py --reps` 则另开会话。
- 真人默认 `--entry auto`。同时开启两种入口时，访问者先到代理入口，再尝试直连。程序默认 `direct`，同时得到 `fallback_url`。只比较代理入口时指定 `proxied`。
- 把 `list` 里的编号代入 `node bin/arena.mjs report --session s_example` 和 `node bin/arena.mjs revoke --invite i_example`。撤销邀请只阻止以后使用，保留已有数据。
- `node bin/arena.mjs delete --participant p_example --yes` 删除该编号的全部会话和个人邀请。`node bin/arena.mjs purge --days 90` 清理旧会话。服务器启动时和此后每六小时也会清理。两种删除操作都会清理已登记且仍在原处、可写的导出文件中对应的行及不用的内容块。其他副本和衍生结果要另行删除。撤回页会清除浏览器记号。由服务端删除时，需要浏览器再次访问或自行清理存储。
- `node bin/arena.mjs redact` 清理 0.2.1 及更早版本连接编号中的完整地址。导出目录以外的副本需要自行检查。

## 部署

[环境示例](deploy/arena.env.example)、[服务单元](deploy/arena.service)、[nginx 配置](deploy/nginx-range.conf)和[续期脚本](deploy/arena-cert-hook.sh)配套使用。请在自己控制的主机上调整。浏览器测试用本地程序模拟代理。

1. 创建专用的 `range-site` 用户和组。将本目录内容装到 `/srv/waymark-range/site`，允许该用户读取，代码只读。另建由该用户拥有、权限为 0700 的 `/srv/waymark-range/state`。修改环境示例，保存到 `/etc/waymark-range/arena.env`。限制访问，确保服务用户能进入上级目录并读取配置。检查服务单元里的 Node 路径。
2. 两份配置里的 `range.example.com` 和 `frame.example.org` 都换成自己控制的域名。跨站框架测试要用两个不同的域。准备覆盖两个名字的受信任证书。示例使用 Certbot 的 `/etc/letsencrypt/live/range`，nginx 和续期脚本里的路径要一起改。ACME 验证目录为 `/var/www/certbot`。先取得证书，再启用 HTTPS 配置段。
3. 把单元装为 `waymark-range.service` 并重新加载 systemd。把可执行的续期脚本装到 `/etc/letsencrypt/renewal-hooks/deploy/waymark-range`。设置 `RENEWED_LINEAGE` 为对应的证书目录，运行一次。脚本会核对证书和私钥，按受限权限复制二者，再重新加载或启动服务。另行安排 nginx 重新加载证书。设置开机启动。
4. 在 HTTP 配置段加载 nginx 文件，重载前检查配置。两个后端端口都只监听回环地址，所有受信任的 `X-Range-*` 头都要覆盖。关闭访问日志，检查错误日志和上游代理是否含有 IP、邀请令牌或会话路径，避免交给第三方。
5. 示例用 443 提供 HTTPS，用 80 跳转和验证。直连测量还需放行 TCP 8443、8444 和 UDP 8443。只用代理时设 `ARENA_DIRECT=0`。代理提供 TLS 元数据，但看不到客户端的 JA3/JA4、HTTP/2 帧、SYN 和 QUIC。直连 QUIC 只测到 Initial 交换，网页继续由 TCP 提供。
6. 以服务用户在相同目录和环境下运行命令行工具，生成一条私用测试邀请。检查两个来源、会话的 `entry`、导出校验和撤回，包括导出副本是否清除。邀请前检查日志配置和可用空间。分析端和参与者数据都留在本机。

使用示例环境时，服务用户可在私有终端运行以下命令。只加载自己编写并信任的配置。

```bash
cd /srv/waymark-range/site
set -a
. /etc/waymark-range/arena.env
set +a
node bin/arena.mjs help
```

## 设置

默认值见 [config.mjs](src/server/config.mjs)。相对路径从服务器的工作目录算起。

| 环境变量 | 默认值 | 含义 |
|---|---|---|
| `RANGE_LANG` | `en` | 访问和目录生成的默认语言，可选 `en`、`zh` |
| `ARENA_HOST` | `127.0.0.1` | 主监听地址，代理模式下只用回环地址 |
| `ARENA_PORT` / `ARENA_FRAME_PORT` | 8443 / 8444 | 主站和框架的 TCP 端口 |
| `ARENA_ORIGIN` / `ARENA_FRAME_ORIGIN` | 本机主端口的 HTTPS 地址 / 同主机框架端口 | 链接和框架使用的公开来源 |
| `ARENA_BEHIND_PROXY` / `ARENA_DIRECT` | 0 / 0 | 默认只直连。前者切到代理，后者同时加开直连 |
| `ARENA_DIRECT_HOST` / `ARENA_DIRECT_PORT` / `ARENA_DIRECT_FRAME_PORT` | `0.0.0.0` / 8443 / 8444 | 额外的直连监听地址和端口 |
| `ARENA_DIRECT_ORIGIN` / `ARENA_DIRECT_FRAME_ORIGIN` | 主站和框架来源改用直连端口 | 这些监听地址的公开来源 |
| `ARENA_TLS_CERT` / `ARENA_TLS_KEY` | `tls/cert.pem` 和 `tls/key.pem` | 收到 SIGHUP 或每小时检查时重载 |
| `ARENA_DATA` / `ARENA_RETENTION_DAYS` | `./data` / 90 | 会话存放位置和保留天数，零为不过期 |
| `ARENA_ASN_DB` | 未设 | 可选的 ip2asn TSV，可用 gzip 压缩 |
| `ARENA_QUIC_PORT` / `ARENA_STUN_PORT` | 启用时为直连端口 / 3478 | UDP 监听，设为零关闭对应功能 |
| `ARENA_SYN` / `ARENA_PYTHON` | 1 / `python3` | Linux 的 SYN 辅助程序 |
| `ARENA_PROXY_PROTOCOL` | 0 | 仅在受信任的前置 TCP 代理发送 PROXY v1 时开启 |
| `ARENA_MAX_CONNECTIONS` / `ARENA_CONNECTIONS_PER_ADDRESS` | 500 / 60 | 每个监听端口和每个地址的连接数上限 |
| `ARENA_REQUESTS_PER_SECOND` / `ARENA_REQUEST_BURST` | 40 / 400 | 每个地址的请求速率和突发上限 |
| `ARENA_SESSION_MAX_MB` / `ARENA_DATA_MAX_MB` / `ARENA_DISK_FREE_MIN_MB` | 64 / 4096 / 1024 | 会话上限、总存储上限和预留空间 |

## 闭环设置

在仓库根目录运行 `python loop.py --help`。批次编号以 `r_` 开头，机器编号以 `m_` 开头。使用字母、数字、连字符和下划线。比较多台机器时分别用不同的代号。

| 选项 | 用法 |
|---|---|
| `RANGE_LOCAL=1` | 默认本地运行。先启动站点。本地命令和驱动在 `RANGE_ARENA`（默认 `arena/`）下使用相同的 `ARENA_*` 变量 |
| `RANGE_OUT` / `RANGE_MACHINE` | 输出根目录（默认 `out/`）和默认 `--machine`（`m_local`） |
| `RANGE_NODE` / `RANGE_ELECTRON` | Node 命令（默认搜索路径中的 `node`）和可选的应用组 Electron 路径（默认在构建目录的 `node_modules/electron/dist` 下） |
| `RANGE_CHROME` / `ARENA_CHROME` | Chrome 绝对路径。闭环依次检查这两项和搜索路径中的 `google-chrome` |
| `ARENA_TEST_CERT=1` | 自动化测试浏览器固定使用本地证书公钥。Waymark 启动器用 POSIX 包装脚本。Windows 或真人参与时使用浏览器已信任的证书 |
| `ARENA_E2E_HEADED=0` | 自动访问使用无头模式。默认需要显示器 |
| `--release` / `RANGE_RELEASE` | 已构建的 Waymark 根目录，Waymark 组必填 |
| `RANGE_LOOPBACK` | 本地 Waymark 实例的 IPv4 回环地址（默认 `127.0.0.1`） |
| `--port` | 本地 Waymark 端口起点，默认 9732 或自选值，加上从零开始的组序号 |
| `--report-only` | 只从本地导出重建报告，不启动浏览器 |
| `--people-link` / `--people` | 打印共用邀请，或在 `arms/people.json` 启用 `person` 并等待同意参加的操作员 |

派生组在 `from` 中指定前面的一组，`change` 只改一个设置。见[示例](../arms/)。用 `proxy_env` 指定存放测试代理地址的环境变量名。配置标签中不要出现真实地址或凭据。驱动即使失败也要保护 `out/`。

SSH 需主动开启，只用于程序组导出。设置 `RANGE_LOCAL=0`、`RANGE_HOST=runner@range.example.com`、`RANGE_REMOTE_CLI=/srv/waymark-range/cli` 和 `RANGE_REMOTE_EXPORTS=/srv/waymark-range/state/exports`，换成自己的 SSH 目标和路径。命令行入口必须是单个可执行文件，加载服务器设置，进入站点目录，执行 `exec node bin/arena.mjs "$@"`。账号需要有权访问该目录和导出。闭环使用批处理 SSH 和 tar，无需 sudo。可用 `RANGE_SSH` 和 `RANGE_REMOTE_TAR` 改命令。远程模式所用 Python 需支持 tarfile 解压过滤。远端撤回无法删除已下载的副本。

## 测试和特征目录

运行 `npm test`，再运行 `ARENA_CHROME=/path/to/chrome npm run test:e2e`。后者按文件串行执行。两条命令都要在两种语言下各跑一次。升级 Chrome 后检查 `test/e2e/completeness.test.mjs` 报出的新增接口。在 `public/fp/exclusions.js` 说明排除原因。特征编号在 `catalog/catalog.mjs`，对应文字在 `i18n/en.mjs` 和 `i18n/zh.mjs`。运行 `RANGE_LANG=en npm run catalog` 和 `RANGE_LANG=zh npm run catalog` 更新两份设计文档。可选检查见 `tools/sensitivity.mjs` 和[分析端指南](../analyzer/README.zh-CN.md)。
