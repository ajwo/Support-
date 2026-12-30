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

  function render() {
    var theme = state.config.widgetTheme || {};
    var color = theme.primaryColor || "#2563eb";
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
          (isVisitor ? "background:" + color + ";color:#fff;" : "") +
          '">' +
          escapeHtml(m.bodyText) +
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
      msgsHtml += '<div class="typing">Support agent is typing...</div>';
    }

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
        color +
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
        '<form class="form" id="sd-form">' +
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
      ".header { background: " + color + "; color: #fff; padding: 14px 16px; display: flex; align-items: center; justify-content: space-between; }" +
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
      ".typing { font-size: 11px; color: #64748b; padding: 2px 4px; }" +
      ".form { display: flex; gap: 8px; padding: 10px 12px; border-top: 1px solid #e2e8f0; background: #fff; }" +
      ".input { flex: 1; border: 1px solid #cbd5e1; border-radius: 10px; padding: 8px 10px; font-size: 13px; outline: none; font-family: inherit; box-sizing: border-box; }" +
      ".input:focus { border-color: " + color + "; }" +
      ".send { border: none; border-radius: 10px; padding: 0 14px; font-size: 13px; font-weight: 600; color: #fff; background: " + color + "; cursor: pointer; }" +
      "</style>" +
      '<div class="panel">' +
      '  <div class="header">' +
      '    <div><p class="header-title">' + escapeHtml(state.config.name) + ' Support</p><p class="header-sub">Live chat &middot; Usually replies in a few minutes</p></div>' +
      '    <button class="close-btn" id="sd-close" aria-label="Close">&times;</button>' +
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

    var input = shadow.getElementById("sd-input");
    var form = shadow.getElementById("sd-form");
    if (form && input) {
      form.onsubmit = function (e) {
        e.preventDefault();
        var text = input.value.trim();
        if (!text) return;
        input.value = "";
        sendMessage(text);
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
    if (state.ws && state.ws.readyState === 1) return;
    var ws = new WebSocket(wsUrl);
    state.ws = ws;

    ws.onopen = function () {
      ws.send(JSON.stringify({ type: "visitor:subscribe", conversationId: convId }));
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
            render();
          }
        } else if (data.type === "typing" && data.senderType === "agent") {
          state.agentTyping = Boolean(data.isTyping);
          render();
        }
      } catch (err) {}
    };

    ws.onclose = function () {
      state.ws = null;
      if (state.open && state.conversationId) {
        setTimeout(function () {
          connectWs(state.conversationId);
        }, 3000);
      }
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

  function sendMessage(text) {
    if (!state.conversationId) {
      ensureSession(function (convId) {
        dispatchWsMessage(convId, text);
      });
      return;
    }
    dispatchWsMessage(state.conversationId, text);
  }

  function dispatchWsMessage(convId, text) {
    if (state.ws && state.ws.readyState === 1) {
      state.ws.send(
        JSON.stringify({
          type: "visitor:message",
          conversationId: convId,
          bodyText: text,
        })
      );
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
          state.ws.send(
            JSON.stringify({
              type: "visitor:message",
              conversationId: convId,
              bodyText: text,
            })
          );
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
    })
    .catch(function () {
      render();
    });
})();
