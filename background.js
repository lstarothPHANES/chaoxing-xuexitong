// 后台 Service Worker：v3.9.2 跨域免CORS校验代理、防休眠断网熔断、12000字最新章节缓存、401/404 智能兜底与持久化日志
let courseTimer = null;
let logWriteQueue = Promise.resolve();
const MAX_LOGS = 300;

const chapterContextMap = new Map();
const MAX_CHAPTER_CONTEXT_LEN = 12000;

function appendLog(level, source, message) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  const entry = {
    time,
    level: String(level || "INFO").toUpperCase(),
    source: String(source || "SYS"),
    message: String(message || "")
  };

  logWriteQueue = logWriteQueue.then(async () => {
    try {
      const res = await chrome.storage.local.get(["runtimeLogs"]);
      const logs = Array.isArray(res.runtimeLogs) ? res.runtimeLogs : [];
      logs.push(entry);
      if (logs.length > MAX_LOGS) {
        logs.splice(0, logs.length - MAX_LOGS);
      }
      await chrome.storage.local.set({ runtimeLogs: logs });
    } catch (e) {}
  });
  return logWriteQueue;
}

function mergeChapterText(chapterKey, rawText) {
  const key = String(chapterKey || "").trim();
  const clean = String(rawText || "").replace(/\s+/g, " ").trim();
  if (!key || clean.length < 25) return 0;

  let existing = chapterContextMap.get(key) || "";
  const snippet = clean.slice(0, 3000);
  if (existing.includes(snippet.slice(0, 60))) {
    return existing.length;
  }

  existing = existing ? `${existing}\n${snippet}` : snippet;
  // 超长时保留最新的尾部内容，避免后置测验对应的课件正文被截断丢弃
  if (existing.length > MAX_CHAPTER_CONTEXT_LEN) {
    existing = existing.slice(-MAX_CHAPTER_CONTEXT_LEN);
  }
  chapterContextMap.set(key, existing);

  if (chapterContextMap.size > 20) {
    const oldestKey = chapterContextMap.keys().next().value;
    chapterContextMap.delete(oldestKey);
  }
  return existing.length;
}

function isTextOnlyModel(modelName) {
  const m = String(modelName || "").toLowerCase();
  if (
    /vl|vision|ocr|omni|qwen3\.5|gpt-4o|gpt-4\.1|gemini|claude-3|claude-4|glm-4v|glm-4\.6v|qvq|internvl/i.test(
      m
    )
  ) {
    return false;
  }
  return /deepseek-(chat|reasoner|coder|v2|v3|r1)|qwen-(turbo|plus|max|long)|glm-4(?!v)|llama|mistral/i.test(
    m
  );
}

function isLikelyVisionModelId(id) {
  const s = String(id || "").toLowerCase();
  if (/embed|rerank|tts|asr|audio|wanx|flux|stable-diffusion|cogvideo|cogview|realtime|coder/i.test(s)) {
    return false;
  }
  return /(vl|vision|ocr|omni|qwen3\.5|qvq|4v|4\.6v|4\.1v|4o|gemini|internvl|minicpm-v)/i.test(s);
}

async function discoverAvailableModels(cleanBaseUrl, apiKey) {
  try {
    const resp = await fetch(`${cleanBaseUrl}/models`, {
      method: "GET",
      headers: {
        "Authorization": `Bearer ${apiKey.trim()}`
      }
    });
    if (!resp.ok) return [];
    const json = await resp.json();
    const list = Array.isArray(json?.data) ? json.data : [];
    return list.map((item) => String(item?.id || "").trim()).filter(Boolean);
  } catch (e) {
    return [];
  }
}

