import { useEffect, useMemo, useState } from "react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import api, { setToken } from "./api";

const emptyProfile = {
  height: "",
  initial_weight: "",
  target_weight: "",
  target_date: "",
};

function App() {
  const [token, setAuthToken] = useState(localStorage.getItem("fittrack_token") || "");
  const [authMode, setAuthMode] = useState("login");
  const [authForm, setAuthForm] = useState({ email: "", password: "" });
  const [forgotForm, setForgotForm] = useState({ email: "" });
  const [resetForm, setResetForm] = useState({
    email: "",
    code: "",
    newPassword: "",
    confirmPassword: "",
  });
  const [profileForm, setProfileForm] = useState(emptyProfile);
  const [logForm, setLogForm] = useState({ log_date: getToday(), weight: "", note: "" });
  const [editingLogId, setEditingLogId] = useState(null);
  const [dashboard, setDashboard] = useState(null);
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (token) {
      localStorage.setItem("fittrack_token", token);
      setToken(token);
      loadData();
    } else {
      localStorage.removeItem("fittrack_token");
      setToken("");
      setDashboard(null);
      setList([]);
    }
  }, [token]);

  async function loadData() {
    try {
      setLoading(true);
      const [{ data: dashboardData }, { data: listData }] = await Promise.all([
        api.get("/dashboard"),
        api.get("/weight-logs"),
      ]);
      setDashboard(dashboardData);
      setList(listData);
      setProfileForm({
        height: dashboardData.profile.height || "",
        initial_weight: dashboardData.profile.initial_weight || "",
        target_weight: dashboardData.profile.target_weight || "",
        target_date: dashboardData.profile.target_date || "",
      });
    } catch (error) {
      if (error?.response?.status === 401) {
        setAuthToken("");
      }
      showMessage(error?.response?.data?.message || "加载失败，请稍后再试");
    } finally {
      setLoading(false);
    }
  }

  function showMessage(text) {
    setMessage(text);
    window.setTimeout(() => setMessage(""), 2000);
  }

  async function onAuthSubmit(event) {
    event.preventDefault();
    try {
      setLoading(true);
      const url = authMode === "login" ? "/auth/login" : "/auth/register";
      const { data } = await api.post(url, authForm);
      setAuthToken(data.token);
      showMessage(authMode === "login" ? "登录成功" : "注册成功");
    } catch (error) {
      showMessage(error?.response?.data?.message || "操作失败");
    } finally {
      setLoading(false);
    }
  }

  async function requestResetCode(event) {
    event.preventDefault();
    try {
      setLoading(true);
      const { data } = await api.post("/auth/forgot-password", forgotForm);
      setResetForm((s) => ({ ...s, email: forgotForm.email, code: data.debugCode || "" }));
      setAuthMode("reset");
      showMessage(data.debugCode ? `验证码：${data.debugCode}` : data.message || "验证码已发送");
    } catch (error) {
      showMessage(error?.response?.data?.message || "发送失败");
    } finally {
      setLoading(false);
    }
  }

  async function submitResetPassword(event) {
    event.preventDefault();
    if (!resetForm.email || !resetForm.code || !resetForm.newPassword || !resetForm.confirmPassword) {
      showMessage("请完整填写重置信息");
      return;
    }
    if (resetForm.newPassword !== resetForm.confirmPassword) {
      showMessage("两次输入的新密码不一致");
      return;
    }

    try {
      setLoading(true);
      await api.post("/auth/reset-password", {
        email: resetForm.email,
        code: resetForm.code,
        newPassword: resetForm.newPassword,
      });
      setAuthMode("login");
      setAuthForm({ email: resetForm.email, password: "" });
      setResetForm({ email: "", code: "", newPassword: "", confirmPassword: "" });
      showMessage("密码已重置，请登录");
    } catch (error) {
      showMessage(error?.response?.data?.message || "重置失败");
    } finally {
      setLoading(false);
    }
  }

  async function saveProfile(event) {
    event.preventDefault();
    try {
      setLoading(true);
      await api.put("/profile", {
        ...profileForm,
        height: numberOrNull(profileForm.height),
        initial_weight: numberOrNull(profileForm.initial_weight),
        target_weight: numberOrNull(profileForm.target_weight),
      });
      await loadData();
      showMessage("资料已保存");
    } catch (error) {
      showMessage(error?.response?.data?.message || "保存失败");
    } finally {
      setLoading(false);
    }
  }

  async function saveWeightLog(event) {
    event.preventDefault();
    try {
      const currentWeight = Number(logForm.weight);
      if (!Number.isFinite(currentWeight) || currentWeight < 20 || currentWeight > 300) {
        showMessage("体重请填写 20-300 kg");
        return;
      }
      const latestWeight = dashboard?.latestWeight;
      const hasLargeChange = latestWeight && Math.abs(currentWeight - latestWeight) >= 2;
      if (hasLargeChange) {
        const ok = window.confirm(
          `本次体重与最近一次记录相差 ${Math.abs(currentWeight - latestWeight).toFixed(
            1
          )}kg，是否确认保存？`
        );
        if (!ok) return;
      }

      setLoading(true);
      await api.post("/weight-logs", {
        ...logForm,
        weight: currentWeight,
      });
      await loadData();
      setLogForm({ log_date: getToday(), weight: "", note: "" });
      setEditingLogId(null);
      showMessage("记录已保存，继续坚持");
    } catch (error) {
      showMessage(error?.response?.data?.message || "记录失败");
    } finally {
      setLoading(false);
    }
  }

  async function deleteLog(id) {
    try {
      setLoading(true);
      await api.delete(`/weight-logs/${id}`);
      await loadData();
      showMessage("记录已删除");
    } catch (error) {
      showMessage(error?.response?.data?.message || "删除失败");
    } finally {
      setLoading(false);
    }
  }

  const chartData = useMemo(
    () =>
      (dashboard?.logs || []).map((item) => ({
        date: item.log_date.slice(5),
        体重: item.weight,
      })),
    [dashboard]
  );

  const todayChecked = useMemo(() => {
    const today = getToday();
    return list.some((item) => item.log_date === today);
  }, [list]);

  const remainToTargetText =
    dashboard?.remainToTarget === null || dashboard?.remainToTarget === undefined
      ? "--"
      : `${Math.max(0, dashboard?.remainToTarget ?? 0).toFixed(1)} kg`;

  if (!token) {
    return (
      <main className="auth-page">
        <div className="card auth-card">
          <h1>FitTrack 减脂记录</h1>
          <p className="sub-text">每天 10 秒记录体重，持续看到变化。</p>
          {(authMode === "login" || authMode === "register") && (
            <>
              <form onSubmit={onAuthSubmit}>
                <label>邮箱</label>
                <input
                  type="email"
                  required
                  value={authForm.email}
                  onChange={(e) => setAuthForm((s) => ({ ...s, email: e.target.value }))}
                />
                <label>密码</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={authForm.password}
                  onChange={(e) => setAuthForm((s) => ({ ...s, password: e.target.value }))}
                />
                <button disabled={loading} type="submit">
                  {authMode === "login" ? "登录" : "注册"}
                </button>
              </form>
              <button
                className="link-btn"
                onClick={() => setAuthMode((m) => (m === "login" ? "register" : "login"))}
                type="button"
              >
                {authMode === "login" ? "没有账号？去注册" : "已有账号？去登录"}
              </button>
              {authMode === "login" && (
                <button className="link-btn" onClick={() => setAuthMode("forgot")} type="button">
                  忘记密码？
                </button>
              )}
            </>
          )}

          {authMode === "forgot" && (
            <>
              <form onSubmit={requestResetCode}>
                <label>注册邮箱</label>
                <input
                  type="email"
                  required
                  value={forgotForm.email}
                  onChange={(e) => setForgotForm({ email: e.target.value })}
                />
                <button disabled={loading} type="submit">
                  获取重置验证码
                </button>
              </form>
              <button className="link-btn" onClick={() => setAuthMode("login")} type="button">
                返回登录
              </button>
            </>
          )}

          {authMode === "reset" && (
            <>
              <form onSubmit={submitResetPassword}>
                <label>邮箱</label>
                <input
                  type="email"
                  required
                  value={resetForm.email}
                  onChange={(e) => setResetForm((s) => ({ ...s, email: e.target.value }))}
                />
                <label>验证码</label>
                <input
                  type="text"
                  required
                  value={resetForm.code}
                  onChange={(e) => setResetForm((s) => ({ ...s, code: e.target.value }))}
                />
                <label>新密码</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={resetForm.newPassword}
                  onChange={(e) => setResetForm((s) => ({ ...s, newPassword: e.target.value }))}
                />
                <label>确认新密码</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={resetForm.confirmPassword}
                  onChange={(e) => setResetForm((s) => ({ ...s, confirmPassword: e.target.value }))}
                />
                <button disabled={loading} type="submit">
                  重置密码
                </button>
              </form>
              <button className="link-btn" onClick={() => setAuthMode("login")} type="button">
                返回登录
              </button>
            </>
          )}
          {message && <p className="message">{message}</p>}
        </div>
      </main>
    );
  }

  if (token && !dashboard && loading) {
    return (
      <main className="auth-page">
        <div className="card auth-card">
          <h1>FitTrack 个人减脂看板</h1>
          <p className="sub-text">正在加载数据...</p>
        </div>
      </main>
    );
  }

  return (
    <main className="dashboard-page">
      <header className="topbar">
        <h1>FitTrack 个人减脂看板</h1>
        <button
          className="ghost-btn"
          onClick={() => {
            setAuthToken("");
            showMessage("已退出登录");
          }}
          type="button"
        >
          退出登录
        </button>
      </header>

      {message && <p className="message">{message}</p>}

      <section className="grid stats-grid">
        <div className="card stat">
          <h3>当前体重</h3>
          <p>{dashboard?.latestWeight ? `${dashboard.latestWeight} kg` : "--"}</p>
        </div>
        <div className="card stat">
          <h3>目标完成度</h3>
          <p>{dashboard?.progressPercent ?? 0}%</p>
        </div>
        <div className="card stat">
          <h3>近 7 天趋势</h3>
          <p>{dashboard?.trend7 ? `${dashboard.trend7} kg` : "0 kg"}</p>
        </div>
        <div className="card stat">
          <h3>连续打卡</h3>
          <p>{dashboard?.streak ?? 0} 天</p>
        </div>
        <div className="card stat">
          <h3>距目标还差</h3>
          <p>{remainToTargetText}</p>
        </div>
        <div className="card stat">
          <h3>预计达成日期</h3>
          <p>{dashboard?.estimatedTargetDate || "--"}</p>
        </div>
      </section>

      {!todayChecked && (
        <section className="card reminder-card">
          <strong>今日还未打卡</strong>
          <p>建议现在记录一下体重，保持连续性更容易看到趋势变化。</p>
        </section>
      )}

      <section className="card weekly-card">
        <h2>本周小结</h2>
        <div className="weekly-grid">
          <p>
            周区间：{dashboard?.weeklySummary?.start || "--"} ~ {dashboard?.weeklySummary?.end || "--"}
          </p>
          <p>打卡天数：{dashboard?.weeklySummary?.checkinDays ?? 0} 天</p>
          <p>平均体重：{dashboard?.weeklySummary?.avgWeight ?? "--"} kg</p>
          <p>本周变化：{dashboard?.weeklySummary?.change ?? 0} kg</p>
        </div>
      </section>

      <section className="grid form-grid">
        <form className="card" onSubmit={saveProfile}>
          <h2>基础信息</h2>
          <label>身高 (cm)</label>
          <input
            type="number"
            step="0.1"
            value={profileForm.height}
            onChange={(e) => setProfileForm((s) => ({ ...s, height: e.target.value }))}
          />
          <label>初始体重 (kg)</label>
          <input
            type="number"
            step="0.1"
            value={profileForm.initial_weight}
            onChange={(e) => setProfileForm((s) => ({ ...s, initial_weight: e.target.value }))}
          />
          <label>目标体重 (kg)</label>
          <input
            type="number"
            step="0.1"
            value={profileForm.target_weight}
            onChange={(e) => setProfileForm((s) => ({ ...s, target_weight: e.target.value }))}
          />
          <label>目标日期</label>
          <input
            type="date"
            value={profileForm.target_date}
            onChange={(e) => setProfileForm((s) => ({ ...s, target_date: e.target.value }))}
          />
          <button disabled={loading} type="submit">
            保存资料
          </button>
        </form>

        <form className="card" onSubmit={saveWeightLog}>
          <h2>{editingLogId ? "编辑记录" : "今日打卡"}</h2>
          <label>日期</label>
          <input
            type="date"
            value={logForm.log_date}
            onChange={(e) => setLogForm((s) => ({ ...s, log_date: e.target.value }))}
          />
          <label>体重 (kg)</label>
          <input
            type="number"
            required
            step="0.1"
            value={logForm.weight}
            onChange={(e) => setLogForm((s) => ({ ...s, weight: e.target.value }))}
          />
          <label>备注</label>
          <textarea
            rows={4}
            value={logForm.note}
            onChange={(e) => setLogForm((s) => ({ ...s, note: e.target.value }))}
            placeholder="例如：今天有氧30分钟，状态不错"
          />
          <button disabled={loading} type="submit">
            {editingLogId ? "更新记录" : "保存体重记录"}
          </button>
          {editingLogId && (
            <button
              className="ghost-btn"
              type="button"
              onClick={() => {
                setEditingLogId(null);
                setLogForm({ log_date: getToday(), weight: "", note: "" });
              }}
            >
              取消编辑
            </button>
          )}
        </form>
      </section>

      <section className="card chart-card">
        <h2>体重变化趋势</h2>
        <div className="chart-wrap">
          <ResponsiveContainer width="100%" height={320}>
            <LineChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="date" />
              <YAxis domain={["dataMin - 1", "dataMax + 1"]} />
              <Tooltip />
              <Legend />
              <Line type="monotone" dataKey="体重" stroke="#0f766e" strokeWidth={2.5} dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className="card">
        <h2>最近记录</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>日期</th>
                <th>体重 (kg)</th>
                <th>备注</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {list.length === 0 && (
                <tr>
                  <td colSpan={4}>还没有记录，先打一次卡吧。</td>
                </tr>
              )}
              {list.map((item) => (
                <tr key={item.id}>
                  <td>{item.log_date}</td>
                  <td>{item.weight}</td>
                  <td>{item.note || "-"}</td>
                  <td>
                    <button
                      className="edit-btn"
                      type="button"
                      onClick={() => {
                        setEditingLogId(item.id);
                        setLogForm({
                          log_date: item.log_date,
                          weight: String(item.weight),
                          note: item.note || "",
                        });
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }}
                    >
                      编辑
                    </button>
                    <button className="danger-btn" type="button" onClick={() => deleteLog(item.id)}>
                      删除
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}

function getToday() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function numberOrNull(value) {
  if (value === "" || value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export default App;
