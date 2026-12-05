# 我的每周安排

个人每周日程表：按周查看、点击时段编辑安排，支持 Docker 一键部署，并可通过 **163 邮箱** 在安排开始前收到提醒。

## 功能

- 周视图排期：周一至周日 × 日间 / 傍晚 / 夜间三个可调整时段
- 点击时段添加、编辑、删除安排（名称、备注、确认状态）
- 目前显示周、上一周 / 下一周、回到本周、日期跳转
- 自动保存：数据写入服务端 `data/`，同时保留浏览器本地缓存；没有服务端时也能离线使用
- 163 邮箱提醒：
  - 每个安排开始前 N 分钟发送邮件（5–120 分钟可选）
  - 服务端每分钟检查一次，同一天同一时段只发送一次
  - 发送失败 10 分钟后自动重试
  - 设置页内可直接发送测试邮件
- Docker 多阶段构建、非 root 运行、健康检查、数据持久化

## 本地开发

```bash
npm install

# 终端 1：提醒服务 + API，http://localhost:3000
npm run server

# 终端 2：前端开发服务器，http://localhost:5174（/api 已代理到 3000）
npm run dev
```

也可以构建后由 Node 服务统一提供：

```bash
npm run build
npm start          # http://localhost:3000
```

## Docker 部署

```bash
docker compose up -d --build
```

打开 `http://<服务器 IP>:5173` 即可使用。

> Docker 使用宿主机的 **5173** 端口，映射到容器内部的 3000 端口。如果 5173 已被占用，修改 `docker-compose.yml` 中的 `ports` 即可。

常用命令：

```bash
docker compose logs -f          # 查看日志（含提醒发送记录）
docker compose ps               # 查看状态（含 healthcheck）
docker compose up -d --build    # 更新代码后重建
docker compose down             # 停止（./data 数据保留）
git pull                        # 更新
```

数据默认保存在项目目录下的 `./data`，重新部署不会丢失。建议定期备份该目录。

## 163 邮箱提醒配置

1. 登录 [163 邮箱网页版](https://mail.163.com/) → 右上角「设置」→「POP3/SMTP/IMAP」。
2. 开启 **SMTP 服务**，按提示生成 **客户端授权密码**（不是邮箱登录密码）。
3. 打开本应用的「设置 → 邮件提醒」，填写：
   - **收件邮箱**：接收提醒的邮箱（可以与发件邮箱相同）
   - **163 邮箱账号**：例如 `yourname@163.com`
   - **客户端授权码**：上一步生成的授权密码
   - **提前提醒**：例如 30 分钟前
4. 点击「发送测试邮件」，收到后保存即可。

服务端使用 `smtp.163.com:465`（SSL）发信，发件地址必须与 163 账号一致。163 对长期未登录 / 未发信的账号可能关闭 SMTP 服务，如失效请重新开启并生成授权码。

### 用环境变量配置邮箱（可选）

不想在网页里填写时，复制示例文件并填写，`docker compose` 会自动读取：

```bash
cp .env.example .env
```

```ini
MAIL_USER=yourname@163.com
MAIL_PASS=your-authorization-code
MAIL_TO=you@example.com
MAIL_FROM_NAME=我的每周安排
```

也可以直接写在 `docker-compose.yml` 的 `environment` 中。网页中保存的设置优先于环境变量；授权码只在服务端使用，接口不会返回授权码明文。

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | 服务监听端口（容器内部，宿主端口见 docker-compose.yml） |
| `DATA_DIR` | `data`（容器内 `/data`） | 数据目录，存放状态、提醒配置与发送记录 |
| `TZ` | `Asia/Shanghai` | 服务端时区，决定“今天/现在”的判断 |
| `MAIL_USER` | – | 163 发件邮箱账号 |
| `MAIL_PASS` | – | 163 客户端授权码 |
| `MAIL_TO` | – | 默认收件邮箱，多个用逗号分隔 |
| `MAIL_FROM_NAME` | `我的每周安排` | 发件人显示名称 |
| `SMTP_HOST` | `smtp.163.com` | SMTP 服务器（一般不用改） |
| `SMTP_PORT` | `465` | SMTP 端口 |
| `SMTP_SECURE` | 端口为 465 时 `true` | 是否使用 SSL |
| `APP_URL` | – | 邮件中「查看每周安排」按钮的链接 |

> 提醒按服务端本地时间计算，请把 `TZ` 设置为你的时区（默认 `Asia/Shanghai`）。

## 提醒规则

- 排期按星期重复：例如每周三的「日间」安排，会在每个周三提醒。
- 服务端每分钟检查一次，在「开始时间 − 提前分钟数」之后、开始时间之前发送；服务器短暂离线后恢复时，只要还没到开始时间也会补发。
- 发送记录保存在 `data/sent-reminders.json`，同一天同一时段只发送一次；失败会记录并在 10 分钟后重试。
- 如果没有配置任何安排，或提醒开关关闭，则不会发送。

## 数据与接口

数据文件（均位于 `data/`）：

- `state.json`：时段设置与每周安排
- `reminder.json`：邮件提醒配置（含授权码，请限制目录权限）
- `sent-reminders.json`：发送/失败记录，自动清理 30 天前的记录

主要接口：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/health` | 健康检查 |
| `GET` / `PUT` | `/api/state` | 读取 / 保存时段与安排 |
| `GET` / `PUT` | `/api/reminder` | 读取 / 保存邮件提醒设置（不返回授权码） |
| `POST` | `/api/reminder/test` | 发送测试邮件 |

## 安全提示

本应用按「单用户、私有部署」设计，没有登录鉴权。若部署在公网，请：

- 通过 Nginx / Caddy 等反向代理增加 HTTPS 和访问认证；
- 不要直接公开 `data/` 目录或备份文件（其中包含邮箱授权码）；
- 限制 `./data` 的读写权限，仅允许部署用户访问。
