const modeEl = document.getElementById("mode");
const baseUrlEl = document.getElementById("baseUrl");
const modelNameEl = document.getElementById("modelName");
const apiKeyEl = document.getElementById("apiKey");
const enableWebSearchEl = document.getElementById("enableWebSearch");
const enableDoubleCheckEl = document.getElementById("enableDoubleCheck");
const statusEl = document.getElementById("status");

const playbackRateEl = document.getElementById("playbackRate");
const docSpeedEl = document.getElementById("docSpeed");
const minDocStaySecEl = document.getElementById("minDocStaySec");
const strictServerVerifyEl = document.getElementById("strictServerVerify");
const autoNextEl = document.getElementById("autoNext");
const autoVideoQuizEl = document.getElementById("autoVideoQuiz");
const autoChapterQuizEl = document.getElementById("autoChapterQuiz");
const autoSubmitQuizEl = document.getElementById("autoSubmitQuiz");
const safePassLimitEl = document.getElementById("safePassLimit");
const visualCheckEl = document.getElementById("visualCheck");
const visionBaseUrlEl = document.getElementById("visionBaseUrl");
const visionModelNameEl = document.getElementById("visionModelName");
const visionApiKeyEl = document.getElementById("visionApiKey");
const courseStatusEl = document.getElementById("courseStatus");

const logViewerEl = document.getElementById("logViewer");
const logCountEl = document.getElementById("logCount");
let cachedLogs = [];
let providerKeys = {};

function detectProvider(url) {
  const u = String(url || "").toLowerCase();
  if (u.includes("deepseek")) return "deepseek";
  if (u.includes("dashscope") || u.includes("aliyuncs")) return "aliyun";
  if (u.includes("bigmodel.cn")) return "zhipu";
  if (u.includes("siliconflow")) return "silicon";
  return "custom";
}

chrome.storage.local.get(
  [
    "mode",
    "baseUrl",
    "modelName",
    "apiKey",
    "providerKeys",
    "enableWebSearch",
    "enableDoubleCheck",
    "visionBaseUrl",
    "visionModelName",
    "visionApiKey",
    "courseState"
  ],
  (res) => {
    modeEl.value = res.mode || "dom";
    baseUrlEl.value = res.baseUrl || "https://dashscope.aliyuncs.com/compatible-mode/v1";
    modelNameEl.value = res.modelName || "qwen-plus";
    apiKeyEl.value = res.apiKey || "";
    providerKeys = res.providerKeys && typeof res.providerKeys === "object" ? res.providerKeys : {};
    enableWebSearchEl.checked = res.enableWebSearch !== false;
    enableDoubleCheckEl.checked = Boolean(res.enableDoubleCheck);

    visionBaseUrlEl.value = res.visionBaseUrl || "";
    visionModelNameEl.value = res.visionModelName || "";
    visionApiKeyEl.value = res.visionApiKey || "";

    if (res.courseState) {
      const normalizedRate = String(Number(res.courseState.playbackRate || 1));
      playbackRateEl.value = ["2", "1.5", "1"].includes(normalizedRate)
        ? normalizedRate
        : "1";
      docSpeedEl.value = ["normal", "fast", "turbo"].includes(res.courseState.docSpeed)
        ? res.courseState.docSpeed
        : "normal";
      const stayStr = String(
        res.courseState.minDocStaySec !== undefined ? res.courseState.minDocStaySec : 20
      );
      minDocStaySecEl.value = ["0", "12", "20", "30"].includes(stayStr) ? stayStr : "20";
      strictServerVerifyEl.checked = res.courseState.strictServerVerify !== false;
      autoNextEl.checked = res.courseState.autoNext !== false;
      autoVideoQuizEl.checked = res.courseState.autoVideoQuiz !== false;
      autoChapterQuizEl.checked = res.courseState.autoChapterQuiz !== false;
      autoSubmitQuizEl.checked = res.courseState.autoSubmitQuiz !== false;
      safePassLimitEl.checked = res.courseState.safePassLimit !== false;
      visualCheckEl.checked = res.courseState.visualCheck !== false;
      if (res.courseState.running) {
        courseStatusEl.style.color = "#059669";
        courseStatusEl.textContent = "后台刷课正在运行中（建议独立窗口挂机防休眠）。";
      }
    }
  }
);

