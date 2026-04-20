const express = require("express");
const cors = require("cors");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const { initDb } = require("./db");

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || "fittrack_dev_secret";
const app = express();

app.use(cors({ origin: "http://localhost:5173" }));
app.use(express.json());

function getLocalDateString(date = new Date()) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function toLocalDate(dateString) {
  return new Date(`${dateString}T00:00:00`);
}

function isValidLogDate(dateString) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateString)) return false;
  const parsed = toLocalDate(dateString);
  if (Number.isNaN(parsed.getTime())) return false;
  return dateString <= getLocalDateString();
}

function parseWeight(weight) {
  const value = Number(weight);
  if (!Number.isFinite(value)) return null;
  return Number(value.toFixed(1));
}

function getWeekRange(todayString) {
  const today = toLocalDate(todayString);
  const day = today.getDay();
  const offsetToMonday = day === 0 ? 6 : day - 1;
  const start = new Date(today);
  start.setDate(today.getDate() - offsetToMonday);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return {
    start: getLocalDateString(start),
    end: getLocalDateString(end),
  };
}

function generateResetCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ message: "未登录或令牌无效" });
  }

  const token = authHeader.slice(7);
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload;
    return next();
  } catch {
    return res.status(401).json({ message: "登录已过期，请重新登录" });
  }
}

function calcStreak(logDates) {
  if (!logDates.length) return 0;

  const sorted = [...new Set(logDates)].sort((a, b) => (a < b ? 1 : -1));
  const today = getLocalDateString();
  const yesterday = getLocalDateString(new Date(Date.now() - 24 * 60 * 60 * 1000));

  if (sorted[0] !== today && sorted[0] !== yesterday) {
    return 0;
  }

  let streak = 1;
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = new Date(sorted[i - 1]);
    const current = new Date(sorted[i]);
    const diff = (prev.getTime() - current.getTime()) / (24 * 60 * 60 * 1000);
    if (diff === 1) {
      streak += 1;
    } else {
      break;
    }
  }
  return streak;
}

