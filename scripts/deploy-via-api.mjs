// 通过 GitHub REST API 提交文件（当 git 协议被网络阻断时的备用部署方式）
// 用法: node scripts/deploy-via-api.mjs <token>
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const token = process.argv[2]
if (!token) { console.error('Usage: node deploy-via-api.mjs <token>'); process.exit(1) }

const OWNER = 'caifu-001'
const REPO = 'dianzzup'
const BRANCH = 'main'
const API = 'https://api.github.com'
const ROOT = process.cwd()

const headers = {
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'dianzizupu-deploy',
}

async function api(path, options = {}) {
  const res = await fetch(`${API}${path}`, { ...options, headers: { ...headers, ...(options.headers || {}) } })
  const text = await res.text()
  let body
  try { body = JSON.parse(text) } catch { body = text }
  if (!res.ok) throw new Error(`${res.status} ${path}: ${typeof body === 'string' ? body : body.message}`)
  return body
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const rel = relative(ROOT, full).split(sep).join('/')
    if (rel.startsWith('node_modules') || rel.startsWith('.git/') || rel === 'tsconfig.tsbuildinfo') continue
    if (statSync(full).isDirectory()) {
      if (rel === 'dist' || rel.startsWith('dist/')) continue // dist 由 Actions 构建
      walk(full, out)
    } else {
      out.push(rel)
    }
  }
  return out
}

async function main() {
  // 获取已有文件 SHA（用于更新）
  const tree = await api(`/repos/${OWNER}/${REPO}/git/trees/${BRANCH}?recursive=1`).catch(() => null)
  const shaMap = new Map()
  if (tree?.tree) for (const item of tree.tree) if (item.type === 'blob') shaMap.set(item.path, item.sha)

  const files = walk(ROOT)
  console.log(`提交 ${files.length} 个文件...`)

  const blobs = []
  for (const path of files) {
    const content = readFileSync(join(ROOT, path))
    const blob = await api(`/repos/${OWNER}/${REPO}/git/blobs`, {
      method: 'POST',
      body: JSON.stringify({ content: content.toString('base64'), encoding: 'base64' }),
    })
    blobs.push({ path, mode: '100644', type: 'blob', sha: blob.sha })
    console.log(`  ✓ ${path}`)
  }

  // 检查是否有初始 commit
  let baseTree = null
  try {
    const ref = await api(`/repos/${OWNER}/${REPO}/git/ref/heads/${BRANCH}`)
    baseTree = ref.object.sha
  } catch { /* 空仓库 */ }

  const newTree = await api(`/repos/${OWNER}/${REPO}/git/trees`, {
    method: 'POST',
    body: JSON.stringify({ base_tree: null, tree: blobs }),
  })

  const commit = await api(`/repos/${OWNER}/${REPO}/git/commits`, {
    method: 'POST',
    body: JSON.stringify({
      message: '电子族谱：完整功能实现（React+Vite+Supabase）',
      tree: newTree.sha,
      parents: baseTree ? [baseTree] : [],
    }),
  })

  if (baseTree) {
    await api(`/repos/${OWNER}/${REPO}/git/refs/heads/${BRANCH}`, {
      method: 'PATCH',
      body: JSON.stringify({ sha: commit.sha, force: false }),
    })
  } else {
    await api(`/repos/${OWNER}/${REPO}/git/refs`, {
      method: 'POST',
      body: JSON.stringify({ ref: `refs/heads/${BRANCH}`, sha: commit.sha }),
    })
  }

  console.log(`\n✅ 已提交到 ${OWNER}/${REPO}@${BRANCH}`)
  console.log(`Commit: ${commit.sha}`)
}

main().catch((e) => { console.error('❌', e.message); process.exit(1) })