async function saveAllConfig() {
  const curBase = baseUrlEl.value.trim();
  const curKey = apiKeyEl.value.trim();
  const curVisionBase = visionBaseUrlEl.value.trim();
  const curVisionKey = visionApiKeyEl.value.trim();

  if (curKey) {
    providerKeys[detectProvider(curBase)] = curKey;
  }
  if (curVisionKey) {
    providerKeys[detectProvider(curVisionBase)] = curVisionKey;
  }

  const payload = {
    mode: modeEl.value,
    baseUrl: curBase,
    modelName: modelNameEl.value.trim(),
    apiKey: curKey,
    providerKeys,
    enableWebSearch: enableWebSearchEl.checked,
    enableDoubleCheck: enableDoubleCheckEl.checked,
    visionBaseUrl: curVisionBase,
    visionModelName: visionModelNameEl.value.trim(),
    visionApiKey: curVisionKey
  };
  await chrome.storage.local.set(payload);
  return payload;
}

function switchMainPreset(provider, url, model, tipLabel) {
  const oldProvider = detectProvider(baseUrlEl.value);
  if (apiKeyEl.value.trim() && oldProvider !== provider) {
    providerKeys[oldProvider] = apiKeyEl.value.trim();
  }

  modeEl.value = "dom";
  baseUrlEl.value = url;
  modelNameEl.value = model;

  let matchedKey = providerKeys[provider] || "";
  if (!matchedKey && detectProvider(visionBaseUrlEl.value) === provider && visionApiKeyEl.value.trim()) {
    matchedKey = visionApiKeyEl.value.trim();
  }
  apiKeyEl.value = matchedKey;

  if (provider === "aliyun" || provider === "zhipu") {
    enableWebSearchEl.checked = true;
  }

  if (matchedKey) {
    statusEl.style.color = "#059669";
    statusEl.textContent = `已切换为 ${tipLabel}，并自动填入该平台 Key（可点测试验证）。`;
  } else {
    statusEl.style.color = "#d97706";
    statusEl.textContent = `已切换为 ${tipLabel}，请填入该平台专属 API Key！`;
  }
}

// ================= 一、运行日志管理 =================
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function renderLogs(logs) {
  cachedLogs = Array.isArray(logs) ? logs : [];
  logCountEl.textContent = `${cachedLogs.length} 条`;

  if (cachedLogs.length === 0) {
    logViewerEl.innerHTML = '<div style="color:#94a3b8;">暂无运行日志</div>';
    return;
  }

  logViewerEl.innerHTML = cachedLogs
    .slice(-120)
    .map((l) => {
      const color =
        l.level === "ERROR"
          ? "#f87171"
          : l.level === "WARN"
          ? "#fbbf24"
          : "#e2e8f0";
      return `<div style="margin-bottom:3px;color:${color};">[${escapeHtml(
        l.time
      )}] [${escapeHtml(l.source)}] ${escapeHtml(l.message)}</div>`;
    })
    .join("");
  logViewerEl.scrollTop = logViewerEl.scrollHeight;
}

function loadLogs() {
  chrome.runtime.sendMessage({ action: "GET_LOGS" }, (res) => {
    if (!chrome.runtime.lastError && res) {
      renderLogs(res.logs);
    }
  });
}

document.getElementById("refreshLogsBtn").onclick = loadLogs;

document.getElementById("copyLogsBtn").onclick = async () => {
  const text = cachedLogs
    .map((l) => `[${l.time}] [${l.level}] [${l.source}] ${l.message}`)
    .join("\n");
  try {
    await navigator.clipboard.writeText(text || "暂无日志");
    const btn = document.getElementById("copyLogsBtn");
    btn.textContent = "已复制";
    setTimeout(() => (btn.textContent = "复制日志"), 1500);
  } catch (e) {}
};

