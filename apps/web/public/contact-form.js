(function () {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  var scriptEl =
    document.currentScript ||
    document.querySelector('script[src*="contact-form.js"][data-site-key]');
  if (!scriptEl) return;

  var siteKey = scriptEl.getAttribute("data-site-key");
  if (!siteKey) return;

  var targetSelector = scriptEl.getAttribute("data-target");
  var scriptSrc = scriptEl.getAttribute("src") || "";
  var origin = "";
  try {
    origin = new URL(scriptSrc, window.location.href).origin;
  } catch (e) {
    origin = window.location.origin;
  }

  var host = document.createElement("div");
  host.className = "emfin-contact-form-host";

  if (targetSelector) {
    var targetEl = document.querySelector(targetSelector);
    if (targetEl) {
      targetEl.appendChild(host);
    } else if (scriptEl.parentNode) {
      scriptEl.parentNode.insertBefore(host, scriptEl);
    }
  } else if (scriptEl.parentNode) {
    scriptEl.parentNode.insertBefore(host, scriptEl);
  }

  var shadow = host.attachShadow ? host.attachShadow({ mode: "open" }) : host;

  var accentColor = "#2563eb";
  var siteName = "Support";

  function render(state) {
    var errorHtml = state.error
      ? '<div class="ecf-error">' + escapeHtml(state.error) + "</div>"
      : "";

    if (state.submittedTicket !== null) {
      var ticketBadge =
        state.submittedTicket > 0
          ? '<p class="ecf-ticket">Ticket <strong>#' +
            state.submittedTicket +
            "</strong> has been created.</p>"
          : "";
      shadow.innerHTML =
        "<style>" +
        getStyles(accentColor) +
        "</style>" +
        '<div class="ecf-card ecf-success">' +
        '<div class="ecf-check">&#10003;</div>' +
        "<h3>Message Sent</h3>" +
        ticketBadge +
        '<p class="ecf-sub">Thank you for contacting ' +
        escapeHtml(siteName) +
        ". Our team will reply to your email shortly.</p>" +
        '<button type="button" class="ecf-btn-secondary" id="ecf-reset">Send another message</button>' +
        "</div>";

      var resetBtn = shadow.querySelector("#ecf-reset");
      if (resetBtn) {
        resetBtn.addEventListener("click", function () {
          render({ submitting: false, error: null, submittedTicket: null });
        });
      }
      return;
    }

    shadow.innerHTML =
      "<style>" +
      getStyles(accentColor) +
      "</style>" +
      '<form class="ecf-card" id="ecf-form" novalidate>' +
      '<div class="ecf-header">' +
      "<h3>Contact " +
      escapeHtml(siteName) +
      "</h3>" +
      "<p>Send us a message and we&#39;ll get back to you by email.</p>" +
      "</div>" +
      errorHtml +
      '<div class="ecf-row">' +
      '<div class="ecf-field">' +
      '<label for="ecf-name">Your Name</label>' +
      '<input id="ecf-name" name="name" type="text" placeholder="Jane Doe" autocomplete="name" />' +
      "</div>" +
      '<div class="ecf-field">' +
      '<label for="ecf-email">Email Address <span class="ecf-req">*</span></label>' +
      '<input id="ecf-email" name="email" type="email" required placeholder="jane@example.com" autocomplete="email" />' +
      "</div>" +
      "</div>" +
      '<div class="ecf-field">' +
      '<label for="ecf-subject">Subject <span class="ecf-req">*</span></label>' +
      '<input id="ecf-subject" name="subject" type="text" required placeholder="How can we help?" />' +
      "</div>" +
      '<div class="ecf-field">' +
      '<label for="ecf-message">Message <span class="ecf-req">*</span></label>' +
      '<textarea id="ecf-message" name="message" rows="5" required placeholder="Please share as much detail as possible..."></textarea>' +
      "</div>" +
      '<input type="text" name="website_hp" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px;opacity:0;height:0;width:0;" />' +
      '<button type="submit" class="ecf-btn"' +
      (state.submitting ? " disabled" : "") +
      ">" +
      (state.submitting ? "Sending..." : "Send Message") +
      "</button>" +
      "</form>";

    var form = shadow.querySelector("#ecf-form");
    if (form) {
      form.addEventListener("submit", function (ev) {
        ev.preventDefault();
        if (state.submitting) return;

        var nameVal = (shadow.querySelector("#ecf-name").value || "").trim();
        var emailVal = (shadow.querySelector("#ecf-email").value || "").trim();
        var subjectVal = (shadow.querySelector("#ecf-subject").value || "").trim();
        var messageVal = (shadow.querySelector("#ecf-message").value || "").trim();
        var hpVal = (shadow.querySelector('input[name="website_hp"]').value || "").trim();

        if (!emailVal || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal)) {
          render({ submitting: false, error: "Please enter a valid email address.", submittedTicket: null });
          return;
        }
        if (!subjectVal) {
          render({ submitting: false, error: "Please enter a subject.", submittedTicket: null });
          return;
        }
        if (!messageVal) {
          render({ submitting: false, error: "Please enter your message.", submittedTicket: null });
          return;
        }

        var submitBtn = shadow.querySelector(".ecf-btn");
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = "Sending...";
        }

        fetch(origin + "/api/contact-form", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            siteKey: siteKey,
            name: nameVal,
            email: emailVal,
            subject: subjectVal,
            message: messageVal,
            pageUrl: window.location.href,
            website_hp: hpVal,
          }),
        })
          .then(function (r) {
            return r.json().then(function (data) {
              return { ok: r.ok, data: data };
            });
          })
          .then(function (res) {
            if (!res.ok) {
              render({
                submitting: false,
                error: (res.data && res.data.error) || "Failed to send message.",
                submittedTicket: null,
              });
            } else {
              render({
                submitting: false,
                error: null,
                submittedTicket: res.data && typeof res.data.ticketNumber === "number" ? res.data.ticketNumber : 0,
              });
            }
          })
          .catch(function () {
            render({
              submitting: false,
              error: "Network error. Please try again.",
              submittedTicket: null,
            });
          });
      });
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getStyles(color) {
    return (
      ":host{display:block;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;}" +
      "*{box-sizing:border-box;}" +
      ".ecf-card{background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:24px;max-width:600px;box-shadow:0 1px 3px rgba(15,23,42,0.06);}" +
      ".ecf-header{margin-bottom:16px;}" +
      ".ecf-header h3{margin:0 0 4px;font-size:18px;font-weight:700;color:#0f172a;}" +
      ".ecf-header p{margin:0;font-size:13px;color:#64748b;}" +
      ".ecf-row{display:grid;grid-template-columns:1fr 1fr;gap:12px;}" +
      "@media (max-width:520px){.ecf-row{grid-template-columns:1fr;}}" +
      ".ecf-field{margin-bottom:14px;}" +
      ".ecf-field label{display:block;margin-bottom:5px;font-size:12px;font-weight:600;color:#334155;}" +
      ".ecf-req{color:#ef4444;}" +
      ".ecf-field input,.ecf-field textarea{width:100%;padding:9px 12px;border:1px solid #cbd5e1;border-radius:8px;font-size:14px;font-family:inherit;color:#0f172a;background:#fff;outline:none;transition:border-color .15s,box-shadow .15s;}" +
      ".ecf-field input:focus,.ecf-field textarea:focus{border-color:" + color + ";box-shadow:0 0 0 3px rgba(37,99,235,0.12);}" +
      ".ecf-field textarea{resize:vertical;min-height:110px;}" +
      ".ecf-btn{display:inline-flex;align-items:center;justify-content:center;background:" + color + ";color:#fff;border:none;border-radius:8px;padding:10px 18px;font-size:14px;font-weight:600;cursor:pointer;transition:opacity .15s;}" +
      ".ecf-btn:hover{opacity:0.92;}" +
      ".ecf-btn:disabled{opacity:0.6;cursor:not-allowed;}" +
      ".ecf-error{background:#fef2f2;border:1px solid #fecaca;color:#b91c1c;border-radius:8px;padding:10px 12px;font-size:13px;margin-bottom:14px;}" +
      ".ecf-success{text-align:center;padding:32px 24px;}" +
      ".ecf-check{width:44px;height:44px;margin:0 auto 12px;border-radius:9999px;background:#dcfce7;color:#15803d;display:flex;align-items:center;justify-content:center;font-size:20px;font-weight:700;}" +
      ".ecf-success h3{margin:0 0 6px;font-size:18px;color:#0f172a;}" +
      ".ecf-ticket{margin:0 0 8px;font-size:14px;color:#334155;}" +
      ".ecf-sub{margin:0 0 18px;font-size:13px;color:#64748b;}" +
      ".ecf-btn-secondary{background:#f1f5f9;color:#334155;border:1px solid #cbd5e1;border-radius:8px;padding:8px 14px;font-size:13px;font-weight:600;cursor:pointer;}" +
      ".ecf-btn-secondary:hover{background:#e2e8f0;}"
    );
  }

  render({ submitting: false, error: null, submittedTicket: null });

  fetch(origin + "/api/widget/config?siteKey=" + encodeURIComponent(siteKey))
    .then(function (r) {
      return r.ok ? r.json() : null;
    })
    .then(function (data) {
      if (data && data.website) {
        if (data.website.name) siteName = data.website.name;
        if (data.website.widgetTheme) {
          accentColor =
            data.website.widgetTheme.sendButtonColor ||
            data.website.widgetTheme.primaryColor ||
            accentColor;
        }
        render({ submitting: false, error: null, submittedTicket: null });
      }
    })
    .catch(function () {});
})();
