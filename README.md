# 电子族谱

基于 React + Vite + Supabase 的电子族谱系统，支持多族谱管理、世系图可视化、成员管理、照片、搜索筛选、导入导出与成员权限控制。

## 功能

- 多族谱创建与切换
- SVG 世系图（缩放/拖拽）+ 成员名录（按辈分分组）
- 成员增删改查：姓名、性别、辈分、父母、生卒日期、籍贯、职业、照片、生平
- 配偶关系管理
- 全文搜索与辈分筛选
- 族谱 JSON 导入 / 导出
- 三级权限：所有者 / 编辑者 / 浏览者 + 超级管理员
- 邮箱注册登录（Supabase Auth）

## 部署地址

GitHub Pages：`https://caifu-001.github.io/dianzzup/`

## 首次使用：初始化数据库

1. 打开 Supabase 项目 → 左侧 **SQL Editor** → **New query**
2. 将 [`supabase/schema.sql`](supabase/schema.sql) 全文粘贴进去，点击 **Run**
3. 脚本会创建全部数据表、RLS 权限策略、照片存储桶，并插入一份示例族谱
4. 刷新网页即可看到数据

> 脚本可重复执行（幂等），不会破坏已有数据。

## 本地开发

```bash
npm install --ignore-scripts
npm run dev
```

> Windows 环境下如 `npm install` 出现 esbuild `EBUSY`，加 `--ignore-scripts` 即可。

## 安全说明

- 前端代码中仅包含 **publishable key**（可公开）
- **secret key 不在代码库中**，仅用于数据库初始化等服务端操作
- 数据存储于你自己的 Supabase 项目