document.getElementById("exportLogsBtn").onclick = () => {
  const text = cachedLogs
    .map((l) => `[${l.time}] [${l.level}] [${l.source}] ${l.message}`)
    .join("\n");
  const blob = new Blob([text || "暂无日志"], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `chaoxing_helper_log_${Date.now()}.txt`;
  a.click();
  URL.revokeObjectURL(url);
};

document.getElementById("clearLogsBtn").onclick = () => {
  chrome.runtime.sendMessage({ action: "CLEAR_LOGS" }, () => {
    renderLogs([]);
  });
};

loadLogs();
setInterval(loadLogs, 2000);

// ================= 二、独立视觉预设、一键测通与后台刷课控制 =================
document.getElementById("presetVisionZhipu").onclick = () => {
  visionBaseUrlEl.value = "https://open.bigmodel.cn/api/paas/v4";
  visionModelNameEl.value = "glm-4v-flash";
  if (providerKeys.zhipu) visionApiKeyEl.value = providerKeys.zhipu;
  courseStatusEl.style.color = "#059669";
  courseStatusEl.textContent = "已填入智谱免费视觉地址，请确认 Key 后点测试。";
};

document.getElementById("presetVisionAliyun").onclick = () => {
  visionBaseUrlEl.value = "https://dashscope.aliyuncs.com/compatible-mode/v1";
  visionModelNameEl.value = "qwen3-vl-plus";
  if (providerKeys.aliyun) visionApiKeyEl.value = providerKeys.aliyun;
  courseStatusEl.style.color = "#059669";
  courseStatusEl.textContent = "已填入百炼视觉地址，请确认 Key 后点测试。";
};

document.getElementById("presetVisionSilicon").onclick = () => {
  visionBaseUrlEl.value = "https://api.siliconflow.cn/v1";
  visionModelNameEl.value = "Qwen/Qwen2.5-VL-72B-Instruct";
  if (providerKeys.silicon) visionApiKeyEl.value = providerKeys.silicon;
  courseStatusEl.style.color = "#059669";
  courseStatusEl.textContent = "已填入硅基流动视觉地址，请确认 Key 后点测试。";
};

document.getElementById("testVisionBtn").onclick = async () => {
  const cfg = await saveAllConfig();
  if (!cfg.visionApiKey && !cfg.apiKey) {
    courseStatusEl.style.color = "#dc2626";
    courseStatusEl.textContent = "请先填写视觉模型 API Key！";
    return;
  }

  courseStatusEl.style.color = "#2563eb";
  courseStatusEl.textContent = "正在测通视觉接口（遇 404 自动探测可用模型）...";

  chrome.runtime.sendMessage({ action: "TEST_VISION" }, (res) => {
    if (chrome.runtime.lastError || !res) {
      courseStatusEl.style.color = "#dc2626";
      courseStatusEl.textContent = "测试请求失败，请先刷新插件后重试。";
      return;
    }
    if (res.ok) {
      if (res.model) {
        visionModelNameEl.value = res.model;
      }
      courseStatusEl.style.color = "#059669";
      courseStatusEl.textContent = `视觉接口测通成功！当前可用模型：${res.model}`;
    } else {
      courseStatusEl.style.color = "#dc2626";
      courseStatusEl.textContent = `视觉接口测试失败：${res.error}`;
    }
    loadLogs();
  });
};

document.getElementById("startCourseBtn").onclick = async () => {
  await saveAllConfig();

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;

  if (!tab.url || !tab.url.includes("chaoxing.com")) {
    courseStatusEl.style.color = "#dc2626";
    courseStatusEl.textContent = "请先切换到超星学习通课程学习页面！";
    return;
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"]
    });
  } catch (e) {}

  await chrome.runtime.sendMessage({
    action: "START_COURSE",
    tabId: tab.id,
    playbackRate: playbackRateEl.value,
    docSpeed: docSpeedEl.value,
    minDocStaySec: Number(minDocStaySecEl.value),
    strictServerVerify: strictServerVerifyEl.checked,
    autoNext: autoNextEl.checked,
    autoVideoQuiz: autoVideoQuizEl.checked,
    autoChapterQuiz: autoChapterQuizEl.checked,
    autoSubmitQuiz: autoSubmitQuizEl.checked,
    safePassLimit: safePassLimitEl.checked,
    enableDoubleCheck: enableDoubleCheckEl.checked,
    visualCheck: visualCheckEl.checked
  });

  courseStatusEl.style.color = "#059669";
  courseStatusEl.textContent = "已开启防回退刷课！切章前自动核验服务端真绿标。";
  setTimeout(loadLogs, 400);
};