function buildFallbackModelList(cleanBaseUrl, currentModel, preferVision, discoveredIds) {
  const urlLower = String(cleanBaseUrl || "").toLowerCase();
  const candidates = [];

  const pushUnique = (id) => {
    const clean = String(id || "").trim();
    if (clean && clean !== currentModel && !candidates.includes(clean)) {
      candidates.push(clean);
    }
  };

  if (preferVision) {
    const priorityPatterns = [
      /^qwen3-vl-plus/i,
      /^qwen3-vl-flash/i,
      /^qwen3\.5-plus/i,
      /^qwen3\.5-flash/i,
      /^qwen-vl-plus/i,
      /^qwen2\.5-vl-72b/i,
      /^qwen-vl-max-latest/i,
      /^qwen-vl-ocr/i,
      /^qwen2\.5-vl-7b/i,
      /^qwen-omni/i,
      /^glm-4v-flash/i,
      /^glm-4\.6v-flash/i,
      /^glm-4v-plus/i
    ];
    const discoveredVision = discoveredIds.filter(isLikelyVisionModelId);
    for (const pat of priorityPatterns) {
      discoveredVision.filter((id) => pat.test(id)).forEach(pushUnique);
    }
    discoveredVision.forEach(pushUnique);

    if (urlLower.includes("dashscope")) {
      [
        "qwen3-vl-plus",
        "qwen3-vl-flash",
        "qwen3.5-plus",
        "qwen3.5-flash",
        "qwen2.5-vl-72b-instruct",
        "qwen2.5-vl-7b-instruct",
        "qwen-vl-ocr",
        "qwen-vl-max-latest",
        "qwen-vl-plus-latest",
        "qwen-omni-turbo"
      ].forEach(pushUnique);
    } else if (urlLower.includes("bigmodel.cn")) {
      ["glm-4v-flash", "glm-4.6v-flash", "glm-4v-plus", "glm-4.1v-thinking-flash"].forEach(
        pushUnique
      );
    } else if (urlLower.includes("siliconflow")) {
      [
        "Qwen/Qwen2.5-VL-72B-Instruct",
        "Qwen/Qwen2.5-VL-7B-Instruct",
        "Pro/Qwen/Qwen2.5-VL-7B-Instruct"
      ].forEach(pushUnique);
    }
  } else {
    if (urlLower.includes("dashscope")) {
      ["qwen-plus", "qwen3-max", "qwen3.5-plus", "qwen-max-latest", "qwen-turbo"].forEach(
        pushUnique
      );
    } else if (urlLower.includes("bigmodel.cn")) {
      ["glm-4-flash", "glm-4-plus", "glm-4-air"].forEach(pushUnique);
    } else if (urlLower.includes("deepseek")) {
      ["deepseek-chat", "deepseek-reasoner"].forEach(pushUnique);
    }
  }

  return candidates.slice(0, 10);
}

async function createValidTestImageDataUrl() {
  const canvas = new OffscreenCanvas(64, 64);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = "#000000";
  ctx.font = "bold 24px sans-serif";
  ctx.fillText("OK", 14, 40);
  const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return "data:image/jpeg;base64," + btoa(binary);
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "cxCourseKeepAlive") {
    ensureCourseLoop();
  }
});

chrome.storage.local.get(["courseState"], (res) => {
  if (res.courseState?.running) {
    startCourseHeartbeat();
  }
});

chrome.tabs.onRemoved.addListener(async (closedTabId) => {
  const { courseState } = await chrome.storage.local.get(["courseState"]);
  if (courseState?.running && courseState.tabId === closedTabId) {
    appendLog("INFO", "BG", `刷课标签页 (${closedTabId}) 已关闭，自动停止任务`);
    await stopCourseTask();
  }
});

function startCourseHeartbeat() {
  chrome.alarms.create("cxCourseKeepAlive", { periodInMinutes: 0.4 });
  if (courseTimer) clearTimeout(courseTimer);

  const tick = async () => {
    const { courseState } = await chrome.storage.local.get(["courseState"]);
    if (!courseState?.running || !courseState.tabId) {
      stopCourseTask();
      return;
    }

    chrome.tabs.sendMessage(
      courseState.tabId,
      { action: "COURSE_TICK", config: courseState },
      () => {
        void chrome.runtime.lastError;
      }
    );

    // 温和的随机心跳间隔（2.8s ~ 4.0s），降低超星风控敏感度
    const nextDelay = 2800 + Math.floor(Math.random() * 1200);
    courseTimer = setTimeout(tick, nextDelay);
  };

  courseTimer = setTimeout(tick, 1000);
}