async function bootstrap() {
  const db = await initDb();

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.post("/api/auth/register", async (req, res) => {
    const { email, password } = req.body;
    if (!email || !password || password.length < 6) {
      return res.status(400).json({ message: "请输入有效邮箱和至少6位密码" });
    }

    const exists = await db.get("SELECT id FROM users WHERE email = ?", email.trim().toLowerCase());
    if (exists) {
      return res.status(409).json({ message: "该邮箱已注册" });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const now = new Date().toISOString();
    const result = await db.run(
      "INSERT INTO users (email, password_hash, created_at) VALUES (?, ?, ?)",
      email.trim().toLowerCase(),
      passwordHash,
      now
    );

    await db.run(
      "INSERT INTO profiles (user_id, updated_at) VALUES (?, ?)",
      result.lastID,
      now
    );

    const token = jwt.sign({ userId: result.lastID, email: email.trim().toLowerCase() }, JWT_SECRET, {
      expiresIn: "7d",
    });

    return res.status(201).json({
      token,
      user: { id: result.lastID, email: email.trim().toLowerCase() },
    });
  });

  app.post("/api/auth/login", async (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: "请填写邮箱和密码" });
    }

    const user = await db.get("SELECT * FROM users WHERE email = ?", email.trim().toLowerCase());
    if (!user) {
      return res.status(401).json({ message: "邮箱或密码错误" });
    }

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) {
      return res.status(401).json({ message: "邮箱或密码错误" });
    }

    const token = jwt.sign({ userId: user.id, email: user.email }, JWT_SECRET, { expiresIn: "7d" });
    return res.json({ token, user: { id: user.id, email: user.email } });
  });

  app.post("/api/auth/forgot-password", async (req, res) => {
    const email = (req.body?.email || "").trim().toLowerCase();
    if (!email) {
      return res.status(400).json({ message: "请填写邮箱" });
    }

    const user = await db.get("SELECT id, email FROM users WHERE email = ?", email);
    if (!user) {
      return res.json({ message: "若邮箱已注册，我们已发送重置说明" });
    }

    const code = generateResetCode();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 10 * 60 * 1000).toISOString();
    const nowIso = now.toISOString();

    await db.run("DELETE FROM password_reset_tokens WHERE user_id = ?", user.id);
    await db.run(
      `INSERT INTO password_reset_tokens (user_id, reset_code, expires_at, used_at, created_at)
       VALUES (?, ?, ?, NULL, ?)`,
      user.id,
      code,
      expiresAt,
      nowIso
    );

    console.log(`[ResetCode] ${email} -> ${code} (expires: ${expiresAt})`);
    return res.json({
      message: "重置验证码已生成（开发环境请查看后端日志）",
      debugCode: process.env.NODE_ENV === "production" ? undefined : code,
    });
  });

  app.post("/api/auth/reset-password", async (req, res) => {
    const email = (req.body?.email || "").trim().toLowerCase();
    const code = (req.body?.code || "").trim();
    const newPassword = req.body?.newPassword || "";
    if (!email || !code || !newPassword) {
      return res.status(400).json({ message: "请完整填写邮箱、验证码和新密码" });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ message: "新密码至少 6 位" });
    }

    const user = await db.get("SELECT id FROM users WHERE email = ?", email);
    if (!user) {
      return res.status(400).json({ message: "邮箱或验证码不正确" });
    }

    const nowIso = new Date().toISOString();
    const tokenRow = await db.get(
      `SELECT id FROM password_reset_tokens
       WHERE user_id = ? AND reset_code = ? AND used_at IS NULL AND expires_at > ?
       ORDER BY id DESC
       LIMIT 1`,
      user.id,
      code,
      nowIso
    );

    if (!tokenRow) {
      return res.status(400).json({ message: "验证码无效或已过期" });
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await db.run("UPDATE users SET password_hash = ? WHERE id = ?", passwordHash, user.id);
    await db.run("UPDATE password_reset_tokens SET used_at = ? WHERE id = ?", nowIso, tokenRow.id);
    await db.run("DELETE FROM password_reset_tokens WHERE user_id = ? AND used_at IS NULL", user.id);

    return res.json({ message: "密码已重置，请使用新密码登录" });
  });

  app.get("/api/profile", authMiddleware, async (req, res) => {
    const profile = await db.get(
      "SELECT height, initial_weight, target_weight, target_date FROM profiles WHERE user_id = ?",
      req.user.userId
    );
    return res.json(profile || {});
  });

  app.put("/api/profile", authMiddleware, async (req, res) => {
    const { height, initial_weight, target_weight, target_date } = req.body;
    const parsedHeight = height ? Number(height) : null;
    const parsedInitialWeight = initial_weight ? Number(initial_weight) : null;
    const parsedTargetWeight = target_weight ? Number(target_weight) : null;

    if (parsedHeight !== null && (!Number.isFinite(parsedHeight) || parsedHeight < 80 || parsedHeight > 260)) {
      return res.status(400).json({ message: "身高请填写 80-260 cm 之间的数字" });
    }
    if (
      parsedInitialWeight !== null &&
      (!Number.isFinite(parsedInitialWeight) || parsedInitialWeight < 20 || parsedInitialWeight > 300)
    ) {
      return res.status(400).json({ message: "初始体重请填写 20-300 kg" });
    }
    if (
      parsedTargetWeight !== null &&
      (!Number.isFinite(parsedTargetWeight) || parsedTargetWeight < 20 || parsedTargetWeight > 300)
    ) {
      return res.status(400).json({ message: "目标体重请填写 20-300 kg" });
    }
    if (
      parsedInitialWeight !== null &&
      parsedTargetWeight !== null &&
      parsedTargetWeight >= parsedInitialWeight
    ) {
      return res.status(400).json({ message: "目标体重应小于初始体重" });
    }
    if (target_date && !/^\d{4}-\d{2}-\d{2}$/.test(target_date)) {
      return res.status(400).json({ message: "目标日期格式不正确" });
    }

    const now = new Date().toISOString();
    await db.run(
      `UPDATE profiles
       SET height = ?, initial_weight = ?, target_weight = ?, target_date = ?, updated_at = ?
       WHERE user_id = ?`,
      parsedHeight,
      parsedInitialWeight,
      parsedTargetWeight,
      target_date || null,
      now,
      req.user.userId
    );
    return res.json({ message: "资料已更新" });
  });

  app.get("/api/weight-logs", authMiddleware, async (req, res) => {
    const logs = await db.all(
      `SELECT id, log_date, weight, note
       FROM weight_logs
       WHERE user_id = ?
       ORDER BY log_date DESC
       LIMIT 120`,
      req.user.userId
    );
    res.json(logs);
  });

  app.post("/api/weight-logs", authMiddleware, async (req, res) => {
    const { log_date, weight, note } = req.body;
    const parsedWeight = parseWeight(weight);
    if (parsedWeight === null || parsedWeight < 20 || parsedWeight > 300) {
      return res.status(400).json({ message: "体重请填写 20-300 kg" });
    }
    const date = log_date || getLocalDateString();
    if (!isValidLogDate(date)) {
      return res.status(400).json({ message: "记录日期不合法或晚于今天" });
    }
    const now = new Date().toISOString();

    await db.run(
      `INSERT INTO weight_logs (user_id, log_date, weight, note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, log_date)
       DO UPDATE SET weight = excluded.weight, note = excluded.note, updated_at = excluded.updated_at`,
      req.user.userId,
      date,
      parsedWeight,
      note || "",
      now,
      now
    );

    return res.json({ message: "体重记录已保存" });
  });

  app.delete("/api/weight-logs/:id", authMiddleware, async (req, res) => {
    await db.run("DELETE FROM weight_logs WHERE id = ? AND user_id = ?", req.params.id, req.user.userId);
    res.json({ message: "已删除记录" });
  });

  app.get("/api/dashboard", authMiddleware, async (req, res) => {
    const profile = await db.get(
      "SELECT height, initial_weight, target_weight, target_date FROM profiles WHERE user_id = ?",
      req.user.userId
    );
    const logsAsc = await db.all(
      `SELECT id, log_date, weight, note
       FROM weight_logs
       WHERE user_id = ?
       ORDER BY log_date ASC`,
      req.user.userId
    );

    const latest = logsAsc.length ? logsAsc[logsAsc.length - 1] : null;
    const latestWeight = latest?.weight ?? profile?.initial_weight ?? null;

    const recent7 = logsAsc.slice(-7);
    const trend7 =
      recent7.length >= 2 ? Number((recent7[recent7.length - 1].weight - recent7[0].weight).toFixed(2)) : 0;

    let progressPercent = 0;
    if (profile?.initial_weight && profile?.target_weight && latestWeight) {
      const totalToLose = profile.initial_weight - profile.target_weight;
      const alreadyLost = profile.initial_weight - latestWeight;
      if (totalToLose > 0) {
        progressPercent = Math.max(0, Math.min(100, (alreadyLost / totalToLose) * 100));
      }
    }

    const streak = calcStreak(logsAsc.map((item) => item.log_date));
    const remainToTarget =
      profile?.target_weight && latestWeight
        ? Number((latestWeight - profile.target_weight).toFixed(2))
        : null;

    const today = getLocalDateString();
    const weekRange = getWeekRange(today);
    const weekLogs = logsAsc.filter((item) => item.log_date >= weekRange.start && item.log_date <= weekRange.end);
    const weekChange =
      weekLogs.length >= 2 ? Number((weekLogs[weekLogs.length - 1].weight - weekLogs[0].weight).toFixed(2)) : 0;
    const weekAvg =
      weekLogs.length > 0
        ? Number((weekLogs.reduce((sum, item) => sum + item.weight, 0) / weekLogs.length).toFixed(2))
        : null;

    let estimatedTargetDate = null;
    if (profile?.target_weight && latestWeight && logsAsc.length >= 2 && latestWeight > profile.target_weight) {
      const lookback = logsAsc.slice(-14);
      const first = lookback[0];
      const last = lookback[lookback.length - 1];
      const days = Math.max(1, (toLocalDate(last.log_date).getTime() - toLocalDate(first.log_date).getTime()) / (24 * 60 * 60 * 1000));
      const dailyLoss = (first.weight - last.weight) / days;
      if (dailyLoss > 0) {
        const daysNeeded = Math.ceil((latestWeight - profile.target_weight) / dailyLoss);
        const estimate = new Date();
        estimate.setDate(estimate.getDate() + daysNeeded);
        estimatedTargetDate = getLocalDateString(estimate);
      }
    }

    res.json({
      profile: profile || {},
      latestWeight,
      trend7,
      streak,
      remainToTarget,
      estimatedTargetDate,
      progressPercent: Number(progressPercent.toFixed(1)),
      weeklySummary: {
        start: weekRange.start,
        end: weekRange.end,
        checkinDays: weekLogs.length,
        avgWeight: weekAvg,
        change: weekChange,
      },
      logs: logsAsc,
    });
  });

  app.listen(PORT, () => {
    console.log(`FitTrack backend running on http://localhost:${PORT}`);
  });
}

bootstrap().catch((error) => {
  console.error("Backend startup failed:", error);
  process.exit(1);
});
