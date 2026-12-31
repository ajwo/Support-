(function () {
  if (window.__supportDeskLoaded) return;
  window.__supportDeskLoaded = true;

  var scriptEl = document.currentScript;
  if (!scriptEl) {
    var scripts = document.getElementsByTagName("script");
    for (var i = 0; i < scripts.length; i++) {
      if (scripts[i].getAttribute("data-site-key")) {
        scriptEl = scripts[i];
        break;
      }
    }
  }
  if (!scriptEl) return;

  var siteKey = scriptEl.getAttribute("data-site-key");
  if (!siteKey) return;

  var scriptUrl = new URL(scriptEl.src, window.location.href);
  var baseUrl = scriptUrl.origin;
  var wsProtocol = scriptUrl.protocol === "https:" ? "wss:" : "ws:";
  var wsUrl = wsProtocol + "//" + scriptUrl.host + "/ws";
  var storageKey = "supportdesk_conv_" + siteKey;
  var profileKey = "supportdesk_profile_" + siteKey;
  var visitorKey = "supportdesk_visitor_" + siteKey;

  var visitorId = null;
  try {
    visitorId = localStorage.getItem(visitorKey);
    if (!visitorId) {
      visitorId = "v-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 9);
      localStorage.setItem(visitorKey, visitorId);
    }
  } catch (e) {
    visitorId = "v-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 9);
  }

  var savedProfile = null;
  try {
    var rawProfile = localStorage.getItem(profileKey);
    if (rawProfile) savedProfile = JSON.parse(rawProfile);
  } catch (e) {}

  var state = {
    open: false,
    conversationId: localStorage.getItem(storageKey) || null,
    visitorName: (savedProfile && savedProfile.name) || "",
    visitorEmail: (savedProfile && savedProfile.email) || "",
    starting: false,
    messages: [],
    config: {
      name: "Support",
      widgetTheme: {
        primaryColor: "#2563eb",
        accentColor: "#1d4ed8",
        position: "bottom-right",
        greeting: "Hi there! How can we help you today?",
      },
    },
    ws: null,
    agentTyping: false,
    agentTypingName: "",
    attachments: [],
    attachError: "",
  };

  var host = document.createElement("div");
  host.id = "supportdesk-widget-host";
  document.body.appendChild(host);
  var shadow = host.attachShadow({ mode: "open" });

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderAttachmentsHtml(attachments, isVisitor) {
    if (!Array.isArray(attachments) || attachments.length === 0) return "";
    return (
      '<div class="att-list">' +
      attachments
        .map(function (att) {
          var isImg = att.contentType && att.contentType.indexOf("image/") === 0;
          if (isImg) {
            return (
              '<a class="att-img-link" href="' +
              escapeHtml(att.url) +
              '" download="' +
              escapeHtml(att.filename) +
              '" target="_blank" rel="noreferrer">' +
              '<img class="att-img" src="' +
              escapeHtml(att.url) +
              '" alt="' +
              escapeHtml(att.filename) +
              '" /></a>'
            );
          }
          return (
            '<a class="att-file ' +
            (isVisitor ? "visitor" : "agent") +
            '" href="' +
            escapeHtml(att.url) +
            '" download="' +
            escapeHtml(att.filename) +
            '">&#128206; ' +
            escapeHtml(att.filename) +
            "</a>"
          );
        })
        .join("") +
      "</div>"
    );
  }

  function handleWidgetFiles(fileList) {
    if (!fileList || fileList.length === 0) return;
    state.attachError = "";
    var maxBytes = 5 * 1024 * 1024;
    var remaining = 5 - state.attachments.length;
    if (remaining <= 0) {
      state.attachError = "Maximum 5 files per message.";
      render();
      return;
    }
    var count = Math.min(fileList.length, remaining);
    for (var i = 0; i < count; i++) {
      (function (file) {
        if (file.size > maxBytes) {
          state.attachError = '"' + file.name + '" exceeds the 5 MB limit.';
          render();
          return;
        }
        var reader = new FileReader();
        reader.onload = function () {
          if (typeof reader.result !== "string") return;
          state.attachments.push({
            id: "watt-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
            filename: file.name,
            contentType: file.type || "application/octet-stream",
            size: file.size,
            url: reader.result,
          });
          render();
        };
        reader.readAsDataURL(file);
      })(fileList[i]);
    }
  }

  function render() {
    var theme = state.config.widgetTheme || {};
    if (theme.enabled === false) {
      shadow.innerHTML = "";
      return;
    }
    var color = theme.primaryColor || "#2563eb";
    var headerColor = theme.headerColor || color;
    var customerMsgColor = theme.customerMessageColor || color;
    var sendBtnColor = theme.sendButtonColor || theme.accentColor || color;
    var isLeft = theme.position === "bottom-left";
    var sideStyle = isLeft ? "left: 20px;" : "right: 20px;";
    var needsPreChat = !state.conversationId;

    var msgsHtml = state.messages
      .map(function (m) {
        var isVisitor = m.senderType === "contact";
        var senderLabel =
          !isVisitor && m.senderName
            ? '<div class="sender-name">' + escapeHtml(m.senderName) + "</div>"
            : "";
        return (
          '<div class="msg-row ' +
          (isVisitor ? "visitor" : "agent") +
          '"><div class="msg-wrap">' +
          senderLabel +
          '<div class="bubble ' +
          (isVisitor ? "visitor" : "agent") +
          '" style="' +
          (isVisitor ? "background:" + customerMsgColor + ";color:#fff;" : "") +
          '">' +
          escapeHtml(m.bodyText) +
          renderAttachmentsHtml(m.attachments, isVisitor) +
          "</div></div></div>"
        );
      })
      .join("");

    if (state.messages.length === 0) {
      msgsHtml =
        '<div class="msg-row agent"><div class="bubble agent">' +
        escapeHtml(theme.greeting || "Hi there! How can we help you today?") +
        "</div></div>";
    }

    if (state.agentTyping) {
      var typingLabel = state.agentTypingName ? escapeHtml(state.agentTypingName) : "Support agent";
      msgsHtml += '<div class="typing">' + typingLabel + " is typing...</div>";
    }

    var pendingAttsHtml = "";
    if (state.attachments.length > 0) {
      pendingAttsHtml =
        '<div class="pending-atts">' +
        state.attachments
          .map(function (att) {
            return (
              '<span class="pending-chip">' +
              '<span class="pending-name">' +
              escapeHtml(att.filename) +
              "</span>" +
              '<button type="button" class="pending-remove" data-att-id="' +
              escapeHtml(att.id) +
              '" aria-label="Remove">&times;</button></span>'
            );
          })
          .join("") +
        "</div>";
    }
    var attachErrHtml = state.attachError
      ? '<div class="attach-err">' + escapeHtml(state.attachError) + "</div>"
      : "";

    var bodyHtml = "";
    if (needsPreChat) {
      bodyHtml =
        '<div class="prechat">' +
        '  <div class="msg-row agent"><div class="bubble agent">' +
        escapeHtml(theme.greeting || "Hi there! How can we help you today?") +
        "  </div></div>" +
        '  <form class="prechat-form" id="sd-prechat-form">' +
        '    <p class="prechat-title">Please enter your details to start chatting:</p>' +
        '    <label class="label">Your Name</label>' +
        '    <input class="input" id="sd-name" type="text" placeholder="e.g. Jane Doe" value="' +
        escapeHtml(state.visitorName) +
        '" required />' +
        '    <label class="label">Email Address</label>' +
        '    <input class="input" id="sd-email" type="email" placeholder="e.g. jane@example.com" value="' +
        escapeHtml(state.visitorEmail) +
        '" required />' +
        '    <button class="start-btn" type="submit" style="background:' +
        sendBtnColor +
        ';" ' +
        (state.starting ? "disabled" : "") +
        ">" +
        (state.starting ? "Starting..." : "Start Chat") +
        "</button>" +
        "  </form>" +
        "</div>";
    } else {
      bodyHtml =
        '<div class="messages" id="sd-messages">' +
        msgsHtml +
        "</div>" +
        pendingAttsHtml +
        attachErrHtml +
        '<form class="form" id="sd-form">' +
        '  <input type="file" id="sd-file" multiple accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.zip" style="display:none;" />' +
        '  <button class="attach-btn" id="sd-attach" type="button" title="Attach image or file">' +
        '    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>' +
        "  </button>" +
        '  <input class="input" id="sd-input" type="text" placeholder="Write a message..." autocomplete="off" />' +
        '  <button class="send" type="submit">Send</button>' +
        "</form>";
    }

    shadow.innerHTML =
      "<style>" +
      ":host { all: initial; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }" +
      ".launcher { position: fixed; bottom: 20px; " + sideStyle + " width: 56px; height: 56px; border-radius: 9999px; border: none; cursor: pointer; color: #fff; background: " + color + "; box-shadow: 0 10px 25px rgba(0,0,0,0.2); display: flex; align-items: center; justify-content: center; z-index: 2147483000; transition: transform 0.15s ease; }" +
      ".launcher:hover { transform: scale(1.06); }" +
      ".panel { position: fixed; bottom: 88px; " + sideStyle + " width: 360px; max-width: calc(100vw - 32px); height: 480px; max-height: calc(100vh - 110px); background: #fff; border-radius: 16px; box-shadow: 0 20px 45px rgba(15,23,42,0.22); display: " + (state.open ? "flex" : "none") + "; flex-direction: column; overflow: hidden; z-index: 2147483000; border: 1px solid #e2e8f0; }" +
      ".header { background: " + headerColor + "; color: #fff; padding: 14px 16px; display: flex; align-items: center; justify-content: space-between; }" +
      ".header-title { font-size: 14px; font-weight: 600; margin: 0; }" +
      ".header-sub { font-size: 11px; opacity: 0.85; margin: 2px 0 0; }" +
      ".close-btn { background: transparent; border: none; color: #fff; font-size: 18px; cursor: pointer; padding: 4px; }" +
      ".messages, .prechat { flex: 1; overflow-y: auto; padding: 14px; background: #f8fafc; display: flex; flex-direction: column; gap: 10px; }" +
      ".prechat-form { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px; display: flex; flex-direction: column; gap: 8px; }" +
      ".prechat-title { font-size: 12px; font-weight: 600; color: #334155; margin: 0 0 4px; }" +
      ".label { font-size: 11px; font-weight: 600; color: #475569; }" +
      ".start-btn { margin-top: 6px; border: none; border-radius: 10px; padding: 10px 14px; font-size: 13px; font-weight: 600; color: #fff; cursor: pointer; }" +
      ".start-btn:disabled { opacity: 0.6; cursor: not-allowed; }" +
      ".msg-row { display: flex; }" +
      ".msg-row.visitor { justify-content: flex-end; }" +
      ".msg-row.agent { justify-content: flex-start; }" +
      ".msg-wrap { max-width: 80%; display: flex; flex-direction: column; }" +
      ".sender-name { font-size: 10px; font-weight: 600; color: #64748b; margin: 0 0 2px 4px; }" +
      ".bubble { padding: 9px 12px; border-radius: 12px; font-size: 13px; line-height: 1.45; white-space: pre-wrap; word-break: break-word; }" +
      ".bubble.agent { background: #fff; color: #0f172a; border: 1px solid #e2e8f0; }" +
      ".att-list { display: flex; flex-direction: column; gap: 6px; margin-top: 6px; }" +
      ".att-img-link { display: block; border-radius: 8px; overflow: hidden; }" +
      ".att-img { max-width: 100%; max-height: 180px; border-radius: 8px; display: block; object-fit: contain; }" +
      ".att-file { display: inline-flex; align-items: center; gap: 4px; padding: 5px 8px; border-radius: 8px; font-size: 12px; text-decoration: none; }" +
      ".att-file.visitor { background: rgba(255,255,255,0.2); color: #fff; }" +
      ".att-file.agent { background: #f1f5f9; color: #0f172a; }" +
      ".pending-atts { display: flex; flex-wrap: wrap; gap: 6px; padding: 6px 12px; border-top: 1px solid #e2e8f0; background: #f8fafc; }" +
      ".pending-chip { display: inline-flex; align-items: center; gap: 4px; background: #fff; border: 1px solid #cbd5e1; border-radius: 6px; padding: 2px 6px; font-size: 11px; color: #334155; }" +
      ".pending-name { max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }" +
      ".pending-remove { background: transparent; border: none; cursor: pointer; color: #64748b; font-size: 13px; line-height: 1; padding: 0 2px; }" +
      ".attach-err { padding: 4px 12px; background: #fef2f2; color: #b91c1c; font-size: 11px; border-top: 1px solid #fecaca; }" +
      ".typing { font-size: 11px; color: #64748b; padding: 2px 4px; }" +
      ".form { display: flex; align-items: center; gap: 6px; padding: 10px 12px; border-top: 1px solid #e2e8f0; background: #fff; }" +
      ".attach-btn { background: transparent; border: 1px solid #cbd5e1; border-radius: 10px; width: 34px; height: 34px; display: flex; align-items: center; justify-content: center; cursor: pointer; color: #475569; flex-shrink: 0; }" +
      ".attach-btn:hover { background: #f1f5f9; color: #0f172a; }" +
      ".input { flex: 1; min-width: 0; border: 1px solid #cbd5e1; border-radius: 10px; padding: 8px 10px; font-size: 13px; outline: none; font-family: inherit; box-sizing: border-box; }" +
      ".input:focus { border-color: " + sendBtnColor + "; }" +
      ".send { border: none; border-radius: 10px; padding: 0 14px; height: 34px; font-size: 13px; font-weight: 600; color: #fff; background: " + sendBtnColor + "; cursor: pointer; flex-shrink: 0; }" +
      "</style>" +
      '<div class="panel">' +
      '  <div class="header">' +
      '    <div><p class="header-title">' + escapeHtml(state.config.name) + ' Support</p><p class="header-sub">Live chat &middot; Usually replies in a few minutes</p></div>' +
      '    <div style="display:flex;align-items:center;gap:6px;">' +
      (state.conversationId
        ? '<button class="close-btn" id="sd-new-chat" title="Start new chat" style="font-size:11px;padding:3px 7px;border:1px solid rgba(255,255,255,0.35);border-radius:6px;">New</button>'
        : "") +
      '      <button class="close-btn" id="sd-close" aria-label="Close">&times;</button>' +
      "    </div>" +
      "  </div>" +
      bodyHtml +
      "</div>" +
      '<button class="launcher" id="sd-launcher" aria-label="Open support chat">' +
      '  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>' +
      "</button>";

    var msgBox = shadow.getElementById("sd-messages");
    if (msgBox) msgBox.scrollTop = msgBox.scrollHeight;

    shadow.getElementById("sd-launcher").onclick = function () {
      state.open = !state.open;
      render();
      if (state.open && state.conversationId) {
        ensureSession();
      }
    };
    shadow.getElementById("sd-close").onclick = function () {
      state.open = false;
      render();
    };
    var newChatBtn = shadow.getElementById("sd-new-chat");
    if (newChatBtn) {
      newChatBtn.onclick = function () {
        var leavingId = state.conversationId;
        state.conversationId = null;
        if (state.ws) {
          if (leavingId && state.ws.readyState === 1) {
            try {
              state.ws.send(JSON.stringify({ type: "visitor:leave", conversationId: leavingId }));
            } catch (e) {}
          }
          try { state.ws.close(); } catch (e) {}
          state.ws = null;
        }
        state.messages = [];
        state.attachments = [];
        state.agentTyping = false;
        try { localStorage.removeItem(storageKey); } catch (err) {}
        render();
      };
    }

    var prechatForm = shadow.getElementById("sd-prechat-form");
    if (prechatForm) {
      prechatForm.onsubmit = function (e) {
        e.preventDefault();
        var nameInput = shadow.getElementById("sd-name");
        var emailInput = shadow.getElementById("sd-email");
        var vName = nameInput ? nameInput.value.trim() : "";
        var vEmail = emailInput ? emailInput.value.trim() : "";
        if (!vName || !vEmail) return;
        state.visitorName = vName;
        state.visitorEmail = vEmail;
        state.starting = true;
        try {
          localStorage.setItem(profileKey, JSON.stringify({ name: vName, email: vEmail }));
        } catch (err) {}
        render();
        ensureSession();
      };
    }

    var removeBtns = shadow.querySelectorAll(".pending-remove");
    for (var r = 0; r < removeBtns.length; r++) {
      removeBtns[r].onclick = function () {
        var attId = this.getAttribute("data-att-id");
        state.attachments = state.attachments.filter(function (a) {
          return a.id !== attId;
        });
        render();
      };
    }

    var attachBtn = shadow.getElementById("sd-attach");
    var fileInput = shadow.getElementById("sd-file");
    if (attachBtn && fileInput) {
      attachBtn.onclick = function () {
        fileInput.click();
      };
      fileInput.onchange = function () {
        handleWidgetFiles(fileInput.files);
        fileInput.value = "";
      };
    }

    var input = shadow.getElementById("sd-input");
    var form = shadow.getElementById("sd-form");
    if (form && input) {
      form.onsubmit = function (e) {
        e.preventDefault();
        var text = input.value.trim();
        if (!text && state.attachments.length === 0) return;
        var atts = state.attachments.slice();
        state.attachments = [];
        state.attachError = "";
        input.value = "";
        sendMessage(text, atts);
      };
      input.oninput = function () {
        if (state.ws && state.ws.readyState === 1 && state.conversationId) {
          state.ws.send(
            JSON.stringify({
              type: "typing",
              conversationId: state.conversationId,
              senderType: "contact",
              isTyping: input.value.length > 0,
            })
          );
        }
      };
    }
  }

  function connectWs(convId) {
    var targetConvId = convId || state.conversationId;
    if (state.ws && state.ws.readyState === 1) {
      if (targetConvId) {
        state.ws.send(JSON.stringify({ type: "visitor:subscribe", conversationId: targetConvId }));
      }
      return;
    }
    if (state.ws && state.ws.readyState === 0) return;

    var ws = new WebSocket(wsUrl);
    state.ws = ws;

    ws.onopen = function () {
      ws.send(
        JSON.stringify({
          type: "visitor:presence",
          siteKey: siteKey,
          visitorId: visitorId,
        })
      );
      var activeConvId = convId || state.conversationId;
      if (activeConvId) {
        ws.send(JSON.stringify({ type: "visitor:subscribe", conversationId: activeConvId }));
      }
    };

    ws.onmessage = function (ev) {
      try {
        var data = JSON.parse(ev.data);
        if (data.type === "message:new" && data.conversationId === state.conversationId) {
          if (data.message.isInternalNote) return;
          var exists = state.messages.some(function (m) {
            return m.id === data.message.id;
          });
          if (!exists) {
            state.messages.push(data.message);
            state.agentTyping = false;
            state.agentTypingName = "";
            render();
          }
        } else if (data.type === "typing" && data.senderType === "agent") {
          state.agentTyping = Boolean(data.isTyping);
          state.agentTypingName = data.isTyping ? data.agentName || "" : "";
          render();
        }
      } catch (err) {}
    };

    ws.onclose = function () {
      state.ws = null;
      setTimeout(function () {
        connectWs(state.conversationId);
      }, state.conversationId ? 3000 : 5000);
    };
  }

  function ensureSession(cb) {
    fetch(baseUrl + "/api/widget/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        siteKey: siteKey,
        conversationId: state.conversationId,
        visitorName: state.visitorName,
        visitorEmail: state.visitorEmail,
        pageUrl: window.location.href,
      }),
    })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        state.starting = false;
        if (data.conversationId) {
          state.conversationId = data.conversationId;
          localStorage.setItem(storageKey, data.conversationId);
          if (Array.isArray(data.messages)) {
            state.messages = data.messages;
          }
          render();
          connectWs(data.conversationId);
          if (cb) cb(data.conversationId);
        }
      })
      .catch(function () {
        state.starting = false;
        render();
      });
  }

  function sendMessage(text, attachments) {
    if (!state.conversationId) {
      ensureSession(function (convId) {
        dispatchWsMessage(convId, text, attachments);
      });
      return;
    }
    dispatchWsMessage(state.conversationId, text, attachments);
  }

  function dispatchWsMessage(convId, text, attachments) {
    var payload = {
      type: "visitor:message",
      conversationId: convId,
      bodyText: text,
      attachments: Array.isArray(attachments) && attachments.length > 0 ? attachments : undefined,
    };
    if (state.ws && state.ws.readyState === 1) {
      state.ws.send(JSON.stringify(payload));
      state.ws.send(
        JSON.stringify({
          type: "typing",
          conversationId: convId,
          senderType: "contact",
          isTyping: false,
        })
      );
    } else {
      connectWs(convId);
      setTimeout(function () {
        if (state.ws && state.ws.readyState === 1) {
          state.ws.send(JSON.stringify(payload));
        }
      }, 400);
    }
  }

  // Load website theme config
  fetch(baseUrl + "/api/widget/config?siteKey=" + encodeURIComponent(siteKey))
    .then(function (r) { return r.json(); })
    .then(function (data) {
      if (data.website) {
        state.config = data.website;
      }
      render();
      connectWs(state.conversationId);
    })
    .catch(function () {
      render();
      connectWs(state.conversationId);
    });
})();