async function ensureCourseLoop() {
  const { courseState } = await chrome.storage.local.get(["courseState"]);
  if (courseState?.running && !courseTimer) {
    startCourseHeartbeat();
  }
}

async function stopCourseTask() {
  if (courseTimer) {
    clearTimeout(courseTimer);
    courseTimer = null;
  }
  chrome.alarms.clear("cxCourseKeepAlive");

  const { courseState } = await chrome.storage.local.get(["courseState"]);
  if (courseState?.tabId) {
    chrome.tabs.sendMessage(courseState.tabId, { action: "STOP_COURSE" }, () => {
      void chrome.runtime.lastError;
    });
  }
  await chrome.storage.local.set({
    courseState: { ...(courseState || {}), running: false }
  });
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "ADD_LOG") {
    appendLog(request.level, request.source, request.message).then(() =>
      sendResponse({ ok: true })
    );
    return true;
  }

  if (request.action === "GET_LOGS") {
    chrome.storage.local.get(["runtimeLogs"], (res) => {
      sendResponse({ logs: Array.isArray(res.runtimeLogs) ? res.runtimeLogs : [] });
    });
    return true;
  }

  if (request.action === "CLEAR_LOGS") {
    logWriteQueue = logWriteQueue.then(async () => {
      await chrome.storage.local.set({ runtimeLogs: [] });
    });
    logWriteQueue.then(() => sendResponse({ ok: true }));
    return true;
  }

  if (request.action === "CACHE_CHAPTER_TEXT") {
    const totalLen = mergeChapterText(request.chapterKey, request.text);
    sendResponse({ ok: true, length: totalLen });
    return true;
  }

  if (request.action === "GET_CHAPTER_TEXT") {
    const text = chapterContextMap.get(String(request.chapterKey || "")) || "";
    sendResponse({ text });
    return true;
  }

  if (request.action === "FETCH_CARDS_HTML") {
    (async () => {
      const targetUrl = String(request.url || "").trim();
      if (!targetUrl) {
        sendResponse({ ok: false, networkError: true, error: "empty url" });
        return;
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      try {
        const resp = await fetch(targetUrl, {
          method: "GET",
          credentials: "include",
          cache: "no-store",
          redirect: "follow",
          signal: controller.signal
        });
        const finalUrl = String(resp.url || targetUrl);
        if (/passport\d*\.chaoxing\.com|\/login\b|\/v2\/login/i.test(finalUrl)) {
          sendResponse({
            ok: false,
            loginExpired: true,
            status: resp.status,
            finalUrl
          });
          return;
        }
        const html = await resp.text();
        sendResponse({
          ok: resp.ok,
          status: resp.status,
          html,
          finalUrl
        });
      } catch (err) {
        sendResponse({
          ok: false,
          networkError: true,
          error: err?.name === "AbortError" ? "请求超时(10s)" : String(err?.message || err)
        });
      } finally {
        clearTimeout(timer);
      }
    })();
    return true;
  }

  if (request.action === "CAPTURE_TAB") {
    const windowId = sender.tab ? sender.tab.windowId : null;
    chrome.tabs.captureVisibleTab(
      windowId,
      { format: "jpeg", quality: 85 },
      (dataUrl) => {
        if (chrome.runtime.lastError) {
          sendResponse({ error: chrome.runtime.lastError.message });
        } else {
          sendResponse({ dataUrl });
        }
      }
    );
    return true;
  }

  if (request.action === "CALL_AI") {
    handleAiRequest(request.payload)
      .then((data) => sendResponse({ data }))
      .catch((err) => sendResponse({ error: err.message }));
    return true;
  }

  if (request.action === "TEST_VISION") {
    handleTestVisionConnection()
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (request.action === "TEST_MAIN_AI") {
    handleTestMainAiConnection()
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (request.action === "START_COURSE") {
    const staySec = Number(request.minDocStaySec);
    const newState = {
      running: true,
      tabId: request.tabId,
      playbackRate: Number(request.playbackRate) || 1.0,
      docSpeed: request.docSpeed || "normal",
      minDocStaySec: Number.isFinite(staySec) && staySec >= 0 ? staySec : 20,
      strictServerVerify: request.strictServerVerify !== false,
      autoNext: request.autoNext !== false,
      autoVideoQuiz: request.autoVideoQuiz !== false,
      visualCheck: request.visualCheck !== false,
      autoChapterQuiz: request.autoChapterQuiz !== false,
      autoSubmitQuiz: request.autoSubmitQuiz !== false,
      safePassLimit: request.safePassLimit !== false,
      skipSavedQuizToNext: Boolean(request.skipSavedQuizToNext),
      enableDoubleCheck: Boolean(request.enableDoubleCheck)
    };
    appendLog(
      "INFO",
      "BG",
      `启动刷课 | 倍速=${newState.playbackRate}x | 阅读=${newState.docSpeed} | 安全停留=${newState.minDocStaySec}s | 服务端真绿标校验=${newState.strictServerVerify} | 二轮盲审复核=${newState.enableDoubleCheck}`
    );
    chrome.storage.local.set({ courseState: newState }).then(() => {
      startCourseHeartbeat();
      chrome.tabs.sendMessage(
        newState.tabId,
        { action: "COURSE_TICK", config: newState, resetLocks: true },
        () => {
          void chrome.runtime.lastError;
        }
      );
      sendResponse({ ok: true });
    });
    return true;
  }

  if (request.action === "STOP_COURSE") {
    appendLog("INFO", "BG", "收到停止后台刷课指令");
    stopCourseTask().then(() => sendResponse({ ok: true }));
    return true;
  }
});

function attachWebSearchParams(reqBody, baseUrl, model) {
  const urlLower = String(baseUrl || "").toLowerCase();
  const modelLower = String(model || "").toLowerCase();

  if (urlLower.includes("dashscope") || /^qwen-(max|plus|turbo|long)|^qwen3/i.test(modelLower)) {
    if (!modelLower.includes("vl")) {
      reqBody.enable_search = true;
      return "百炼联网";
    }
  }

  if (urlLower.includes("bigmodel.cn") || /^glm-4(?!v)/i.test(modelLower)) {
    reqBody.tools = [
      {
        type: "web_search",
        web_search: {
          enable: true,
          search_result: false
        }
      }
    ];
    return "智谱联网";
  }

  return "";
}

async function fetchCompletion(cleanBaseUrl, apiKey, reqBody) {
  return fetch(`${cleanBaseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey.trim()}`
    },
    body: JSON.stringify(reqBody)
  });
}

