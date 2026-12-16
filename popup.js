/**
 * eAMF -> Business Central Bridge
 * Popup Controller
 */

document.addEventListener("DOMContentLoaded", async () => {
  const {
    cleanArticleCode,
    formatRowsForBC,
    mergeBufferItem,
    expandAndMergeItem,
    isNewerVersion,
    escapeHtml
  } = window.BCShared;

  const statText = document.getElementById("stat-text");
  const itemList = document.getElementById("item-list");
  const btnCopy = document.getElementById("btn-copy");
  const btnSwitchBc = document.getElementById("btn-switch-bc");
  const btnClear = document.getElementById("btn-clear");
  const toast = document.getElementById("toast");
  const appVersionEl = document.getElementById("app-version");

  const currentVersion = chrome.runtime.getManifest().version;
  if (appVersionEl) {
    appVersionEl.textContent = `v${currentVersion}`;
  }

  let buffer = [];
  let settings = { formatPreset: "lv_std", customTemplate: "{Type}\t\t{No}\t\t\t{Qty}" };
  let toastTimer = null;

  async function loadData() {
    const data = await chrome.storage.local.get(["bc_buffer", "bc_settings", "bc_update_check"]);
    buffer = data.bc_buffer || [];
    if (data.bc_settings) settings = { ...settings, ...data.bc_settings };
    if (data.bc_update_check?.info) {
      checkPopupUpdate(data.bc_update_check.info);
    }
    render();
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    let shouldRender = false;
    if (changes.bc_buffer) {
      buffer = changes.bc_buffer.newValue || [];
      shouldRender = true;
    }
    if (changes.bc_settings) {
      settings = { ...settings, ...changes.bc_settings.newValue };
    }
    if (shouldRender) render();
  });

  function checkPopupUpdate(info) {
    if (!info || !info.tag) return;
    if (!isNewerVersion(info.tag, currentVersion)) return;

    const alertEl = document.getElementById("update-alert");
    const tagEl = document.getElementById("update-tag");
    const linkEl = document.getElementById("update-link");
    const notesEl = document.getElementById("update-notes");
    if (alertEl && tagEl && linkEl) {
      tagEl.textContent = info.tag;
      linkEl.href = info.downloadUrl || "https://github.com/kaspars1985/BC-Helperis/releases/latest";
      if (notesEl && info.notes) {
        notesEl.textContent = info.notes;
        notesEl.style.display = "block";
      } else if (notesEl) {
        notesEl.style.display = "none";
      }
      alertEl.style.display = "flex";
    }
  }

  function render() {
    const totalCount = buffer.reduce((acc, curr) => acc + (parseFloat(curr.qty) || 1), 0);
    const displayTotal = Math.round(totalCount * 100) / 100;
    statText.textContent = `${buffer.length} artikuli (${displayTotal} vienības)`;

    if (buffer.length === 0) {
      itemList.innerHTML = '<div class="empty-state">Buferī nav preču.<br>Pievienojiet tās vietnē eamf.lv!</div>';
      btnCopy.disabled = true;
      btnCopy.style.opacity = "0.6";
      btnSwitchBc.disabled = false;
      btnSwitchBc.style.opacity = "1";
      return;
    }

    btnCopy.disabled = false;
    btnCopy.style.opacity = "1";
    btnSwitchBc.disabled = false;
    btnSwitchBc.style.opacity = "1";

    itemList.innerHTML = "";
    // Show up to 10 latest items
    buffer.slice(-10).reverse().forEach((item) => {
      const pill = document.createElement("div");
      pill.className = "item-pill";
      pill.innerHTML = `
        <span class="item-code">${escapeHtml(item.code)}</span>
        <span class="item-qty">${escapeHtml(item.qty)} ${escapeHtml(item.unit || "gab.")}</span>
      `;
      itemList.appendChild(pill);
    });

    if (buffer.length > 10) {
      const more = document.createElement("div");
      more.style.textAlign = "center";
      more.style.fontSize = "11px";
      more.style.color = "#64748b";
      more.textContent = `+ vēl ${buffer.length - 10} preces buferī`;
      itemList.appendChild(more);
    }
  }

  function showToast(msg) {
    toast.textContent = msg;
    toast.style.display = "block";
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.style.display = "none";
      toastTimer = null;
    }, 2500);
  }

  btnCopy.addEventListener("click", async () => {
    if (!buffer.length) return;
    const text = formatRowsForBC(buffer, settings);
    try {
      await navigator.clipboard.writeText(text);
      showToast("Nokopēts! BC klikšķiniet uz 'Tips' un spiediet Ctrl+V.");
    } catch (e) {
      console.error(e);
    }
  });

  btnSwitchBc.addEventListener("click", () => {
    chrome.runtime.sendMessage({ action: "GET_BC_TABS" }, async (res) => {
      if (res && res.tabs && res.tabs.length > 0) {
        if (buffer.length > 0) {
          try {
            await navigator.clipboard.writeText(formatRowsForBC(buffer, settings));
          } catch (e) {
            console.warn(e);
          }
        }

        const targetTab = res.tabs.find((t) => t.id === settings.lastTargetTabId) || res.tabs[0];
        settings.lastTargetTabId = targetTab.id;
        await chrome.storage.local.set({ bc_settings: settings });

        chrome.runtime.sendMessage(
          { action: "FOCUS_BC_TAB", tabId: targetTab.id, windowId: targetTab.windowId },
          () => {
            window.close();
          }
        );
      } else {
        const conf = confirm("Nav atvērtu BC ciļņu. Vai atvērt jaunu Business Central cilni?");
        if (conf) {
          if (buffer.length > 0) {
            try {
              await navigator.clipboard.writeText(formatRowsForBC(buffer, settings));
            } catch (e) {}
          }
          chrome.runtime.sendMessage({ action: "OPEN_NEW_BC_TAB" });
          window.close();
        }
      }
    });
  });

  const formManual = document.getElementById("form-manual");
  const manualCode = document.getElementById("manual-code");
  const manualQty = document.getElementById("manual-qty");

  formManual?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const rawCode = (manualCode.value || "").trim();
    if (!rawCode) {
      manualCode.focus();
      return;
    }

    const cleaned = cleanArticleCode(rawCode).toUpperCase();
    if (!cleaned) {
      manualCode.focus();
      return;
    }

    const qVal = parseFloat((manualQty.value || "1").trim().replace(",", "."));
    const qty = !isNaN(qVal) && qVal > 0 ? qVal : 1;

    const result = expandAndMergeItem(
      buffer,
      {
        code: cleaned,
        name: "Manuāls ieraksts",
        qty
      },
      window.BCDrawerCatalog || null
    );

    if (result.added) {
      buffer = result.buffer;
      await chrome.storage.local.set({ bc_buffer: buffer });
      if (result.expanded) {
        showToast(`Izvērsts ${result.bundleCode} (${result.componentsAdded.length} sastāvdaļas)`);
      } else {
        showToast(`Pievienots: ${result.code} (${result.qty} ${result.unit})`);
      }
      manualCode.value = "";
      manualQty.value = "1";
      manualCode.focus();
      render();
    }
  });

  btnClear.addEventListener("click", async () => {
    if (!buffer.length) return;
    if (confirm("Notīrīt visus saglabātos artikulus?")) {
      buffer = [];
      await chrome.storage.local.set({ bc_buffer: [] });
      render();
    }
  });

  await loadData();
});
