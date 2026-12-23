'use strict';
/* 用 Electron 自带的 Node 跑测试，和正式运行的环境一致 */
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const exe = path.join(__dirname, '..', 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
const r = spawnSync(exe, ['--test-reporter=spec', path.join(__dirname, 'run.js')], { stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
process.exit(r.status ?? 1);