async function handleTestVisionConnection() {
  const testImageUrl = await createValidTestImageDataUrl();
  const parsed = await handleAiRequest({
    preferVision: true,
    disableAuthFallback: true,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: '请识别图片里的两个英文字母，并仅返回 JSON：{"ok": true, "text": "OK"}' },
          { type: "image_url", image_url: { url: testImageUrl } }
        ]
      }
    ]
  });
  const latest = await chrome.storage.local.get(["visionModelName", "modelName"]);
  return {
    ok: true,
    model: latest.visionModelName || latest.modelName || "",
    data: parsed
  };
}

async function handleTestMainAiConnection() {
  const parsed = await handleAiRequest({
    preferVision: false,
    allowWebSearch: false,
    disableAuthFallback: true,
    messages: [
      {
        role: "user",
        content: '请仅返回纯 JSON：{"ok": true}'
      }
    ]
  });
  const latest = await chrome.storage.local.get(["modelName"]);
  return {
    ok: true,
    model: latest.modelName || "",
    data: parsed
  };
}

async function handleAiRequest({
  messages,
  temperature = 0.05,
  preferVision = false,
  allowWebSearch = false,
  disableAuthFallback = false
}) {
  const startMs = Date.now();
  const config = await chrome.storage.local.get([
    "apiKey",
    "baseUrl",
    "modelName",
    "visionApiKey",
    "visionBaseUrl",
    "visionModelName",
    "enableWebSearch"
  ]);

  let apiKey = config.apiKey;
  let baseUrl = config.baseUrl || "https://api.deepseek.com";
  let model = (config.modelName || "deepseek-reasoner").trim();
  let usedVisionConfig = false;

  if (preferVision) {
    if (config.visionApiKey && config.visionBaseUrl && config.visionModelName) {
      apiKey = config.visionApiKey;
      baseUrl = config.visionBaseUrl;
      model = config.visionModelName.trim();
      usedVisionConfig = true;
    } else if (isTextOnlyModel(model)) {
      const msg = `NO_VISION_MODEL: 当前模型 [${model}] 不支持图片识别，请在“独立视觉模型配置”中填写视觉模型（如 glm-4v-flash 或 qwen3-vl-plus）`;
      appendLog("WARN", "AI", msg);
      throw new Error(msg);
    }
  }

  if (!apiKey) {
    appendLog("ERROR", "AI", "未填写 API Key，请求中止");
    throw new Error("未填写 API Key，请先在插件弹窗中配置。");
  }

  let cleanBaseUrl = baseUrl.replace(/\/+$/, "");

  const buildReqBody = (targetModel, targetBaseUrl, enableSearchFlag) => {
    const isReasoner = /reasoner|r1|o1|o3/i.test(targetModel);
    const body = { model: targetModel, messages };
    if (!isReasoner) {
      body.temperature = temperature;
    }
    let tag = "";
    if (enableSearchFlag && config.enableWebSearch !== false) {
      tag = attachWebSearchParams(body, targetBaseUrl, targetModel);
    }
    return { body, tag };
  };

  let { body: reqBody, tag: searchModeTag } = buildReqBody(
    model,
    cleanBaseUrl,
    allowWebSearch && !preferVision
  );
  let response = await fetchCompletion(cleanBaseUrl, apiKey, reqBody);

  if (!response.ok && response.status === 400 && searchModeTag) {
    appendLog("WARN", "AI", `[${model}] 不支持 ${searchModeTag} 参数，已自动回退离线模式重试`);
    delete reqBody.enable_search;
    delete reqBody.tools;
    searchModeTag = "";
    response = await fetchCompletion(cleanBaseUrl, apiKey, reqBody);
  }

  let errText = response.ok ? "" : await response.text();

  // 主答题模型报 401 时，自动借用已配置成功的视觉模型完成答题
  if (
    !response.ok &&
    response.status === 401 &&
    !preferVision &&
    !disableAuthFallback &&
    config.visionApiKey &&
    config.visionBaseUrl &&
    config.visionModelName
  ) {
    const vUrl = config.visionBaseUrl.replace(/\/+$/, "");
    const vKey = config.visionApiKey.trim();
    const vModel = config.visionModelName.trim();
    if (vUrl !== cleanBaseUrl || vKey !== apiKey.trim()) {
      appendLog(
        "WARN",
        "AI",
        `主模型 [${model}] 报 401（Key无效或与平台不匹配），自动借用视觉模型 [${vModel}] 继续作答...`
      );
      const fallbackBuilt = buildReqBody(vModel, vUrl, false);
      const tryResp = await fetchCompletion(vUrl, vKey, fallbackBuilt.body);
      if (tryResp.ok) {
        response = tryResp;
        model = `${vModel}(401兜底)`;
        searchModeTag = "";
        errText = "";
      } else {
        const tryErr = await tryResp.text();
        appendLog("WARN", "AI", `兜底借用 [${vModel}] 也失败 (${tryResp.status}): ${tryErr.slice(0, 100)}`);
      }
    }
  }

  const isModelNotFound =
    !response.ok &&
    (response.status === 404 ||
      /model_not_found|model not exist|does not exist/i.test(errText));

  if (isModelNotFound) {
    appendLog(
      "WARN",
      "AI",
      `模型 [${model}] 返回 404 (Model not exist)，开始查询 /models 并轮询替代模型...`
    );
    const discoveredIds = await discoverAvailableModels(cleanBaseUrl, apiKey);
    if (discoveredIds.length > 0) {
      appendLog(
        "INFO",
        "AI",
        `/models 共返回 ${discoveredIds.length} 个模型，示例: ${discoveredIds.slice(0, 10).join(", ")}`
      );
    }

    const fallbacks = buildFallbackModelList(
      cleanBaseUrl,
      model,
      preferVision,
      discoveredIds
    );

    const failSummary = [];
    let switched = false;

    for (const candidate of fallbacks) {
      const nextBuilt = buildReqBody(candidate, cleanBaseUrl, allowWebSearch && !preferVision);
      const tryResp = await fetchCompletion(cleanBaseUrl, apiKey, nextBuilt.body);
      if (tryResp.ok) {
        response = tryResp;
        model = candidate;
        searchModeTag = nextBuilt.tag;
        errText = "";
        switched = true;
        if (usedVisionConfig) {
          await chrome.storage.local.set({ visionModelName: candidate });
        } else {
          await chrome.storage.local.set({ modelName: candidate });
        }
        appendLog("INFO", "AI", `自动匹配成功！已更新并保存可用模型: [${candidate}]`);
        break;
      } else {
        const tryErr = await tryResp.text();
        failSummary.push(`${candidate}(${tryResp.status})`);
        appendLog(
          "WARN",
          "AI",
          `试探 [${candidate}] 失败 (${tryResp.status}): ${tryErr.slice(0, 110)}`
        );
        if (tryResp.status === 401) {
          response = tryResp;
          errText = tryErr;
          break;
        }
      }
    }

    if (!switched) {
      const extra =
        failSummary.length > 0 ? ` | 已试探: ${failSummary.slice(0, 5).join(", ")}` : "";
      errText = `${errText.slice(0, 110)}${extra}`;
    }
  }

  if (!response.ok) {
    const prefix = response.status === 401 ? "AUTH_ERROR_401: " : "";
    const shortErr = `${prefix}接口报错 (${response.status}): ${errText.slice(0, 220)}`;
    appendLog("ERROR", "AI", `[${model}] ${shortErr}`);
    throw new Error(shortErr);
  }

  const result = await response.json();
  let content = result.choices?.[0]?.message?.content?.trim() || "";

  content = content.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();

  const firstBrace = content.indexOf("{");
  const lastBrace = content.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace !== -1) {
    content = content.slice(firstBrace, lastBrace + 1);
  }

  const parseAiJson = (rawStr) => {
    try {
      return JSON.parse(rawStr);
    } catch (firstErr) {
      // 容错修复常见尾随逗号或未转义控制字符
      const cleaned = rawStr
        .replace(/,\s*([}\]])/g, "$1")
        .replace(/[\u0000-\u0019]+/g, " ");
      return JSON.parse(cleaned);
    }
  };

  try {
    const parsed = parseAiJson(content);
    const costSec = ((Date.now() - startMs) / 1000).toFixed(1);
    const searchSuffix = searchModeTag ? `+${searchModeTag}` : "";
    appendLog("INFO", "AI", `[${model}${searchSuffix}] 调用成功，耗时 ${costSec}s`);
    return parsed;
  } catch (e) {
    appendLog("ERROR", "AI", `[${model}] 返回内容无法解析为 JSON`);
    throw new Error("AI 返回内容非合法 JSON，请检查模型配置。");
  }
}