document.getElementById("stopCourseBtn").onclick = async () => {
  await chrome.runtime.sendMessage({ action: "STOP_COURSE" });
  courseStatusEl.style.color = "#475569";
  courseStatusEl.textContent = "已停止后台刷课。";
  setTimeout(loadLogs, 400);
};

// ================= 三、作业 AI 自动作答控制 =================
document.getElementById("presetDeepseekR1").onclick = () => {
  switchMainPreset("deepseek", "https://api.deepseek.com", "deepseek-reasoner", "DeepSeek推理");
};

document.getElementById("presetAliyunSearch").onclick = () => {
  switchMainPreset(
    "aliyun",
    "https://dashscope.aliyuncs.com/compatible-mode/v1",
    "qwen-plus",
    "百炼 Qwen-Plus + 联网搜题"
  );
};

document.getElementById("presetZhipuSearch").onclick = () => {
  switchMainPreset(
    "zhipu",
    "https://open.bigmodel.cn/api/paas/v4",
    "glm-4-flash",
    "智谱免费 GLM-4-Flash + 联网搜题"
  );
};

document.getElementById("testMainBtn").onclick = async () => {
  const cfg = await saveAllConfig();
  if (!cfg.apiKey) {
    statusEl.style.color = "#dc2626";
    statusEl.textContent = "请先填写答题 API Key！";
    return;
  }

  statusEl.style.color = "#2563eb";
  statusEl.textContent = "正在验证答题接口与 API Key...";

  chrome.runtime.sendMessage({ action: "TEST_MAIN_AI" }, (res) => {
    if (chrome.runtime.lastError || !res) {
      statusEl.style.color = "#dc2626";
      statusEl.textContent = "测试请求失败，请先刷新插件后重试。";
      return;
    }
    if (res.ok) {
      if (res.model) modelNameEl.value = res.model;
      statusEl.style.color = "#059669";
      statusEl.textContent = `答题接口测通成功！当前模型：${res.model}`;
    } else {
      statusEl.style.color = "#dc2626";
      statusEl.textContent = `答题接口失败：${res.error}`;
    }
    loadLogs();
  });
};

document.getElementById("startBtn").onclick = async () => {
  const config = await saveAllConfig();

  if (!config.apiKey) {
    statusEl.style.color = "#dc2626";
    statusEl.textContent = "请先填写 API Key！";
    return;
  }

  statusEl.style.color = "#2563eb";
  statusEl.textContent = "正在连接页面并启动...";

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;

  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"]
    });

    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (selectedMode) => {
        if (typeof window.__startCxAutoAnswer === "function") {
          window.__startCxAutoAnswer(selectedMode);
        }
      },
      args: [config.mode]
    });

    statusEl.style.color = "#059669";
    statusEl.textContent = "已启动！请查看网页右下角实时进度与日志。";
  } catch (err) {
    statusEl.style.color = "#dc2626";
    statusEl.textContent = "启动失败，请按 F5 刷新网页后再试：" + err.message;
  }
};

document.getElementById("stopBtn").onclick = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;

  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        if (typeof window.__stopCxAutoAnswer === "function") {
          window.__stopCxAutoAnswer();
        }
      }
    });
    statusEl.style.color = "#059669";
    statusEl.textContent = "已发送停止指令。";
  } catch (err) {
    chrome.tabs.sendMessage(tab.id, { action: "STOP_WORK" });
  }
};
