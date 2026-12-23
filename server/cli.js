'use strict';
/*
 * 单独运行服务端（比如放到云服务器上）。需要 Node 22.13 以上。
 *   ORDERDESK_PASSWORD=管理员密码 node server/cli.js --root /data/orders --port 8765
 * 首次运行必须给密码（登录名是「管理员」）；之后不给就沿用原来的。
 */
const { Server, Store } = require('./http.js');
const arg = (name, def) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : def; };

const store = new Store(arg('root', './订单归档'));
store.on('problem', (m) => console.error(new Date().toISOString(), m));
// 管理员账号：登录名「管理员」，其他成员登录后在 设置 → 成员与权限 里添加
const pw = process.env.ORDERDESK_PASSWORD;
const admin = store.members().find((m) => m.admin);
if (pw) store.saveMember(admin ? admin.id : 0, { name: admin ? admin.name : '管理员', password: pw, admin: true });
else if (!admin) { console.error('首次运行请用环境变量 ORDERDESK_PASSWORD 设置管理员密码（至少 6 位）'); process.exit(1); }
const server = new Server(store);
server.listen(Number(arg('port', 8765)), arg('host', '0.0.0.0')).then((port) => console.log(`案头服务端已启动：端口 ${port}，归档目录 ${store.root}`), (e) => { console.error(e.message); process.exit(1); });
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { await server.close(); store.close(); process.exit(0); });
