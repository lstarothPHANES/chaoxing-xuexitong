// 运行在页面主环境（MAIN World）：防切屏暂停 + UEditor 填空同步 + 测验提交兜底
(function () {
  if (window.__CX_ANTI_PAUSE_INSTALLED__) return;
  window.__CX_ANTI_PAUSE_INSTALLED__ = true;

  const isWorkPage = /\/work\/dowork|dohomework|selectworkquestion/i.test(location.href);

  try {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => false
    });
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible"
    });
    Object.defineProperty(document, "webkitHidden", {
      configurable: true,
      get: () => false
    });
    Object.defineProperty(document, "webkitVisibilityState", {
      configurable: true,
      get: () => "visible"
    });
    document.hasFocus = () => true;
  } catch (e) {}

  const blockedEvents = new Set([
    "visibilitychange",
    "webkitvisibilitychange",
    "mozvisibilitychange",
    "msvisibilitychange",
    "blur",
    "focusout"
  ]);

  const origDocAdd = document.addEventListener.bind(document);
  document.addEventListener = function (type, listener, options) {
    const t = String(type).toLowerCase();
    if (blockedEvents.has(t) && !(isWorkPage && (t === "blur" || t === "focusout"))) return;
    return origDocAdd(type, listener, options);
  };

  const origWinAdd = window.addEventListener.bind(window);
  window.addEventListener = function (type, listener, options) {
    const t = String(type).toLowerCase();
    if ((t === "blur" || t === "focusout") && !isWorkPage) return;
    return origWinAdd(type, listener, options);
  };

  const origPause = HTMLMediaElement.prototype.pause;
  HTMLMediaElement.prototype.pause = function () {
    let topAutoCourse = false;
    try {
      topAutoCourse =
        window.top?.document?.documentElement?.getAttribute("data-cx-autocourse") === "1";
    } catch (e) {}

    const isAutoCourse =
      document.documentElement.getAttribute("data-cx-autocourse") === "1" || topAutoCourse;

    if (isAutoCourse && !this.ended && !this.dataset.cxAllowPause) {
      return;
    }
    return origPause.apply(this, arguments);
  };

  // 自动提交章节测验期间，自动确认浏览器原生 confirm 弹窗
  const origConfirm = window.confirm.bind(window);
  window.confirm = function (msg) {
    if (document.documentElement.getAttribute("data-cx-autosubmit") === "1") {
      return true;
    }
    return origConfirm(msg);
  };

  // 调用超星页面内 UEditor 实例写入填空内容并同步隐藏域
  window.addEventListener("CX_SET_UE_CONTENT", (event) => {
    try {
      const { editorId, containerId, textareaName, iframeId, html } = event.detail || {};
      if (!window.UE || !window.UE.instants) return;

      const instances = Object.values(window.UE.instants);
      const targetInst = instances.find(
        (inst) =>
          inst &&
          ((editorId &&
            (inst.key === editorId ||
              inst.id === editorId ||
              inst.container?.id === editorId ||
              inst.textarea?.id === editorId)) ||
            (containerId && inst.container?.id === containerId) ||
            (textareaName && inst.textarea?.name === textareaName) ||
            (iframeId && inst.iframe?.id === iframeId))
      );

      if (targetInst && typeof targetInst.setContent === "function") {
        const applyContent = () => {
          targetInst.setContent(html, false);
          if (typeof targetInst.sync === "function") {
            targetInst.sync();
          }
          if (typeof targetInst.fireEvent === "function") {
            targetInst.fireEvent("contentChange");
            targetInst.fireEvent("blur");
          }
        };

        if (typeof targetInst.ready === "function") {
          targetInst.ready(applyContent);
        } else {
          applyContent();
        }
      }
    } catch (e) {}
  });

  // 兜底触发超星测验提交函数
  window.addEventListener("CX_TRIGGER_SUBMIT_FALLBACK", () => {
    try {
      if (typeof window.btnBlueSubmit === "function") {
        window.btnBlueSubmit();
      } else if (typeof window.submitCheckTimes === "function") {
        window.submitCheckTimes();
      }
    } catch (e) {}
  });

  // 兜底触发超星二次确认提交函数
  window.addEventListener("CX_TRIGGER_CONFIRM_FALLBACK", () => {
    try {
      if (typeof window.submitWork === "function") {
        window.submitWork();
      } else if (typeof window.form1submit === "function") {
        window.form1submit();
      } else if (typeof window.confirmSubTest === "function") {
        window.confirmSubTest();
      }
    } catch (e) {}
  });
})();
