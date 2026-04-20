# FitTrack - 个人减脂体重管理系统

一个前后端分离的体重记录与进度管理项目，面向个人减脂用户。

## 技术栈

- 前端：React + Vite + Axios + Recharts
- 后端：Node.js + Express + SQLite + JWT

## 功能

- 注册 / 登录
- 忘记密码（验证码重置，开发环境可在后端日志查看验证码）
- 基础信息维护（身高、初始体重、目标体重、目标日期）
- 每日体重与备注记录（按日期可覆盖更新）
- 体重趋势图可视化
- 目标完成度、近 7 天趋势、连续打卡天数
- 本周小结（周区间、打卡天数、平均体重、本周变化）
- 距目标差值与预计达成日期（基于近期趋势估算）
- 历史记录查看、编辑与删除
- 输入校验（体重范围、日期合法性）与异常波动确认

## 目录结构

```text
fitTrack/
  backend/
    src/
      db.js
      server.js
  frontend/
    src/
      api.js
      App.jsx
      index.css
```

## 启动方式

分别开启两个终端：

### 1) 启动后端

```bash
cd backend
npm install
npm run dev
```

后端默认地址：`http://localhost:3000`

### 2) 启动前端

```bash
cd frontend
npm install
npm run dev
```

前端默认地址：`http://localhost:5173`

## API 概览

- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/forgot-password`
- `POST /api/auth/reset-password`
- `GET /api/profile`
- `PUT /api/profile`
- `GET /api/weight-logs`
- `POST /api/weight-logs`
- `DELETE /api/weight-logs/:id`
- `GET /api/dashboard`
# fitTrack
