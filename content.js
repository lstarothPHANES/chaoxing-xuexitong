if (!window.__CX_AI_HELPER_V392__) {
  window.__CX_AI_HELPER_V392__ = true;

  // =========================================================================
  // 第一部分：全链路运行日志 + 网页悬浮状态栏 + 隐形干扰字符过滤工具
  // =========================================================================
  let logDrawerTimer = null;

  function addLog(source, message, level = "INFO") {
    try {
      chrome.runtime.sendMessage(
        { action: "ADD_LOG", level, source, message },
        () => {
          void chrome.runtime.lastError;
        }
      );
    } catch (e) {}
    const tag = `[CX-AI][${level}][${source}]`;
    if (level === "ERROR") {
      console.error(tag, message);
    } else if (level === "WARN") {
      console.warn(tag, message);
    } else {
      console.log(tag, message);
    }
  }

  function isElementVisible(el) {
    if (!el) return false;
    try {
      const style = window.getComputedStyle(el);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        parseFloat(style.opacity) === 0
      ) {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    } catch (e) {
      return false;
    }
  }

  function parseRgba(colorStr) {
    const m = String(colorStr || "").match(
      /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i
    );
    if (!m) return null;
    return {
      r: Number(m[1]),
      g: Number(m[2]),
      b: Number(m[3]),
      a: m[4] !== undefined ? parseFloat(m[4]) : 1
    };
  }

  function stripInvisibleUnicode(str) {
    return String(str || "").replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g, "");
  }

  // 深度检测超星防爬隐形干扰字符节点（font-size:0 / 透明色 / 白色伪装 / 零宽高裁剪 / 屏外偏移）
  function isHiddenDecoyElement(el) {
    if (!el || el.nodeType !== 1) return false;
    try {
      const style = window.getComputedStyle(el);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        parseFloat(style.opacity) < 0.05
      ) {
        return true;
      }

      const fs = parseFloat(style.fontSize);
      if (!Number.isNaN(fs) && fs < 1.5) {
        return true;
      }

      const color = parseRgba(style.color);
      if (color) {
        if (color.a < 0.05) return true;
        // 过滤白色文字伪装在白色题板上的干扰字（排除蓝色高亮选项圆圈内白字）
        const isNumBadge = el.matches?.(".num_option, .num_option_dx");
        if (!isNumBadge && color.r > 245 && color.g > 245 && color.b > 245) {
          const bg = parseRgba(style.backgroundColor);
          if (!bg || bg.a < 0.1 || (bg.r > 240 && bg.g > 240 && bg.b > 240)) {
            return true;
          }
        }
      }

      const textIndent = parseFloat(style.textIndent);
      if (!Number.isNaN(textIndent) && Math.abs(textIndent) > 999) {
        return true;
      }

      if (style.clip === "rect(0px, 0px, 0px, 0px)") {
        return true;
      }

      const rect = el.getBoundingClientRect();
      if (style.overflow === "hidden" && (rect.width < 1 || rect.height < 1)) {
        return true;
      }
      if (
        (style.position === "absolute" || style.position === "fixed") &&
        (rect.right < -50 || rect.left > window.innerWidth + 1500)
      ) {
        return true;
      }

      return false;
    } catch (e) {
      return false;
    }
  }

  function hasHiddenDecoyAncestor(el, stopRoot) {
    let curr = el;
    while (curr && curr !== stopRoot && curr !== document.body) {
      if (isHiddenDecoyElement(curr)) return true;
      curr = curr.parentElement;
    }
    return false;
  }

  function extractCleanVisibleText(rootEl, skipSelector = "") {
    if (!rootEl) return "";
    const parts = [];
    const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, null);
    let node;
    while ((node = walker.nextNode())) {
      const parent = node.parentElement;
      if (!parent) continue;
      if (parent.closest("script, style, noscript")) continue;
      if (skipSelector && parent.closest(skipSelector)) continue;
      if (hasHiddenDecoyAncestor(parent, rootEl)) continue;

      const cleaned = stripInvisibleUnicode(node.nodeValue || "").replace(/\s+/g, " ");
      if (cleaned.trim()) {
        parts.push(cleaned);
      }
    }
    return parts.join("").replace(/\s+/g, " ").trim();
  }

  function getPageTextWithoutPluginUi() {
    if (!document.body) return "";
    let text = "";
    for (const child of document.body.children) {
      if (child.id === "cx-ai-hud" || child.id === "cx-ai-log-drawer") continue;
      text += (child.innerText || "") + "\n";
    }
    return text;
  }

  function formatLogsAsText(logs) {
    return (logs || [])
      .map((l) => `[${l.time}] [${l.level}] [${l.source}] ${l.message}`)
      .join("\n");
  }

  function refreshOnPageLogDrawer() {
    const bodyEl = document.getElementById("cx-ai-log-body");
    if (!bodyEl) return;
    chrome.runtime.sendMessage({ action: "GET_LOGS" }, (res) => {
      if (chrome.runtime.lastError || !res) return;
      const logs = (res.logs || []).slice(-100);
      if (logs.length === 0) {
        bodyEl.innerHTML = '<div style="color:#94a3b8;">暂无运行日志</div>';
        return;
      }
      bodyEl.innerHTML = logs
        .map((l) => {
          const color =
            l.level === "ERROR"
              ? "#f87171"
              : l.level === "WARN"
              ? "#fbbf24"
              : "#e2e8f0";
          return `<div style="margin-bottom:3px;color:${color};word-break:break-all;">[${escapeHtml(
            l.time
          )}] [${escapeHtml(l.source)}] ${escapeHtml(l.message)}</div>`;
        })
        .join("");
      bodyEl.scrollTop = bodyEl.scrollHeight;
    });
  }

  function toggleOnPageLogDrawer() {
    if (window.top !== window.self) return;
    let drawer = document.getElementById("cx-ai-log-drawer");
    if (drawer) {
      const hidden = drawer.style.display === "none";
      drawer.style.display = hidden ? "flex" : "none";
      if (hidden) {
        refreshOnPageLogDrawer();
        if (!logDrawerTimer) {
          logDrawerTimer = setInterval(refreshOnPageLogDrawer, 2000);
        }
      } else if (logDrawerTimer) {
        clearInterval(logDrawerTimer);
        logDrawerTimer = null;
      }
      return;
    }

    drawer = document.createElement("div");
    drawer.id = "cx-ai-log-drawer";
    Object.assign(drawer.style, {
      position: "fixed",
      right: "24px",
      bottom: "74px",
      width: "460px",
      maxHeight: "310px",
      zIndex: "999999",
      background: "rgba(15, 23, 42, 0.96)",
      color: "#e2e8f0",
      borderRadius: "10px",
      boxShadow: "0 10px 28px rgba(0,0,0,0.35)",
      border: "1px solid #334155",
      display: "flex",
      flexDirection: "column",
      fontFamily: "Consolas, 'Microsoft YaHei', monospace",
      fontSize: "12px"
    });

    drawer.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;border-bottom:1px solid #334155;font-family:system-ui,sans-serif;">
        <span style="font-weight:600;color:#f8fafc;">📋 实时运行日志 (v3.9.2)</span>
        <div style="display:flex;gap:6px;">
          <button id="cx-log-copy" style="background:#334155;color:#fff;border:none;border-radius:4px;padding:3px 8px;cursor:pointer;font-size:11px;">复制</button>
          <button id="cx-log-clear" style="background:#334155;color:#fff;border:none;border-radius:4px;padding:3px 8px;cursor:pointer;font-size:11px;">清空</button>
          <button id="cx-log-close" style="background:#475569;color:#fff;border:none;border-radius:4px;padding:3px 8px;cursor:pointer;font-size:11px;">收起</button>
        </div>
      </div>
      <div id="cx-ai-log-body" style="padding:8px 10px;overflow-y:auto;line-height:1.45;flex:1;"></div>
    `;

    document.body.appendChild(drawer);

    drawer.querySelector("#cx-log-copy").onclick = () => {
      chrome.runtime.sendMessage({ action: "GET_LOGS" }, async (res) => {
        const text = formatLogsAsText(res?.logs || []);
        try {
          await navigator.clipboard.writeText(text);
          const btn = drawer.querySelector("#cx-log-copy");
          btn.textContent = "已复制";
          setTimeout(() => (btn.textContent = "复制"), 1500);
        } catch (e) {}
      });
    };

    drawer.querySelector("#cx-log-clear").onclick = () => {
      chrome.runtime.sendMessage({ action: "CLEAR_LOGS" }, () => {
        refreshOnPageLogDrawer();
      });
    };

    drawer.querySelector("#cx-log-close").onclick = () => {
      drawer.style.display = "none";
      if (logDrawerTimer) {
        clearInterval(logDrawerTimer);
        logDrawerTimer = null;
      }
    };

    refreshOnPageLogDrawer();
    logDrawerTimer = setInterval(refreshOnPageLogDrawer, 2000);
  }

  function updateHud(text, stopMode = "work") {
    if (window.top !== window.self) return;

    let hud = document.getElementById("cx-ai-hud");
    if (!hud) {
      hud = document.createElement("div");
      hud.id = "cx-ai-hud";
      Object.assign(hud.style, {
        position: "fixed",
        right: "24px",
        bottom: "24px",
        zIndex: "999999",
        background: "rgba(15, 23, 42, 0.92)",
        color: "#f8fafc",
        padding: "10px 14px",
        borderRadius: "10px",
        fontSize: "13px",
        boxShadow: "0 8px 24px rgba(0,0,0,0.25)",
        display: "flex",
        alignItems: "center",
        gap: "10px",
        fontFamily: "system-ui, -apple-system, sans-serif"
      });
      document.body.appendChild(hud);
    }

    hud.style.display = "flex";
    hud.innerHTML = `<span>🤖 ${escapeHtml(text)}</span>`;

    const logBtn = document.createElement("button");
    logBtn.textContent = "日志";
    Object.assign(logBtn.style, {
      background: "#334155",
      color: "#f8fafc",
      border: "none",
      borderRadius: "6px",
      padding: "4px 9px",
      cursor: "pointer",
      fontSize: "12px"
    });
    logBtn.onclick = () => toggleOnPageLogDrawer();
    hud.appendChild(logBtn);

    if (stopMode) {
      const stopBtn = document.createElement("button");
      stopBtn.textContent = "停止";
      Object.assign(stopBtn.style, {
        background: "#ef4444",
        color: "#fff",
        border: "none",
        borderRadius: "6px",
        padding: "4px 10px",
        cursor: "pointer",
        fontSize: "12px"
      });
      stopBtn.onclick = () => {
        if (stopMode === "course") {
          chrome.runtime.sendMessage({ action: "STOP_COURSE" });
          stopCourseLocal();
        } else {
          window.__stopCxAutoAnswer();
        }
      };
      hud.appendChild(stopBtn);
    }
  }

  function setHudVisible(visible) {
    if (window.top !== window.self) return;
    const hud = document.getElementById("cx-ai-hud");
    if (hud) hud.style.display = visible ? "flex" : "none";
    const drawer = document.getElementById("cx-ai-log-drawer");
    if (drawer && !visible) drawer.style.display = "none";
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function normalizeTextForMatch(str) {
    return stripInvisibleUnicode(str)
      .toLowerCase()
      .replace(/[\s,，.。、;；:：!！?？“”"'()（）【】\[\]]+/g, "")
      .trim();
  }

  function cleanBlankAnswerText(rawVal) {
    let s = stripInvisibleUnicode(rawVal ?? "").trim();
    s = s.replace(/^(?:答案|答|第\s*\d+\s*空)\s*[:：]\s*/i, "").trim();
    if (s.length <= 28 && !/[。！？]/.test(s.slice(0, -1))) {
      s = s.replace(/[。.]$/, "").trim();
    }
    return s;
  }

  // =========================================================================
  // 第二部分：自动答题核心引擎 v3.9.1（去隐形干扰字 + 关键词检索 + 盲审仲裁）
  // =========================================================================
  let isWorkRunning = false;
  let answeredSet = new Set();
  const blankElementMap = new Map();
  const questionDomMap = new Map();
  let manualEmbeddedWorkAck = false;

  function isOptionAlreadySelected(optEl) {
    if (!optEl) return false;
    const checkClasses = [
      "check_answer",
      "check_answer_dx",
      "choice_answer",
      "checked",
      "active",
      "cur"
    ];
    if (checkClasses.some((c) => optEl.classList.contains(c))) return true;
    if (optEl.getAttribute("aria-checked") === "true") return true;

    const numEl = optEl.querySelector(".num_option, .num_option_dx");
    if (numEl) {
      if (checkClasses.some((c) => numEl.classList.contains(c))) return true;
      const bg = parseRgba(window.getComputedStyle(numEl).backgroundColor || "");
      if (bg && bg.a >= 0.5 && bg.b > 170 && bg.b - bg.r > 45) {
        return true;
      }
    }

    const inp = optEl.querySelector("input[type='radio'], input[type='checkbox']");
    return Boolean(inp && inp.checked);
  }

  function dispatchRealClick(el, customX = null, customY = null) {
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const clientX = customX !== null ? customX : rect.left + Math.min(rect.width / 2, 24);
    const clientY = customY !== null ? customY : rect.top + rect.height / 2;

    const eventOpts = {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX,
      clientY
    };

    el.dispatchEvent(new PointerEvent("pointerdown", eventOpts));
    el.dispatchEvent(new MouseEvent("mouseover", eventOpts));
    el.dispatchEvent(new MouseEvent("mousemove", eventOpts));
    el.dispatchEvent(new MouseEvent("mousedown", eventOpts));
    el.dispatchEvent(new PointerEvent("pointerup", eventOpts));
    el.dispatchEvent(new MouseEvent("mouseup", eventOpts));
    el.dispatchEvent(new MouseEvent("click", eventOpts));
  }

  function simulateMouseClick(targetEl, customX = null, customY = null) {
    if (!targetEl) return;
    try {
      targetEl.scrollIntoView({ behavior: "instant", block: "center" });
    } catch (e) {}

    const clickableEl =
      targetEl.querySelector(
        ".num_option, .num_option_dx, input[type='radio'], input[type='checkbox'], label, a"
      ) || targetEl;

    dispatchRealClick(clickableEl, customX, customY);
  }

  function writeIntoBlankSlot(slotContainer, text) {
    if (!slotContainer) return "";
    const answerStr = cleanBlankAnswerText(text);
    const htmlStr = `<p>${escapeHtml(answerStr)}</p>`;

    try {
      slotContainer.scrollIntoView({ behavior: "instant", block: "center" });
    } catch (e) {}

    const iframe =
      slotContainer.tagName === "IFRAME"
        ? slotContainer
        : slotContainer.querySelector("iframe");

    let hiddenTextarea =
      slotContainer.tagName === "TEXTAREA"
        ? slotContainer
        : slotContainer.querySelector("textarea[name^='answer'], textarea.blankInp, textarea");

    if (
      !hiddenTextarea &&
      slotContainer.parentElement &&
      slotContainer.parentElement.querySelectorAll(".edui-editor, iframe").length <= 1
    ) {
      hiddenTextarea = slotContainer.parentElement.querySelector(
        "textarea[name^='answer'], textarea.blankInp"
      );
    }

    const eduiEl = slotContainer.querySelector(".edui-editor");
    const editorId =
      hiddenTextarea?.id ||
      eduiEl?.parentElement?.id ||
      "";
    const containerId = eduiEl?.id || "";
    const textareaName = hiddenTextarea?.name || "";
    const iframeId = iframe?.id || "";

    const dispatchUeSync = () => {
      if (editorId || containerId || textareaName || iframeId) {
        window.dispatchEvent(
          new CustomEvent("CX_SET_UE_CONTENT", {
            detail: { editorId, containerId, textareaName, iframeId, html: htmlStr }
          })
        );
      }
    };

    if (iframe && iframe.contentDocument && iframe.contentDocument.body) {
      const body = iframe.contentDocument.body;
      const win = iframe.contentWindow;

      if (win) win.focus();
      body.focus();
      body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      body.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      body.dispatchEvent(new MouseEvent("click", { bubbles: true }));

      body.innerHTML = htmlStr;

      if (hiddenTextarea) {
        hiddenTextarea.value = htmlStr;
        hiddenTextarea.dispatchEvent(new Event("input", { bubbles: true }));
        hiddenTextarea.dispatchEvent(new Event("change", { bubbles: true }));
      }

      body.dispatchEvent(new Event("input", { bubbles: true }));
      body.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: "a" }));
      body.dispatchEvent(new Event("blur", { bubbles: true }));
      if (win) {
        win.dispatchEvent(new Event("blur"));
        win.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
      }

      dispatchUeSync();
      return answerStr;
    }

    const inputEl = ["INPUT", "TEXTAREA"].includes(slotContainer.tagName)
      ? slotContainer
      : slotContainer.querySelector(
          "input:not([type='hidden']):not([type='radio']):not([type='checkbox']), textarea, [contenteditable='true']"
        );

    if (inputEl) {
      inputEl.focus();
      inputEl.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      if (inputEl.isContentEditable) {
        inputEl.innerText = answerStr;
      } else {
        inputEl.value = answerStr;
      }
      inputEl.dispatchEvent(new Event("input", { bubbles: true }));
      inputEl.dispatchEvent(new Event("change", { bubbles: true }));
      inputEl.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
      inputEl.dispatchEvent(new Event("blur", { bubbles: true }));
    }

    dispatchUeSync();
    return answerStr;
  }

  function readBlankSlotValue(slotContainer) {
    if (!slotContainer) return "";
    const fr =
      slotContainer.tagName === "IFRAME"
        ? slotContainer
        : slotContainer.querySelector("iframe");
    if (fr?.contentDocument?.body) {
      return fr.contentDocument.body.innerText.replace(/\s+/g, " ").trim();
    }
    const inp = ["INPUT", "TEXTAREA"].includes(slotContainer.tagName)
      ? slotContainer
      : slotContainer.querySelector(
          "input:not([type='hidden']), textarea, [contenteditable='true']"
        );
    if (!inp) return "";
    return ((inp.isContentEditable ? inp.innerText : inp.value) || "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function isQuestionAnsweredOnPage(qBlock, qData) {
    if (!qBlock || !qData) return true;
    if (qData.options && qData.options.length > 0) {
      const optEls = Array.from(qBlock.querySelectorAll("[data-ai-letter]"));
      return optEls.some((el) => isOptionAlreadySelected(el));
    }
    if (qData.blanks && qData.blanks.length > 0) {
      return qData.blanks.every((b) => {
        const slot = blankElementMap.get(b.blank_id);
        return !slot || readBlankSlotValue(slot).length > 0;
      });
    }
    return true;
  }

  function readCurrentAnswerSnapshot(qBlock, qData) {
    if (!qBlock || !qData) return {};
    if (qData.options && qData.options.length > 0) {
      const selected = Array.from(qBlock.querySelectorAll("[data-ai-letter]"))
        .filter((el) => isOptionAlreadySelected(el))
        .map((el) => ({
          letter: el.getAttribute("data-ai-letter") || "",
          text: el.getAttribute("data-ai-text") || ""
        }));
      return {
        current_letters: selected.map((s) => s.letter),
        current_texts: selected.map((s) => s.text)
      };
    }
    const blanksVal = (qData.blanks || []).map((b) => ({
      blank_id: b.blank_id,
      value: readBlankSlotValue(blankElementMap.get(b.blank_id))
    }));
    return { current_blanks: blanksVal };
  }

  // ---------- 2.1 离屏高清 Canvas 渲染 + 过滤隐形干扰字 + 视觉 OCR 破解 ----------
  const OCR_DECRYPT_SYSTEM_PROMPT = `
你是一个高精度的中文考题文字转录专家（纯 OCR，不要答题）。
图片中是使用清晰黑体渲染的考题（每题带有蓝色标签如 [q_0 题干] 以及选项标签 [A]、[B]、[C]、[D]）。
请**逐字准确识别并转录**图片中呈现的真实中文文字：
- 特别留意否定词（如“不”“非”“错误”“不属于”“不包括”）以及数字、年份和专有名词，严禁漏字或脑补。
- 保持每个 q_id 和每个选项 letter 与图片标签完全一致。

严格返回纯 JSON，不要包含 Markdown 标记或多余解释：
{
  "questions": [
    {
      "q_id": "q_0",
      "title": "1 【单选题】 根据法律规定，军人退出现役的时间为（ ）。",
      "options": [
        {"letter": "A", "text": "办理退役手续之日"},
        {"letter": "B", "text": "部队下达退出现役命令之日"}
      ]
    }
  ]
}
`;

  function hasFontEncryptionInBlock(block) {
    if (!block) return false;
    if (block.classList.contains("font-cxsecret")) return true;
    if (block.querySelector(".font-cxsecret")) return true;
    const ff = (window.getComputedStyle(block).fontFamily || "").toLowerCase();
    return ff.includes("cxsecret");
  }

  function loadOcrCache(cacheStorageKey) {
    try {
      const raw = sessionStorage.getItem(cacheStorageKey);
      return raw ? JSON.parse(raw) : {};
    } catch (e) {
      return {};
    }
  }

  function saveOcrCache(cacheStorageKey, cacheObj) {
    try {
      sessionStorage.setItem(cacheStorageKey, JSON.stringify(cacheObj));
    } catch (e) {}
  }

  function makeQuestionRawSig(q) {
    const optSig = (q.options || []).map((o) => `${o.letter}:${o.text.slice(0, 8)}`).join("|");
    return `v39_${q.q_id}_${(q.title || "").slice(0, 24)}_${optSig.slice(0, 40)}`;
  }

  function applyDecryptedEntryToQuestion(q, hit) {
    if (!hit) return;
    if (hit.title && String(hit.title).trim().length > 2) {
      q.title = stripInvisibleUnicode(hit.title).replace(/\s+/g, " ").trim();
    }

    const domRef = questionDomMap.get(q.q_id);
    if (hit.options && q.options.length > 0) {
      const hitOptsArr = Array.isArray(hit.options)
        ? hit.options
        : Object.entries(hit.options).map(([letter, text]) => ({ letter, text }));

      q.options.forEach((optObj, oIdx) => {
        const hitOpt =
          hitOptsArr.find(
            (ho) =>
              String(ho.letter || "")
                .trim()
                .toUpperCase() === optObj.letter
          ) || hitOptsArr[oIdx];

        if (hitOpt && hitOpt.text) {
          const cleanText = stripInvisibleUnicode(hitOpt.text).replace(/\s+/g, " ").trim();
          optObj.text = cleanText;
          const optEl = domRef?.optionEls?.[oIdx];
          if (optEl) {
            optEl.setAttribute("data-ai-text", cleanText);
          }
        }
      });
    }

    if (domRef?.block) {
      q.type_hint = detectQuestionTypeHint(domRef.block, q.title, q.options, q.blanks);
    }
  }

  function collectStyledTextRuns(rootEl, skipSelector = "", stats = null) {
    if (!rootEl) return [];
    const runs = [];
    const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, null);
    let node;
    while ((node = walker.nextNode())) {
      const parent = node.parentElement;
      if (!parent) continue;
      if (parent.closest("script, style, noscript")) continue;
      if (skipSelector && parent.closest(skipSelector)) continue;

      const originalVal = node.nodeValue || "";
      if (!originalVal.trim()) continue;

      // 核心升级：过滤所有隐形干扰字符节点（font-size:0 / 透明 / 白字 / 零宽高 / 移出屏幕）
      if (hasHiddenDecoyAncestor(parent, rootEl)) {
        if (stats) stats.filteredDecoyNodes += 1;
        continue;
      }

      const raw = stripInvisibleUnicode(originalVal).replace(/\s+/g, " ");
      if (!raw.trim()) {
        if (stats) stats.filteredDecoyNodes += 1;
        continue;
      }

      const style = window.getComputedStyle(parent);
      runs.push({
        text: raw,
        fontFamily: style.fontFamily || '"Microsoft YaHei", sans-serif'
      });
    }
    return runs;
  }

  async function renderQuestionsBatchToDataUrl(batch) {
    if (document.fonts) {
      try {
        await document.fonts.ready;
        await document.fonts.load('26px "font-cxsecret"').catch(() => {});
      } catch (e) {}
    }

    // 提升画布清晰度（1040px 宽 + 26px 字号），降低 OCR 误认率
    const canvasWidth = 1040;
    const padX = 28;
    const padY = 26;
    const maxRight = canvasWidth - padX;
    const fontSize = 26;
    const lineHeight = 40;
    const decoyStats = { filteredDecoyNodes: 0 };

    const drawItems = [];
    for (const q of batch) {
      const domRef = questionDomMap.get(q.q_id);
      if (!domRef) continue;

      const titleRuns = domRef.titleEl
        ? collectStyledTextRuns(domRef.titleEl, "", decoyStats)
        : collectStyledTextRuns(
            domRef.block,
            ".answerBg, .Zy_ulTop, .stem_answer, .edui-editor, .sub_que, textarea, input",
            decoyStats
          );

      drawItems.push({
        type: "title",
        prefix: `[${q.q_id} 题干] `,
        prefixColor: "#1d4ed8",
        runs: titleRuns.length > 0 ? titleRuns : [{ text: q.title, fontFamily: "sans-serif" }]
      });

      domRef.optionEls.forEach((optEl) => {
        const letter = optEl.getAttribute("data-ai-letter") || "";
        const textNodeRoot = optEl.querySelector(".answer_p, .fl.answer_p, p") || optEl;
        const optRuns = collectStyledTextRuns(
          textNodeRoot,
          ".num_option, .num_option_dx",
          decoyStats
        );
        drawItems.push({
          type: "option",
          prefix: `  [${letter}] `,
          prefixColor: "#0f766e",
          runs:
            optRuns.length > 0
              ? optRuns
              : [{ text: optEl.getAttribute("data-ai-text") || "", fontFamily: "sans-serif" }]
        });
      });

      if (q.blanks && q.blanks.length > 0) {
        drawItems.push({
          type: "meta",
          prefix: `  [填空位: 共${q.blanks.length}空]`,
          prefixColor: "#b45309",
          runs: []
        });
      }

      drawItems.push({ type: "divider" });
    }

    if (decoyStats.filteredDecoyNodes > 0) {
      addLog(
        "OCR",
        `离屏绘制已自动过滤 ${decoyStats.filteredDecoyNodes} 个隐形防爬干扰字符节点`
      );
    }

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");

    const layoutAndDraw = (shouldDraw) => {
      let y = padY + fontSize;
      for (const item of drawItems) {
        if (item.type === "divider") {
          if (shouldDraw) {
            ctx.strokeStyle = "#cbd5e1";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(padX, y - 16);
            ctx.lineTo(maxRight, y - 16);
            ctx.stroke();
          }
          y += 16;
          continue;
        }

        let x = padX;
        const indentX = item.type === "option" ? padX + 48 : padX + 22;

        ctx.font = `bold ${fontSize}px "Microsoft YaHei", sans-serif`;
        if (shouldDraw) {
          ctx.fillStyle = item.prefixColor || "#1d4ed8";
          ctx.fillText(item.prefix, x, y);
        }
        x += ctx.measureText(item.prefix).width;

        for (const run of item.runs) {
          ctx.font = `${fontSize}px ${run.fontFamily}`;
          if (shouldDraw) ctx.fillStyle = "#000000";

          for (const ch of run.text) {
            const w = ctx.measureText(ch).width;
            if (x + w > maxRight) {
              x = indentX;
              y += lineHeight;
            }
            if (shouldDraw) {
              ctx.fillText(ch, x, y);
            }
            x += w;
          }
        }
        y += lineHeight + (item.type === "title" ? 8 : 3);
      }
      return y + padY;
    };

    canvas.width = canvasWidth;
    canvas.height = 100;
    const totalHeight = Math.max(180, Math.ceil(layoutAndDraw(false)));

    canvas.width = canvasWidth;
    canvas.height = totalHeight;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    layoutAndDraw(true);

    return canvas.toDataURL("image/png");
  }

  async function decryptEncryptedQuestionsViaCanvas(questions, reportStatus, isManual) {
    const encryptedList = questions.filter((q) => q._isEncrypted);
    if (encryptedList.length === 0) return true;

    const workIdToken = location.search.match(/workId=\d+/i)?.[0] || "page";
    const cacheStorageKey = `cx_ocr_cache_v39_${location.pathname}_${workIdToken}`;
    const ocrCache = loadOcrCache(cacheStorageKey);

    const needOcrList = [];
    let reusedCount = 0;

    for (const q of encryptedList) {
      const sig = makeQuestionRawSig(q);
      q._rawSig = sig;
      if (ocrCache[sig]) {
        applyDecryptedEntryToQuestion(q, ocrCache[sig]);
        reusedCount += 1;
      } else {
        needOcrList.push(q);
      }
    }

    if (reusedCount > 0) {
      addLog("WORK", `命中本地明文缓存 ${reusedCount} 题，跳过重复视觉 OCR 节省额度`);
    }
    if (needOcrList.length === 0) return true;

    addLog(
      "WORK",
      `检测到 ${needOcrList.length} 道超星字体加密题 (.font-cxsecret)，启动高清去噪 Canvas + 视觉还原明文`
    );

    const ocrBatchSize = 2;
    for (let i = 0; i < needOcrList.length; i += ocrBatchSize) {
      if (embeddedWorkAbort) return false;
      const batch = needOcrList.slice(i, i + ocrBatchSize);
      const endNum = Math.min(i + ocrBatchSize, needOcrList.length);
      if (typeof reportStatus === "function") {
        reportStatus(`视觉还原加密字体 第${i + 1}-${endNum}/${needOcrList.length}题...`, isManual);
      }

      const dataUrl = await renderQuestionsBatchToDataUrl(batch);
      const aiRes = await chrome.runtime.sendMessage({
        action: "CALL_AI",
        payload: {
          preferVision: true,
          messages: [
            { role: "system", content: OCR_DECRYPT_SYSTEM_PROMPT },
            {
              role: "user",
              content: [
                {
                  type: "text",
                  text: "请逐字准确转录图片中所有题目的题干和选项真实中文文字，严格返回 JSON。"
                },
                {
                  type: "image_url",
                  image_url: { url: dataUrl }
                }
              ]
            }
          ]
        }
      });

      if (aiRes?.error) {
        throw new Error(aiRes.error);
      }

      const transcribed = Array.isArray(aiRes?.data?.questions) ? aiRes.data.questions : [];
      batch.forEach((q, idx) => {
        const hit = transcribed.find((t) => t.q_id === q.q_id) || transcribed[idx];
        if (!hit) return;

        applyDecryptedEntryToQuestion(q, hit);

        if (q._rawSig) {
          ocrCache[q._rawSig] = {
            title: q.title,
            options: q.options.map((o) => ({ letter: o.letter, text: o.text }))
          };
          saveOcrCache(cacheStorageKey, ocrCache);
        }

        addLog("WORK", `明文还原成功 ${q.q_id}: 「${q.title.slice(0, 26)}...」`);
      });
    }

    return true;
  }

  const VISION_SYSTEM_PROMPT = `
你是一个精准的网页自动化视觉助手。请分析当前浏览器可视区域的作业截图（超星学习通）：
1. 仅识别当前屏幕中【完整显示】出题干和所有选项/输入框的题目（被上下边缘截断一半的题目请忽略，等翻页后再答）。
2. 判断题型（single: 单选, multiple: 多选, judge: 判断, text: 填空/简答）。
3. 推理正确答案，并找出需要鼠标点击的目标坐标：
   - 选择题/判断题：返回对应选项字母圆圈（如 A、B、C、D）的中心坐标。
   - 填空题/简答题：如果有多个空（如第1空、第2空），必须在 click_targets 中按顺序为【每一个空】分别返回其输入框中心坐标及对应的 "text" 字段。
4. 坐标必须使用【0到1000的归一化整数坐标】表示：[x, y]，左上角为 [0, 0]，右下角为 [1000, 1000]。

严格返回纯 JSON：
{
  "questions": [
    {
      "q_num": "1",
      "type": "single",
      "answer": "A",
      "click_targets": [{"label": "A", "coord": [182, 345], "text": ""}]
    }
  ]
}
`;

  function normToClientXY(nx, ny) {
    return [(nx / 1000) * window.innerWidth, (ny / 1000) * window.innerHeight];
  }

  async function runVisionStep() {
    updateHud("正在截取当前屏幕...", "work");
    setHudVisible(false);
    await sleep(180);

    const capRes = await chrome.runtime.sendMessage({ action: "CAPTURE_TAB" });
    setHudVisible(true);

    if (capRes.error) {
      throw new Error("屏幕截图失败: " + capRes.error);
    }

    updateHud("正在调用视觉 AI 识别题目与坐标...", "work");
    const aiRes = await chrome.runtime.sendMessage({
      action: "CALL_AI",
      payload: {
        preferVision: true,
        messages: [
          { role: "system", content: VISION_SYSTEM_PROMPT },
          {
            role: "user",
            content: [
              { type: "text", text: "请识别当前屏幕中的所有完整题目，给出正确答案及精确点击坐标。" },
              { type: "image_url", image_url: { url: capRes.dataUrl } }
            ]
          }
        ]
      }
    });

    if (aiRes.error) throw new Error(aiRes.error);

    const questions = aiRes.data?.questions || [];
    for (const q of questions) {
      if (!isWorkRunning) break;
      const qNum = String(q.q_num);
      if (answeredSet.has(qNum)) continue;

      updateHud(`正在作答 第 ${qNum} 题 -> ${q.answer}`, "work");
      const targets = q.click_targets || [];

      if (q.type === "text") {
        for (const t of targets) {
          const [cx, cy] = normToClientXY(t.coord[0], t.coord[1]);
          const hitEl = document.elementFromPoint(cx, cy);
          let slotContainer = hitEl;
          while (
            slotContainer &&
            slotContainer.parentElement &&
            slotContainer.parentElement.querySelectorAll(".edui-editor").length === 1
          ) {
            slotContainer = slotContainer.parentElement;
          }
          writeIntoBlankSlot(slotContainer, t.text || q.answer);
          await sleep(300);
        }
      } else {
        for (const t of targets) {
          const [cx, cy] = normToClientXY(t.coord[0], t.coord[1]);
          const el = document.elementFromPoint(cx, cy);
          simulateMouseClick(el, cx, cy);
          await sleep(250);
        }
      }
      answeredSet.add(qNum);
      await sleep(300);
    }
  }

  const DOM_SYSTEM_PROMPT = `
你是一位精通中国高校标准教材（马工程、普通高校军事课教学大纲、思政与现行中国法律法规）的严谨阅卷专家。
我会提供【课程/章节参考资料】以及待作答题目列表（每题含 q_id、明确题型 type_hint、题干 title、选项 options[{letter, text}]、填空位 blanks）。

请严格遵循以下答题规则：
1. **优先对照本节参考资料与最新现行法规**：若参考资料中出现教材原话、法律条文或固定搭配（如“基础/根本/核心/关键/龙头”的区别），务必严格以原话为准；涉及《国防教育法》《兵役法》《国防法》等法规时，注意辨析最新修订条文与旧法差异。
2. **强制先逐项排除再下结论**：必须先在 "option_check" 中逐一判断每个选项（A/B/C/D）的正误及依据，再写入 "reason" 与最终答案，严禁凭直觉盲猜；特别留意否定词（“不”“非”“错误”“不属于”“不包括”）。
3. **严格服从 type_hint 题型与格式约束**：
   - single（单选题）：只选 1 个最符合中国高校标准教材或现行法条表述的选项。
   - multiple（多选题）：逐一核对每个选项正误，避免漏选或多选。
   - judge（判断题）：仔细识别绝对化词汇、时间错误或概念偷换，返回对应选项的 letter（如 ["A"] 或 ["B"]）与 text（如 ["对"] 或 ["错"]）。
   - text（填空/简答题）：按顺序为 blanks 中的每个 blank_id 填写最精炼标准的教材原词，必须以 {"blank_id": "原blank_id", "value": "答案"} 对象数组放入 "blank_answers"；严格注意题干语境要求的数字格式（中文数字如“二年/三年”还是阿拉伯数字，日期/法律全称等），不要带“答案：”、序号或末尾多余句号。
4. 选择题/判断题必须同时输出完全对应的 "answer_letters" 和 "answer_texts"（直接摘抄 options 中的 letter 和完整 text），便于前端双重校对防错位。

严格输出纯 JSON，不要包含 Markdown 标记：
{
  "answers": [
    {
      "q_id": "q_0",
      "type": "single",
      "option_check": "A错（非高等教育专属）；B错（非素质教育定位）；C错（非义务教育定位）；D对（依据《国防教育法》，学校国防教育是全民国防教育的基础）",
      "reason": "学校国防教育在全民国防教育中具有基础性地位。",
      "answer_letters": ["D"],
      "answer_texts": ["全民国防教育"],
      "blank_answers": []
    },
    {
      "q_id": "q_1",
      "type": "text",
      "option_check": "",
      "reason": "AUKUS 三边安全伙伴关系成员国为美国、英国和澳大利亚。",
      "answer_letters": [],
      "answer_texts": [],
      "blank_answers": [
        {"blank_id": "q_1_blank_0", "value": "澳大利亚"}
      ]
    }
  ]
}
`;

  const ARBITRATION_SYSTEM_PROMPT = `
你是一位最高级别的高校考题终审仲裁专家。
同一批题目经过了两轮完全独立的盲审作答，但在以下题目上【方案一 (candidate_1)】与【方案二 (candidate_2)】产生了分歧。
请你严格依据提供的课程参考资料、中国高校标准教材原话和最新现行法律条文，逐一审视两个候选方案的推理依据，识别其中偷换概念、套用旧法条、漏看否定词或多选漏选/多选的错误，裁决出唯一最准确的最终答案。

要求：
1. 必须对分歧列表中的每一道题都给出最终裁决结果，放入 "corrections" 数组。
2. 选择题/判断题必须同时输出完全对应的 "answer_letters" 和 "answer_texts"（直接摘抄 options 原文）。
3. 填空/简答题必须在 "blank_answers" 中输出 [{"blank_id": "...", "value": "..."}] 对象数组。

严格输出纯 JSON，不要包含 Markdown 标记：
{
  "corrections": [
    {
      "q_id": "q_1",
      "type": "single",
      "reason": "裁决采纳方案二：依据法条原文，方案一混淆了主体范围。",
      "answer_letters": ["D"],
      "answer_texts": ["选项D原文"],
      "blank_answers": []
    },
    {
      "q_id": "q_2",
      "type": "text",
      "reason": "裁决采纳方案一：更符合教材标准表述。",
      "answer_letters": [],
      "answer_texts": [],
      "blank_answers": [
        {"blank_id": "q_2_blank_0", "value": "澳大利亚"}
      ]
    }
  ]
}
`;

  function getQuestionBlocks() {
    const selectors = [".questionLi", ".singleQuesId", ".TiMu"];
    for (const sel of selectors) {
      const list = Array.from(document.querySelectorAll(sel));
      if (list.length > 0) {
        return list.filter(
          (el) => !list.some((other) => other !== el && other.contains(el))
        );
      }
    }
    return [];
  }

  function extractQuizContextTitle() {
    const el = document.querySelector(".mark_title, .zy_title, .workTitle, h2");
    const txt = el ? extractCleanVisibleText(el) : "";
    return txt.slice(0, 60);
  }

  function findQuestionTitleEl(block) {
    return block.querySelector(".mark_name, .Zy_TItle .clearfix, .Zy_TItle, .qtDetail, h3");
  }

  function extractQuestionTitle(block) {
    const titleEl = findQuestionTitleEl(block);
    if (titleEl) {
      return extractCleanVisibleText(titleEl);
    }
    return extractCleanVisibleText(
      block,
      ".answerBg, .Zy_ulTop, .stem_answer, .edui-editor, .sub_que, textarea, input"
    );
  }

  function extractOptionLetterAndText(optEl, fallbackIdx) {
    const numEl = optEl.querySelector(".num_option, .num_option_dx");
    const rawFull = extractCleanVisibleText(optEl);
    let letter = "";
    let text = "";

    if (numEl) {
      letter = numEl.innerText.replace(/[^A-Za-z对错]/g, "").trim().toUpperCase();
      const textEl = optEl.querySelector(".answer_p, .fl.answer_p, p");
      if (textEl) {
        text = extractCleanVisibleText(textEl, ".num_option, .num_option_dx");
      } else {
        text = rawFull.replace(new RegExp(`^${letter}[.、\\s:：]*`, "i"), "").trim();
      }
    } else {
      const m = rawFull.match(/^([A-H])[.、\s:：]+(.*)$/i);
      if (m) {
        letter = m[1].toUpperCase();
        text = m[2].trim();
      } else {
        letter = "ABCDEFGH"[fallbackIdx] || String(fallbackIdx + 1);
        text = rawFull;
      }
    }

    if (!letter) letter = "ABCDEFGH"[fallbackIdx] || String(fallbackIdx + 1);
    if (!text) text = rawFull;
    return { letter, text };
  }

  function detectQuestionTypeHint(block, titleText, options, blanks) {
    const hasOptions = Array.isArray(options) && options.length > 0;
    const hasBlanks = Array.isArray(blanks) && blanks.length > 0;

    const typeBadgeEl = block.querySelector(".colorShallow, .questionType, .type_tit");
    const prefixTagMatch = String(titleText || "").match(
      /^\s*(?:\d+\s*[.、:：]?\s*)?(?:[【\[（(]([^】\]）)]{1,20})[】\]）)]|(单选题|多选题|判断题|填空题|简答题|论述题|计算题|名词解释))/
    );
    const typeTagText = [
      typeBadgeEl ? extractCleanVisibleText(typeBadgeEl) : "",
      prefixTagMatch ? prefixTagMatch[1] || prefixTagMatch[2] || "" : ""
    ]
      .filter(Boolean)
      .join(" ");

    // 纯填空/简答题（有填空位且无选项）：直接判定为 text
    if (hasBlanks && !hasOptions) {
      return "text";
    }

    // 有选项的客观题：仅依据题型标签、控件类型或选项特征判断，避免题干正文含“论述/计算/判断/填空”等词导致误判
    if (hasOptions) {
      if (
        /多选/.test(typeTagText) ||
        block.querySelector(".multipleChoose, .num_option_dx, input[type='checkbox']")
      ) {
        return "multiple";
      }
      if (
        /判断/.test(typeTagText) ||
        (options.length === 2 &&
          options.every((o) =>
            /^(对|错|正确|错误|√|×|true|false)$/i.test(normalizeTextForMatch(o.text))
          ))
      ) {
        return "judge";
      }
      if (/单选/.test(typeTagText) || block.querySelector(".singleChoose, input[type='radio']")) {
        return "single";
      }
      if (options.length === 2 && options.every((o) => /对|错|正确|错误/.test(o.text))) {
        return "judge";
      }
      return "single";
    }

    // 无选项时的兜底判断（仅检查题型标签）
    if (/填空|简答|论述|计算|名词解释/.test(typeTagText)) {
      return "text";
    }
    if (/多选/.test(typeTagText)) return "multiple";
    if (/判断/.test(typeTagText)) return "judge";
    if (/单选/.test(typeTagText)) return "single";
    return "text";
  }

  function extractBlankSlots(block, qId) {
    const blanks = [];

    const editors = Array.from(block.querySelectorAll(".edui-editor"));
    if (editors.length > 0) {
      editors.forEach((ed, bIdx) => {
        const blankId = `${qId}_blank_${bIdx}`;
        let slotContainer = ed.parentElement || ed;
        while (
          slotContainer.parentElement &&
          slotContainer.parentElement !== block &&
          slotContainer.parentElement.querySelectorAll(".edui-editor").length === 1
        ) {
          slotContainer = slotContainer.parentElement;
        }
        blankElementMap.set(blankId, slotContainer);

        const labelEl = slotContainer.querySelector(".font14, .fl, span, label");
        const labelText = labelEl ? extractCleanVisibleText(labelEl) : `第${bIdx + 1}空`;
        blanks.push({
          blank_id: blankId,
          label: labelText.slice(0, 20) || `第${bIdx + 1}空`
        });
      });
      return blanks;
    }

    const iframes = Array.from(block.querySelectorAll("iframe"));
    if (iframes.length > 0) {
      iframes.forEach((fr, bIdx) => {
        const blankId = `${qId}_blank_${bIdx}`;
        const slotContainer =
          fr.closest(".sub_que, .divText, .Answer, .tiankong") || fr.parentElement || fr;
        blankElementMap.set(blankId, slotContainer);
        blanks.push({
          blank_id: blankId,
          label: `第${bIdx + 1}空`
        });
      });
      return blanks;
    }

    const inputs = Array.from(
      block.querySelectorAll(
        "input:not([type='hidden']):not([type='radio']):not([type='checkbox']), textarea, [contenteditable='true']"
      )
    ).filter((el) => isElementVisible(el));

    inputs.forEach((inp, bIdx) => {
      const blankId = `${qId}_blank_${bIdx}`;
      blankElementMap.set(blankId, inp);
      blanks.push({
        blank_id: blankId,
        label: inp.placeholder || `第${bIdx + 1}空`
      });
    });

    return blanks;
  }

  function extractQuestionDataList(onlyVisible = true, ignoreAnsweredSet = false) {
    const blocks = getQuestionBlocks();
    const result = [];

    blocks.forEach((block, idx) => {
      if (onlyVisible) {
        const rect = block.getBoundingClientRect();
        const isVisible = rect.bottom > 50 && rect.top < window.innerHeight - 20;
        if (!isVisible) return;
      }

      const qId = `q_${idx}`;
      block.setAttribute("data-ai-qid", qId);

      const titleEl = findQuestionTitleEl(block);
      const titleText = extractQuestionTitle(block);
      const dedupKey = qId;
      if (!ignoreAnsweredSet && answeredSet.has(dedupKey)) return;

      const rawOpts = Array.from(block.querySelectorAll(".answerBg, .Zy_ulTop li"));
      const optionEls =
        rawOpts.length > 0
          ? rawOpts
          : Array.from(block.querySelectorAll("label")).filter((lb) =>
              Boolean(lb.querySelector("input[type='radio'], input[type='checkbox']"))
            );

      const options = [];
      optionEls.forEach((optEl, oIdx) => {
        const { letter, text } = extractOptionLetterAndText(optEl, oIdx);
        optEl.setAttribute("data-ai-letter", letter);
        optEl.setAttribute("data-ai-text", text);
        options.push({ letter, text });
      });

      const blanks = extractBlankSlots(block, qId);
      const typeHint = detectQuestionTypeHint(block, titleText, options, blanks);
      const isEncrypted = hasFontEncryptionInBlock(block);

      if (options.length > 0 || blanks.length > 0) {
        questionDomMap.set(qId, { block, titleEl, optionEls });
        result.push({
          q_id: qId,
          type_hint: typeHint,
          title: titleText,
          options,
          blanks,
          _isEncrypted: isEncrypted
        });
      }
    });

    return result;
  }

  function toCleanAiPayload(questions) {
    return questions.map(({ q_id, type_hint, title, options, blanks }) => ({
      q_id,
      type_hint,
      title,
      options,
      blanks
    }));
  }

  function resolveTargetOptionElements(qBlock, ans, effectiveType) {
    const allOptEls = Array.from(qBlock.querySelectorAll("[data-ai-letter]"));
    const optionEntries = allOptEls.map((el) => ({
      el,
      letter: (el.getAttribute("data-ai-letter") || "").toUpperCase(),
      text: el.getAttribute("data-ai-text") || "",
      normText: normalizeTextForMatch(el.getAttribute("data-ai-text") || "")
    }));

    const desiredLetters = Array.isArray(ans.answer_letters)
      ? ans.answer_letters.map((x) => String(x || "").trim().toUpperCase()).filter(Boolean)
      : String(ans.display_ans || "")
          .toUpperCase()
          .match(/[A-H]|对|错/g) || [];

    const desiredTexts = Array.isArray(ans.answer_texts)
      ? ans.answer_texts.map((x) => String(x || "").trim()).filter(Boolean)
      : [];

    const findByText = (rawText) => {
      const norm = normalizeTextForMatch(rawText);
      if (!norm) return null;

      if (effectiveType === "judge" || /^(对|错|正确|错误|true|false)$/.test(norm)) {
        const isTrue = /^(对|正确|true|√)$/.test(norm);
        const isFalse = /^(错|错误|false|×)$/.test(norm);
        if (isTrue) {
          return optionEntries.find((o) => /^(对|正确|√)$/.test(o.normText)) || null;
        }
        if (isFalse) {
          return optionEntries.find((o) => /^(错|错误|×)$/.test(o.normText)) || null;
        }
      }

      return (
        optionEntries.find((o) => o.normText === norm) ||
        optionEntries.find(
          (o) => norm.length >= 2 && (o.normText.includes(norm) || norm.includes(o.normText))
        ) ||
        null
      );
    };

    const findByLetter = (tok) => {
      if (tok === "对" || tok === "正确") {
        return optionEntries.find((o) => /^(对|正确|√)$/.test(o.normText)) || null;
      }
      if (tok === "错" || tok === "错误") {
        return optionEntries.find((o) => /^(错|错误|×)$/.test(o.normText)) || null;
      }
      return optionEntries.find((o) => o.letter === tok) || null;
    };

    const targetEntries = [];
    const maxLen = Math.max(desiredLetters.length, desiredTexts.length);

    for (let i = 0; i < maxLen; i++) {
      const lTok = desiredLetters[i] || "";
      const tTok = desiredTexts[i] || "";

      const letterMatch = lTok ? findByLetter(lTok) : null;
      const textMatch = tTok ? findByText(tTok) : null;

      let chosen = null;
      if (letterMatch && textMatch) {
        if (letterMatch.el === textMatch.el) {
          chosen = letterMatch;
        } else {
          chosen = textMatch;
          addLog(
            "WORK",
            `[双锚定纠偏] ${ans.q_id}: AI字母=${lTok} 与文本「${tTok.slice(0, 12)}」冲突，按文本改点 ${textMatch.letter}`,
            "WARN"
          );
        }
      } else {
        chosen = textMatch || letterMatch;
      }

      if (chosen && !targetEntries.includes(chosen)) {
        targetEntries.push(chosen);
      }
    }

    if ((effectiveType === "single" || effectiveType === "judge") && targetEntries.length > 1) {
      targetEntries.splice(1);
    }

    return { allOptEls, targetEntries };
  }

  function extractNormalizedBlankPairs(ans, expectedBlanks = []) {
    const rawList = Array.isArray(ans?.blank_answers)
      ? ans.blank_answers
      : ans?.blank_answers && typeof ans.blank_answers === "object"
      ? Object.entries(ans.blank_answers).map(([k, v]) => ({ blank_id: k, value: v }))
      : [];

    const pairs = [];
    if (rawList.length > 0) {
      rawList.forEach((item, idx) => {
        if (typeof item === "string" || typeof item === "number") {
          const targetId = expectedBlanks[idx]?.blank_id;
          if (targetId && String(item).trim()) {
            pairs.push({ blank_id: targetId, value: String(item) });
          }
        } else if (item && typeof item === "object") {
          const val = item.value ?? item.answer ?? item.text ?? item.content ?? item.val ?? "";
          let targetId = item.blank_id || item.blankId || item.id || "";
          if (!blankElementMap.has(targetId)) {
            targetId = expectedBlanks[idx]?.blank_id || targetId;
          }
          if (targetId && String(val).trim()) {
            pairs.push({ blank_id: targetId, value: String(val) });
          }
        }
      });
    }

    if (pairs.length === 0 && Array.isArray(ans?.answer_texts) && ans.answer_texts.length > 0) {
      ans.answer_texts.forEach((txt, idx) => {
        const targetId = expectedBlanks[idx]?.blank_id;
        if (targetId && String(txt || "").trim()) {
          pairs.push({ blank_id: targetId, value: String(txt) });
        }
      });
    }

    if (pairs.length === 0 && expectedBlanks.length === 1) {
      const fallbackText = String(ans?.answer ?? ans?.display_ans ?? "").trim();
      if (fallbackText) {
        pairs.push({ blank_id: expectedBlanks[0].blank_id, value: fallbackText });
      }
    }

    return pairs;
  }

  async function applyAiAnswersList(answers, sourceQuestions, onProgress, options = {}) {
    const isReviewMode = Boolean(options.isReviewMode);
    const prefixTag = isReviewMode ? "[复核修正] " : "";

    for (const ans of answers) {
      const qBlock = document.querySelector(`[data-ai-qid="${ans.q_id}"]`);
      if (!qBlock) {
        addLog("WORK", `${prefixTag}未找到题目容器 ${ans.q_id}，可能 AI 返回了错误的 q_id`, "WARN");
        continue;
      }

      const matchedQ = sourceQuestions.find((item) => item.q_id === ans.q_id);
      const dedupKey = ans.q_id;
      if (!isReviewMode && answeredSet.has(dedupKey)) continue;

      if (typeof onProgress === "function") {
        onProgress(ans);
      }

      const effectiveType = matchedQ?.type_hint || ans.type || "single";
      const shortTitle = (matchedQ?.title || ans.q_id)
        .replace(/^\d+\s*[【\[（(]?[^】\]）)]*[】\]）)]?\s*/, "")
        .slice(0, 12);
      const briefReason = String(ans.reason || "").replace(/\s+/g, " ").slice(0, 36);

      const hasDomOptions = Array.isArray(matchedQ?.options) && matchedQ.options.length > 0;
      const hasDomBlanks = Array.isArray(matchedQ?.blanks) && matchedQ.blanks.length > 0;
      const isBlankMode = hasDomBlanks
        ? !hasDomOptions ||
          effectiveType === "text" ||
          (Array.isArray(ans.blank_answers) && ans.blank_answers.length > 0)
        : !hasDomOptions &&
          (effectiveType === "text" ||
            (Array.isArray(ans.blank_answers) && ans.blank_answers.length > 0));

      if (isBlankMode) {
        const normalizedPairs = extractNormalizedBlankPairs(ans, matchedQ?.blanks || []);
        const filledVals = [];
        for (const pair of normalizedPairs) {
          const slotContainer = blankElementMap.get(pair.blank_id);
          if (slotContainer) {
            const actualVal = writeIntoBlankSlot(slotContainer, pair.value);
            if (actualVal) filledVals.push(actualVal.slice(0, 18));
            await sleep(240);
          }
        }

        if (filledVals.length === 0) {
          addLog(
            "WORK",
            `${prefixTag}「${shortTitle}...」| AI填: 空（原始返回: ${JSON.stringify(
              ans.blank_answers ?? ans.answer_texts ?? ans.answer ?? ""
            ).slice(0, 80)}）`,
            "WARN"
          );
          continue;
        }

        addLog(
          "WORK",
          `${prefixTag}「${shortTitle}...」| AI填: ${filledVals.join(" / ")} | ${briefReason}`
        );
      } else {
        const { allOptEls, targetEntries } = resolveTargetOptionElements(
          qBlock,
          ans,
          effectiveType
        );

        const aiLetterDisp =
          (Array.isArray(ans.answer_letters) && ans.answer_letters.join("")) ||
          ans.display_ans ||
          "?";

        if (targetEntries.length === 0) {
          addLog(
            "WORK",
            `${prefixTag}「${shortTitle}...」| AI选:${aiLetterDisp} | 未匹配到有效选项，留待补答`,
            "WARN"
          );
          continue;
        }

        const targetElSet = new Set(targetEntries.map((t) => t.el));

        if (effectiveType === "multiple") {
          for (const optEl of allOptEls) {
            if (!targetElSet.has(optEl) && isOptionAlreadySelected(optEl)) {
              simulateMouseClick(optEl);
              await sleep(200);
            }
          }
        }

        for (const entry of targetEntries) {
          if (!isOptionAlreadySelected(entry.el)) {
            simulateMouseClick(entry.el);
            await sleep(240);
            if (!isOptionAlreadySelected(entry.el)) {
              try {
                entry.el.click();
              } catch (e) {}
              await sleep(200);
            }
          }
        }

        const actualSelected = allOptEls
          .filter((el) => isOptionAlreadySelected(el))
          .map((el) => {
            const l = el.getAttribute("data-ai-letter") || "";
            const t = (el.getAttribute("data-ai-text") || "").slice(0, 14);
            return `${l}.${t}`;
          });

        const verifiedOk = targetEntries.every((entry) => isOptionAlreadySelected(entry.el));
        addLog(
          "WORK",
          `${prefixTag}「${shortTitle}...」| AI选:${aiLetterDisp} | 实点:${
            actualSelected.join(", ") || "无"
          } (${verifiedOk ? "已确认" : "未生效"}) | ${briefReason}`,
          verifiedOk ? "INFO" : "WARN"
        );
      }

      answeredSet.add(dedupKey);
      await sleep(180);
    }
  }

  function normalizeSnapshotForCompare(q, snap, aiAns) {
    if (q.options && q.options.length > 0) {
      const round1 = (snap.current_letters || [])
        .map((x) => String(x || "").trim().toUpperCase())
        .filter(Boolean)
        .sort()
        .join(",");

      const qBlock = document.querySelector(`[data-ai-qid="${q.q_id}"]`);
      let round2Letters = [];
      if (qBlock && aiAns) {
        const { targetEntries } = resolveTargetOptionElements(qBlock, aiAns, q.type_hint || "single");
        round2Letters = targetEntries
          .map((t) => t.letter)
          .filter(Boolean)
          .sort();
      }
      if (round2Letters.length === 0 && Array.isArray(aiAns?.answer_letters)) {
        round2Letters = aiAns.answer_letters
          .map((x) => String(x || "").trim().toUpperCase())
          .filter(Boolean)
          .sort();
      }
      const round2 = round2Letters.join(",");
      return { same: Boolean(round1) && round1 === round2, round1, round2 };
    }

    const r1Blanks = (snap.current_blanks || []).map((b) => normalizeTextForMatch(b.value || ""));
    const r2Pairs = extractNormalizedBlankPairs(aiAns, q.blanks || []);
    const r2Map = new Map(
      r2Pairs.map((b) => [b.blank_id, normalizeTextForMatch(b.value || "")])
    );
    const r2Blanks = (q.blanks || []).map((b) => r2Map.get(b.blank_id) || "");
    const same =
      r1Blanks.length > 0 &&
      r1Blanks.length === r2Blanks.length &&
      r1Blanks.every((v, idx) => v && v === r2Blanks[idx]);
    return { same, round1: r1Blanks.join("|"), round2: r2Blanks.join("|") };
  }

  async function runDoubleCheckPass(
    allQuestions,
    contextInfo,
    reportStatus,
    isManual,
    firstRoundReasonMap = new Map()
  ) {
    const totalQ = allQuestions.length;
    if (totalQ === 0) return 0;

    addLog("WORK", `启动二轮独立盲审复核（共 ${totalQ} 题，隐藏一轮答案消除顺从偏见，仅对分歧题终审仲裁）`);
    let correctedTotal = 0;
    const disputedRecords = [];
    const blindBatchSize = totalQ <= 6 ? 1 : 2;

    for (let i = 0; i < totalQ; i += blindBatchSize) {
      if (embeddedWorkAbort) break;

      const slice = allQuestions.slice(i, i + blindBatchSize);
      const endNum = Math.min(i + blindBatchSize, totalQ);
      reportStatus(`二轮独立盲审 第${i + 1}-${endNum}/${totalQ}题...`, isManual);

      try {
        const blindPrompt = buildContextPrompt(slice, contextInfo);
        const aiRes = await chrome.runtime.sendMessage({
          action: "CALL_AI",
          payload: {
            allowWebSearch: true,
            temperature: 0.18,
            messages: [
              { role: "system", content: DOM_SYSTEM_PROMPT },
              { role: "user", content: blindPrompt }
            ]
          }
        });

        if (aiRes?.error) {
          addLog("WORK", `二轮盲审第 ${i + 1}-${endNum} 题接口异常，跳过该批: ${aiRes.error}`, "WARN");
          continue;
        }

        const blindAnswers = Array.isArray(aiRes?.data?.answers) ? aiRes.data.answers : [];
        for (const q of slice) {
          const qBlock = document.querySelector(`[data-ai-qid="${q.q_id}"]`);
          const snap = readCurrentAnswerSnapshot(qBlock, q);
          const blindAns = blindAnswers.find((a) => a.q_id === q.q_id);
          if (!blindAns) continue;

          const cmp = normalizeSnapshotForCompare(q, snap, blindAns);
          if (cmp.same) {
            addLog("WORK", `[盲审一致] ${q.q_id} 两轮均选 ${cmp.round1}，高置信度确认`);
          } else {
            addLog(
              "WORK",
              `[盲审分歧] ${q.q_id} 一轮=${cmp.round1 || "空"} vs 二轮=${cmp.round2 || "空"}，加入终审仲裁`,
              "WARN"
            );
            disputedRecords.push({
              q,
              snap,
              blindAns,
              round1Key: cmp.round1,
              round2Key: cmp.round2
            });
          }
        }
      } catch (err) {
        addLog("WORK", `二轮盲审异常: ${err.message}`, "WARN");
      }
    }

    if (embeddedWorkAbort || disputedRecords.length === 0) {
      addLog("WORK", `二轮独立盲审结束，无分歧项（全部一致通过）`);
      return 0;
    }

    addLog("WORK", `共发现 ${disputedRecords.length} 道分歧题，启动终审仲裁...`, "WARN");
    for (let i = 0; i < disputedRecords.length; i += 2) {
      if (embeddedWorkAbort) break;
      const chunk = disputedRecords.slice(i, i + 2);
      const qSlice = chunk.map((c) => c.q);
      reportStatus(`分歧终审仲裁 ${i + 1}-${Math.min(i + 2, disputedRecords.length)}/${disputedRecords.length}...`, isManual);

      const arbPayload = chunk.map(({ q, snap, blindAns }) => {
        const r1Meta = firstRoundReasonMap.get(q.q_id) || {};
        return {
          q_id: q.q_id,
          type_hint: q.type_hint,
          title: q.title,
          options: q.options,
          blanks: q.blanks,
          candidate_1: {
            ...snap,
            option_check: r1Meta.option_check || "",
            reason: r1Meta.reason || ""
          },
          candidate_2: {
            answer_letters: blindAns.answer_letters || [],
            answer_texts: blindAns.answer_texts || [],
            blank_answers: blindAns.blank_answers || [],
            option_check: blindAns.option_check || "",
            reason: blindAns.reason || ""
          }
        };
      });

      const relevantCtx = selectRelevantContext(contextInfo.lessonContext, qSlice, 2600);
      const arbParts = [];
      if (contextInfo.courseTitle) arbParts.push(`课程名称：${contextInfo.courseTitle}`);
      if (contextInfo.chapterTitle) arbParts.push(`当前章节：${contextInfo.chapterTitle}`);
      if (contextInfo.quizTitle) arbParts.push(`测验标题：${contextInfo.quizTitle}`);
      if (relevantCtx) arbParts.push(`本节教材/文档参考内容：\n${relevantCtx}`);
      arbParts.push(`请对以下分歧题目进行终审仲裁：\n${JSON.stringify(arbPayload)}`);

      try {
        const arbRes = await chrome.runtime.sendMessage({
          action: "CALL_AI",
          payload: {
            allowWebSearch: true,
            temperature: 0.05,
            messages: [
              { role: "system", content: ARBITRATION_SYSTEM_PROMPT },
              { role: "user", content: arbParts.join("\n") }
            ]
          }
        });

        if (arbRes?.error) {
          addLog("WORK", `终审仲裁接口异常: ${arbRes.error}`, "WARN");
          continue;
        }

        const corrections = Array.isArray(arbRes?.data?.corrections)
          ? arbRes.data.corrections
          : [];
        if (corrections.length > 0) {
          correctedTotal += corrections.length;
          await applyAiAnswersList(
            corrections,
            qSlice,
            (ans) => {
              const disp = ans.answer_letters?.join("") || "填空";
              reportStatus(`终审裁决 ${ans.q_id} -> ${disp}`, isManual);
            },
            { isReviewMode: true }
          );
        }
      } catch (err) {
        addLog("WORK", `终审仲裁异常: ${err.message}`, "WARN");
      }
    }

    addLog("WORK", `二轮盲审与终审仲裁结束，共处理 ${disputedRecords.length} 道分歧题（写入 ${correctedTotal} 题）`);
    return correctedTotal;
  }

  async function runDomStep() {
    updateHud("正在扫描当前屏幕题目...", "work");
    const visibleQuestions = extractQuestionDataList(true);
    if (visibleQuestions.length === 0) return;

    await decryptEncryptedQuestionsViaCanvas(
      visibleQuestions,
      (txt) => updateHud(txt, "work"),
      true
    );

    const quizTitle = extractQuizContextTitle();
    const cleanPayload = toCleanAiPayload(visibleQuestions);
    const userPrompt = quizTitle
      ? `测验背景：${quizTitle}\n题目列表：\n${JSON.stringify(cleanPayload)}`
      : JSON.stringify(cleanPayload);

    addLog("WORK", `扫描到 ${visibleQuestions.length} 道可见题目，请求 AI 推理`);
    updateHud(`正在请求 AI 推理 ${visibleQuestions.length} 道题目...`, "work");
    const aiRes = await chrome.runtime.sendMessage({
      action: "CALL_AI",
      payload: {
        allowWebSearch: true,
        messages: [
          { role: "system", content: DOM_SYSTEM_PROMPT },
          { role: "user", content: userPrompt }
        ]
      }
    });

    if (aiRes.error) throw new Error(aiRes.error);

    const answers = aiRes.data?.answers || [];
    await applyAiAnswersList(answers, visibleQuestions, (ans) => {
      const disp = ans.answer_letters?.join("") || "已填";
      updateHud(`正在写入答案 -> ${disp}`, "work");
    });
  }

  function extractChapterIdFromOnclick(onclickStr) {
    if (!onclickStr) return "";
    const str = String(onclickStr);
    const teacherMatch = str.match(/getTeacherAjax\s*\(([^)]+)\)/i);
    if (teacherMatch) {
      const args = teacherMatch[1]
        .split(",")
        .map((s) => s.replace(/['"\s]/g, ""));
      if (args[2] && /^\d+$/.test(args[2])) return args[2];
    }
    const toOldMatch = str.match(/toOld\s*\(([^)]+)\)/i);
    if (toOldMatch) {
      const args = toOldMatch[1]
        .split(",")
        .map((s) => s.replace(/['"\s]/g, ""));
      if (args[1] && /^\d+$/.test(args[1])) return args[1];
    }
    const kvMatch = str.match(/(?:chapterId|knowledgeid)\s*[:=]\s*['"]?(\d+)/i);
    if (kvMatch) return kvMatch[1];
    const tailMatch = str.match(/['"]?(\d{5,})['"]?\s*\)?\s*;?\s*$/);
    return tailMatch ? tailMatch[1] : "";
  }

  function getTopCourseMeta() {
    const courseEl = document.querySelector(".courseName, .header_title, .coursename, h1");
    const activeCatalogEl = document.querySelector(
      "#coursetree .posCatalog_active, .posCatalog_active, #coursetree .currents, .chapter_item.currents"
    );
    const chapterEl = document.querySelector(
      ".posCatalog_active .posCatalog_name, .currents a, .chapter_item.currents"
    );
    const courseTitle = (courseEl ? courseEl.innerText : document.title || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 40);
    const chapterTitle = (chapterEl ? chapterEl.innerText : "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 40);

    let chapterId = "";
    if (activeCatalogEl) {
      const idCandidates = [
        activeCatalogEl.id,
        activeCatalogEl.closest("[id^='cur']")?.id,
        activeCatalogEl.querySelector("[id^='cur']")?.id
      ];
      for (const rawId of idCandidates) {
        const m =
          String(rawId || "").match(/^cur(\d+)$/i) ||
          String(rawId || "").match(/(\d{5,})/);
        if (m) {
          chapterId = m[1];
          break;
        }
      }
      if (!chapterId) {
        const onclickEl =
          (activeCatalogEl.getAttribute("onclick") ? activeCatalogEl : null) ||
          activeCatalogEl.querySelector("[onclick]") ||
          activeCatalogEl.closest("[onclick]");
        if (onclickEl) {
          chapterId = extractChapterIdFromOnclick(onclickEl.getAttribute("onclick"));
        }
      }
    }
    if (!chapterId) {
      const chapterIdMatch = location.search.match(/[?&](?:chapterId|knowledgeid)=(\d+)/i);
      if (chapterIdMatch) chapterId = chapterIdMatch[1];
    }

    const chapterKey = chapterId ? `ch_${chapterId}` : `ch_${chapterTitle || "cur"}`;
    return { courseTitle, chapterTitle, chapterId, chapterKey };
  }

  async function startAutoAnswer(mode) {
    if (window.top !== window.self) return;
    const blocks = getQuestionBlocks();

    if (blocks.length === 0) {
      manualEmbeddedWorkAck = false;
      const courseMeta = getTopCourseMeta();
      const stored = await chrome.storage.local.get(["enableDoubleCheck"]);
      addLog("WORK", "顶层无题目，向嵌套测验框架发送单目标手动答题指令");
      updateHud("正在定位当前未完成的章节测验...", "work");
      document.querySelectorAll("iframe").forEach((fr) => {
        try {
          fr.contentWindow?.postMessage(
            {
              type: "CX_MANUAL_START_WORK",
              mode: mode || "dom",
              courseMeta,
              enableDoubleCheck: Boolean(stored.enableDoubleCheck)
            },
            "*"
          );
        } catch (e) {}
      });
      await sleep(1800);
      if (!manualEmbeddedWorkAck) {
        addLog("WORK", "未检测到可作答的作业或测验题目", "WARN");
        updateHud("未检测到作业题目，请确认已进入作答页面", null);
      }
      return;
    }

    if (isWorkRunning) return;
    isWorkRunning = true;
    answeredSet.clear();
    blankElementMap.clear();
    questionDomMap.clear();
    addLog("WORK", `启动独立作业作答（模式=${mode}，共 ${blocks.length} 题）`);

    try {
      if (window.scrollY < 80) {
        window.scrollTo({ top: 0, behavior: "instant" });
        await sleep(200);
      }

      let lastScrollY = -1;
      while (isWorkRunning) {
        if (mode === "vision") {
          await runVisionStep();
        } else {
          await runDomStep();
        }

        if (!isWorkRunning) break;

        const currentScrollY = window.scrollY;
        const reachedBottom =
          window.innerHeight + currentScrollY >= document.documentElement.scrollHeight - 10;

        if (reachedBottom || currentScrollY === lastScrollY) {
          break;
        }

        lastScrollY = currentScrollY;
        updateHud(`已完成 ${answeredSet.size}/${blocks.length} 题，正在向下滚动...`, "work");
        window.scrollBy({ top: window.innerHeight * 0.55, behavior: "smooth" });
        await sleep(1200);
      }

      if (isWorkRunning && mode !== "vision") {
        await sleep(350);
        const allQCheck = extractQuestionDataList(false, true);
        const missingQ = allQCheck.filter((q) => {
          const qBlock = document.querySelector(`[data-ai-qid="${q.q_id}"]`);
          return qBlock && !isQuestionAnsweredOnPage(qBlock, q);
        });
        if (missingQ.length > 0) {
          addLog("WORK", `独立作业复核发现 ${missingQ.length} 道漏题/未填题，自动补答一次`, "WARN");
          await decryptEncryptedQuestionsViaCanvas(missingQ, (txt) => updateHud(txt, "work"), true);
          const quizTitle = extractQuizContextTitle();
          for (const mq of missingQ) {
            answeredSet.delete(mq.q_id);
          }
          for (let i = 0; i < missingQ.length; i += 3) {
            if (!isWorkRunning) break;
            const retryBatch = missingQ.slice(i, i + 3);
            const cleanPayload = toCleanAiPayload(retryBatch);
            const userPrompt = quizTitle
              ? `测验背景：${quizTitle}\n题目列表：\n${JSON.stringify(cleanPayload)}`
              : JSON.stringify(cleanPayload);
            updateHud(`正在补答漏题 ${i + 1}-${Math.min(i + 3, missingQ.length)}/${missingQ.length}...`, "work");
            const aiRes = await chrome.runtime.sendMessage({
              action: "CALL_AI",
              payload: {
                allowWebSearch: true,
                messages: [
                  { role: "system", content: DOM_SYSTEM_PROMPT },
                  { role: "user", content: userPrompt }
                ]
              }
            });
            if (!aiRes?.error) {
              await applyAiAnswersList(aiRes.data?.answers || [], retryBatch, (ans) => {
                const disp = ans.answer_letters?.join("") || "已填";
                updateHud(`补答写入 -> ${disp}`, "work");
              });
            }
          }
        }
      }

      if (isWorkRunning && mode !== "vision") {
        const stored = await chrome.storage.local.get(["enableDoubleCheck"]);
        if (Boolean(stored.enableDoubleCheck)) {
          const allQ = extractQuestionDataList(false, true);
          await decryptEncryptedQuestionsViaCanvas(allQ, (txt) => updateHud(txt, "work"), true);
          const contextInfo = { quizTitle: extractQuizContextTitle() };
          await runDoubleCheckPass(
            allQ,
            contextInfo,
            (txt) => updateHud(txt, "work"),
            true
          );
        }
      }

      addLog("WORK", `独立作业作答结束，共完成 ${answeredSet.size}/${blocks.length} 题`);
      updateHud(
        `全部作答完成（共 ${answeredSet.size}/${blocks.length} 题），请核对后手动提交！`,
        null
      );
    } catch (err) {
      addLog("WORK", `独立作业运行中断: ${err.message}`, "ERROR");
      updateHud(`运行中断: ${err.message}`, null);
    } finally {
      isWorkRunning = false;
    }
  }

  window.__startCxAutoAnswer = startAutoAnswer;
  window.__stopCxAutoAnswer = () => {
    isWorkRunning = false;
    embeddedWorkAbort = true;
    if (window.top === window.self) {
      document.querySelectorAll("iframe").forEach((fr) => {
        try {
          fr.contentWindow?.postMessage({ type: "CX_MANUAL_STOP_WORK" }, "*");
        } catch (e) {}
      });
      addLog("WORK", "用户手动停止作答");
      updateHud("已停止作答", null);
    }
  };

  // =========================================================================
  // 第三部分：后台自动刷课 v3.9.2（SW双通道真绿标校验 + Failed to fetch熔断降级 + 防空转跳过调度）
  // =========================================================================
  let lastCardSignature = "";
  let cardEnterTime = Date.now();
  let lastAdvanceTime = 0;
  let isSolvingVideoQuiz = false;
  let isSolvingCaptcha = false;
  let captchaCooldownUntil = 0;
  let captchaFailCount = 0;
  let isVisualVerifying = false;
  let lastVisualCheckTime = 0;
  let visualCheckDisabledUntil = 0;
  let lastMediaReport = "";
  let activeJobIndexReported = -1;
  let activeJobTypeReported = "";
  let activeJobStartTime = Date.now();
  let docAtBottomTicks = 0;
  let noScrollDocTicks = 0;
  let docScrollingBusy = false;
  let docContainerLogged = false;
  let docTextCachedOnce = false;
  let docFrameEnterTime = Date.now();
  let docCurrentJobIdx = -1;
  let docStayTargetSec = 20;
  let cardsTextCachedKey = "";
  let lastTrackedActiveJobIndex = -1;
  let lastCardsJobListLogSig = "";

  // 服务端真绿标校验状态（防止假完成/进度回退，带网络异常降级与熔断）
  let serverVerifyState = "idle"; // idle | pending | passed | failed
  let serverVerifyLastTime = 0;
  let serverVerifyRetries = 0;
  let serverVerifyNetworkFails = 0;
  let serverVerifyLoginFails = 0;
  let topLoginProbePending = false;
  let topLoginProbeTimer = null;
  let serverVerifyBusyInCards = false;

  // 视频播完 100% 但未变绿时的补救重播计数
  let videoEndedTrackJob = -1;
  let videoEndedSince = 0;
  let videoReplayCount = 0;

  // 嵌套章节测验状态控制
  let embeddedWorkRunning = false;
  let embeddedWorkAbort = false;
  let embeddedWorkSubmitted = false;
  let embeddedWorkCooldownUntil = 0;
  let savedGuardLoggedOnce = false;
  let encNoVisionLoggedOnce = false;
  let authFailLoggedOnce = false;

  let lastJobSummary = {
    cardsReady: false,
    knowledgeid: "",
    total: 0,
    unfinished: 0,
    domUnfinished: 0,
    skippedCount: 0,
    activeJobIndex: -1,
    activeJobType: ""
  };

  const localDoneJobIndices = new Set();
  const localSkippedJobIndices = new Set();
  const serverUnpassedIds = new Set();
  let lastCardsFrameUrl = "";
  let lastActiveCardsIframeSrc = "";
  let catalogConflictCount = 0;
  let lastCatalogConflictTime = 0;

  function setCourseMarker(active) {
    if (active) {
      document.documentElement.setAttribute("data-cx-autocourse", "1");
    } else {
      document.documentElement.removeAttribute("data-cx-autocourse");
    }
  }

  function stopCourseLocal() {
    setCourseMarker(false);
    embeddedWorkAbort = true;
    topLoginProbePending = false;
    if (topLoginProbeTimer) {
      clearTimeout(topLoginProbeTimer);
      topLoginProbeTimer = null;
    }
    document.querySelectorAll("video, audio").forEach((m) => {
      m.dataset.cxAllowPause = "1";
    });
    document.querySelectorAll("iframe").forEach((fr) => {
      try {
        fr.contentWindow?.postMessage({ type: "CX_MANUAL_STOP_WORK" }, "*");
      } catch (e) {}
    });
    if (window.top === window.self) {
      updateHud("后台刷课已停止", null);
    }
  }

  function clearErrorCooldownLocksInFrame() {
    embeddedWorkCooldownUntil = 0;
    savedGuardLoggedOnce = false;
    encNoVisionLoggedOnce = false;
    authFailLoggedOnce = false;
    captchaCooldownUntil = 0;
    visualCheckDisabledUntil = 0;
    serverVerifyState = "idle";
    serverVerifyLastTime = 0;
    serverVerifyRetries = 0;
    serverVerifyNetworkFails = 0;
    serverVerifyLoginFails = 0;
    topLoginProbePending = false;
    if (topLoginProbeTimer) {
      clearTimeout(topLoginProbeTimer);
      topLoginProbeTimer = null;
    }
    localSkippedJobIndices.clear();
    try {
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const k = sessionStorage.key(i);
        if (k && (k.startsWith("cx_enc_pause_") || k.startsWith("cx_auth_pause_"))) {
          sessionStorage.removeItem(k);
        }
      }
    } catch (e) {}
  }

  // ---------- 3.1 精准验证码识别 ----------
  function captureImgElementToDataUrl(imgEl) {
    try {
      if (!imgEl || !imgEl.complete || !imgEl.naturalWidth) return null;
      const canvas = document.createElement("canvas");
      canvas.width = imgEl.naturalWidth * 2;
      canvas.height = imgEl.naturalHeight * 2;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(imgEl, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/png");
    } catch (e) {
      return null;
    }
  }

  async function detectAndSolveCaptchaInFrame() {
    if (isSolvingCaptcha) return true;
    if (Date.now() < captchaCooldownUntil) return false;

    const pageText = getPageTextWithoutPluginUi();
    const hasCaptchaPrompt =
      pageText.includes("请输入图片中的验证码") ||
      (pageText.includes("操作异常") && pageText.includes("验证码"));

    if (!hasCaptchaPrompt) {
      captchaFailCount = 0;
      return false;
    }

    const captchaInput = Array.from(
      document.querySelectorAll("input[type='text'], input:not([type])")
    ).find((inp) => {
      if (!isElementVisible(inp)) return false;
      const ph = (inp.placeholder || "").trim();
      const idNameCls = `${inp.id || ""} ${inp.name || ""} ${inp.className || ""}`.toLowerCase();
      if (ph.includes("搜索") || idNameCls.includes("search") || idNameCls.includes("keyword")) {
        return false;
      }
      return (
        ph.includes("验证码") ||
        /vercode|captcha|numcode|validatecode|ucode/i.test(idNameCls)
      );
    });

    if (!captchaInput) return false;

    const inputRect = captchaInput.getBoundingClientRect();
    const captchaImg = Array.from(document.querySelectorAll("img")).find((img) => {
      if (!isElementVisible(img)) return false;
      const srcId = `${img.src || ""} ${img.id || ""} ${img.className || ""}`.toLowerCase();
      const rect = img.getBoundingClientRect();
      const nearInput =
        Math.abs(rect.top - inputRect.top) < 60 &&
        rect.width >= 45 &&
        rect.width <= 260 &&
        rect.height >= 18 &&
        rect.height <= 100;
      return nearInput || /getvercode|numcode|captcha|verifycode/i.test(srcId);
    });

    if (!captchaImg) return false;

    const submitBtn = Array.from(
      document.querySelectorAll("button, input[type='submit'], input[type='button'], a")
    ).find(
      (el) =>
        isElementVisible(el) &&
        (el.innerText?.trim() === "提交" || el.value?.trim() === "提交")
    );

    isSolvingCaptcha = true;
    addLog("CAPTCHA", "命中真实【9010】图形验证码弹窗，准备调用视觉模型识别", "WARN");
    window.top.postMessage({ type: "CX_CAPTCHA_STATUS", active: true }, "*");

    try {
      let imageUrl = captureImgElementToDataUrl(captchaImg);
      if (!imageUrl) {
        const capRes = await chrome.runtime.sendMessage({ action: "CAPTURE_TAB" });
        if (capRes?.dataUrl) imageUrl = capRes.dataUrl;
      }
      if (!imageUrl) {
        captchaCooldownUntil = Date.now() + 15000;
        return true;
      }

      const aiRes = await chrome.runtime.sendMessage({
        action: "CALL_AI",
        payload: {
          preferVision: true,
          messages: [
            {
              role: "system",
              content:
                '你是高精度图形验证码识别助手。请仅识别图片中的英文或数字验证码（区分大小写），不要输出9010等提示编号。严格返回纯 JSON：{"code": "识别出的验证码"}'
            },
            {
              role: "user",
              content: [
                { type: "text", text: "请准确识别图片中的图形验证码字符，仅返回 JSON。" },
                { type: "image_url", image_url: { url: imageUrl } }
              ]
            }
          ]
        }
      });

      if (aiRes?.error) {
        captchaCooldownUntil = Date.now() + 30000;
        addLog(
          "CAPTCHA",
          `无法自动过验证码（已暂停30秒，请手动输入或配置视觉模型）: ${aiRes.error}`,
          "ERROR"
        );
        window.top.postMessage({ type: "CX_CAPTCHA_ERROR", message: aiRes.error }, "*");
        return true;
      }

      const code = String(aiRes?.data?.code || "").replace(/[^a-zA-Z0-9]/g, "").trim();
      if (code && code.length >= 3 && code.length <= 8) {
        addLog("CAPTCHA", `视觉识别结果="${code}"，正在填入验证码框并提交`);
        captchaInput.focus();
        captchaInput.value = code;
        captchaInput.dispatchEvent(new Event("input", { bubbles: true }));
        captchaInput.dispatchEvent(new Event("change", { bubbles: true }));
        captchaInput.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
        await sleep(350);

        if (submitBtn) submitBtn.click();
        await sleep(2500);

        if (isElementVisible(captchaInput)) {
          captchaFailCount += 1;
          if (captchaFailCount >= 3) {
            captchaCooldownUntil = Date.now() + 30000;
            addLog("CAPTCHA", "连续 3 次验证码提交未通过，暂停 30 秒等待人工处理", "WARN");
          } else {
            captchaCooldownUntil = Date.now() + 5000;
            try {
              captchaImg.click();
            } catch (e) {}
          }
        } else {
          captchaFailCount = 0;
          addLog("CAPTCHA", "验证码校验通过，恢复自动刷课");
        }
      } else {
        captchaCooldownUntil = Date.now() + 10000;
        addLog("CAPTCHA", `识别结果格式异常("${code}")，10秒后重试`, "WARN");
      }
      return true;
    } finally {
      isSolvingCaptcha = false;
      window.top.postMessage({ type: "CX_CAPTCHA_STATUS", active: false }, "*");
    }
  }

  // ---------- 3.2 视频内随堂弹窗 AI 自动答题 ----------
  async function handleVideoPopupQuiz(videoEl) {
    if (isSolvingVideoQuiz) return;
    const quizBox = document.querySelector(".ans-videoquiz, .tkTopic");
    if (!isElementVisible(quizBox)) return;

    const titleEl = quizBox.querySelector(".ans-videoquiz-title, .tkItem_title, h4, p");
    const optionEls = Array.from(quizBox.querySelectorAll("li, label")).filter((el) =>
      el.querySelector("input[type='radio'], input[type='checkbox']")
    );
    if (optionEls.length === 0) return;

    isSolvingVideoQuiz = true;
    addLog("VIDEO", "检测到视频随堂弹窗测验，请求 AI 解答");
    try {
      const qText = titleEl ? extractCleanVisibleText(titleEl) : "视频随堂测试题";
      const opts = optionEls.map((el, i) => ({
        idx: i,
        text: extractCleanVisibleText(el)
      }));

      let chosenIndices = [0];
      try {
        const aiRes = await chrome.runtime.sendMessage({
          action: "CALL_AI",
          payload: {
            allowWebSearch: true,
            messages: [
              {
                role: "system",
                content:
                  '你是严谨的高校课程答题助手，请先简要思考再返回纯 JSON：{"reason": "理由", "indices": [0]}，indices 为正确选项的下标数组。'
              },
              {
                role: "user",
                content: `题目：${qText}\n选项：${JSON.stringify(opts)}`
              }
            ]
          }
        });
        if (Array.isArray(aiRes?.data?.indices) && aiRes.data.indices.length > 0) {
          chosenIndices = aiRes.data.indices;
        }
      } catch (e) {}

      for (const idx of chosenIndices) {
        const targetLi = optionEls[idx];
        const inp = targetLi?.querySelector("input");
        if (inp && !inp.checked) {
          inp.click();
        } else if (targetLi) {
          targetLi.click();
        }
        await sleep(200);
      }

      const submitBtn = quizBox.querySelector(
        ".ans-videoquiz-submit, input[type='button'], button, a.btn"
      );
      if (submitBtn) submitBtn.click();
      addLog("VIDEO", `随堂弹窗已提交，选择下标=${JSON.stringify(chosenIndices)}`);
      await sleep(500);

      if (videoEl && videoEl.paused && !videoEl.ended) {
        videoEl.play().catch(() => {});
      }
    } finally {
      isSolvingVideoQuiz = false;
    }
  }

  // ---------- 3.3 嵌套章节测验作答 ----------
  function findQuizSubmitButton() {
    const prioritySelectors = [
      "#btnSubmit",
      ".btnSubmit",
      "a[onclick*='btnBlueSubmit']",
      "a[onclick*='submitWork']",
      "a[onclick*='form1submit']",
      "a[onclick*='submitCheckTimes']",
      "button[onclick*='submit']",
      ".zyBottom .jb_btn",
      ".subBtn"
    ];

    for (const sel of prioritySelectors) {
      const list = Array.from(document.querySelectorAll(sel));
      const matched = list.find((el) => {
        if (!isElementVisible(el)) return false;
        const txt = (el.innerText || el.value || "").replace(/\s+/g, "").trim();
        return !txt || /^(提交|提交作业|交卷|确认提交)$/.test(txt);
      });
      if (matched) return matched;
    }

    return (
      Array.from(
        document.querySelectorAll("a, button, input[type='button'], input[type='submit'], div.jb_btn")
      ).find((el) => {
        if (!isElementVisible(el)) return false;
        const txt = (el.innerText || el.value || "").replace(/\s+/g, "").trim();
        return /^(提交|提交作业|交卷)$/.test(txt);
      }) || null
    );
  }

  function findQuizSaveButton() {
    const candidates = Array.from(
      document.querySelectorAll(
        "a[onclick*='saveWork'], a[onclick*='noSubmit'], .saveBtn, a, button, input[type='button']"
      )
    );
    return (
      candidates.find((el) => {
        if (!isElementVisible(el)) return false;
        const txt = (el.innerText || el.value || "").replace(/\s+/g, "").trim();
        return txt === "暂时保存" || txt === "保存";
      }) || null
    );
  }

  function isEmbeddedWorkPage() {
    if (window.top === window.self) return false;
    const url = location.href.toLowerCase();
    return (
      url.includes("dohomework") ||
      url.includes("selectworkquestion") ||
      url.includes("/work/dowork") ||
      getQuestionBlocks().length > 0
    );
  }

  function isEmbeddedWorkAlreadySubmitted() {
    const url = location.href.toLowerCase();
    if (url.includes("selectworkquestionyipiyue")) return true;
    const bodyText = document.body?.innerText || "";
    const hasSubmitBtn = Boolean(findQuizSubmitButton());
    if (
      !hasSubmitBtn &&
      (bodyText.includes("待批阅") ||
        bodyText.includes("最终成绩") ||
        bodyText.includes("我的成绩") ||
        bodyText.includes("重新做题") ||
        bodyText.includes("已完成"))
    ) {
      return true;
    }
    return false;
  }

  function detectPassLimitBanner(parentPassLimitFlag) {
    if (parentPassLimitFlag) return true;
    const text = document.body?.innerText || "";
    return /未达到及格线|及格线|及格分|达标.*重做|低于.*分.*重做/.test(text);
  }

  function tryClickConfirmModalInCurrentDoc() {
    const directConfirmSelectors = [
      "#popok",
      ".popok",
      "#submitConfirm",
      ".confirmBtn",
      ".popbtn_yes",
      ".confirm_btn",
      ".layui-layer-btn0",
      "a[onclick*='submitWork']",
      "a[onclick*='form1submit']",
      "a[onclick*='confirmSubTest']",
      "button[onclick*='submitWork']",
      "button[onclick*='form1submit']"
    ];

    for (const sel of directConfirmSelectors) {
      const btn = Array.from(document.querySelectorAll(sel)).find((el) => {
        if (!isElementVisible(el)) return false;
        const txt = (el.innerText || el.value || "").replace(/\s+/g, "").trim();
        return /^(确定|确认|确认提交|提交|继续提交)$/.test(txt);
      });
      if (btn) {
        const txt = (btn.innerText || btn.value || "").trim();
        addLog("WORK", `命中确认弹窗按钮(direct): "${txt}"`);
        btn.click();
        return true;
      }
    }

    const modalRoots = Array.from(
      document.querySelectorAll(
        "#submitTest, #popDiv, .popDiv, .maskDiv, .confirmPop, .workTip, .popSetupShowHide, .el-message-box, .layui-layer, [role='dialog']"
      )
    ).filter((root) => isElementVisible(root));

    for (const root of modalRoots) {
      const btn = Array.from(
        root.querySelectorAll("a, button, input[type='button'], input[type='submit'], span")
      ).find((el) => {
        if (!isElementVisible(el)) return false;
        const txt = (el.innerText || el.value || "").replace(/\s+/g, "").trim();
        return /^(确定|确认|确认提交|继续提交)$/.test(txt);
      });
      if (btn) {
        const txt = (btn.innerText || btn.value || "").trim();
        addLog("WORK", `命中确认弹窗按钮(modal): "${txt}"`);
        btn.click();
        return true;
      }
    }

    const fallbackBtn = Array.from(
      document.querySelectorAll(".bluebtn, .jb_btn_92, .jb_btn")
    ).find((el) => {
      if (!isElementVisible(el)) return false;
      const txt = (el.innerText || el.value || "").replace(/\s+/g, "").trim();
      return /^(确定|确认|确认提交)$/.test(txt);
    });

    if (fallbackBtn) {
      const txt = (fallbackBtn.innerText || fallbackBtn.value || "").trim();
      addLog("WORK", `命中确认弹窗按钮(fallback): "${txt}"`);
      fallbackBtn.click();
      return true;
    }

    return false;
  }

  async function waitAndConfirmQuizModal() {
    for (let attempt = 1; attempt <= 6; attempt++) {
      await sleep(500);

      if (isEmbeddedWorkAlreadySubmitted()) {
        addLog("WORK", `第 ${attempt} 次轮询发现页面已进入已提交状态`);
        return true;
      }

      if (tryClickConfirmModalInCurrentDoc()) {
        return true;
      }

      try {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({ type: "CX_CLICK_CONFIRM_MODAL" }, "*");
        }
        if (window.top && window.top !== window && window.top !== window.parent) {
          window.top.postMessage({ type: "CX_CLICK_CONFIRM_MODAL" }, "*");
        }
      } catch (e) {}
    }
    return false;
  }

  function selectRelevantContext(fullText, batch, maxLen = 2600) {
    const text = String(fullText || "").trim();
    if (text.length <= maxLen) return text;

    const queryText = (batch || [])
      .map((q) => `${q.title || ""} ${(q.options || []).map((o) => o.text || "").join(" ")}`)
      .join(" ");
    const stopWords = /^(单选|多选|判断|填空|根据|以下|下列|关于|说法|正确|错误|属于|包括|我国|规定|应当|具有|可以|不是|哪项|哪些)$/;
    const keywords = Array.from(
      new Set(
        (queryText.match(/[\u4e00-\u9fa5]{2,6}/g) || []).filter((w) => !stopWords.test(w))
      )
    );

    const chunks = text.match(/[\s\S]{1,360}/g) || [text];
    const scored = chunks.map((chunk, idx) => {
      let score = 0;
      for (const kw of keywords) {
        if (chunk.includes(kw)) score += kw.length;
      }
      return { chunk, idx, score };
    });

    // 相关性高者优先，同分时优先保留最新（靠近当前测验）的片段
    scored.sort((a, b) => b.score - a.score || b.idx - a.idx);
    const picked = [];
    let len = 0;
    for (const item of scored) {
      if (len + item.chunk.length > maxLen) break;
      picked.push(item);
      len += item.chunk.length;
    }
    return picked
      .sort((a, b) => a.idx - b.idx)
      .map((p) => p.chunk)
      .join("\n");
  }

  function buildContextPrompt(batch, contextInfo) {
    const parts = [];
    if (contextInfo.courseTitle) parts.push(`课程名称：${contextInfo.courseTitle}`);
    if (contextInfo.chapterTitle) parts.push(`当前章节：${contextInfo.chapterTitle}`);
    if (contextInfo.quizTitle) parts.push(`测验标题：${contextInfo.quizTitle}`);
    if (contextInfo.lessonContext) {
      const focusedCtx = selectRelevantContext(contextInfo.lessonContext, batch, 2600);
      if (focusedCtx) {
        parts.push(`本节课程/文档参考资料（按题干关键词筛选）：\n${focusedCtx}`);
      }
    }
    parts.push(`请严格先逐项排除（option_check）再严谨作答以下题目：\n${JSON.stringify(toCleanAiPayload(batch))}`);
    return parts.join("\n");
  }

  async function requestAiBatchForQuiz(batch, contextInfo, labelText, reportStatus, isManual) {
    const userPrompt = buildContextPrompt(batch, contextInfo);

    addLog("WORK", `请求 AI 推理 ${labelText}`);
    reportStatus(`章节测验 AI推理 ${labelText}...`, isManual);

    const aiRes = await chrome.runtime.sendMessage({
      action: "CALL_AI",
      payload: {
        allowWebSearch: true,
        messages: [
          { role: "system", content: DOM_SYSTEM_PROMPT },
          { role: "user", content: userPrompt }
        ]
      }
    });

    if (aiRes?.error) {
      throw new Error(aiRes.error);
    }
    return aiRes.data?.answers || [];
  }

  async function fetchCachedChapterContext(chapterKey, fallbackInlineText) {
    let combined = String(fallbackInlineText || "").trim();
    if (chapterKey) {
      try {
        const res = await chrome.runtime.sendMessage({
          action: "GET_CHAPTER_TEXT",
          chapterKey
        });
        const cached = String(res?.text || "").trim();
        if (cached && !combined.includes(cached.slice(0, 40))) {
          combined = combined ? `${combined}\n${cached}` : cached;
        }
      } catch (e) {}
    }
    return combined.slice(-12000);
  }

  async function solveEmbeddedWorkQuiz({
    jobIndex = -1,
    isCourseMode = true,
    autoSubmit = true,
    safePassLimit = true,
    hasPassLimitBanner = false,
    enableDoubleCheck = false,
    courseMeta = {},
    lessonContext = ""
  }) {
    if (embeddedWorkRunning) return;
    if (Date.now() < embeddedWorkCooldownUntil) return;

    const reportStatus = (statusText, isManual = false) => {
      if (isManual) {
        window.top.postMessage({ type: "CX_MANUAL_WORK_STATUS", text: statusText }, "*");
      } else {
        window.top.postMessage(
          {
            type: "CX_COURSE_FRAME_REPORT",
            jobIndex,
            kind: "work",
            text: statusText
          },
          "*"
        );
      }
    };

    if (embeddedWorkSubmitted || isEmbeddedWorkAlreadySubmitted()) {
      embeddedWorkSubmitted = true;
      addLog("WORK", `第 ${jobIndex + 1} 项章节测验已处于提交完成状态，直接放行`);
      if (isCourseMode && jobIndex >= 0) {
        window.top.postMessage({ type: "CX_MARK_JOB_DONE", jobIndex }, "*");
      }
      reportStatus("章节测验已完成", !isCourseMode);
      return;
    }

    const workIdToken = location.search.match(/workId=\d+/i)?.[0] || `idx_${jobIndex}`;
    const submitGuardKey = `cx_submit_cnt_${location.pathname}_${workIdToken}`;
    const savedGuardKey = `cx_saved_ts_${location.pathname}_${workIdToken}`;
    const encPauseKey = `cx_enc_pause_${location.pathname}_${workIdToken}`;
    const authPauseKey = `cx_auth_pause_${location.pathname}_${workIdToken}`;

    if (!isCourseMode) {
      sessionStorage.removeItem(savedGuardKey);
      sessionStorage.removeItem(submitGuardKey);
      sessionStorage.removeItem(encPauseKey);
      sessionStorage.removeItem(authPauseKey);
      savedGuardLoggedOnce = false;
      encNoVisionLoggedOnce = false;
      authFailLoggedOnce = false;
    } else {
      const notifyQuizSkipped = (reasonText) => {
        if (isCourseMode && jobIndex >= 0) {
          window.top.postMessage(
            { type: "CX_MARK_JOB_SKIPPED", jobIndex, reason: reasonText },
            "*"
          );
        }
      };

      const savedTs = Number(sessionStorage.getItem(savedGuardKey) || 0);
      if (savedTs > 0 && Date.now() - savedTs < 10 * 60 * 1000) {
        if (!savedGuardLoggedOnce) {
          savedGuardLoggedOnce = true;
          addLog(
            "WORK",
            `防循环锁：该测验 (${workIdToken}) 已完成作答待核对提交，通知调度器跳过本项继续后续任务（防空转）`,
            "WARN"
          );
        }
        notifyQuizSkipped("已作答待核对");
        reportStatus("测验已作答待核对（已跳过防空转）", false);
        return;
      }

      const authPauseTs = Number(sessionStorage.getItem(authPauseKey) || 0);
      if (authPauseTs > 0 && Date.now() - authPauseTs < 5 * 60 * 1000) {
        reportStatus("答题模型Key无效(401)，已暂停重试请检查下方API Key", false);
        return;
      }

      const encPauseTs = Number(sessionStorage.getItem(encPauseKey) || 0);
      if (encPauseTs > 0 && Date.now() - encPauseTs < 60 * 1000) {
        reportStatus("视觉还原暂停中（请点弹窗测试视觉接口）", false);
        return;
      }

      const prevSubmitCount = Number(sessionStorage.getItem(submitGuardKey) || 0);
      if (autoSubmit && prevSubmitCount >= 1) {
        embeddedWorkCooldownUntil = Date.now() + 600000;
        addLog(
          "WORK",
          `熔断保护：该测验 (${workIdToken}) 已自动提交过 ${prevSubmitCount} 次仍未通过，通知调度器跳过本项避免空转`,
          "WARN"
        );
        notifyQuizSkipped("自动提交未通过待核对");
        reportStatus("测验未达及格线，已跳过待人工核对", false);
        return;
      }
    }

    embeddedWorkRunning = true;
    embeddedWorkAbort = false;
    answeredSet.clear();
    blankElementMap.clear();
    questionDomMap.clear();

    try {
      const allQuestions = extractQuestionDataList(false);
      const totalQ = allQuestions.length;
      const quizTitle = extractQuizContextTitle();
      const mergedLessonContext = await fetchCachedChapterContext(
        courseMeta?.chapterKey,
        lessonContext
      );

      const contextInfo = {
        courseTitle: courseMeta?.courseTitle || "",
        chapterTitle: courseMeta?.chapterTitle || "",
        quizTitle,
        lessonContext: mergedLessonContext
      };

      if (totalQ === 0) {
        addLog("WORK", "当前测验框架未扫描到可作答题目，8 秒后重试", "WARN");
        reportStatus("未检测到可作答题目", !isCourseMode);
        embeddedWorkCooldownUntil = Date.now() + 8000;
        return;
      }

      const hasEncrypted = allQuestions.some((q) => q._isEncrypted);
      if (hasEncrypted) {
        try {
          const decryptedOk = await decryptEncryptedQuestionsViaCanvas(
            allQuestions,
            reportStatus,
            !isCourseMode
          );
          if (!decryptedOk || embeddedWorkAbort) return;
        } catch (encErr) {
          const errMsg = String(encErr.message || encErr);
          sessionStorage.setItem(encPauseKey, String(Date.now()));
          embeddedWorkCooldownUntil = Date.now() + 60000;
          if (errMsg.includes("NO_VISION_MODEL")) {
            if (!encNoVisionLoggedOnce) {
              encNoVisionLoggedOnce = true;
              addLog(
                "WORK",
                "检测到超星字体加密(.font-cxsecret)，纯文本模型无法读取乱码！请展开插件「独立视觉模型配置」，填入视觉模型 Key 后重试（已停止盲猜）",
                "ERROR"
              );
            }
            reportStatus("字体加密乱码：请先在插件中配置独立视觉模型Key", !isCourseMode);
          } else {
            addLog("WORK", `视觉还原加密字体失败（已中止避免乱答）: ${errMsg}`, "ERROR");
            reportStatus(`视觉还原失败: ${errMsg.slice(0, 42)}`, !isCourseMode);
          }
          return;
        }
      }

      const isPassLimitedQuiz = detectPassLimitBanner(hasPassLimitBanner);
      const shouldRunBlindCheck = Boolean(enableDoubleCheck) || (isPassLimitedQuiz && totalQ <= 15);
      const batchSize = isPassLimitedQuiz ? 1 : 2;

      const safeSaveOrPreserveSelections = async () => {
        const isRedoPage = /未达到及格线|请重做/.test(document.body?.innerText || "");
        if (isRedoPage) {
          addLog(
            "WORK",
            "检测到【未达及格线/重做】页面：为防点击“暂时保存”触发框架重载清空已选蓝标，已直接保留页面勾选状态供你核对提交",
            "WARN"
          );
          return false;
        }
        const saveBtn = findQuizSaveButton();
        if (!saveBtn) return false;
        document.documentElement.setAttribute("data-cx-autosubmit", "1");
        try {
          saveBtn.click();
          await waitAndConfirmQuizModal();
        } finally {
          document.documentElement.removeAttribute("data-cx-autosubmit");
        }
        return true;
      };

      const markSkippedForCourse = (reasonText) => {
        if (isCourseMode && jobIndex >= 0) {
          window.top.postMessage(
            { type: "CX_MARK_JOB_SKIPPED", jobIndex, reason: reasonText },
            "*"
          );
        }
      };

      addLog(
        "WORK",
        `开始作答测验「${quizTitle || workIdToken}」（共 ${totalQ} 题 | 批大小=${batchSize} | 字体加密=${hasEncrypted} | 教材上下文=${mergedLessonContext.length}字 | 盲审复核=${shouldRunBlindCheck}）`
      );

      let doneQ = 0;
      const firstRoundReasonMap = new Map();

      for (let i = 0; i < totalQ; i += batchSize) {
        if (embeddedWorkAbort) {
          addLog("WORK", "章节测验作答已被手动中断", "WARN");
          reportStatus("已手动停止测验作答", !isCourseMode);
          return;
        }

        const batch = allQuestions.slice(i, i + batchSize);
        const endNum = Math.min(i + batchSize, totalQ);
        const answers = await requestAiBatchForQuiz(
          batch,
          contextInfo,
          `第${i + 1}-${endNum}/${totalQ}题`,
          reportStatus,
          !isCourseMode
        );

        answers.forEach((a) => {
          if (a && a.q_id) {
            firstRoundReasonMap.set(a.q_id, {
              option_check: a.option_check || "",
              reason: a.reason || ""
            });
          }
        });

        await applyAiAnswersList(answers, batch, (ans) => {
          doneQ += 1;
          const disp = ans.answer_letters?.join("") || "已填";
          reportStatus(`章节测验 写入 ${doneQ}/${totalQ}题 -> ${disp}`, !isCourseMode);
        });
      }

      if (embeddedWorkAbort) return;

      await sleep(350);
      let missingQuestions = allQuestions.filter((q) => {
        const qBlock = document.querySelector(`[data-ai-qid="${q.q_id}"]`);
        return qBlock && !isQuestionAnsweredOnPage(qBlock, q);
      });

      if (missingQuestions.length > 0) {
        addLog(
          "WORK",
          `一轮后复核发现 ${missingQuestions.length} 道题仍未填选，自动补答一次`,
          "WARN"
        );
        for (const mq of missingQuestions) {
          answeredSet.delete(mq.q_id);
        }
        for (let i = 0; i < missingQuestions.length; i += 1) {
          if (embeddedWorkAbort) return;
          const retryBatch = missingQuestions.slice(i, i + 1);
          const retryAnswers = await requestAiBatchForQuiz(
            retryBatch,
            contextInfo,
            `补答漏题 ${i + 1}/${missingQuestions.length}`,
            reportStatus,
            !isCourseMode
          );
          retryAnswers.forEach((a) => {
            if (a && a.q_id) {
              firstRoundReasonMap.set(a.q_id, {
                option_check: a.option_check || "",
                reason: a.reason || ""
              });
            }
          });
          await applyAiAnswersList(retryAnswers, retryBatch, (ans) => {
            const disp = ans.answer_letters?.join("") || "已填";
            reportStatus(`补答写入 -> ${disp}`, !isCourseMode);
          });
        }

        await sleep(300);
        missingQuestions = allQuestions.filter((q) => {
          const qBlock = document.querySelector(`[data-ai-qid="${q.q_id}"]`);
          return qBlock && !isQuestionAnsweredOnPage(qBlock, q);
        });
      }

      if (embeddedWorkAbort) return;

      if (shouldRunBlindCheck) {
        await runDoubleCheckPass(
          allQuestions,
          contextInfo,
          reportStatus,
          !isCourseMode,
          firstRoundReasonMap
        );
      }

      if (embeddedWorkAbort) return;
      await sleep(500);

      if (missingQuestions.length > 0) {
        sessionStorage.setItem(savedGuardKey, String(Date.now()));
        await safeSaveOrPreserveSelections();
        embeddedWorkCooldownUntil = Date.now() + 600000;
        markSkippedForCourse(`有${missingQuestions.length}题未生效待核对`);
        addLog(
          "WORK",
          `仍有 ${missingQuestions.length} 道题未能写入，已停止提交并跳过本项避免空转，请人工核对`,
          "WARN"
        );
        reportStatus(`有 ${missingQuestions.length} 题未生效，已跳过请核对`, !isCourseMode);
        return;
      }

      if (isCourseMode && autoSubmit && safePassLimit && isPassLimitedQuiz) {
        sessionStorage.setItem(savedGuardKey, String(Date.now()));
        const clickedSave = await safeSaveOrPreserveSelections();
        embeddedWorkCooldownUntil = Date.now() + 600000;
        markSkippedForCourse("及格线测验待核对提交");
        addLog(
          "WORK",
          `检测到及格线/重做限制，已完成作答（${clickedSave ? "已暂存" : "已保留页面勾选"}），通知调度器继续本节剩余任务`,
          "WARN"
        );
        reportStatus(`及格线测验已答完（共${totalQ}题），继续剩余任务`, false);
        return;
      }

      if (isCourseMode && autoSubmit) {
        const submitBtn = findQuizSubmitButton();
        const prevSubmitCount = Number(sessionStorage.getItem(submitGuardKey) || 0);
        sessionStorage.setItem(submitGuardKey, String(prevSubmitCount + 1));
        document.documentElement.setAttribute("data-cx-autosubmit", "1");

        if (submitBtn) {
          addLog("WORK", `全部 ${totalQ} 题核验完毕，点击提交按钮`);
          reportStatus(`已答完 ${totalQ} 题，正在自动提交...`, false);
          try {
            submitBtn.scrollIntoView({ behavior: "instant", block: "center" });
          } catch (e) {}
          await sleep(200);
          submitBtn.click();
        } else {
          addLog("WORK", "未通过 DOM 找到提交按钮，尝试调用主环境提交函数兜底", "WARN");
          window.dispatchEvent(new CustomEvent("CX_TRIGGER_SUBMIT_FALLBACK"));
        }

        const modalHandled = await waitAndConfirmQuizModal();
        await sleep(2200);

        let isSubmittedNow = isEmbeddedWorkAlreadySubmitted() || !findQuizSubmitButton();
        if (!isSubmittedNow) {
          addLog(
            "WORK",
            `首次提交后按钮仍在（确认弹窗命中=${modalHandled}），触发主环境确认兜底`,
            "WARN"
          );
          window.dispatchEvent(new CustomEvent("CX_TRIGGER_CONFIRM_FALLBACK"));
          await waitAndConfirmQuizModal();
          await sleep(2200);
          isSubmittedNow = isEmbeddedWorkAlreadySubmitted() || !findQuizSubmitButton();
        }

        document.documentElement.removeAttribute("data-cx-autosubmit");

        if (isSubmittedNow) {
          embeddedWorkSubmitted = true;
          addLog("WORK", `章节测验已确认提交成功（共 ${totalQ} 题）`);
          if (jobIndex >= 0) {
            window.top.postMessage({ type: "CX_MARK_JOB_DONE", jobIndex }, "*");
          }
          reportStatus(`章节测验已提交（共${totalQ}题）`, false);
        } else {
          sessionStorage.setItem(savedGuardKey, String(Date.now()));
          await safeSaveOrPreserveSelections();
          embeddedWorkCooldownUntil = Date.now() + 600000;
          markSkippedForCourse("自动提交未确认待核对");
          addLog(
            "WORK",
            "自动提交未跳转（可能未达及格线或弹窗拦截），已加锁并通知调度器跳过防空转",
            "ERROR"
          );
          reportStatus(`已答完 ${totalQ} 题但提交未确认（已跳过待核对）`, false);
        }
      } else {
        sessionStorage.setItem(savedGuardKey, String(Date.now()));
        const clickedSave = await safeSaveOrPreserveSelections();
        embeddedWorkCooldownUntil = Date.now() + 600000;
        markSkippedForCourse("测验已作答待人工提交");
        addLog(
          "WORK",
          `章节测验已作答 ${totalQ} 题（${clickedSave ? "已暂存" : "已保留页面勾选"}），等待人工提交`
        );
        reportStatus(`章节测验已作答（共${totalQ}题），请核对后提交`, !isCourseMode);
      }
    } catch (err) {
      const msg = String(err.message || err);
      const isAuthErr = /AUTH_ERROR_401|\(401\)|Authentication Fails|invalid_request_error/i.test(
        msg
      );
      if (isAuthErr) {
        sessionStorage.setItem(authPauseKey, String(Date.now()));
        embeddedWorkCooldownUntil = Date.now() + 300000;
        if (!authFailLoggedOnce) {
          authFailLoggedOnce = true;
          addLog(
            "WORK",
            "主答题模型 API Key 无效 (401)，已熔断暂停 5 分钟避免反复消耗视觉额度！请检查下方「作业 AI 自动作答」的 API Key 是否填错平台。",
            "ERROR"
          );
        }
        reportStatus("主答题Key无效(401)，请核对下方API Key后重试", !isCourseMode);
      } else {
        embeddedWorkCooldownUntil = Date.now() + 15000;
        addLog("WORK", `章节测验异常: ${msg}`, "ERROR");
        reportStatus(`章节测验AI异常: ${msg.slice(0, 48)}`, !isCourseMode);
      }
    } finally {
      embeddedWorkRunning = false;
    }
  }

  // ---------- 3.4 仅执行被调度器选中的单个任务点 iframe（含防风控安全阅读停留） ----------
  function pauseAllMediaInThisFrame() {
    document.querySelectorAll("video, audio").forEach((m) => {
      m.dataset.cxAllowPause = "1";
      if (!m.paused) {
        try {
          m.pause();
        } catch (e) {}
      }
    });
    document.querySelectorAll("iframe").forEach((fr) => {
      try {
        fr.contentWindow?.postMessage({ type: "CX_COURSE_PAUSE_OTHER" }, "*");
      } catch (e) {}
    });
  }

  function tryCacheReadableDocText(chapterKey) {
    if (!chapterKey) return;
    try {
      const textLayerEls = Array.from(
        document.querySelectorAll(".textLayer, .readerContainer, .panView, article, .content")
      );
      let raw = "";
      if (textLayerEls.length > 0) {
        raw = textLayerEls.map((el) => extractCleanVisibleText(el)).join(" ");
      } else if (document.body) {
        raw = document.body.innerText || "";
      }

      const cleaned = raw
        .replace(/(?:收藏|下载|写笔记|全屏|适应页面|上一页|下一页)/g, " ")
        .replace(/\s+/g, " ")
        .trim();

      if (cleaned.length >= 40) {
        chrome.runtime.sendMessage(
          { action: "CACHE_CHAPTER_TEXT", chapterKey, text: cleaned.slice(0, 3000) },
          (res) => {
            if (!chrome.runtime.lastError && !docTextCachedOnce && res?.length > 0) {
              docTextCachedOnce = true;
              addLog("DOC", `已采集当前文档文本并缓存（本节累计参考正文 ${res.length} 字）`);
            }
          }
        );
      }
    } catch (e) {}
  }

  async function performSafeDocScroll(scrollEl, jobIndex, docSpeed, chapterKey, minDocStaySec) {
    if (docScrollingBusy) return;
    docScrollingBusy = true;
    try {
      if (docCurrentJobIdx !== jobIndex) {
        docCurrentJobIdx = jobIndex;
        docFrameEnterTime = Date.now();
        // 加入 0~4 秒随机抖动，模拟自然人工阅读节奏，避免固定秒数特征
        const baseStay = Number.isFinite(Number(minDocStaySec)) ? Number(minDocStaySec) : 20;
        docStayTargetSec = baseStay > 0 ? baseStay + Math.floor(Math.random() * 5) : 0;
        docContainerLogged = false;
        noScrollDocTicks = 0;
      }

      tryCacheReadableDocText(chapterKey);

      const speedPresets = {
        normal: { steps: 2, mult: 0.65, minPx: 420, delay: 420 },
        fast: { steps: 3, mult: 1.05, minPx: 760, delay: 280 },
        turbo: { steps: 5, mult: 1.6, minPx: 1300, delay: 180 }
      };
      const preset = speedPresets[docSpeed] || speedPresets.normal;

      const maxScroll = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
      if (!docContainerLogged && maxScroll > 30) {
        docContainerLogged = true;
        addLog(
          "DOC",
          `第 ${jobIndex + 1} 项命中滚动容器 <${scrollEl.tagName}#${scrollEl.id}> 总高=${scrollEl.scrollHeight}px 速度=${docSpeed} 安全停留=${docStayTargetSec}s`
        );
      }

      const elapsedDocSec = Math.floor((Date.now() - docFrameEnterTime) / 1000);
      const staySatisfied = elapsedDocSec >= docStayTargetSec;

      if (maxScroll <= 30) {
        noScrollDocTicks += 1;
        const done = noScrollDocTicks >= 3 && staySatisfied;
        window.top.postMessage(
          {
            type: "CX_COURSE_FRAME_REPORT",
            jobIndex,
            kind: "doc",
            atBottom: done,
            staySatisfied,
            elapsedDocSec,
            targetStaySec: docStayTargetSec,
            scrollPct: noScrollDocTicks >= 3 ? 100 : 0
          },
          "*"
        );
        return;
      }

      noScrollDocTicks = 0;
      const stepPx = Math.max(preset.minPx, Math.floor(scrollEl.clientHeight * preset.mult));

      for (let s = 0; s < preset.steps; s++) {
        const nextPageBtn = document.querySelector(
          ".mkeRbtn, .nextBtn, .rightBtn, #nextPage, .next-page"
        );
        if (
          isElementVisible(nextPageBtn) &&
          !nextPageBtn.classList.contains("disabled")
        ) {
          nextPageBtn.click();
        }

        const currMax = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
        const nowElapsed = Math.floor((Date.now() - docFrameEnterTime) / 1000);
        const nowStayOk = nowElapsed >= docStayTargetSec;

        if (scrollEl.scrollTop >= currMax - 20) {
          // 触底且仍在安全停留期内时，微幅上下晃动 10px 保持活跃上报
          if (!nowStayOk && currMax > 40) {
            scrollEl.scrollTop = Math.max(0, currMax - 12);
            scrollEl.dispatchEvent(new Event("scroll", { bubbles: true }));
            await sleep(160);
          }
          scrollEl.scrollTop = currMax;
          scrollEl.dispatchEvent(new Event("scroll", { bubbles: true }));
          window.dispatchEvent(new Event("scroll"));
          tryCacheReadableDocText(chapterKey);
          window.top.postMessage(
            {
              type: "CX_COURSE_FRAME_REPORT",
              jobIndex,
              kind: "doc",
              atBottom: nowStayOk,
              staySatisfied: nowStayOk,
              elapsedDocSec: nowElapsed,
              targetStaySec: docStayTargetSec,
              scrollPct: 100
            },
            "*"
          );
          return;
        }

        scrollEl.scrollTop = Math.min(currMax, scrollEl.scrollTop + stepPx);
        scrollEl.dispatchEvent(new Event("scroll", { bubbles: true }));
        window.dispatchEvent(new Event("scroll"));

        const pct = Math.min(100, Math.round((scrollEl.scrollTop / currMax) * 100));
        const reachedEnd = scrollEl.scrollTop >= currMax - 20;
        window.top.postMessage(
          {
            type: "CX_COURSE_FRAME_REPORT",
            jobIndex,
            kind: "doc",
            atBottom: reachedEnd && nowStayOk,
            staySatisfied: nowStayOk,
            elapsedDocSec: nowElapsed,
            targetStaySec: docStayTargetSec,
            scrollPct: pct
          },
          "*"
        );

        if (reachedEnd) {
          tryCacheReadableDocText(chapterKey);
          return;
        }
        await sleep(preset.delay);
      }
    } finally {
      docScrollingBusy = false;
    }
  }

  async function runActiveTargetInFrame(msg) {
    setCourseMarker(true);
    const config = msg.config || {};
    const jobIndex = msg.jobIndex;

    const blockedByCaptcha = await detectAndSolveCaptchaInFrame();
    if (blockedByCaptcha) return;

    if (msg.jobType === "work" && isEmbeddedWorkPage()) {
      if (config.autoChapterQuiz === false) {
        window.top.postMessage(
          {
            type: "CX_COURSE_FRAME_REPORT",
            jobIndex,
            kind: "work",
            text: "章节测验（已关闭自动答，请手动）"
          },
          "*"
        );
        return;
      }

      solveEmbeddedWorkQuiz({
        jobIndex,
        isCourseMode: true,
        autoSubmit: config.autoSubmitQuiz !== false,
        safePassLimit: config.safePassLimit !== false,
        hasPassLimitBanner: Boolean(msg.hasPassLimitBanner),
        enableDoubleCheck: Boolean(config.enableDoubleCheck),
        courseMeta: config.courseMeta || {},
        lessonContext: msg.lessonContext || ""
      });
      return;
    }

    const mediaEl = document.querySelector("video, audio");
    if (mediaEl) {
      delete mediaEl.dataset.cxAllowPause;
      mediaEl.muted = true;

      const speedBtn = document.querySelector(".vjs-playback-rate");
      const speedHidden =
        speedBtn && getComputedStyle(speedBtn).display === "none";
      const speedForbidden = Boolean(config.speedForbidden) || Boolean(speedHidden);
      const targetRate = speedForbidden ? 1.0 : Number(config.effectiveRate) || 1.0;

      if (Math.abs(mediaEl.playbackRate - targetRate) > 0.05) {
        mediaEl.playbackRate = targetRate;
      }

      if (config.autoVideoQuiz !== false && mediaEl.tagName === "VIDEO") {
        await handleVideoPopupQuiz(mediaEl);
      }

      if (mediaEl.paused && !mediaEl.ended) {
        const bigPlay = document.querySelector(".vjs-big-play-button");
        if (isElementVisible(bigPlay)) {
          bigPlay.click();
        }
        mediaEl.play().catch(() => {});
      } else if (mediaEl.ended && mediaEl.duration > 10) {
        // 视频已播到 100% 但超星仍未变绿（常见于切屏/短暂休眠漏报），等待 18s 后回退 6s 补播触发上报（最多 2 次）
        if (videoEndedTrackJob !== jobIndex) {
          videoEndedTrackJob = jobIndex;
          videoEndedSince = Date.now();
          videoReplayCount = 0;
        } else if (videoReplayCount < 2 && Date.now() - videoEndedSince > 18000) {
          videoReplayCount += 1;
          videoEndedSince = Date.now();
          addLog(
            "VIDEO",
            `第 ${jobIndex + 1} 项视频已播完但尚未变绿，回退最后 6 秒补播触发上报（第 ${videoReplayCount}/2 次）`,
            "WARN"
          );
          try {
            mediaEl.currentTime = Math.max(0, mediaEl.duration - 6);
            mediaEl.play().catch(() => {});
          } catch (e) {}
        }
      } else {
        if (videoEndedTrackJob === jobIndex) {
          videoEndedSince = 0;
        }
      }

      const pct = mediaEl.duration
        ? Math.min(100, Math.round((mediaEl.currentTime / mediaEl.duration) * 100))
        : 0;

      window.top.postMessage(
        {
          type: "CX_COURSE_FRAME_REPORT",
          jobIndex,
          kind: "video",
          progress: pct,
          ended: mediaEl.ended,
          rate: targetRate,
          speedForbidden
        },
        "*"
      );
      return;
    }

    const isDocFrame =
      msg.jobType === "doc" ||
      Boolean(
        document.querySelector(
          "#viewerContainer, #img, .panView, .documentImg, .readerContainer, .mkeRbtn"
        )
      ) ||
      /\/ananas\/modules\/(pdf|ppt|doc|office|read)/i.test(location.href);

    if (isDocFrame) {
      const nestedIframes = Array.from(document.querySelectorAll("iframe"));
      nestedIframes.forEach((fr) => {
        try {
          fr.contentWindow?.postMessage(msg, "*");
        } catch (e) {}
      });

      const candidates = [
        document.querySelector("#viewerContainer"),
        document.querySelector(".panView"),
        document.querySelector(".readerContainer"),
        document.querySelector("#img"),
        ...Array.from(document.querySelectorAll("div")).filter(
          (d) => d.scrollHeight > d.clientHeight + 40 && d.clientHeight > 120
        ),
        document.scrollingElement,
        document.documentElement
      ].filter(Boolean);

      const scrollEl =
        candidates.find((el) => el.scrollHeight - el.clientHeight > 30) ||
        document.scrollingElement ||
        document.documentElement;

      await performSafeDocScroll(
        scrollEl,
        jobIndex,
        config.docSpeed || "normal",
        config.courseMeta?.chapterKey || "",
        config.minDocStaySec
      );
      return;
    }

    document.querySelectorAll("iframe").forEach((fr) => {
      try {
        fr.contentWindow?.postMessage(msg, "*");
      } catch (e) {}
    });
  }

  // ---------- 3.5 cards 框架唯一串行调度器 + 服务端真实绿标核验 ----------
  function isCardsDocument() {
    return (
      location.href.includes("/knowledge/cards") ||
      document.querySelectorAll(".ans-attach-ct, .ans-job-icon").length > 0
    );
  }

  function extractCardsLessonContext() {
    try {
      const root = document.querySelector(".ans-cc") || document.body;
      if (!root) return "";
      return extractCleanVisibleText(
        root,
        "script, style, iframe, .ans-job-icon, .ans-attach-ct, #cx-ai-hud, #cx-ai-log-drawer"
      ).slice(0, 2200);
    } catch (e) {
      return "";
    }
  }

  function detectJobType(box) {
    const iframe = box.tagName === "IFRAME" ? box : box.querySelector("iframe");
    const src = (iframe?.getAttribute("src") || "").toLowerCase();
    const cls = `${box.className || ""} ${iframe?.className || ""}`.toLowerCase();
    const dataStr = (
      iframe?.getAttribute("data") ||
      box.getAttribute?.("data") ||
      ""
    ).toLowerCase();

    if (
      src.includes("video") ||
      cls.includes("insertvideo") ||
      box.tagName === "VIDEO" ||
      box.querySelector("video")
    ) {
      return "video";
    }
    if (src.includes("audio") || cls.includes("insertaudio")) {
      return "audio";
    }
    if (
      src.includes("work") ||
      src.includes("dohomework") ||
      cls.includes("insertwork") ||
      dataStr.includes("workid")
    ) {
      return "work";
    }
    if (
      src.includes("pdf") ||
      src.includes("ppt") ||
      src.includes("doc") ||
      src.includes("read") ||
      cls.includes("insertdoc") ||
      dataStr.includes(".pdf") ||
      dataStr.includes(".ppt") ||
      dataStr.includes(".doc")
    ) {
      return "doc";
    }
    return "other";
  }

  function isSpeedForbiddenForBox(box) {
    if ((box.innerText || "").includes("不可倍速")) return true;
    const iframe = box.querySelector("iframe");
    const dataAttr = iframe?.getAttribute("data");
    if (dataAttr) {
      try {
        const parsed = JSON.parse(dataAttr);
        if (parsed.doublespeed === 0 || parsed.doublespeed === false) {
          return true;
        }
      } catch (e) {}
    }
    return false;
  }

  function pickTargetWorkFrameInCards() {
    const boxes = Array.from(document.querySelectorAll(".ans-attach-ct")).filter(
      (b) => detectJobType(b) === "work" && Boolean(b.querySelector("iframe"))
    );
    if (boxes.length === 0) return null;

    const scored = boxes.map((box) => {
      const icon = box.querySelector(".ans-job-icon");
      const iconText = (icon?.innerText || icon?.getAttribute("aria-label") || "").trim();
      const isDone =
        box.classList.contains("ans-job-finished") ||
        iconText.includes("已完成") ||
        Boolean(box.querySelector(".ans-job-finished"));
      const rect = box.getBoundingClientRect();
      const visibleOverlap = Math.max(
        0,
        Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0)
      );
      return { box, isDone, visibleOverlap };
    });

    scored.sort((a, b) => {
      if (a.isDone !== b.isDone) return a.isDone ? 1 : -1;
      return b.visibleOverlap - a.visibleOverlap;
    });

    return scored[0]?.box || null;
  }

  // 解析超星 /knowledge/cards 服务端响应中的 mArg JSON，逐项核验真实 isPassed 绿标状态
  function extractMArgFromCardsHtml(htmlText) {
    if (!htmlText) return null;
    const text = String(htmlText);
    const re = /\bmArg\s*=\s*\{/g;
    let firstValidObj = null;
    let match;

    while ((match = re.exec(text)) !== null) {
      const braceStart = match.index + match[0].length - 1;
      let depth = 0;
      let inString = false;
      let escape = false;
      for (let i = braceStart; i < text.length; i++) {
        const ch = text[i];
        if (escape) {
          escape = false;
          continue;
        }
        if (ch === "\\") {
          escape = true;
          continue;
        }
        if (ch === '"') {
          inString = !inString;
          continue;
        }
        if (!inString) {
          if (ch === "{") {
            depth += 1;
          } else if (ch === "}") {
            depth -= 1;
            if (depth === 0) {
              try {
                const parsed = JSON.parse(text.slice(braceStart, i + 1));
                if (parsed && typeof parsed === "object") {
                  if (Array.isArray(parsed.attachments)) {
                    return parsed;
                  }
                  if (!firstValidObj) {
                    firstValidObj = parsed;
                  }
                }
              } catch (e) {}
              break;
            }
          }
        }
      }
    }

    return firstValidObj;
  }

  function extractLocalMArgFromDocument() {
    const scripts = Array.from(document.scripts || []);
    let fallbackObj = null;
    for (const sc of scripts) {
      const content = sc.textContent || "";
      if (!content || !content.includes("mArg")) continue;
      const parsed = extractMArgFromCardsHtml(content);
      if (parsed && Array.isArray(parsed.attachments)) {
        return parsed;
      }
      if (parsed && !fallbackObj) {
        fallbackObj = parsed;
      }
    }
    return fallbackObj;
  }

  function isMArgJobAttachment(att) {
    if (!att || typeof att !== "object") return false;
    return (
      att.job === true ||
      att.job === "true" ||
      Boolean(att.jobid) ||
      Boolean(att._jobid) ||
      Boolean(att.property?.jobid) ||
      Boolean(att.property?._jobid)
    );
  }

  function isMArgUnfinishedJob(att) {
    if (!att || typeof att !== "object") return false;
    if (att.isPassed === true) return false;
    const hasJobFlag = att.job === true || att.job === "true";
    const hasJobId = Boolean(
      att.jobid || att._jobid || att.property?.jobid || att.property?._jobid
    );
    return hasJobFlag || (hasJobId && att.isPassed === false);
  }

  function getMArgUnpassedAttachments(mArg) {
    if (!mArg || !Array.isArray(mArg.attachments)) return [];
    return mArg.attachments.filter((att) => isMArgUnfinishedJob(att));
  }

  function getCardsKnowledgeId() {
    try {
      const params = new URLSearchParams(location.search);
      const raw =
        params.get("knowledgeid") ||
        params.get("knowledgeId") ||
        params.get("chapterId") ||
        params.get("chapterid") ||
        "";
      const m = String(raw).match(/\d+/);
      return m ? m[0] : "";
    } catch (e) {
      const m = location.search.match(/(?:knowledgeid|chapterId)=(\d+)/i);
      return m ? m[1] : "";
    }
  }

  function syncCardsUrlChangeAndResetLocalDone() {
    const currentUrl = location.href.split("#")[0];
    if (lastCardsFrameUrl && lastCardsFrameUrl !== currentUrl) {
      localDoneJobIndices.clear();
      localSkippedJobIndices.clear();
      serverUnpassedIds.clear();
      lastTrackedActiveJobIndex = -1;
      lastCardsJobListLogSig = "";
    }
    lastCardsFrameUrl = currentUrl;
  }

  function boxMatchesServerUnpassed(box) {
    if (!box || serverUnpassedIds.size === 0) return false;
    const iframe = box.tagName === "IFRAME" ? box : box.querySelector("iframe");
    const dataStr = `${iframe?.getAttribute("data") || ""} ${box.getAttribute?.("data") || ""}`;
    const srcStr = iframe?.getAttribute("src") || "";
    for (const id of serverUnpassedIds) {
      if (id && (dataStr.includes(id) || srcStr.includes(id))) {
        return true;
      }
    }
    return false;
  }

  function isBoxDomDone(box) {
    if (!box) return false;
    const icon = box.classList.contains("ans-job-icon")
      ? box
      : box.querySelector(":scope > .ans-job-icon, .ans-job-icon");

    // 唯一可靠类判断：明确绿标类，绝不信任可能反转的 aria-label / title
    if (
      box.classList.contains("ans-job-finished") ||
      Boolean(icon?.classList.contains("ans-job-finished"))
    ) {
      return true;
    }

    // 仅对可见正文兜底：剔除“未完成任务点前 / 完成条件”等提示语后，明确包含“任务点已完成”才算完成
    const rawText = (icon?.innerText || "").trim();
    const cleanStatusText = rawText
      .replace(/(?:未完成任务点前|完成条件)[\s\S]*/g, "")
      .trim();
    if (cleanStatusText.includes("任务点已完成")) {
      return true;
    }
    return false;
  }

  function isUnfinishedVideoJobContainer(container, videoNode) {
    if (!container) return false;
    if (isBoxDomDone(container)) return false;

    const iframe =
      videoNode?.tagName === "IFRAME" ? videoNode : container.querySelector("iframe");
    const dataAttr =
      videoNode?.getAttribute?.("data") ||
      iframe?.getAttribute("data") ||
      "";
    const hasJobIdInData = /["']?_?jobid["']?\s*[:=]\s*["']?[^"',}\s]+/i.test(dataAttr);

    const ownTexts = [
      container.innerText || "",
      container.getAttribute("aria-label") || "",
      container.getAttribute("title") || ""
    ];
    container
      .querySelectorAll("[aria-label], [title], [class*='job']")
      .forEach((el) => {
        ownTexts.push(el.getAttribute("aria-label") || "");
        ownTexts.push(el.getAttribute("title") || "");
        ownTexts.push(el.innerText || "");
      });

    const ownCombined = ownTexts
      .join(" ")
      .replace(/(?:未完成任务点前|完成条件)[\s\S]*/g, " ");

    return (
      /任务点/.test(ownCombined) ||
      Boolean(
        container.querySelector(
          "[class*='ans-job-icon'], [aria-label*='任务点'], [title*='任务点']"
        )
      ) ||
      hasJobIdInData
    );
  }

  function resolveSafeJobContainer(node, existingBoxes) {
    if (!node) return null;
    const directAttach = node.closest(".ans-attach-ct, .ans-attach-online");
    if (directAttach) {
      const iframeCount = directAttach.querySelectorAll("iframe").length;
      const containsExisting = existingBoxes.some(
        (b) => b !== directAttach && directAttach.contains(b)
      );
      if (iframeCount <= 1 && !containsExisting) {
        return directAttach;
      }
    }
    const parent = node.parentElement;
    if (
      parent &&
      parent !== document.body &&
      parent !== document.documentElement &&
      parent.querySelectorAll("iframe").length <= 1 &&
      !existingBoxes.some((b) => b === parent || parent.contains(b))
    ) {
      return parent;
    }
    return node;
  }

  function collectCardsJobBoxes() {
    const attachBlocks = Array.from(document.querySelectorAll(".ans-attach-ct")).filter((b) =>
      Boolean(b.querySelector(".ans-job-icon"))
    );

    const baseBoxes =
      attachBlocks.length > 0
        ? attachBlocks
        : Array.from(document.querySelectorAll(".ans-job-icon")).map(
            (ic) => ic.closest(".ans-attach-ct") || ic.parentElement || ic
          );

    const jobBoxes = [];

    baseBoxes.forEach((box) => {
      if (box && !jobBoxes.includes(box)) {
        jobBoxes.push(box);
      }
    });

    const extraVideoNodes = Array.from(
      document.querySelectorAll("iframe, .ans-insertvideo-online, video")
    ).filter((el) => {
      if (el.matches(".ans-insertvideo-online, video")) return true;
      const src = (el.getAttribute("src") || "").toLowerCase();
      const cls = (el.className || "").toLowerCase();
      return src.includes("video") || cls.includes("insertvideo");
    });

    extraVideoNodes.forEach((node) => {
      if (jobBoxes.some((b) => b === node || b.contains(node))) return;
      const container = resolveSafeJobContainer(node, jobBoxes);
      if (!container) return;
      if (
        jobBoxes.some(
          (b) => b === container || b.contains(container) || container.contains(b)
        )
      ) {
        return;
      }
      if (isUnfinishedVideoJobContainer(container, node)) {
        jobBoxes.push(container);
      }
    });

    // 用当前页 mArg 反查兜底补充未扫描到的未完成任务容器（绝不覆盖已绿标 DOM）
    const localMArg = extractLocalMArgFromDocument();
    const unpassedMArgJobs = getMArgUnpassedAttachments(localMArg);
    if (unpassedMArgJobs.length > 0) {
      const allIframes = Array.from(document.querySelectorAll("iframe"));
      const ensureIframeInJobBoxes = (fr) => {
        if (!fr) return false;
        if (jobBoxes.some((b) => b === fr || b.contains(fr))) {
          return false;
        }
        const container = resolveSafeJobContainer(fr, jobBoxes);
        if (!container) return false;
        if (
          jobBoxes.some(
            (b) => b === container || b.contains(container) || container.contains(b)
          )
        ) {
          return false;
        }
        if (isBoxDomDone(container)) {
          return false;
        }
        jobBoxes.push(container);
        return true;
      };

      unpassedMArgJobs.forEach((att) => {
        const objectid = String(att.property?.objectid || att.objectid || "").trim();
        const jobid = String(
          att.jobid || att._jobid || att.property?.jobid || att.property?._jobid || ""
        ).trim();

        let matchedFrame = null;
        if (objectid) {
          matchedFrame = allIframes.find((fr) => {
            const d = fr.getAttribute("data") || "";
            const s = fr.getAttribute("src") || "";
            return d.includes(objectid) || s.includes(objectid);
          });
        }
        if (!matchedFrame && jobid) {
          matchedFrame = allIframes.find((fr) => (fr.getAttribute("data") || "").includes(jobid));
        }

        if (matchedFrame) {
          ensureIframeInJobBoxes(matchedFrame);
          return;
        }

        if (att.type === "video") {
          const fallbackVideoFrames = allIframes.filter((fr) => {
            const s = (fr.getAttribute("src") || "").toLowerCase();
            const c = (fr.className || "").toLowerCase();
            if (!s.includes("video") && !c.includes("insertvideo")) return false;
            const p = resolveSafeJobContainer(fr, jobBoxes);
            return !isBoxDomDone(p);
          });
          fallbackVideoFrames.forEach((fr) => ensureIframeInJobBoxes(fr));
        }
      });
    }

    // 按页面真实 DOM 从上到下顺序排序，确保顶部未完成任务优先激活
    jobBoxes.sort((a, b) => {
      if (a === b) return 0;
      const pos = a.compareDocumentPosition(b);
      if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
      if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
      return 0;
    });

    return jobBoxes;
  }

  function inspectDomRealGreenStatus() {
    const jobBoxes = collectCardsJobBoxes();
    const domUnpassed = [];
    jobBoxes.forEach((box, idx) => {
      const domDone = isBoxDomDone(box);
      if (!domDone && !localSkippedJobIndices.has(idx)) {
        domUnpassed.push(idx);
      }
    });
    return {
      totalJobs: jobBoxes.length,
      domUnpassed,
      domAllDone: jobBoxes.length > 0 && domUnpassed.length === 0
    };
  }

  async function fetchCardsHtmlWithFallback(cleanUrl) {
    // 通道 1：同源直连（不拼接多余查询参数，避免触发超星签名/WAF 拦截，带 8s 超时）
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const resp = await fetch(cleanUrl, {
        method: "GET",
        credentials: "include",
        cache: "no-store",
        signal: controller.signal
      });
      const finalUrl = String(resp.url || cleanUrl);
      if (/passport\d*\.chaoxing\.com|\/login\b|\/v2\/login/i.test(finalUrl)) {
        return { ok: false, loginExpired: true, status: resp.status, html: "" };
      }
      const html = await resp.text();
      return { ok: resp.ok, status: resp.status, html, via: "page" };
    } catch (pageErr) {
      // 通道 2：内容脚本遇 CORS 302 重定向或沙箱拦截导致 Failed to fetch 时，自动走后台 Service Worker 代理请求
      try {
        const bgRes = await chrome.runtime.sendMessage({
          action: "FETCH_CARDS_HTML",
          url: cleanUrl
        });
        if (bgRes) {
          return { ...bgRes, via: "sw" };
        }
      } catch (swErr) {}
      return {
        ok: false,
        networkError: true,
        error: pageErr?.name === "AbortError" ? "请求超时(8s)" : String(pageErr?.message || pageErr)
      };
    } finally {
      clearTimeout(timer);
    }
  }

  function isExplicitLoginPageHtml(html) {
    if (!html || html.includes("mArg")) return false;
    return (
      /<title[^>]*>[^<]*登录/i.test(html) ||
      /id=["']loginBtn["']/i.test(html) ||
      /name=["']uname["']/i.test(html) ||
      /扫码登录/.test(html)
    );
  }

  async function verifyCardsProgressWithServer() {
    if (serverVerifyBusyInCards) return;
    serverVerifyBusyInCards = true;
    syncCardsUrlChangeAndResetLocalDone();
    const knowledgeid = getCardsKnowledgeId();
    const domSnap = inspectDomRealGreenStatus();
    try {
      // 去掉 hash，保留原始合法参数（不再附加 _cx_verify 破坏超星 URL 参数校验）
      const cleanUrl = location.href.split("#")[0];
      const fetched = await fetchCardsHtmlWithFallback(cleanUrl);

      if (fetched.loginExpired) {
        window.top.postMessage(
          {
            type: "CX_SERVER_VERIFY_RESULT",
            knowledgeid,
            ok: false,
            errorType: "login_expired",
            domAllDone: domSnap.domAllDone,
            reason: "超星登录态已失效（页面跳转至登录页）",
            unpassedIndices: []
          },
          "*"
        );
        return;
      }

      if (fetched.networkError || !fetched.ok) {
        const errMsg = fetched.networkError
          ? `校验请求异常: ${fetched.error || "Failed to fetch"}`
          : `服务端返回 HTTP ${fetched.status}`;
        window.top.postMessage(
          {
            type: "CX_SERVER_VERIFY_RESULT",
            knowledgeid,
            ok: false,
            errorType: "network",
            domAllDone: domSnap.domAllDone,
            totalJobs: domSnap.totalJobs,
            reason: errMsg,
            unpassedIndices: []
          },
          "*"
        );
        return;
      }

      const html = String(fetched.html || "");
      if (html.includes("请输入图片中的验证码") || html.includes("【9010】")) {
        window.top.postMessage(
          {
            type: "CX_SERVER_VERIFY_RESULT",
            knowledgeid,
            ok: false,
            errorType: "captcha",
            domAllDone: domSnap.domAllDone,
            reason: "服务端校验触发【9010】验证码，暂停切章",
            unpassedIndices: []
          },
          "*"
        );
        return;
      }

      if (isExplicitLoginPageHtml(html)) {
        window.top.postMessage(
          {
            type: "CX_SERVER_VERIFY_RESULT",
            knowledgeid,
            ok: false,
            errorType: "login_expired",
            domAllDone: domSnap.domAllDone,
            reason: "超星登录态已失效（返回登录页内容）",
            unpassedIndices: []
          },
          "*"
        );
        return;
      }

      const mArg = extractMArgFromCardsHtml(html);

      if (mArg && Array.isArray(mArg.attachments)) {
        const jobAttachments = mArg.attachments.filter((att) => isMArgJobAttachment(att));
        const unpassedIndices = [];
        const unpassedAtts = [];
        jobAttachments.forEach((att, idx) => {
          if (!isMArgUnfinishedJob(att)) return;
          const hasAnyJobId = Boolean(
            att.jobid || att._jobid || att.property?.jobid || att.property?._jobid
          );
          if (att.type === "video" && hasAnyJobId) {
            unpassedIndices.push(idx);
            unpassedAtts.push(att);
            return;
          }
          if (!localSkippedJobIndices.has(idx)) {
            unpassedIndices.push(idx);
            unpassedAtts.push(att);
          }
        });

        if (unpassedIndices.length === 0) {
          serverUnpassedIds.clear();
          window.top.postMessage(
            {
              type: "CX_SERVER_VERIFY_RESULT",
              knowledgeid,
              mArgParsed: true,
              ok: true,
              via: fetched.via || "page",
              totalJobs: jobAttachments.length,
              unpassedIndices: []
            },
            "*"
          );
        } else {
          // 按 objectid / jobid 反向映射真实 DOM 索引清除伪完成缓存，避免 mArg 与 DOM 顺序不一致误清
          serverUnpassedIds.clear();
          unpassedAtts.forEach((att) => {
            const oid = String(att.property?.objectid || att.objectid || "").trim();
            const jid = String(
              att.jobid || att._jobid || att.property?.jobid || att.property?._jobid || ""
            ).trim();
            if (oid) serverUnpassedIds.add(oid);
            if (jid) serverUnpassedIds.add(jid);
          });
          const domJobBoxes = collectCardsJobBoxes();
          const matchedDomIndices = [];
          domJobBoxes.forEach((box, domIdx) => {
            if (boxMatchesServerUnpassed(box)) {
              localDoneJobIndices.delete(domIdx);
              matchedDomIndices.push(domIdx);
            }
          });
          if (matchedDomIndices.length === 0) {
            unpassedIndices.forEach((idx) => localDoneJobIndices.delete(idx));
          }
          window.top.postMessage(
            {
              type: "CX_SERVER_VERIFY_RESULT",
              knowledgeid,
              mArgParsed: true,
              ok: false,
              errorType: "unpassed",
              domAllDone: domSnap.domAllDone,
              totalJobs: jobAttachments.length,
              unpassedIndices: matchedDomIndices.length > 0 ? matchedDomIndices : unpassedIndices,
              reason: `服务端仍有 ${unpassedIndices.length}/${jobAttachments.length} 项未变真绿标`
            },
            "*"
          );
        }
        return;
      }

      // 若页面结构无 mArg，回退核验当前 DOM 真实绿标（不信任 localDoneJobIndices）
      addLog(
        "VERIFY",
        `mArg解析失败，回退DOM校验（knowledgeid=${knowledgeid || "-"}，DOM任务数=${
          domSnap.totalJobs
        }，未完成=${domSnap.domUnpassed.length}）`,
        "WARN"
      );
      window.top.postMessage(
        {
          type: "CX_SERVER_VERIFY_RESULT",
          knowledgeid,
          mArgParsed: false,
          ok: domSnap.domUnpassed.length === 0,
          errorType: domSnap.domUnpassed.length === 0 ? "" : "unpassed",
          domAllDone: domSnap.domAllDone,
          totalJobs: domSnap.totalJobs,
          unpassedIndices: domSnap.domUnpassed,
          reason:
            domSnap.domUnpassed.length === 0
              ? "mArg解析失败，回退DOM校验通过"
              : `mArg解析失败，回退DOM校验：仍有 ${domSnap.domUnpassed.length} 项未完成`
        },
        "*"
      );
    } catch (err) {
      window.top.postMessage(
        {
          type: "CX_SERVER_VERIFY_RESULT",
          knowledgeid,
          mArgParsed: false,
          ok: false,
          errorType: "network",
          domAllDone: domSnap.domAllDone,
          totalJobs: domSnap.totalJobs,
          reason: `校验请求异常: ${err.message}`,
          unpassedIndices: []
        },
        "*"
      );
    } finally {
      serverVerifyBusyInCards = false;
    }
  }

  function dispatchCardsSerialScheduler(config) {
    syncCardsUrlChangeAndResetLocalDone();
    const knowledgeid = getCardsKnowledgeId();
    const chapterKey = config.courseMeta?.chapterKey || "";
    const cardsText = extractCardsLessonContext();
    const pageCacheSig = `${chapterKey}_${location.search}`;
    if (chapterKey && cardsText.length >= 30 && cardsTextCachedKey !== pageCacheSig) {
      cardsTextCachedKey = pageCacheSig;
      chrome.runtime.sendMessage(
        { action: "CACHE_CHAPTER_TEXT", chapterKey, text: cardsText },
        () => {
          void chrome.runtime.lastError;
        }
      );
    }

    const jobBoxes = collectCardsJobBoxes();

    const total = jobBoxes.length;
    let unfinished = 0;
    let domUnfinished = 0;
    let activeBox = null;
    let activeIndex = -1;
    let activeType = "";
    let activeIsServerUnpassed = false;
    const jobListItems = [];

    jobBoxes.forEach((box, idx) => {
      const icon = box.classList.contains("ans-job-icon")
        ? box
        : box.querySelector(":scope > .ans-job-icon, .ans-job-icon");
      const finishedCls =
        box.classList.contains("ans-job-finished") ||
        Boolean(icon?.classList.contains("ans-job-finished"));
      const hitServerUnpassed = !finishedCls && boxMatchesServerUnpassed(box);
      const domDone = hitServerUnpassed ? false : isBoxDomDone(box);

      if (!domDone) domUnfinished += 1;

      const jobType = detectJobType(box);
      const isSkipped = localSkippedJobIndices.has(idx);
      const isDone = hitServerUnpassed
        ? false
        : domDone || localDoneJobIndices.has(idx) || isSkipped;

      const label =
        (icon?.getAttribute("aria-label") || icon?.getAttribute("title") || "").trim() || "-";
      jobListItems.push(
        `#${idx + 1}(${jobType},done=${isDone},finishedCls=${finishedCls},label=${label})`
      );

      if (!isDone) {
        unfinished += 1;
        if (activeBox === null || (hitServerUnpassed && !activeIsServerUnpassed)) {
          activeBox = box;
          activeIndex = idx;
          activeType = jobType;
          activeIsServerUnpassed = hitServerUnpassed;
        }
      }
    });

    const jobListLogSig = `${knowledgeid}_${total}_${unfinished}_${activeIndex}`;
    if (jobListLogSig !== lastCardsJobListLogSig) {
      lastCardsJobListLogSig = jobListLogSig;
      addLog(
        "CARDS",
        `任务清单(knowledgeid=${knowledgeid || "-"}, total=${total}, unfinished=${unfinished}, active=${
          activeIndex >= 0 ? activeIndex + 1 : "-"
        }): ${jobListItems.join(" | ") || "无"}`
      );
    }

    jobBoxes.forEach((box, idx) => {
      if (idx === activeIndex) return;
      const fr = box.tagName === "IFRAME" ? box : box.querySelector("iframe");
      if (fr) {
        try {
          fr.contentWindow?.postMessage({ type: "CX_COURSE_PAUSE_OTHER" }, "*");
        } catch (e) {}
      }
    });

    if (activeBox) {
      if (activeIndex !== lastTrackedActiveJobIndex) {
        lastTrackedActiveJobIndex = activeIndex;
        const speedForbidden = isSpeedForbiddenForBox(activeBox);
        addLog(
          "CARDS",
          `切换激活任务点 -> 第 ${activeIndex + 1}/${total} 项 [类型=${activeType}${
            speedForbidden ? ", 禁倍速" : ""
          }]`
        );
        try {
          activeBox.scrollIntoView({ behavior: "smooth", block: "center" });
        } catch (e) {}
      }

      const targetFrame =
        activeBox.tagName === "IFRAME" ? activeBox : activeBox.querySelector("iframe");
      const speedForbidden = isSpeedForbiddenForBox(activeBox);
      const effectiveRate = speedForbidden ? 1.0 : Number(config.playbackRate) || 1.0;
      const boxText = activeBox.innerText || "";
      const hasPassLimitBanner = /未达到及格线|及格线|及格分|请重做/.test(boxText);
      const runPayload = {
        type: "CX_COURSE_RUN_TARGET",
        jobIndex: activeIndex,
        jobType: activeType,
        lessonContext: activeType === "work" ? cardsText : "",
        hasPassLimitBanner,
        config: {
          ...config,
          effectiveRate,
          speedForbidden
        }
      };

      if (targetFrame) {
        try {
          targetFrame.contentWindow?.postMessage(runPayload, "*");
        } catch (e) {}
      } else if (activeBox.tagName === "VIDEO" || activeBox.querySelector("video")) {
        runActiveTargetInFrame(runPayload);
      }
    }

    window.top.postMessage(
      {
        type: "CX_COURSE_JOBS_REPORT",
        knowledgeid,
        cardsReady: true,
        total,
        unfinished,
        domUnfinished,
        skippedCount: localSkippedJobIndices.size,
        activeJobIndex: activeIndex,
        activeJobType: activeType
      },
      "*"
    );
  }

  // ---------- 3.6 视觉 AI 辅助判断（仅在满足安全停留时长且触底后调用） ----------
  async function verifyCurrentReadingWithVision(targetJobIndex) {
    if (isVisualVerifying) return;
    const now = Date.now();
    if (now < visualCheckDisabledUntil) return;
    if (now - lastVisualCheckTime < 7500) return;
    lastVisualCheckTime = now;

    isVisualVerifying = true;
    addLog("DOC", `第 ${targetJobIndex + 1} 项阅读已满足安全停留并触底，调用视觉 AI 复核绿标`);
    try {
      setHudVisible(false);
      await sleep(120);
      const capRes = await chrome.runtime.sendMessage({ action: "CAPTURE_TAB" });
      setHudVisible(true);

      if (!capRes?.dataUrl) return;

      const aiRes = await chrome.runtime.sendMessage({
        action: "CALL_AI",
        payload: {
          preferVision: true,
          messages: [
            {
              role: "system",
              content: `你是超星学习通自动化视觉状态判断助手。请观察当前浏览器学习页面截图，判断画面中当前正在查看的【阅读/文档任务点】上方是否已经显示绿色的“任务点已完成”字样或绿色对勾？
注意：如果画面中显示的是橙色圆点“任务点”或存在未播放完的视频，则 reading_completed 必须为 false。
严格返回纯 JSON：{"reading_completed": false}`
            },
            {
              role: "user",
              content: [
                {
                  type: "text",
                  text: "请判断当前画面中的阅读任务点是否已显示绿色完成标志，仅返回 JSON。"
                },
                {
                  type: "image_url",
                  image_url: { url: capRes.dataUrl }
                }
              ]
            }
          ]
        }
      });

      if (aiRes?.error) {
        if (String(aiRes.error).includes("NO_VISION_MODEL")) {
          visualCheckDisabledUntil = Date.now() + 180000;
          addLog("DOC", "未配置独立视觉模型，跳过视觉复核并改用 DOM/服务端状态判断", "WARN");
        }
        return;
      }

      if (aiRes?.data?.reading_completed === true) {
        addLog("DOC", `视觉复核通过：第 ${targetJobIndex + 1} 项阅读任务显示绿色完成标志`);
        document.querySelectorAll("iframe").forEach((fr) => {
          try {
            fr.contentWindow?.postMessage(
              { type: "CX_MARK_JOB_DONE", jobIndex: targetJobIndex },
              "*"
            );
          } catch (e) {}
        });
      }
    } finally {
      isVisualVerifying = false;
    }
  }

  // ---------- 3.7 自动切换子标签或进入下一章 ----------
  function getActiveCardsIframe() {
    const idFrames = Array.from(document.querySelectorAll("iframe#iframe")).filter((fr) =>
      isElementVisible(fr)
    );
    if (idFrames.length > 0) {
      const cardsIdFrame = idFrames.find((fr) =>
        (fr.getAttribute("src") || "").includes("/knowledge/cards")
      );
      return cardsIdFrame || idFrames[idFrames.length - 1];
    }

    const cardsFrames = Array.from(
      document.querySelectorAll('iframe[src*="/knowledge/cards"]')
    ).filter((fr) => isElementVisible(fr));
    if (cardsFrames.length > 0) {
      return cardsFrames[cardsFrames.length - 1];
    }

    return null;
  }

  function postMessageToActiveCardsIframe(payload) {
    const activeFrame = getActiveCardsIframe();
    if (activeFrame) {
      try {
        activeFrame.contentWindow?.postMessage(payload, "*");
      } catch (e) {}
      return;
    }
    const visibleFrames = Array.from(document.querySelectorAll("iframe")).filter((fr) =>
      isElementVisible(fr)
    );
    visibleFrames.forEach((fr) => {
      try {
        fr.contentWindow?.postMessage(payload, "*");
      } catch (e) {}
    });
  }

  function validateActiveCardsMessage(event, data, msgType) {
    const topChapterId = getTopCourseMeta().chapterId || "";
    const childKnowledgeId = String(data?.knowledgeid || "").replace(/\D+/g, "");
    const activeFrame = getActiveCardsIframe();
    const logSource = msgType === "CX_SERVER_VERIFY_RESULT" ? "VERIFY" : "TOP";

    if (activeFrame) {
      if (!event.source || event.source !== activeFrame.contentWindow) {
        addLog(
          logSource,
          `丢弃非当前可见主 iframe 上报的 ${msgType}（顶层 chapterId=${
            topChapterId || "-"
          }，子帧 knowledgeid=${childKnowledgeId || "-"}）`,
          "WARN"
        );
        return false;
      }
    } else {
      const fromVisibleIframe =
        Boolean(event.source) &&
        Array.from(document.querySelectorAll("iframe")).some(
          (fr) => isElementVisible(fr) && fr.contentWindow === event.source
        );
      if (!fromVisibleIframe) {
        addLog(
          logSource,
          `丢弃隐藏/失效 iframe 上报的 ${msgType}（顶层 chapterId=${
            topChapterId || "-"
          }，子帧 knowledgeid=${childKnowledgeId || "-"}）`,
          "WARN"
        );
        return false;
      }
    }

    if (topChapterId && childKnowledgeId && topChapterId !== childKnowledgeId) {
      addLog(
        logSource,
        `丢弃章节 ID 不匹配的 ${msgType}（顶层 chapterId=${topChapterId}，子帧 knowledgeid=${childKnowledgeId}）`,
        "WARN"
      );
      return false;
    }

    return true;
  }

  function getActiveCatalogUnfinishedCount() {
    const activeEl = document.querySelector(
      "#coursetree .posCatalog_active, #coursetree .currents, .posCatalog_active, .chapter_item.currents"
    );
    if (!activeEl) return 0;

    const container =
      activeEl.closest(".posCatalog_select, li[id^='cur'], div[id^='cur'], .chapter_item") ||
      activeEl;

    const isNotHidden = (el) => {
      if (!el) return false;
      try {
        const style = window.getComputedStyle(el);
        return (
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          parseFloat(style.opacity) !== 0
        );
      } catch (e) {
        return true;
      }
    };

    const completedEls = Array.from(container.querySelectorAll(".icon_Completed"));
    if (
      (activeEl.classList.contains("icon_Completed") && isNotHidden(activeEl)) ||
      completedEls.some((el) => isNotHidden(el))
    ) {
      return 0;
    }

    const badgeEls = Array.from(
      container.querySelectorAll(".jobUnfinishCount, .orangeNew")
    );
    let maxCount = 0;
    let hasVisibleOrange = false;
    let hiddenInputCount = 0;

    badgeEls.forEach((el) => {
      if (el.tagName === "INPUT") {
        const v = parseInt(String(el.value || el.getAttribute("value") || "").trim(), 10);
        if (!Number.isNaN(v) && v > hiddenInputCount) {
          hiddenInputCount = v;
        }
        return;
      }
      if (!isNotHidden(el)) return;
      if (el.classList.contains("orangeNew")) {
        hasVisibleOrange = true;
      }
      const txt = (el.innerText || el.textContent || "").trim();
      const m = txt.match(/\d+/);
      if (m) {
        const num = parseInt(m[0], 10);
        if (!Number.isNaN(num) && num > maxCount) {
          maxCount = num;
        }
      }
    });

    if (maxCount > 0) return maxCount;
    if (hasVisibleOrange && hiddenInputCount > 0) return hiddenInputCount;
    return 0;
  }

  function hasUnswitchedNextSubTab() {
    const subTabs = Array.from(
      document.querySelectorAll("#prev_tab .prev_ul li, .prev_ul li, .tabtags span")
    ).filter((el) => isElementVisible(el));
    if (subTabs.length <= 1) return false;
    const activeIdx = subTabs.findIndex(
      (el) => el.classList.contains("active") || el.classList.contains("currents")
    );
    if (activeIdx === -1 || activeIdx + 1 >= subTabs.length) return false;
    const nextLabel = subTabs[activeIdx + 1].innerText.trim();
    const tabKey = `tab_${location.search}_${nextLabel}`;
    return !failedCatalogKeys.has(tabKey);
  }

  function guardCatalogUnfinishedBeforeAdvance(triggerSource, childKnowledgeId = "") {
    if (hasUnswitchedNextSubTab()) return false;
    const catalogUnfinished = getActiveCatalogUnfinishedCount();
    if (catalogUnfinished <= 0) {
      catalogConflictCount = 0;
      lastCatalogConflictTime = 0;
      return false;
    }

    const now = Date.now();
    const topChapterId = getTopCourseMeta().chapterId || "-";
    const kid = String(childKnowledgeId || lastJobSummary.knowledgeid || "").replace(/\D+/g, "") || "-";
    const domJobs = lastJobSummary.total;

    if (catalogConflictCount > 0 && now - lastCatalogConflictTime < 4000) {
      return true;
    }

    catalogConflictCount += 1;
    lastCatalogConflictTime = now;

    if (catalogConflictCount >= 2) {
      advanceHalted = true;
      pendingAdvance = null;
      addLog(
        "VERIFY",
        `目录未完成角标交叉核验连续 ${catalogConflictCount} 次冲突（来源=${triggerSource}，顶层 chapterId=${topChapterId}，子帧 knowledgeid=${kid}，DOM 任务数=${domJobs}，目录未完成数=${catalogUnfinished}），已自动暂停刷课防止误跳未完成任务！`,
        "ERROR"
      );
      chrome.runtime.sendMessage({ action: "STOP_COURSE" });
      updateHud("当前章节仍有未完成任务点但页面未识别，已暂停防误跳", null);
      return true;
    }

    addLog(
      "VERIFY",
      `拦截跳章（第 ${catalogConflictCount}/2 次冲突，来源=${triggerSource}）：左侧目录仍显示未完成角标（顶层 chapterId=${topChapterId}，子帧 knowledgeid=${kid}，DOM 任务数=${domJobs}，目录未完成数=${catalogUnfinished}），等待重试复核...`,
      "WARN"
    );
    if (catalogConflictCount === 1) {
      postMessageToActiveCardsIframe({ type: "CX_DUMP_CARDS_DIAG" });
    }
    lastMediaReport = `目录仍有 ${catalogUnfinished} 项未完成角标，拦截防误跳(${catalogConflictCount}/2)`;
    return true;
  }

  function resetSectionTracking() {
    cardEnterTime = Date.now();
    localDoneJobIndices.clear();
    localSkippedJobIndices.clear();
    serverUnpassedIds.clear();
    lastJobSummary = {
      cardsReady: false,
      knowledgeid: "",
      total: 0,
      unfinished: 0,
      domUnfinished: 0,
      skippedCount: 0,
      activeJobIndex: -1,
      activeJobType: ""
    };
    lastMediaReport = "";
    activeJobIndexReported = -1;
    activeJobTypeReported = "";
    activeJobStartTime = Date.now();
    docAtBottomTicks = 0;
    serverVerifyState = "idle";
    serverVerifyLastTime = 0;
    serverVerifyRetries = 0;
    serverVerifyNetworkFails = 0;
    serverVerifyLoginFails = 0;
    catalogConflictCount = 0;
    lastCatalogConflictTime = 0;
    topLoginProbePending = false;
    if (topLoginProbeTimer) {
      clearTimeout(topLoginProbeTimer);
      topLoginProbeTimer = null;
    }
    if (window.top === window.self) {
      postMessageToActiveCardsIframe({ type: "CX_RESET_LOCAL_DONE" });
    }
  }

  // 切章生效检测状态（v3.9.3：防父级大章/锁定节点死循环）
  const failedCatalogKeys = new Set(); // 本次会话临时跳过的无效目录节点
  let pendingAdvance = null; // { sig, via, key, label, time }
  let advanceCatalogFailStreak = 0; // 目录点击连续未切章次数
  let advanceNoResponseCount = 0; // 累计连续切章无响应次数
  let advanceHalted = false;
  const ADVANCE_VERIFY_WAIT_MS = 10000;
  const CATALOG_JUMP_ONCLICK_RE = /getTeacherAjax|toOld/i;

  function getCatalogJumpTarget(item) {
    if (!item) return null;
    if (CATALOG_JUMP_ONCLICK_RE.test(item.getAttribute("onclick") || "")) return item;
    const byOnclick = Array.from(item.querySelectorAll("[onclick]")).find((el) =>
      CATALOG_JUMP_ONCLICK_RE.test(el.getAttribute("onclick") || "")
    );
    if (byOnclick) return byOnclick;
    if (/^cur\d+/i.test(item.id || "")) {
      return item.querySelector(".posCatalog_name, a, span") || item;
    }
    const link = item.querySelector("a[href]");
    const href = (link?.getAttribute("href") || "").trim();
    if (link && href && !/^javascript:\s*(void\(0\))?;?$/i.test(href) && href !== "#") {
      return link;
    }
    return null;
  }

  function isCatalogParentNode(item) {
    if (item.classList.contains("firstLayer")) return true;
    if (item.querySelector(".firstLayer, ul, ol, .posCatalog_level, .posCatalog_select")) return true;
    // 自身是折叠目录头（仅含展开箭头/标题、无小节跳转能力）
    if (item.querySelector(".posCatalog_title") && !getCatalogJumpTarget(item)) return true;
    return false;
  }

  function isCatalogLocked(item) {
    if (item.querySelector(".icon_lock, .lock, .icon-lock, .catalog_lock, .locked")) return true;
    if (/(^|\s)(icon_)?lock(ed)?(\s|$)/i.test(item.className || "")) return true;
    const tip = `${item.getAttribute("title") || ""} ${
      item.querySelector("[title]")?.getAttribute("title") || ""
    }`;
    return /未解锁|未开放|暂未开放|已锁定|闯关模式/.test(tip);
  }

  function getCatalogKey(item, jumpTarget) {
    if (item.id) return `id_${item.id}`;
    const m = (jumpTarget?.getAttribute("onclick") || "").match(/(\d{5,})['"]?\s*\)?\s*;?\s*$/);
    if (m) return `ch_${m[1]}`;
    return `t_${(item.innerText || "").replace(/\s+/g, " ").trim().slice(0, 40)}`;
  }

  function expandCollapsedCatalogAncestors(item) {
    let p = item.parentElement;
    let expanded = false;
    while (p && p.id !== "coursetree" && p !== document.body) {
      try {
        if (window.getComputedStyle(p).display === "none") {
          const header = p.previousElementSibling;
          if (header) {
            const toggle =
              header.querySelector(".posCatalog_title, .icon_arrow, .catalog_arrow") || header;
            toggle.click();
            expanded = true;
          }
          if (window.getComputedStyle(p).display === "none") {
            p.style.display = "";
          }
        }
      } catch (e) {}
      p = p.parentElement;
    }
    return expanded;
  }

  function collectLeafCatalogCandidates() {
    const raw = Array.from(
      document.querySelectorAll(
        "#coursetree .posCatalog_select, #coursetree li[id^='cur'], #coursetree div[id^='cur'], .chapter_item"
      )
    );
    const uniq = raw.filter((el, i) => raw.indexOf(el) === i);
    // 若某节点内部还包含其他候选节点，说明它是父级容器，排除
    const leaves = uniq.filter((el) => !uniq.some((o) => o !== el && el.contains(o)));
    return leaves;
  }

  function haltAdvanceNoResponse(reason) {
    advanceHalted = true;
    pendingAdvance = null;
    addLog(
      "TOP",
      `切章无响应（可能遇章节锁定或目录结构变更），已暂停等待人工处理${reason ? `：${reason}` : ""}`,
      "ERROR"
    );
    chrome.runtime.sendMessage({ action: "STOP_COURSE" });
    updateHud("切章无响应（可能遇章节锁定或目录结构变更），已暂停等待人工处理", null);
  }

  function markAdvanceIssued(via, key, label) {
    pendingAdvance = {
      sig: lastCardSignature,
      via,
      key: key || "",
      label: label || "",
      time: Date.now()
    };
  }

  function handleAdvanceNoResponse() {
    const p = pendingAdvance;
    if (!p) return;
    pendingAdvance = null;
    advanceNoResponseCount += 1;
    if (p.key) failedCatalogKeys.add(p.key);
    if (p.via === "catalog") advanceCatalogFailStreak += 1;
    const waitedSec = ((Date.now() - p.time) / 1000).toFixed(1);
    addLog(
      "TOP",
      `切章指令发出 ${waitedSec}s 后页面仍停留在原章节（方式=${p.via}，目标=${p.label || "-"}），已加入本次临时跳过集合（连续无响应 ${advanceNoResponseCount}/3）`,
      "WARN"
    );
    if (advanceNoResponseCount >= 3) {
      haltAdvanceNoResponse(`连续 ${advanceNoResponseCount} 次切章页面未变化`);
      return;
    }
    // 不重跑服务端校验，直接顺延尝试下一个合法节点 / 降级下一节按钮
    advanceToNextSectionOrChapter({ force: true });
  }

  function findNativeNextButton() {
    return (
      document.querySelector("#prevNextFocusNext, .nextChapter") ||
      Array.from(document.querySelectorAll("a, button, div, span")).find(
        (el) => el.children.length === 0 && el.innerText.trim() === "下一节"
      ) ||
      null
    );
  }

  function advanceToNextSectionOrChapter(opts = {}) {
    if (advanceHalted) return;
    if (pendingAdvance && !opts.force) return;
    const now = Date.now();
    if (!opts.force && now - lastAdvanceTime < 5000) return;
    lastAdvanceTime = now;

    const useNextBtnOnly = advanceCatalogFailStreak >= 2;

    if (!useNextBtnOnly) {
      const subTabs = Array.from(
        document.querySelectorAll("#prev_tab .prev_ul li, .prev_ul li, .tabtags span")
      ).filter((el) => isElementVisible(el));

      if (subTabs.length > 1) {
        const activeIdx = subTabs.findIndex(
          (el) => el.classList.contains("active") || el.classList.contains("currents")
        );
        if (activeIdx !== -1 && activeIdx + 1 < subTabs.length) {
          const nextTab = subTabs[activeIdx + 1];
          const nextLabel = nextTab.innerText.trim();
          const tabKey = `tab_${location.search}_${nextLabel}`;
          if (!failedCatalogKeys.has(tabKey)) {
            addLog("TOP", `服务端核验通过，切换至同节下一子标签 [${nextLabel}]`);
            markAdvanceIssued("subtab", tabKey, nextLabel);
            nextTab.click();
            return;
          }
        }
      }

      const leaves = collectLeafCatalogCandidates();
      const activeEl = document.querySelector(
        "#coursetree .posCatalog_active, #coursetree .currents, .chapter_item.currents"
      );

      if (activeEl) {
        for (const item of leaves) {
          if (item === activeEl || item.contains(activeEl)) continue;
          if (!(activeEl.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
          if (isCatalogParentNode(item)) continue;
          if (isCatalogLocked(item)) continue;

          const jumpTarget = getCatalogJumpTarget(item);
          if (!jumpTarget) continue;

          const isCompleted = Boolean(item.querySelector(".icon_Completed"));
          const badgeEl = item.querySelector(".jobUnfinishCount, .orangeNew");
          const badgeNum = badgeEl ? parseInt(badgeEl.innerText.trim(), 10) : NaN;
          if (isCompleted) continue;
          if (!Number.isNaN(badgeNum) && badgeNum === 0) continue;

          const key = getCatalogKey(item, jumpTarget);
          if (failedCatalogKeys.has(key)) continue;

          const targetTitle = (item.innerText || jumpTarget.innerText || "")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 24);
          const expanded = expandCollapsedCatalogAncestors(item);
          addLog(
            "TOP",
            `服务端核验通过，进入目录下一未完成小节: ${targetTitle}${expanded ? "（已展开折叠父章节）" : ""}`
          );
          markAdvanceIssued("catalog", key, targetTitle);
          jumpTarget.click();
          return;
        }
      }
    } else {
      addLog("TOP", `目录点击已连续 ${advanceCatalogFailStreak} 次未切章，降级点击页面原生【下一节】按钮`, "WARN");
    }

    const nextBtn = findNativeNextButton();

    if (nextBtn) {
      addLog("TOP", "服务端核验通过，点击页面【下一节】按钮推进课程");
      markAdvanceIssued("nextBtn", "", "下一节");
      nextBtn.click();
    } else if (useNextBtnOnly || advanceNoResponseCount > 0) {
      haltAdvanceNoResponse("目录节点均无效且未找到【下一节】按钮");
    } else {
      addLog("TOP", "未发现更多未完成章节，课程全部刷完，自动停止");
      chrome.runtime.sendMessage({ action: "STOP_COURSE" });
      updateHud("当前课程所有章节已全部刷完！", null);
    }
  }

  // ---------- 3.8 顶层学习页面主调度（切章前强制核验服务端真绿标） ----------
  async function handleTopCourseTick(config, resetLocks = false) {
    setCourseMarker(true);
    const url = location.href;

    if (resetLocks) {
      clearErrorCooldownLocksInFrame();
      failedCatalogKeys.clear();
      pendingAdvance = null;
      advanceCatalogFailStreak = 0;
      advanceNoResponseCount = 0;
      advanceHalted = false;
      catalogConflictCount = 0;
      lastCatalogConflictTime = 0;
      document.querySelectorAll("iframe").forEach((fr) => {
        try {
          fr.contentWindow?.postMessage({ type: "CX_RESET_ERROR_LOCKS" }, "*");
        } catch (e) {}
      });
    }

    if (!url.includes("studentstudy") && !url.includes("mycourse")) {
      updateHud("请先进入具体课程的章节学习页面，再开启后台刷课", "course");
      return;
    }

    const topCaptcha = await detectAndSolveCaptchaInFrame();
    if (topCaptcha) {
      updateHud("检测到【9010】验证码，正在处理...", "course");
      return;
    }

    const courseMeta = getTopCourseMeta();
    const chapterName = (courseMeta.chapterTitle || "当前章节").slice(0, 18);

    const subTabEl = document.querySelector("#prev_tab .prev_ul li.active, .prev_ul li.active");
    const subTabName = subTabEl ? ` [${subTabEl.innerText.trim()}]` : "";
    const sig = `${location.search}_${courseMeta.chapterId || ""}_${chapterName}_${subTabName}`;

    const activeCardsFrame = getActiveCardsIframe();
    const activeCardsSrc = (activeCardsFrame?.getAttribute("src") || "").split("#")[0];
    const cardsUrlChanged = Boolean(
      activeCardsSrc && lastActiveCardsIframeSrc && activeCardsSrc !== lastActiveCardsIframeSrc
    );

    if (sig !== lastCardSignature || cardsUrlChanged) {
      if (pendingAdvance) {
        // 切章已生效：清零无响应计数
        pendingAdvance = null;
        advanceCatalogFailStreak = 0;
        advanceNoResponseCount = 0;
      }
      if (sig !== lastCardSignature) {
        lastCardSignature = sig;
        addLog("TOP", `进入章节视图: ${chapterName}${subTabName} (chapterId=${courseMeta.chapterId || "-"})`);
      }
      resetSectionTracking();
    }
    if (activeCardsSrc) {
      lastActiveCardsIframeSrc = activeCardsSrc;
    }

    if (advanceHalted) return;

    const enrichedConfig = { ...config, courseMeta };
    postMessageToActiveCardsIframe({ type: "CX_COURSE_CHILD_TICK", config: enrichedConfig });

    const elapsedSec = (Date.now() - cardEnterTime) / 1000;
    const doneCount = Math.max(0, lastJobSummary.total - lastJobSummary.unfinished);
    const jobText = lastJobSummary.cardsReady
      ? lastJobSummary.total > 0
        ? `任务点 ${doneCount}/${lastJobSummary.total}`
        : "无任务点"
      : "加载章节中...";

    let detailText = lastMediaReport;
    if (!detailText && lastJobSummary.activeJobType === "work") {
      detailText =
        config.autoChapterQuiz === false
          ? "章节测验（已关闭自动答）"
          : "章节测验（准备AI自动作答...）";
    }
    if (serverVerifyState === "pending") {
      detailText = "正在向服务端校验真实绿标...";
    }
    if (pendingAdvance) {
      detailText = `已发出切章指令，等待页面跳转...（连续无响应 ${advanceNoResponseCount}/3）`;
    }
    const mediaText = detailText ? ` | ${detailText}` : "";

    updateHud(
      `后台刷课中：${chapterName}${subTabName} (${jobText}${mediaText})`,
      "course"
    );

    if (
      lastJobSummary.cardsReady &&
      lastJobSummary.activeJobType === "doc" &&
      docAtBottomTicks >= 1 &&
      config.visualCheck !== false
    ) {
      verifyCurrentReadingWithVision(lastJobSummary.activeJobIndex);
    }

    // 切章生效检测：已发出切章指令时不再重跑服务端校验，超时未跳转则标记无效并顺延/降级
    if (pendingAdvance) {
      if (sig === pendingAdvance.sig && Date.now() - pendingAdvance.time >= ADVANCE_VERIFY_WAIT_MS) {
        handleAdvanceNoResponse();
      }
      return;
    }

    // 切章控制：单页完成后先校验服务端真实绿标（isPassed===true），确认落盘后再切章
    if (config.autoNext !== false && lastJobSummary.cardsReady && elapsedSec > 4.5) {
      const confirmedZeroJobPage = lastJobSummary.total === 0 && elapsedSec > 6.5;
      if (confirmedZeroJobPage) {
        if (guardCatalogUnfinishedBeforeAdvance("zero_job_page", lastJobSummary.knowledgeid)) {
          return;
        }
        advanceToNextSectionOrChapter();
        return;
      }

      const allLocalJobsDone =
        lastJobSummary.total > 0 && lastJobSummary.unfinished === 0;

      if (allLocalJobsDone && (lastJobSummary.skippedCount || 0) > 0 && config.skipSavedQuizToNext !== true) {
        addLog(
          "TOP",
          `本节其余任务点已全部完成，剩余 ${lastJobSummary.skippedCount} 项待核对测验需人工提交，已自动暂停后台刷课（停止空转）`,
          "WARN"
        );
        chrome.runtime.sendMessage({ action: "STOP_COURSE" });
        updateHud(
          `本节其余任务已完成！请核对并提交 ${lastJobSummary.skippedCount} 项待核对测验`,
          null
        );
        return;
      }

      if (allLocalJobsDone) {
        if (config.strictServerVerify === false) {
          if (guardCatalogUnfinishedBeforeAdvance("no_strict_verify", lastJobSummary.knowledgeid)) {
            return;
          }
          advanceToNextSectionOrChapter();
          return;
        }

        if (serverVerifyState === "passed") {
          if (guardCatalogUnfinishedBeforeAdvance("server_verify_passed", lastJobSummary.knowledgeid)) {
            serverVerifyState = advanceHalted ? "failed" : "idle";
            serverVerifyLastTime = Date.now();
            return;
          }
          advanceToNextSectionOrChapter();
          return;
        }

        // 切章冷却期内不再重复请求 /knowledge/cards
        const now = Date.now();
        if (pendingAdvance || now - lastAdvanceTime < 5000 || topLoginProbePending) {
          return;
        }

        // 每 6 秒发起一次服务端真绿标校验，确认服务器已落盘再切换章节（12秒无回包自动复位）
        if (serverVerifyState === "pending" && now - serverVerifyLastTime >= 12000) {
          serverVerifyState = "idle";
        }
        if (serverVerifyState !== "pending" && serverVerifyState !== "passed" && now - serverVerifyLastTime >= 6000) {
          serverVerifyState = "pending";
          serverVerifyLastTime = now;
          addLog(
            "VERIFY",
            `本页 ${lastJobSummary.total} 项任务已结束（chapterId=${
              courseMeta.chapterId || "-"
            }，knowledgeid=${
              lastJobSummary.knowledgeid || "-"
            }），正在向服务端核验真实绿标状态 (第 ${
              serverVerifyRetries + serverVerifyNetworkFails + serverVerifyLoginFails + 1
            } 次)...`
          );
          postMessageToActiveCardsIframe({ type: "CX_REQUEST_SERVER_VERIFY" });
        }
      } else {
        // 如果仍有未完成任务，重置校验与目录冲突状态
        if (serverVerifyState !== "idle") {
          serverVerifyState = "idle";
        }
        if (catalogConflictCount > 0) {
          catalogConflictCount = 0;
          lastCatalogConflictTime = 0;
        }
      }
    }
  }

  async function probeTopLoginRedirect() {
    const probeUrl = location.href.split("#")[0];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const resp = await fetch(probeUrl, {
        method: "GET",
        credentials: "include",
        cache: "no-store",
        redirect: "follow",
        signal: controller.signal
      });
      const finalUrl = String(resp.url || probeUrl);
      if (/passport\d*\.chaoxing\.com|\/login\b|\/v2\/login/i.test(finalUrl)) {
        return { expired: true, reason: `顶层探测跳转登录页 (${finalUrl})` };
      }
      const html = await resp.text();
      if (isExplicitLoginPageHtml(html)) {
        return { expired: true, reason: "顶层探测返回明确登录页内容" };
      }
      return { expired: false, ok: resp.ok };
    } catch (err) {
      // 同源请求若因跨域重定向至 passport*.chaoxing.com 触发 CORS TypeError，再走后台代理确认真实重定向目标
      try {
        const bgRes = await chrome.runtime.sendMessage({
          action: "FETCH_CARDS_HTML",
          url: probeUrl
        });
        if (bgRes?.loginExpired) {
          return { expired: true, reason: `顶层探测确认已跳转登录页 (${bgRes.finalUrl || "passport"})` };
        }
        if (bgRes?.ok && typeof bgRes.html === "string") {
          if (isExplicitLoginPageHtml(bgRes.html)) {
            return { expired: true, reason: "顶层探测返回明确登录页内容" };
          }
          return { expired: false, ok: true };
        }
      } catch (e) {}
      return { expired: false, networkError: true };
    } finally {
      clearTimeout(timer);
    }
  }

  // ---------- 3.9 跨 Frame 消息通信 ----------
  window.addEventListener("message", (event) => {
    const data = event.data;
    if (!data || typeof data !== "object") return;

    if (data.type === "CX_RESET_ERROR_LOCKS") {
      clearErrorCooldownLocksInFrame();
      document.querySelectorAll("iframe").forEach((fr) => {
        try {
          fr.contentWindow?.postMessage(data, "*");
        } catch (e) {}
      });
      return;
    }

    if (data.type === "CX_RESET_LOCAL_DONE") {
      if (isCardsDocument()) {
        localDoneJobIndices.clear();
        localSkippedJobIndices.clear();
        serverUnpassedIds.clear();
        lastTrackedActiveJobIndex = -1;
        lastCardsJobListLogSig = "";
      }
      return;
    }

    if (data.type === "CX_DUMP_CARDS_DIAG") {
      if (isCardsDocument()) {
        const localMArg = extractLocalMArgFromDocument();
        const mArgOk = Boolean(localMArg && Array.isArray(localMArg.attachments));
        const unpassedItems = mArgOk
          ? localMArg.attachments
              .filter((att) => isMArgUnfinishedJob(att))
              .map((att) => {
                const jid =
                  att.jobid || att._jobid || att.property?.jobid || att.property?._jobid || "-";
                const oid = att.property?.objectid || att.objectid || "-";
                return `${att.type || "?"}(job=${String(att.job)},isPassed=${String(
                  att.isPassed
                )},jobid=${jid},objectid=${oid})`;
              })
          : [];
        const allAttachBlocks = Array.from(document.querySelectorAll(".ans-attach-ct"));
        const domUnfinishedAttachCount = allAttachBlocks.filter(
          (block) => !isBoxDomDone(block)
        ).length;
        const videoIframes = Array.from(document.querySelectorAll("iframe")).filter((fr) => {
          const s = (fr.getAttribute("src") || "").toLowerCase();
          const c = (fr.className || "").toLowerCase();
          return s.includes("video") || c.includes("insertvideo");
        });
        const videoInfo = videoIframes.map((fr, i) => {
          const p = fr.closest(".ans-attach-ct") || fr.parentElement;
          const finished = Boolean(
            p?.classList.contains("ans-job-finished") ||
              p?.querySelector(".ans-job-finished")
          );
          return `#${i + 1}:finished=${finished}`;
        });
        addLog(
          "DIAG",
          `卡片诊断(knowledgeid=${getCardsKnowledgeId() || "-"})：mArg解析=${
            mArgOk ? "成功" : "失败"
          } | mArg未完成任务(${unpassedItems.length})=[${
            unpassedItems.join("; ") || "无"
          }] | DOM未完成.ans-attach-ct=${domUnfinishedAttachCount}/${
            allAttachBlocks.length
          } | 视频iframe数=${videoIframes.length}(${videoInfo.join(", ") || "无"})`,
          "WARN"
        );
      } else {
        postMessageToActiveCardsIframe(data);
      }
      return;
    }

    if (data.type === "CX_REQUEST_SERVER_VERIFY") {
      if (window.top === window.self && (serverVerifyState === "passed" || pendingAdvance || Date.now() - lastAdvanceTime < 5000)) {
        return;
      }
      if (isCardsDocument()) {
        verifyCardsProgressWithServer();
      } else {
        postMessageToActiveCardsIframe(data);
      }
      return;
    }

    if (data.type === "CX_SERVER_VERIFY_RESULT" && window.top === window.self) {
      if (!validateActiveCardsMessage(event, data, "CX_SERVER_VERIFY_RESULT")) {
        return;
      }
      if (serverVerifyState === "passed" || pendingAdvance || Date.now() - lastAdvanceTime < 5000) {
        return;
      }
      const verifyKid = String(data.knowledgeid || "").replace(/\D+/g, "") || "-";
      if (data.ok) {
        if (guardCatalogUnfinishedBeforeAdvance("server_verify", data.knowledgeid)) {
          serverVerifyState = advanceHalted ? "failed" : "idle";
          serverVerifyLastTime = Date.now();
          return;
        }
        serverVerifyState = "passed";
        serverVerifyRetries = 0;
        serverVerifyNetworkFails = 0;
        serverVerifyLoginFails = 0;
        topLoginProbePending = false;
        if (topLoginProbeTimer) {
          clearTimeout(topLoginProbeTimer);
          topLoginProbeTimer = null;
        }
        const viaTag = data.via === "sw" ? " [后台代理]" : "";
        if (data.mArgParsed === false) {
          addLog(
            "VERIFY",
            `mArg解析失败，回退DOM校验通过${viaTag}（knowledgeid=${verifyKid}，DOM共 ${
              data.totalJobs ?? 0
            } 项已完成），允许切章`,
            "WARN"
          );
        } else {
          addLog(
            "VERIFY",
            `服务端真绿标校验通过${viaTag}（knowledgeid=${verifyKid}，共 ${
              data.totalJobs ?? 0
            } 项全部 isPassed=true），允许安全切章`
          );
        }
        advanceToNextSectionOrChapter();
        return;
      }

      const errType = data.errorType || "unpassed";

      // 1) 登录态过期：首次不立即 STOP_COURSE，退避 4s 后由 window.top 发起同源轻量探测二次确认；连续 2 次确认真跳转登录页才停止
      if (errType === "login_expired") {
        if (topLoginProbePending) return;
        topLoginProbePending = true;
        serverVerifyState = "pending";
        serverVerifyLastTime = Date.now() + 10000;
        const captureSig = lastCardSignature;
        const iframeDomDone = Boolean(data.domAllDone);
        addLog(
          "VERIFY",
          `子页面上报疑似登录失效（knowledgeid=${verifyKid}，${data.reason}），退避 4 秒后将由顶层页面发起同源轻量探测复核...`,
          "WARN"
        );
        lastMediaReport = "疑似登录异常，4秒后顶层复核登录态...";

        if (topLoginProbeTimer) clearTimeout(topLoginProbeTimer);
        topLoginProbeTimer = setTimeout(async () => {
          topLoginProbeTimer = null;
          if (!document.documentElement.hasAttribute("data-cx-autocourse") || captureSig !== lastCardSignature) {
            topLoginProbePending = false;
            return;
          }
          const probe = await probeTopLoginRedirect();
          topLoginProbePending = false;
          if (!document.documentElement.hasAttribute("data-cx-autocourse") || captureSig !== lastCardSignature) {
            return;
          }

          if (probe.expired) {
            serverVerifyLoginFails += 1;
            serverVerifyState = "failed";
            if (serverVerifyLoginFails >= 2) {
              addLog(
                "VERIFY",
                `连续 ${serverVerifyLoginFails} 次确认超星登录态已真实跳转登录页（knowledgeid=${verifyKid}，${probe.reason}），已自动停止刷课！请重新登录`,
                "ERROR"
              );
              chrome.runtime.sendMessage({ action: "STOP_COURSE" });
              updateHud("超星登录态已失效，已自动停止，请重新登录！", null);
              return;
            }
            addLog(
              "VERIFY",
              `第 ${serverVerifyLoginFails}/2 次确认顶层跳转登录页（knowledgeid=${verifyKid}，${probe.reason}），暂不立即停止，等待下轮再次核验确认...`,
              "WARN"
            );
            lastMediaReport = `登录态异常复核(${serverVerifyLoginFails}/2)`;
            serverVerifyLastTime = Date.now();
            return;
          }

          // 顶层登录态仍然有效（仅是旧 iframe 链接异常）
          serverVerifyLoginFails = 0;
          const domAllGreen =
            iframeDomDone || (lastJobSummary.total > 0 && lastJobSummary.domUnfinished === 0);
          if (domAllGreen) {
            if (guardCatalogUnfinishedBeforeAdvance("login_probe_fallback", data.knowledgeid)) {
              serverVerifyState = advanceHalted ? "failed" : "idle";
              serverVerifyLastTime = Date.now();
              return;
            }
            addLog(
              "VERIFY",
              `顶层登录态探测仍然有效（knowledgeid=${verifyKid}，仅旧 iframe 链接异常: ${data.reason}），且当前页面 DOM 真实绿标已全部完成，安全降级放行切章`,
              "WARN"
            );
            serverVerifyState = "passed";
            serverVerifyRetries = 0;
            serverVerifyNetworkFails = 0;
            advanceToNextSectionOrChapter();
            return;
          }

          addLog(
            "VERIFY",
            `顶层登录态探测仍然有效（knowledgeid=${verifyKid}，仅旧 iframe 链接异常: ${data.reason}），但当前 DOM 仍有未完成任务点，继续等待完成后重试`,
            "WARN"
          );
          serverVerifyState = "failed";
          serverVerifyLastTime = Date.now();
        }, 4000);
        return;
      }

      serverVerifyLoginFails = 0;

      // 2) 网络/CORS/超时异常：区分 DOM 是否已经全绿，避免 Failed to fetch 导致 500+ 次死循环
      if (errType === "network") {
        serverVerifyNetworkFails += 1;
        serverVerifyState = "failed";
        const domAllGreen =
          Boolean(data.domAllDone) ||
          (lastJobSummary.total > 0 && lastJobSummary.domUnfinished === 0);

        if (domAllGreen && serverVerifyNetworkFails >= 2) {
          if (guardCatalogUnfinishedBeforeAdvance("network_fallback", data.knowledgeid)) {
            serverVerifyState = advanceHalted ? "failed" : "idle";
            serverVerifyLastTime = Date.now();
            return;
          }
          addLog(
            "VERIFY",
            `服务端二次校验连续 ${serverVerifyNetworkFails} 次网络异常 (knowledgeid=${verifyKid}，${data.reason})，但当前页面 DOM 真实绿标已全部变绿，安全降级放行切章`,
            "WARN"
          );
          serverVerifyState = "passed";
          serverVerifyNetworkFails = 0;
          serverVerifyRetries = 0;
          advanceToNextSectionOrChapter();
          return;
        }

        addLog(
          "VERIFY",
          `校验网络异常 (${serverVerifyNetworkFails}/5，knowledgeid=${verifyKid})：${data.reason || "Failed to fetch"}，${
            domAllGreen ? "DOM已全绿，下次失败将自动降级放行" : "等待网络恢复重试"
          }`,
          "WARN"
        );
        lastMediaReport = `服务端校验网络异常(${serverVerifyNetworkFails}/5)`;

        if (serverVerifyNetworkFails >= 5) {
          addLog(
            "VERIFY",
            `连续 5 次校验请求网络失败（knowledgeid=${verifyKid}，可能断网、电脑休眠或超星接口临时限流），已触发熔断自动停止刷课（杜绝无限空转）`,
            "ERROR"
          );
          chrome.runtime.sendMessage({ action: "STOP_COURSE" });
          updateHud("连续5次网络校验失败已自动停止，请检查网络或刷新页面", null);
          return;
        }

        // 阶梯退避（10s -> 14s -> 18s -> 22s）
        serverVerifyLastTime = Date.now() + serverVerifyNetworkFails * 4000;
        return;
      }

      // 3) 服务端明确返回未通过 / 验证码
      serverVerifyRetries += 1;
      serverVerifyState = "failed";
      const idxInfo =
        Array.isArray(data.unpassedIndices) && data.unpassedIndices.length > 0
          ? `（未通过索引: ${data.unpassedIndices.map((n) => n + 1).join(", ")}）`
          : "";
      addLog(
        "VERIFY",
        `防回退拦截 (${serverVerifyRetries}/6，knowledgeid=${verifyKid})：${data.reason || "服务端尚未确认完成"}${idxInfo}，暂不切章并等待/补跑`,
        "WARN"
      );
      lastMediaReport = `服务端校验未通过(${serverVerifyRetries}/6)，防回退等待中`;

      if (serverVerifyRetries >= 6) {
        addLog(
          "VERIFY",
          "连续 6 次校验服务端仍未变绿（可能标签页被休眠、视频未正常上报或需人工处理），已触发熔断自动停止刷课（杜绝无限空转）",
          "ERROR"
        );
        chrome.runtime.sendMessage({ action: "STOP_COURSE" });
        updateHud("连续6次服务端校验未变绿，已自动停止请检查当前任务", null);
        return;
      }

      serverVerifyLastTime = Date.now() + Math.min(serverVerifyRetries * 3000, 12000);
      return;
    }

    if (data.type === "CX_CLICK_CONFIRM_MODAL") {
      tryClickConfirmModalInCurrentDoc();
      return;
    }

    if (data.type === "CX_COURSE_CHILD_TICK") {
      detectAndSolveCaptchaInFrame().then((hasCap) => {
        if (hasCap) return;
        if (isCardsDocument()) {
          dispatchCardsSerialScheduler(data.config || {});
        } else {
          postMessageToActiveCardsIframe(data);
        }
      });
      return;
    }

    if (data.type === "CX_COURSE_RUN_TARGET") {
      runActiveTargetInFrame(data);
      return;
    }

    if (data.type === "CX_COURSE_PAUSE_OTHER") {
      pauseAllMediaInThisFrame();
      return;
    }

    if (data.type === "CX_MANUAL_START_WORK") {
      if (isCardsDocument()) {
        const targetBox = pickTargetWorkFrameInCards();
        if (targetBox) {
          const targetFrame = targetBox.querySelector("iframe");
          const nextPayload = {
            ...data,
            lessonContext: extractCardsLessonContext()
          };
          try {
            targetFrame?.contentWindow?.postMessage(nextPayload, "*");
          } catch (e) {}
        }
        return;
      }

      if (
        isEmbeddedWorkPage() &&
        getQuestionBlocks().length > 0 &&
        !isEmbeddedWorkAlreadySubmitted()
      ) {
        window.top.postMessage({ type: "CX_MANUAL_WORK_ACK" }, "*");
        embeddedWorkCooldownUntil = 0;
        solveEmbeddedWorkQuiz({
          jobIndex: -1,
          isCourseMode: false,
          autoSubmit: false,
          safePassLimit: true,
          enableDoubleCheck: Boolean(data.enableDoubleCheck),
          courseMeta: data.courseMeta || {},
          lessonContext: data.lessonContext || ""
        });
      } else {
        document.querySelectorAll("iframe").forEach((fr) => {
          try {
            fr.contentWindow?.postMessage(data, "*");
          } catch (e) {}
        });
      }
      return;
    }

    if (data.type === "CX_MANUAL_STOP_WORK") {
      embeddedWorkAbort = true;
      document.querySelectorAll("iframe").forEach((fr) => {
        try {
          fr.contentWindow?.postMessage(data, "*");
        } catch (e) {}
      });
      return;
    }

    if (data.type === "CX_MANUAL_WORK_ACK" && window.top === window.self) {
      manualEmbeddedWorkAck = true;
      return;
    }

    if (data.type === "CX_MANUAL_WORK_STATUS" && window.top === window.self) {
      const done =
        data.text.includes("暂存") ||
        data.text.includes("已作答") ||
        data.text.includes("异常") ||
        data.text.includes("停止") ||
        data.text.includes("乱码") ||
        data.text.includes("失败") ||
        data.text.includes("401");
      updateHud(data.text, done ? null : "work");
      return;
    }

    if (data.type === "CX_MARK_JOB_DONE") {
      if (isCardsDocument()) {
        if (typeof data.jobIndex === "number" && data.jobIndex >= 0) {
          localSkippedJobIndices.delete(data.jobIndex);
          localDoneJobIndices.add(data.jobIndex);
          addLog("CARDS", `任务点索引 ${data.jobIndex + 1} 已标记完成（切章前将做服务端复核）`);
        }
      } else {
        document.querySelectorAll("iframe").forEach((fr) => {
          try {
            fr.contentWindow?.postMessage(data, "*");
          } catch (e) {}
        });
      }
      return;
    }

    if (data.type === "CX_MARK_JOB_SKIPPED") {
      if (isCardsDocument()) {
        if (typeof data.jobIndex === "number" && data.jobIndex >= 0) {
          if (!localSkippedJobIndices.has(data.jobIndex)) {
            localSkippedJobIndices.add(data.jobIndex);
            addLog(
              "CARDS",
              `任务点索引 ${data.jobIndex + 1} 已标记跳过（${data.reason || "待人工核对"}），继续执行本节后续任务点`,
              "WARN"
            );
          }
        }
      } else {
        document.querySelectorAll("iframe").forEach((fr) => {
          try {
            fr.contentWindow?.postMessage(data, "*");
          } catch (e) {}
        });
      }
      return;
    }

    if (data.type === "CX_COURSE_FRAME_REPORT" && window.top === window.self) {
      if (
        lastJobSummary.activeJobIndex !== -1 &&
        typeof data.jobIndex === "number" &&
        data.jobIndex !== lastJobSummary.activeJobIndex
      ) {
        return;
      }

      if (data.kind === "video") {
        docAtBottomTicks = 0;
        const speedTag = data.speedForbidden ? "1x 禁倍速" : `${data.rate}x 静音`;
        lastMediaReport = `第${(data.jobIndex ?? 0) + 1}项 视频 ${data.progress}% (${speedTag})`;
      } else if (data.kind === "doc") {
        const stayStr =
          data.targetStaySec > 0
            ? `停留 ${Math.min(data.elapsedDocSec || 0, data.targetStaySec)}/${data.targetStaySec}s`
            : "";
        if (data.atBottom) {
          docAtBottomTicks += 1;
          lastMediaReport = `第${(data.jobIndex ?? 0) + 1}项 阅读已达标 (${stayStr || "100%"})`;
        } else if (data.scrollPct >= 100 && !data.staySatisfied) {
          docAtBottomTicks = 0;
          lastMediaReport = `第${(data.jobIndex ?? 0) + 1}项 阅读触底防风控${stayStr}`;
        } else {
          docAtBottomTicks = 0;
          lastMediaReport = `第${(data.jobIndex ?? 0) + 1}项 阅读中 ${data.scrollPct || 0}% ${stayStr}`.trim();
        }
      } else if (data.kind === "work") {
        docAtBottomTicks = 0;
        lastMediaReport = `第${(data.jobIndex ?? 0) + 1}项 ${data.text || "章节测验处理中"}`;
      }
      return;
    }

    if (data.type === "CX_COURSE_JOBS_REPORT" && window.top === window.self) {
      if (!validateActiveCardsMessage(event, data, "CX_COURSE_JOBS_REPORT")) {
        return;
      }
      if (data.activeJobIndex !== activeJobIndexReported) {
        activeJobIndexReported = data.activeJobIndex;
        activeJobTypeReported = data.activeJobType;
        activeJobStartTime = Date.now();
        docAtBottomTicks = 0;
        lastMediaReport = "";
      }
      lastJobSummary = {
        cardsReady: Boolean(data.cardsReady),
        knowledgeid: String(data.knowledgeid || "").replace(/\D+/g, ""),
        total: data.total,
        unfinished: data.unfinished,
        domUnfinished: data.domUnfinished ?? data.unfinished,
        skippedCount: Number(data.skippedCount) || 0,
        activeJobIndex: data.activeJobIndex,
        activeJobType: data.activeJobType
      };
      return;
    }

    if (data.type === "CX_CAPTCHA_STATUS" && window.top === window.self) {
      if (data.active) {
        updateHud("检测到【9010】验证码，正在调用视觉模型识别...", "course");
      }
      return;
    }

    if (data.type === "CX_CAPTCHA_ERROR" && window.top === window.self) {
      updateHud("遇验证码：请手动输入，或在插件中配置独立视觉模型", "course");
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.action === "START_WORK") {
      startAutoAnswer(msg.mode || "dom");
    } else if (msg.action === "STOP_WORK") {
      window.__stopCxAutoAnswer();
    } else if (msg.action === "COURSE_TICK") {
      if (window.top === window.self) {
        handleTopCourseTick(msg.config || {}, Boolean(msg.resetLocks));
      }
    } else if (msg.action === "STOP_COURSE") {
      stopCourseLocal();
    }
  });
}
