// Independent local evaluation: automatic checks and human evidence remain separate.
import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
const temp = path.resolve('D:/知行桥/运行/AI双线证据-20261204/临时目录')
mkdirSync(temp, { recursive: true })
const env = { ...process.env, TMP: temp, TEMP: temp, TMPDIR: temp, DEEPSEEK_API_KEY: '', EMBEDDING_API_KEY: '' }
const tasks = [
  { name: '辅导员工作台隔离页面', args: ['scripts/e2e/workspace-assistant-ui.mjs'] },
  { name: '规则基线', args: ['scripts/ai/eval-student-fixed.mjs', '--mode', 'rules'] },
  { name: '学生隔离接口', args: ['scripts/ai/eval-student-fixed.mjs', '--mode', 'api'] },
  { name: '辅导员与消息接口', args: ['--test', 'server/ai/workspace-assistant.test.js', 'server/ai/counselor-assist.test.js', 'server/ai/reply-plan.test.js', 'server/consult-memory-api.test.js', 'server/consult-memory-seed.test.js', 'server/ticket-chat.test.js', 'server/ticket-chat-api.test.js'] },
  { name: '咨询召回（虚构设计预期，待人工确认）', args: ['scripts/ai/eval-counselor-retrieval.mjs'] },
]
const results = []
for (const task of tasks) {
  const r = spawnSync(process.execPath, task.args, { env, encoding: 'utf8', timeout: 180000, windowsHide: true })
  results.push({ 项目: task.name, 状态: r.status === 0 ? '完成（见详细输出）' : '失败或未完成', 退出码: r.status ?? '无', 输出: (r.stdout || '').trim(), 错误: (r.stderr || '').trim() || r.error?.message || '' })
}
console.log('自动检查（不代表回答准确率）')
console.table(results.map(({ 输出, 错误, ...row }) => row))
for (const row of results) console.log(`\n[${row.项目}]\n${row.输出}\n${row.错误}`)
console.log('\n人工证据：30 案例、30 引用、30 单试点需由审核人填写；本命令不推断其结果。')
console.log('证据表：D:/知行桥/运行/AI双线证据-20261204；本命令不调用真实模型；已有真实调用结果另见 D:/知行桥/运行/辅导员P0执行证据，不与自动测试合并。')
if (results.some(row => row.退出码 !== 0)) process.exitCode = 1
