// =============================
// HELPERS
// =============================

function isVisible(el) {
  return !!(el.offsetParent || el.getClientRects().length);
}

function realClick(el) {
  el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
}

function smartClick(el) {
  try {
    if (typeof el.click === "function") {
      el.click();
    } else {
      realClick(el);
    }
  } catch {
    realClick(el);
  }
}

function findByText(text) {
  const elements = document.querySelectorAll("button, a, span, div");

  return [...elements].find(el => {
    const t = el.innerText?.trim().toLowerCase();
    return t && t.includes(text.toLowerCase()) && isVisible(el);
  });
}

function findInput() {
  return document.querySelector("input, textarea");
}

function sendResult(success, extra = {}) {
  chrome.runtime.sendMessage({
    type: "ACTION_RESULT",
    success,
    ...extra
  });
}

// =============================
// LISTENER
// =============================

chrome.runtime.onMessage.addListener((action) => {
  console.log("📩 action recebida:", action);

  try {
    switch (action.type) {

      // =========================
      // CLICK
      // =========================
        case "CLICK": {
          let el = action.selector ? document.querySelector(action.selector) : (action.text ? findByText(action.text) : null);

          if (el && isVisible(el)) {
            console.log("✅ Elemento encontrado, rolando e clicando...");
            scrollToElement(el); // Garante que o elemento está visível para o usuário
            
            // Pequeno delay para a rolagem terminar antes do clique (opcional)
            setTimeout(() => {
              smartClick(el);
              sendResult(true);
            }, 300);
          } else {
            console.log("❌ Elemento não encontrado ou invisível");
            sendResult(false);
          }
          break;
        }

      // =========================
      // TYPE
      // =========================
      case "TYPE": {
        let el = null;

        if (action.selector) {
          el = document.querySelector(action.selector);
        }

        if (!el) {
          el = findInput();
        }

        if (el && "value" in el) {
          el.focus();

          el.value = action.text || "";

          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));

          console.log("⌨️ digitado:", action.text);

          sendResult(true);
        } else {
          console.log("❌ input não encontrado");

          sendResult(false);
        }

        break;
      }

      // =========================
      // SCROLL
      // =========================
      case "SCROLL": {
        const y = action.y || 300;

        window.scrollBy({
          top: y,
          behavior: "smooth"
        });

        document.scrollingElement?.scrollBy({
          top: y
        });

        console.log("🧭 scroll:", y);

        sendResult(true);

        break;
      }

      // =========================
      // GET TEXT
      // =========================
      case "GET_TEXT": {
        let el = null;

        if (action.selector) {
          el = document.querySelector(action.selector);
        }

        if (!el && action.text) {
          el = findByText(action.text);
        }

        const text = el?.innerText || null;

        console.log("📖 texto capturado:", text);

        chrome.runtime.sendMessage({
          type: "RESULT",
          text
        });

        break;
      }

      default:
        console.log("⚠️ ação desconhecida:", action);
    }

  } catch (err) {
    console.error("❌ erro no content script:", err);
    sendResult(false);
  }
});