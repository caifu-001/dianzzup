# 电子族谱

基于 React + Vite + Supabase 的电子族谱系统。

## 录入规则（本次更新）

- **性别必填**，**身份证号选填**（成员与配偶均可填写）
- **多任配偶**：可依次添加第一任、第二任……每位配偶单独记录姓名、性别、身份证号、生卒、籍贯、职业、照片等
- **子女按婚姻归属**：每任配偶下分别录入各自的子女，子女自动关联到所属婚姻
- **女性成员**：只记录到「自己的配偶 + 子女」为止，子女后代不再录入本族谱，世系图中也不再向下展开
- **男性成员**：世系正常逐代延续

## 功能

- 多族谱创建与切换
- SVG 世系图（缩放/拖拽）+ 成员名录（按辈分分组，支持搜索姓名/职业/籍贯/身份证号）
- 成员增删改查：姓名、性别、身份证号、辈分、父母、生卒日期、籍贯、职业、照片、生平
- 多任婚姻 + 各任子女独立归档
- 族谱 JSON 导入 / 导出
- 三级权限：所有者 / 编辑者 / 浏览者 + 超级管理员
- 邮箱注册登录（Supabase Auth）

## 部署地址

GitHub Pages：`https://caifu-001.github.io/dianzzup/`

## 数据库初始化

根据你的数据库状态二选一：

### 情况 A：全新数据库（尚未执行过任何脚本）
在 Supabase → SQL Editor 执行 [`supabase/schema.sql`](supabase/schema.sql) 全文。

### 情况 B：已执行过旧版脚本（已有族谱数据）
在 Supabase → SQL Editor 执行 [`supabase/migration.sql`](supabase/migration.sql) 全文。
该脚本会：
1. 增加身份证号与婚姻归属字段
2. 创建婚姻表及 RLS 策略
3. 补齐表级 GRANT 授权（解决 403）
4. 把旧配偶关系迁移为「第一任」婚姻，旧子女挂到父亲第一任婚姻下

执行后刷新网页即可。两个脚本均可重复执行。

### 情况 C：登录后报 403 Forbidden（读取 profiles 失败）
在 Supabase → SQL Editor 执行 [`supabase/fix-rls.sql`](supabase/fix-rls.sql) 全文。
该脚本重建权限辅助函数（plpgsql 防内联递归）、拆分 profiles 读取策略、补齐授权并刷新 PostgREST 缓存，专门解决登录后 `profiles` 403 问题。执行后刷新网页（建议强制刷新 `Ctrl+F5`）即可。

## 本地开发

```bash
npm install --ignore-scripts
npm run dev
```

> Windows 下 `npm install` 的 esbuild postinstall 可能报 EBUSY，加 `--ignore-scripts` 即可。

## 安全说明

- 前端仅包含 **publishable key**（可公开）
- **secret key 不在代码库中**
- 身份证号属敏感信息，请按需填写并注意族谱访问权限
