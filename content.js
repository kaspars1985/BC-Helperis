/**
 * eAMF -> Business Central Bridge
 * Content Script (Injected on eamf.lv)
 */

(function () {
  if (window.__bcBridgeInjected) return;
  window.__bcBridgeInjected = true;

  const {
    cleanArticleCode,
    parseArtikulsFromText,
    isAbs23mmItem,
    detectStepFromCodeAndName,
    formatRowsForBC: sharedFormatRowsForBC,
    mergeBufferItem,
    expandAndMergeItem,
    normalizeHotItem,
    normalizeHotSection,
    normalizeHotSet,
    normalizeHotState,
    packHotSyncData,
    unpackHotSyncData,
    reconcileHotStorage,
    serializeHotExport,
    parseHotImport,
    mergeHotStates,
    cleanBCTabTitle,
    isNewerVersion,
    escapeHtml,
    bufferToHotSetItems
  } = window.BCShared;

  // --------------------------------------------------------------------------
  // Application Constants & State
  // --------------------------------------------------------------------------
  const GITHUB_REPO = "kaspars1985/BC-Helperis";
  const CURRENT_VERSION = (chrome.runtime && chrome.runtime.getManifest) ? chrome.runtime.getManifest().version : "2.0.3";

  const VERSION_CHANGELOG = {
    "2.0.3": "Pielāgotajiem komplektiem pievienotas izvēles sadaļas (mapes) ar sakļaušanu, ātru pārvietošanu ar 1 klikšķi, meklēšanu pēc sadaļas nosaukuma un pilnu Sync / JSON eksporta atbalstu.",
    "2.0.2": "Karstajos artikulos pievienota opcija ar vienu klikšķi saglabāt pašreizējo buferi kā pielāgotu komplektu (+ Saglabāt buferi kā komplektu un + No bufera).",
    "2.0.1": "Karsto artikulu UI uzlabojumi: pielāgotie komplekti pēc noklusējuma sakļauti (atverami ar klikšķi), 4 rīkjoslas pogas vienā rindā un kategoriju pogas vienotā stilā.",
    "2.0.0": "Jaunas sānu cilnes Tandembox, Merivobox, Legrabox gatavo atvilktņu konfiguratoram (801 eamf.lv verificēti komplekti + ORGA-LINE ar 65/70 kg vadotņu pārslēgu un automātisku izvēršanu BC sastāvdaļās) un Karstie artikuli ar pielāgotiem komplektiem, sinhronizāciju un JSON eksportu/importu.",
    "1.4.0": "100% uzticama soļu noteikšana tieši no eamf.lv kartītes elementiem (.qty-tooltip-step-value un lauka vērtība); automātisks 2-daļu un 3-daļu slīpais pogu izkārtojums akriliem, LKSP, MDF un visām kataloga precēm.",
    "1.3.4": "Pievienots 0,25 solis MDF, HDF, finierētam MDF (87.77) un finierētām kokskaidu plātnēm (87.73), kā arī 0,5 solis Shinnoki plātnēm (87.S1).",
    "1.3.3": "Slīpi dalījumi (/) ar 2px atstarpi plātņu precēm un Enter taustiņa pārtveršana daudzuma laukos, lai prece tiktu pievienota BC helperim, nevis veikala grozam.",
    "1.3.2": "Eleganta sadalītā +BC poga plātņu precēm: LKSP precēm ar soli 0,25 (+0,25 | +0,5 | +1) un galda virsmām/sienas paneļiem ar soli 0,5 (+0,5 | +1).",
    "1.3.1": "Iespēja manuāli ievadīt artikulus un daudzumus tieši paplašinājumā (artikuliem no galvas), noņemts liekais pamācības logs un uzlaboti relīžu apraksti.",
    "1.3.0": "Iespēja manuāli ievadīt artikulus un daudzumus tieši paplašinājumā (artikuliem no galvas), noņemts liekais pamācības logs.",
    "1.2.5": "Pievienots standarta Business Central pilnā izkārtojuma atbalsts (Tips -> [PVN] -> Nr. -> [Vienības] -> [Apraksts] -> Daudzums) un uzlabota pielāgoto veidņu darbība.",
    "1.2.4": "Kompaktāks artikulu izkārtojums bufera logā (-40% augstums) un versiju jaunumu paziņojumi.",
    "1.2.3": "Novērsta preču artikulu un krāsu nogriešana (piem. AVENTOS HK-S uzlikām ar atstarpēm kodā un kreisās/labās puses atpazīšana).",
    "1.2.2": "Automātisks pasūtījuma soļa un mērvienības aprēķins ABS lentām (5m solis) un kataloga precēm.",
    "1.2.1": "Uzlabota meklēšanas automātiskās pabeigšanas integrācija un interfeisa stabilitāte.",
    "1.2.0": "Pievienota tieša datu pārsūtīšana uz Business Central ciļņiem un pielāgojami šabloni."
  };

  let state = {
    buffer: [],
    settings: {
      formatPreset: "lv_std", // 'lv_std', 'en_std', 'compact', 'custom'
      customTemplate: "{Type}\t\t{No}\t\t\t{Qty}",
      lastTargetTabId: null
    },
    drawerOpen: false,
    modalOpen: false,
    activeTab: null, // null | "tandembox" | "merivobox" | "legrabox" | "hot"
    configurator: {
      tandembox: {
        seriesId: "antaro",
        typeId: "tb_m_std",
        colorCode: "84",
        depth: 500,
        heavyLoad: false,
        qty: 1,
        search: "",
        section: "drawers",
        orgaGroup: "all",
        orgaQty: {}
      },
      merivobox: {
        seriesId: "merivobox",
        typeId: "mv_m_std",
        colorCode: "30",
        depth: 500,
        heavyLoad: false,
        qty: 1,
        search: ""
      },
      legrabox: {
        seriesId: "standard",
        typeId: "lb_m_std",
        colorCode: "02",
        depth: 500,
        heavyLoad: false,
        qty: 1,
        search: ""
      }
    },
    hot: {
      schemaVersion: 1,
      updatedAt: new Date(0).toISOString(),
      items: [],
      sets: [],
      sections: []
    },
    hotUI: {
      search: "",
      category: "Visi",
      showItemForm: false,
      editingItemId: null,
      showSetForm: false,
      editingSetId: null,
      setDraft: null,
      showImportPanel: false,
      importText: "",
      expandedSetIds: {},
      expandedSectionIds: {},
      showSectionForm: false,
      editingSectionId: null,
      sectionNameDraft: ""
    }
  };

  // --------------------------------------------------------------------------
  // Initialization
  // --------------------------------------------------------------------------
  async function init() {
    await loadStateFromStorage();
    setupStorageListener();
    injectFloatingWidget();
    injectDrawer();
    injectTabModal();
    injectSettingsModal();
    scanAndInjectButtons();
    setupSearchInputListener();
    setupQtyEnterOverride();
    setupMutationObserver();
    setupMessageListener();
    checkForUpdates();
  }

  async function loadStateFromStorage() {
    try {
      const data = await chrome.storage.local.get(["bc_buffer", "bc_settings"]);
      if (data.bc_buffer && Array.isArray(data.bc_buffer)) {
        state.buffer = data.bc_buffer;
      }
      if (data.bc_settings) {
        state.settings = { ...state.settings, ...data.bc_settings };
      }
      await loadHotStorage();
      updateWidgetBadge();
    } catch (e) {
      console.warn("[BC Bridge] Storage ielādes kļūda:", e);
    }
  }

  async function loadHotStorage() {
    try {
      const [localRes, syncRes] = await Promise.all([
        chrome.storage.local.get(["bc_hot_backup"]).catch(() => ({})),
        chrome.storage && chrome.storage.sync
          ? chrome.storage.sync.get(null).catch(() => ({}))
          : Promise.resolve({})
      ]);
      const syncState = unpackHotSyncData(syncRes);
      const localState = localRes && localRes.bc_hot_backup ? localRes.bc_hot_backup : null;
      const reconciled = reconcileHotStorage(syncState, localState);
      state.hot = {
        ...reconciled,
        sections: Array.isArray(reconciled.sections) ? reconciled.sections : []
      };
    } catch (e) {
      console.warn("[BC Bridge] Karsto artikulu ielādes kļūda:", e);
    }
  }

  async function saveHotStorage(nextState) {
    if (!isExtensionContextValid()) {
      showToast("Paplašinājums tika atjaunināts — lūdzu, atsvaidziniet lapu (F5).", "warn");
      return false;
    }

    const stamped = normalizeHotState(
      {
        schemaVersion: 1,
        updatedAt: new Date().toISOString(),
        items: nextState.items || [],
        sets: nextState.sets || [],
        sections: Array.isArray(nextState.sections) ? nextState.sections : (state.hot.sections || [])
      },
      { ensureId: true, ensureCreatedAt: true }
    );
    state.hot = {
      ...stamped,
      sections: Array.isArray(stamped.sections) ? stamped.sections : []
    };

    try {
      await chrome.storage.local.set({ bc_hot_backup: stamped });
    } catch (e) {
      console.error("[BC Bridge] Kļūda saglabājot karsto artikulu lokālo kopiju:", e);
    }

    if (chrome.storage && chrome.storage.sync) {
      try {
        const packed = packHotSyncData(stamped);
        const existingSync = await chrome.storage.sync.get(null);
        const staleKeys = Object.keys(existingSync || {}).filter(
          (k) => k.startsWith("bc_hot_sync_") && !Object.prototype.hasOwnProperty.call(packed, k)
        );
        await chrome.storage.sync.set(packed);
        if (staleKeys.length > 0) {
          await chrome.storage.sync.remove(staleKeys);
        }
      } catch (e) {
        console.warn("[BC Bridge] Chrome Sync kļūda:", e);
        showToast("Saglabāts lokāli, bet Chrome Sync neizdevās (kvota vai bezsaiste).", "warn");
      }
    }

    return true;
  }

  function setupStorageListener() {
    chrome.storage.onChanged.addListener(async (changes, area) => {
      if (area === "local") {
        if (changes.bc_buffer) {
          state.buffer = changes.bc_buffer.newValue || [];
          updateWidgetBadge();
          if (state.drawerOpen) renderDrawerList();
        }
        if (changes.bc_settings) {
          state.settings = { ...state.settings, ...changes.bc_settings.newValue };
        }
        if (changes.bc_hot_backup && changes.bc_hot_backup.newValue) {
          const incoming = changes.bc_hot_backup.newValue;
          const curTs = Date.parse(state.hot.updatedAt) || 0;
          if (
            incoming &&
            typeof incoming.updatedAt === "string" &&
            !Number.isNaN(Date.parse(incoming.updatedAt)) &&
            Array.isArray(incoming.items) &&
            Array.isArray(incoming.sets) &&
            Date.parse(incoming.updatedAt) > curTs
          ) {
            state.hot = {
              ...incoming,
              sections: Array.isArray(incoming.sections) ? incoming.sections : []
            };
            if (state.drawerOpen) {
              renderDrawerList();
              if (state.activeTab === "hot") renderSubDrawer();
            }
          }
        }
      } else if (area === "sync") {
        const hasHotKey = Object.keys(changes || {}).some((k) => k.startsWith("bc_hot_sync_"));
        if (hasHotKey && chrome.storage && chrome.storage.sync) {
          try {
            const fullSync = await chrome.storage.sync.get(null);
            const incoming = unpackHotSyncData(fullSync);
            const curTs = Date.parse(state.hot.updatedAt) || 0;
            if (incoming && Date.parse(incoming.updatedAt) > curTs) {
              state.hot = {
                ...incoming,
                sections: Array.isArray(incoming.sections) ? incoming.sections : []
              };
              if (state.drawerOpen) {
                renderDrawerList();
                if (state.activeTab === "hot") renderSubDrawer();
              }
            }
          } catch (e) {
            console.warn("[BC Bridge] Sync izmaiņu lasīšanas kļūda:", e);
          }
        }
      }
    });
  }

  function isExtensionContextValid() {
    return !!(typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.id);
  }

  async function saveBuffer() {
    updateWidgetBadge();
    if (!isExtensionContextValid()) {
      showToast("Paplašinājums tika atjaunināts — lūdzu, atsvaidziniet lapu (F5).", "warn");
      return false;
    }
    try {
      await chrome.storage.local.set({ bc_buffer: state.buffer });
      return true;
    } catch (e) {
      console.error("[BC Bridge] Kļūda saglabājot buferi:", e);
      if (String(e?.message || e).includes("invalidated")) {
        showToast("Paplašinājums tika atjaunināts — lūdzu, atsvaidziniet lapu (F5).", "warn");
      }
      return false;
    }
  }

  async function saveSettings() {
    try {
      await chrome.storage.local.set({ bc_settings: state.settings });
    } catch (e) {
      console.error("[BC Bridge] Kļūda saglabājot iestatījumus:", e);
    }
  }

  // --------------------------------------------------------------------------
  // Article Detection & Button Injection on eamf.lv
  // --------------------------------------------------------------------------
  // Article regex patterns for furniture hardware (Blum, Hafele, AMF etc.)
  const ARTICLE_REGEX = /\b([A-Z0-9]{1,4}\.[0-9A-Z\.]+|[0-9]{3}\.[0-9]{2}\.[0-9]{3}|[A-Z]{1,3}\d{4,8}|K\.\d{3}\.\d{3}\.\d)\b/i;

  function scanAndInjectButtons(targetCards = null, includeAutocomplete = true) {
    // 1. Scan Product Cards in Lists/Grids (PLP)
    // Only target top-level cards to prevent multiple nested injections
    let cardsToProcess = targetCards;
    if (!cardsToProcess) {
      const productCards = document.querySelectorAll(
        "li.product-item, .products-grid .product-item, .products-list .product-item"
      );
      cardsToProcess = productCards.length > 0
        ? productCards
        : document.querySelectorAll(".product-item-info");
    }

    cardsToProcess.forEach((card) => {
      // DEDUPLICATION: Remove any duplicate buttons if previously injected
      const existingBtns = card.querySelectorAll(".bc-bridge-btn-add, .bc-bridge-btn-group");
      if (existingBtns.length > 1) {
        for (let i = 1; i < existingBtns.length; i++) existingBtns[i].remove();
        return;
      }
      if (existingBtns.length === 1) return;

      const productData = extractProductFromCard(card);
      if (productData && productData.code) {
        // Find the action container (where 'PIEVIENOT GROZAM' is)
        const actionsContainer = card.querySelector(
          ".actions-primary, .product-item-actions, form[data-role='tocart-form'], .product-item-inner .actions-primary"
        ) || card;

        if (actionsContainer.querySelector(".bc-bridge-btn-add, .bc-bridge-btn-group")) return;

        const btn = createAddButton(productData, card, false);
        actionsContainer.appendChild(btn);
      }
    });

    // 2. Scan Single Product View (PDP)
    const pdpMain = document.querySelector(".product-info-main, .product-view");
    if (pdpMain) {
      const existingPdpBtns = pdpMain.querySelectorAll(".bc-bridge-btn-add, .bc-bridge-btn-group");
      if (existingPdpBtns.length > 1) {
        for (let i = 1; i < existingPdpBtns.length; i++) existingPdpBtns[i].remove();
        return;
      }
      if (existingPdpBtns.length === 1) return;

      const pdpData = extractProductFromPDP(pdpMain);
      if (pdpData && pdpData.code) {
        const targetContainer = pdpMain.querySelector(
          ".box-tocart .actions, .box-tocart, .product-add-form"
        ) || pdpMain;

        if (!targetContainer.querySelector(".bc-bridge-btn-add, .bc-bridge-btn-group")) {
          const btn = createAddButton(pdpData, pdpMain, true);
          targetContainer.appendChild(btn);
        }
      }
    }

    // 3. Scan Search Autocomplete Popup (Amasty Xsearch / Quicksearch)
    if (includeAutocomplete) {
      scanSearchAutocomplete();
    }
  }

  // --------------------------------------------------------------------------
  // Step & Quantity Detection Rules (AM Furnitūra Catalog Standards & DOM-First)
  // --------------------------------------------------------------------------
  function getProductQuantityAndStep(code, name, container = null, isPDP = false) {
    let step = 1;
    let unit = "gab.";

    const cleanCode = (code || "").trim();
    const cleanName = (name || "").trim();
    const isAbs23mm = isAbs23mmItem(cleanCode, cleanName);

    let detectedFromDOM = false;

    // 1. PRIMARY: If DOM container is present (PLP card or PDP), extract exact step from eamf.lv elements
    if (container) {
      // A. Direct step value element on eamf.lv: <p class="qty-tooltip-step-value configurable">0.25</p>
      const stepValEl = container.querySelector(
        ".qty-tooltip-step-value, [class*='qty-tooltip-step-value']"
      );
      if (stepValEl && stepValEl.textContent) {
        const val = parseFloat(stepValEl.textContent.replace(",", ".").trim());
        if (!isNaN(val) && val > 0) {
          step = val;
          detectedFromDOM = true;
        }
      }

      // B. Tooltip container: <div id="qty-tooltip-..." class="product pricing tooltip">
      if (!detectedFromDOM) {
        const tooltipEl = container.querySelector(
          "#qty-tooltip, [id^='qty-tooltip'], .product.pricing.tooltip, [class*='qty-tooltip']"
        );
        if (tooltipEl && tooltipEl.textContent) {
          const match = tooltipEl.textContent.match(/soli\s*([0-9]+(?:[\.,][0-9]+)?)/i);
          if (match) {
            const val = parseFloat(match[1].replace(",", "."));
            if (!isNaN(val) && val > 0) {
              step = val;
              detectedFromDOM = true;
            }
          }
        }
      }

      // C. Quantity input default/initial value and attributes
      const qtyInput = container.querySelector(
        'input.qty, input[name="qty"], #qty, [name="qty"], #configurable-qty-selector'
      );
      if (qtyInput) {
        // Attribute step (if numeric and not 'any')
        const inputStepAttr = parseFloat(qtyInput.getAttribute("step"));
        if (!isNaN(inputStepAttr) && inputStepAttr > 0) {
          step = inputStepAttr;
          detectedFromDOM = true;
        }

        // data-validate qtyIncrements
        const valAttr = qtyInput.getAttribute("data-validate");
        if (valAttr) {
          try {
            const valObj = JSON.parse(valAttr);
            if (valObj && valObj["validate-item-quantity"]) {
              const inc = parseFloat(valObj["validate-item-quantity"].qtyIncrements);
              if (!isNaN(inc) && inc > 0) {
                step = inc;
                detectedFromDOM = true;
              }
            }
          } catch (e) {
            const m = valAttr.match(/qtyIncrements["']?\s*:\s*([0-9\.]+)/);
            if (m) {
              const inc = parseFloat(m[1]);
              if (!isNaN(inc) && inc > 0) {
                step = inc;
                detectedFromDOM = true;
              }
            }
          }
        }

        // Initial HTML value on eamf.lv (e.g. value="0.25" for LKSP/MDF, value="0.5" for Akrils/virsmas, value="1")
        if (!detectedFromDOM) {
          const initValAttr = qtyInput.getAttribute("value") || qtyInput.defaultValue;
          if (initValAttr) {
            const parsedInit = parseFloat(String(initValAttr).replace(",", "."));
            if (!isNaN(parsedInit) && parsedInit > 0) {
              step = parsedInit;
              detectedFromDOM = true;
            }
          }
        }

        // Current value of the input field
        const currentVal = parseFloat(String(qtyInput.value || "").replace(",", "."));
        if (!isNaN(currentVal) && currentVal > 0) {
          // If we haven't established step yet, but input currently holds 0.25 or 0.5:
          if (!detectedFromDOM && (currentVal === 0.25 || currentVal === 0.5)) {
            step = currentVal;
          }
          unit = (step === 5 || isAbs23mm) ? "m" : "gab.";
          return { qty: currentVal, step, unit };
        }
      }
    }

    // 2. FALLBACK: When container is null (e.g. search autocomplete dropdown or context menu)
    if (!detectedFromDOM) {
      const fallback = detectStepFromCodeAndName(cleanCode, cleanName);
      step = fallback.step;
      unit = fallback.unit;
    } else {
      unit = (step === 5 || isAbs23mm) ? "m" : "gab.";
    }

    return { qty: step, step, unit };
  }

  function scanSearchAutocomplete() {
    // Strictly target elements inside the search autocomplete popup/dropdown
    // (Never match regular catalog or search results grid cards)
    const popupContainers = document.querySelectorAll(
      "#search_autocomplete, .search-autocomplete, .amsearch-autocomplete, [class*='amsearch-autocomplete'], [class*='xsearch-autocomplete'], .amsearch-products"
    );

    const searchItems = new Set();
    if (popupContainers.length > 0) {
      popupContainers.forEach((popup) => {
        popup.querySelectorAll(".product-item-details, .product-item, .item").forEach((el) => {
          searchItems.add(el);
        });
      });
    }

    // Also match any element explicitly containing the search popup wrapper
    document.querySelectorAll(".amsearch-wrapper-inner").forEach((inner) => {
      const details = inner.closest(".product-item-details, .product-item, .item") || inner;
      searchItems.add(details);
    });

    searchItems.forEach((container) => {
      // Find SKU element
      const skuLink = container.querySelector(
        ".amasty-xsearch-product-item-link, .product-item-sku a, .product-item-sku"
      );
      if (!skuLink) return;

      // Deduplication: skip if a helper button already exists in this item
      if (container.querySelector(".bc-bridge-btn-add, .bc-bridge-btn-choose-variant")) return;

      const rawCode = (skuLink.getAttribute("title") || skuLink.textContent || "").trim();
      const code = cleanArticleCode(rawCode);
      if (!code) return;

      // Find Name & Product Link
      const nameEl = container.querySelector(".product-item-link, a[class*='product-item-link']");
      const name = nameEl ? (nameEl.getAttribute("title") || nameEl.textContent || "").trim() : "";
      const productUrl = nameEl ? (nameEl.getAttribute("href") || skuLink.getAttribute("href") || "#") : "#";

      // Find Price
      const priceEl = container.querySelector(".price-box .price, .price");
      const price = priceEl ? priceEl.textContent.trim() : "";

      // Target wrapper: inside .amsearch-wrapper-inner if available, or container
      const wrapper = container.querySelector(".amsearch-wrapper-inner") || container;

      // Check if code ends in .00 (configurable / placeholder matrix code)
      const isPlaceholder = /\.00$/i.test(code);

      if (isPlaceholder) {
        const chooseBtn = document.createElement("a");
        chooseBtn.className = "bc-bridge-btn-choose-variant";
        chooseBtn.href = productUrl;
        chooseBtn.innerHTML = `<span>Izvēlēties izmēru ➔</span>`;
        chooseBtn.title = `Atvērt ${name || 'preci'}, lai izvēlētos konkrētu izmēru pirms pievienošanas`;
        wrapper.appendChild(chooseBtn);
      } else {
        const { qty, step, unit } = getProductQuantityAndStep(code, name, container, false);
        const btnText = step > 1 ? `+ ${step}${unit} BC` : `+ BC`;

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "bc-bridge-btn-add bc-bridge-search-btn";
        btn.title = `Pievienot ${qty} ${unit} (${code}) BC helperim`;
        btn.innerHTML = `<span>${btnText}</span>`;

        btn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();

          addItemToBuffer(code, name, qty, price, step, unit);

          btn.classList.add("bc-bridge-btn-added-animate");
          const span = btn.querySelector("span");
          if (span) span.innerText = "✓ Pievienots!";
          setTimeout(() => {
            btn.classList.remove("bc-bridge-btn-added-animate");
            if (span) span.innerText = btnText;
          }, 1200);
        });

        wrapper.appendChild(btn);
      }
    });
  }

  function extractProductFromCard(card) {
    let code = "";
    let name = "";
    let price = "";

    // Title / Name
    const linkEl = card.querySelector(".product-item-link, a[class*='title'], h2 a, h3 a");
    if (linkEl) {
      name = linkEl.textContent.trim();
    }

    // 1. Highest priority: Specific SKU elements (updated by swatch renderer or default)
    const skuEl = card.querySelector(".product-item-sku, .sku .value, [itemprop='sku'], .sku");
    if (skuEl && skuEl.textContent.trim()) {
      code = cleanArticleCode(skuEl.textContent);
    }

    const cardText = !code ? (card.textContent || "") : "";

    // 2. Second priority: Parse from visible Artikuls text with safe boundaries
    if (!code) {
      code = parseArtikulsFromText(cardText);
    }

    // 3. Third priority: Form data-product-sku attribute
    if (!code) {
      const dataSkuEl = card.querySelector("[data-product-sku]");
      if (dataSkuEl) {
        code = cleanArticleCode(dataSkuEl.getAttribute("data-product-sku") || dataSkuEl.textContent);
      }
    }

    // 4. Fourth priority: Furniture article regex pattern
    if (!code) {
      const match = cardText.match(ARTICLE_REGEX);
      if (match) {
        code = match[1];
      }
    }

    // Price
    const priceEl = card.querySelector(".price-box .price, .price");
    if (priceEl) {
      price = priceEl.textContent.trim();
    }

    return { code: cleanArticleCode(code), name, price };
  }

  function extractProductFromPDP(container) {
    let code = "";
    let name = "";
    let price = "";

    // Title: check container or document level (h1 is often outside .product-info-main)
    const titleEl = container.querySelector(".page-title span, [data-ui-id='page-title-wrapper'], h1") ||
                    document.querySelector(".page-title span, [data-ui-id='page-title-wrapper'], h1");
    if (titleEl) {
      name = titleEl.textContent.trim();
    }

    // 1. Highest priority: Authoritative SKU element (where Magento writes the active swatch SKU)
    const skuEl = container.querySelector(".sku .value, [itemprop='sku'], .product.attribute.sku .value, .product-item-sku");
    if (skuEl && skuEl.textContent.trim()) {
      code = cleanArticleCode(skuEl.textContent);
    }

    const containerText = !code ? (container.textContent || "") : "";

    // 2. Second priority: Parse from visible text with safe boundaries
    if (!code) {
      code = parseArtikulsFromText(containerText);
    }

    // 3. Third priority: Form data-product-sku attribute
    if (!code) {
      const dataSkuEl = container.querySelector("[data-product-sku]");
      if (dataSkuEl) {
        code = cleanArticleCode(dataSkuEl.getAttribute("data-product-sku") || "");
      }
    }

    // 4. Fourth priority: Furniture article regex
    if (!code) {
      const match = containerText.match(ARTICLE_REGEX);
      if (match) code = match[1];
    }

    // Price
    const priceEl = container.querySelector(".price-box .price, .final-price .price");
    if (priceEl) price = priceEl.textContent.trim();

    return { code: cleanArticleCode(code), name, price };
  }


  function createAddButton(productData, parentContainer, isPDP = false) {
    const detected = getProductQuantityAndStep(productData.code, productData.name, parentContainer, isPDP);

    // Precēm ar soli 0,25 (LKSP u.c.) un 0,5 (Galda virsmām, sienas paneļiem) veidojam sadalīto kartīti
    if (detected.step === 0.25 || detected.step === 0.5) {
      return createSegmentedButton(productData, parentContainer, detected, isPDP);
    }

    const initialText = (!isPDP && detected.step > 1) ? `+ ${detected.step}${detected.unit} BC` : `+ BC`;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "bc-bridge-btn-add";
    btn.innerHTML = `
      <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor">
        <path d="M19 3h-4.18C14.4 1.84 13.3 1 12 1c-1.3 0-2.4.84-2.82 2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-7 0c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1zm2 14H7v-2h7v2zm3-4H7v-2h10v2zm0-4H7V7h10v2z"/>
      </svg>
      <span>${initialText}</span>
    `;
    btn.title = isPDP
      ? `Pievienot Business Central buferim`
      : `Pievienot ${detected.qty} ${detected.unit} (${productData.code}) Business Central buferim`;

    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();

      // DYNAMIC RE-EXTRACTION AT CLICK TIME:
      // When the user selects a swatch or size (e.g. 600 mm vs 920 mm), eamf updates the text.
      // Re-extracting here captures the active, currently selected variant instead of stale load-time SKU!
      const currentData = isPDP ? extractProductFromPDP(parentContainer) : extractProductFromCard(parentContainer);
      const codeToUse = (currentData && currentData.code) ? currentData.code : productData.code;
      const nameToUse = (currentData && currentData.name) ? currentData.name : productData.name;
      const priceToUse = (currentData && currentData.price) ? currentData.price : productData.price;

      // Extract current quantity and step (either from input or product code defaults)
      const { qty, step, unit } = getProductQuantityAndStep(codeToUse, nameToUse, parentContainer, isPDP);

      addItemToBuffer(codeToUse, nameToUse, qty, priceToUse, step, unit);

      // Visual feedback on button
      btn.classList.add("bc-bridge-btn-added-animate");
      const span = btn.querySelector("span");
      const resetText = (!isPDP && step > 1) ? `+ ${step}${unit} BC` : "+ BC";
      if (span) span.textContent = "✓ Pievienots!";
      if (btn.__resetTimeout) clearTimeout(btn.__resetTimeout);
      btn.__resetTimeout = setTimeout(() => {
        btn.classList.remove("bc-bridge-btn-added-animate");
        if (span) span.textContent = resetText;
        btn.__resetTimeout = null;
      }, 1000);
    });

    return btn;
  }

  function createSegmentedButton(productData, parentContainer, detected, isPDP = false) {
    const isThreeWay = detected.step === 0.25;
    const segmentsConfig = isThreeWay
      ? [
          { qty: 0.25, label: "+0,25", hasIcon: false, titleQty: "0,25" },
          { qty: 0.5, label: "+0,5", hasIcon: true, titleQty: "0,5" },
          { qty: 1, label: "+1", hasIcon: false, titleQty: "1" }
        ]
      : [
          { qty: 0.5, label: "+0,5", hasIcon: true, titleQty: "0,5" },
          { qty: 1, label: "+1", hasIcon: false, titleQty: "1" }
        ];

    const group = document.createElement("div");
    group.className = `bc-bridge-btn-group bc-bridge-btn-group-${segmentsConfig.length}`;
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", "Pievienot Business Central buferim");

    segmentsConfig.forEach((cfg) => {
      const segBtn = document.createElement("button");
      segBtn.type = "button";
      segBtn.className = "bc-bridge-btn-segment" + (cfg.hasIcon ? " bc-bridge-segment-primary" : "");
      segBtn.setAttribute("data-qty", String(cfg.qty));
      segBtn.title = `Pievienot +${cfg.titleQty} ${detected.unit} (${productData.code}) Business Central buferim`;

      const iconHtml = cfg.hasIcon
        ? `<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><path d="M19 3h-4.18C14.4 1.84 13.3 1 12 1c-1.3 0-2.4.84-2.82 2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-7 0c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1zm2 14H7v-2h7v2zm3-4H7v-2h10v2zm0-4H7V7h10v2z"/></svg>`
        : "";

      segBtn.innerHTML = `${iconHtml}<span>${cfg.label}</span>`;

      segBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();

        const currentData = isPDP ? extractProductFromPDP(parentContainer) : extractProductFromCard(parentContainer);
        const codeToUse = (currentData && currentData.code) ? currentData.code : productData.code;
        const nameToUse = (currentData && currentData.name) ? currentData.name : productData.name;
        const priceToUse = (currentData && currentData.price) ? currentData.price : productData.price;

        addItemToBuffer(codeToUse, nameToUse, cfg.qty, priceToUse, detected.step, detected.unit);

        // Visual feedback on this specific segment
        const originalHtml = segBtn.innerHTML;
        segBtn.classList.add("bc-bridge-segment-added");
        segBtn.innerHTML = `<span>✓ ${cfg.label}</span>`;

        if (segBtn.__resetTimeout) clearTimeout(segBtn.__resetTimeout);
        segBtn.__resetTimeout = setTimeout(() => {
          segBtn.classList.remove("bc-bridge-segment-added");
          segBtn.innerHTML = originalHtml;
          segBtn.__resetTimeout = null;
        }, 850);
      });

      group.appendChild(segBtn);
    });

    return group;
  }

  function setupSearchInputListener() {
    let searchScanTimer = null;
    const scheduleSearchScan = (delay = 180) => {
      clearTimeout(searchScanTimer);
      searchScanTimer = setTimeout(scanSearchAutocomplete, delay);
    };

    const isSearchInput = (el) =>
      el &&
      el.matches &&
      el.matches("#search, input[name='q'], .search-autocomplete input, .minisearch input");

    document.addEventListener("input", (e) => {
      if (isSearchInput(e.target)) scheduleSearchScan(200);
    }, true);

    document.addEventListener("focusin", (e) => {
      if (isSearchInput(e.target)) scheduleSearchScan(150);
    }, true);
  }

  // --------------------------------------------------------------------------
  // Enter Key Override on Quantity Inputs -> Add to BC Helper
  // --------------------------------------------------------------------------
  function setupQtyEnterOverride() {
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key !== "Enter") return;

        const target = e.target;
        if (!target) return;

        // Check if target is a product quantity input on eamf.lv
        const isQtyInput =
          target.matches &&
          target.matches(
            'input.qty, input[name="qty"], #qty, [name="qty"], #configurable-qty-selector, input[data-role="qty"]'
          );

        if (!isQtyInput) return;

        // Strictly prevent adding to the eamf.lv native webshop cart
        e.preventDefault();
        e.stopPropagation();
        if (e.stopImmediatePropagation) e.stopImmediatePropagation();

        // Find enclosing card or PDP container
        const isPDP = !!target.closest(".product-info-main, .product-view");
        const container = isPDP
          ? target.closest(".product-info-main, .product-view")
          : (target.closest("li.product-item, .product-item, .product-item-info, .item") || target.closest("form") || target.parentElement);

        const productData = isPDP
          ? extractProductFromPDP(container || document)
          : extractProductFromCard(container || document);

        if (!productData || !productData.code) {
          console.warn("[BC Bridge] Neizdevās nolasīt artikulu pie Enter taustiņa");
          return;
        }

        // Get entered quantity from the input field
        const rawVal = (target.value || "").trim().replace(",", ".");
        const parsedVal = parseFloat(rawVal);

        // Detect step & unit
        const detected = getProductQuantityAndStep(
          productData.code,
          productData.name,
          container,
          isPDP
        );

        const qtyToAdd = (!isNaN(parsedVal) && parsedVal > 0) ? parsedVal : detected.qty;

        // Add to BC Helper buffer
        addItemToBuffer(
          productData.code,
          productData.name,
          qtyToAdd,
          productData.price,
          detected.step,
          detected.unit
        );

        // Visual feedback on card button / segmented button
        triggerButtonFeedback(container, qtyToAdd, detected.unit);
      },
      true // capture phase: capture event BEFORE Magento/eamf form submit handlers
    );

    // Backup prevent: catch native form submit if initiated from quantity input
    document.addEventListener(
      "submit",
      (e) => {
        const active = document.activeElement;
        if (
          active &&
          active.matches &&
          active.matches('input.qty, input[name="qty"], #qty, [name="qty"], #configurable-qty-selector, input[data-role="qty"]')
        ) {
          e.preventDefault();
          e.stopPropagation();
          if (e.stopImmediatePropagation) e.stopImmediatePropagation();
        }
      },
      true
    );
  }

  function triggerButtonFeedback(container, qty, unit) {
    if (!container) return;

    // 1. If segmented button group
    const group = container.querySelector(".bc-bridge-btn-group");
    if (group) {
      const matchingSeg = group.querySelector(`.bc-bridge-btn-segment[data-qty="${qty}"]`);
      if (matchingSeg) {
        const originalHtml = matchingSeg.innerHTML;
        matchingSeg.classList.add("bc-bridge-segment-added");
        matchingSeg.innerHTML = `<span>✓ +${qty}</span>`;
        if (matchingSeg.__resetTimeout) clearTimeout(matchingSeg.__resetTimeout);
        matchingSeg.__resetTimeout = setTimeout(() => {
          matchingSeg.classList.remove("bc-bridge-segment-added");
          matchingSeg.innerHTML = originalHtml;
          matchingSeg.__resetTimeout = null;
        }, 900);
      } else {
        const segments = group.querySelectorAll(".bc-bridge-btn-segment");
        segments.forEach((seg) => seg.classList.add("bc-bridge-segment-added"));
        setTimeout(() => {
          segments.forEach((seg) => seg.classList.remove("bc-bridge-segment-added"));
        }, 800);
      }
      return;
    }

    // 2. If single "+ BC" button
    const singleBtn = container.querySelector(".bc-bridge-btn-add");
    if (singleBtn) {
      singleBtn.classList.add("bc-bridge-btn-added-animate");
      const span = singleBtn.querySelector("span");
      if (!singleBtn.__originalText) {
        singleBtn.__originalText = span ? span.textContent : "";
      }
      if (span) span.textContent = `✓ Pievienots (${qty} ${unit})!`;
      if (singleBtn.__resetTimeout) clearTimeout(singleBtn.__resetTimeout);
      singleBtn.__resetTimeout = setTimeout(() => {
        singleBtn.classList.remove("bc-bridge-btn-added-animate");
        if (span) span.textContent = singleBtn.__originalText;
        singleBtn.__resetTimeout = null;
      }, 1000);
    }
  }

  function isOwnExtensionNode(node) {
    if (!node || node.nodeType !== 1) return false;
    if (
      node.id === "bc-bridge-drawer-container" ||
      node.id === "bc-bridge-side-tabs" ||
      node.id === "bc-bridge-subdrawer" ||
      node.id === "bc-bridge-widget" ||
      node.id === "bc-bridge-modal-overlay" ||
      node.id === "bc-bridge-settings-overlay" ||
      node.classList.contains("bc-bridge-toast") ||
      node.classList.contains("bc-bridge-btn-add") ||
      node.classList.contains("bc-bridge-btn-group") ||
      node.classList.contains("bc-bridge-btn-choose-variant") ||
      node.classList.contains("bc-bridge-pin-btn")
    ) {
      return true;
    }
    return !!node.closest(
      "#bc-bridge-drawer-container, #bc-bridge-side-tabs, #bc-bridge-subdrawer, #bc-bridge-widget, #bc-bridge-modal-overlay, #bc-bridge-settings-overlay"
    );
  }

  function setupMutationObserver() {
    let timeout = null;
    let pendingCards = new Set();
    let needsFullScan = false;
    let needsAutocompleteScan = false;

    const observer = new MutationObserver((mutations) => {
      let hasRelevantMutation = false;

      for (const m of mutations) {
        if (isOwnExtensionNode(m.target)) continue;

        for (const node of m.addedNodes) {
          if (node.nodeType !== 1 || isOwnExtensionNode(node)) continue;
          hasRelevantMutation = true;

          if (
            node.matches &&
            node.matches("li.product-item, .product-item, .product-item-info")
          ) {
            pendingCards.add(node);
          } else if (node.querySelector) {
            if (
              node.matches("#search_autocomplete, .search-autocomplete, .amsearch-autocomplete, [class*='amsearch-'], [class*='xsearch-']") ||
              node.querySelector(".amsearch-wrapper-inner, .amasty-xsearch-product-item-link")
            ) {
              needsAutocompleteScan = true;
            }
            const nestedCards = node.querySelectorAll("li.product-item, .products-grid .product-item, .products-list .product-item");
            if (nestedCards.length > 0) {
              nestedCards.forEach((c) => pendingCards.add(c));
            } else if (node.querySelector(".product-info-main, .product-view, .product-item-info")) {
              needsFullScan = true;
            }
          }
        }
      }

      if (!hasRelevantMutation) return;

      clearTimeout(timeout);
      timeout = setTimeout(() => {
        if (needsFullScan) {
          scanAndInjectButtons(null, true);
        } else {
          if (pendingCards.size > 0) {
            scanAndInjectButtons(Array.from(pendingCards), needsAutocompleteScan);
          } else if (needsAutocompleteScan) {
            scanSearchAutocomplete();
          }
        }
        pendingCards.clear();
        needsFullScan = false;
        needsAutocompleteScan = false;
      }, 180);
    });

    observer.observe(document.body, { childList: true, subtree: true });
  }

  // --------------------------------------------------------------------------
  // Buffer Operations
  // --------------------------------------------------------------------------
  function addItemToBuffer(code, name, qty = null, price = "", step = null, unit = null, options = {}) {
    if (!code) return;
    if (!isExtensionContextValid()) {
      showToast("Paplašinājums tika atjaunināts — lūdzu, atsvaidziniet lapu (F5).", "warn");
      return;
    }

    const detected = getProductQuantityAndStep(code, name);
    const finalStep = step !== null ? step : (detected.step || 1);
    const finalUnit = unit !== null ? unit : (detected.unit || "gab.");
    const finalQty = qty !== null ? qty : (detected.qty || finalStep);
    const heavyLoad = !!(options && options.heavyLoad);

    const result = expandAndMergeItem(
      state.buffer,
      {
        code,
        name,
        qty: finalQty,
        price,
        step: finalStep,
        unit: finalUnit,
        heavyLoad
      },
      window.BCDrawerCatalog || null
    );
    if (!result.added) return;
    state.buffer = result.buffer;

    saveBuffer();
    if (result.expanded) {
      showToast(
        `Pievienots komplekts ${result.bundleCode} (${result.qty}×) → ${result.componentsAdded.length} sastāvdaļas`,
        "success"
      );
    } else {
      showToast(`Pievienots BC buferim: ${result.code} (${result.qty} ${result.unit})`, "success");
    }
    animateWidget();
    if (state.drawerOpen) {
      renderDrawerList();
      const body = document.getElementById("bc-bridge-drawer-body");
      if (body) {
        body.scrollTop = body.scrollHeight;
      }
    }
  }

  function addCustomSetToBuffer(setObj) {
    if (!setObj || !Array.isArray(setObj.items) || !setObj.items.length) return;
    if (!isExtensionContextValid()) {
      showToast("Paplašinājums tika atjaunināts — lūdzu, atsvaidziniet lapu (F5).", "warn");
      return;
    }

    let nextBuffer = state.buffer;
    let addedEntries = 0;
    let totalComponents = 0;
    const catalog = window.BCDrawerCatalog || null;

    for (const row of setObj.items) {
      const res = expandAndMergeItem(
        nextBuffer,
        {
          code: row.code,
          name: row.name || row.code,
          qty: row.qty
        },
        catalog
      );
      if (res.added) {
        nextBuffer = res.buffer;
        addedEntries++;
        totalComponents += res.expanded ? res.componentsAdded.length : 1;
      }
    }

    if (addedEntries === 0) {
      showToast("Komplektā nav derīgu artikulu.", "warn");
      return;
    }

    state.buffer = nextBuffer;
    saveBuffer();
    showToast(
      `Pievienots komplekts "${setObj.name}" (${addedEntries} pozīcijas → ${totalComponents} sastāvdaļas)`,
      "success"
    );
    animateWidget();
    if (state.drawerOpen) {
      renderDrawerList();
      const body = document.getElementById("bc-bridge-drawer-body");
      if (body) {
        body.scrollTop = body.scrollHeight;
      }
    }
  }

  function isCodePinned(code) {
    const cleaned = cleanArticleCode(code).toUpperCase();
    if (!cleaned) return false;
    return (state.hot.items || []).some((it) => (it.code || "").toUpperCase() === cleaned);
  }

  async function togglePinBufferItem(itemId) {
    const bufItem = state.buffer.find((i) => i.id === itemId);
    if (!bufItem) return;
    const cleaned = cleanArticleCode(bufItem.code).toUpperCase();
    if (!cleaned) return;

    const existingIdx = (state.hot.items || []).findIndex(
      (it) => (it.code || "").toUpperCase() === cleaned
    );

    const nextItems = (state.hot.items || []).map((it) => ({ ...it }));
    if (existingIdx >= 0) {
      nextItems.splice(existingIdx, 1);
      await saveHotStorage({ items: nextItems, sets: state.hot.sets });
      showToast(`Noņemts no karstajiem artikuliem: ${cleaned}`, "info");
    } else {
      const rawQty = parseFloat(bufItem.qty);
      const norm = normalizeHotItem(
        {
          code: cleaned,
          name: bufItem.name || cleaned,
          defaultQty: Number.isFinite(rawQty) && rawQty > 0 ? rawQty : 1,
          category: "Buferis"
        },
        { ensureId: true, ensureCreatedAt: true }
      );
      if (norm) nextItems.push(norm);
      await saveHotStorage({ items: nextItems, sets: state.hot.sets });
      showToast(`⭐ Piesprausts karstajiem artikuliem: ${cleaned}`, "success");
    }

    if (state.drawerOpen) {
      renderDrawerList();
      if (state.activeTab === "hot") renderSubDrawer();
    }
  }

  function updateItemQty(id, delta) {
    const item = state.buffer.find((i) => i.id === id);
    if (!item) return;

    const detected = getProductQuantityAndStep(item.code, item.name);
    const effectiveStep = item.step || detected.step || (parseFloat(item.qty) < 1 ? 0.5 : 1);
    const effectiveUnit = item.unit || detected.unit || "gab.";
    const current = parseFloat(item.qty) || effectiveStep;

    // Minimum quantity allowed is the step itself (e.g. min 5 for ABS 5m step)
    const minQty = effectiveStep;
    const newQty = Math.max(minQty, Math.round((current + delta * effectiveStep) * 100) / 100);

    item.qty = newQty;
    item.step = effectiveStep;
    item.unit = effectiveUnit;
    saveBuffer();
    renderDrawerList();
  }

  function setItemQty(id, newQty) {
    const item = state.buffer.find((i) => i.id === id);
    if (!item) return;

    const detected = getProductQuantityAndStep(item.code, item.name);
    const effectiveStep = item.step || detected.step || 1;
    const effectiveUnit = item.unit || detected.unit || "gab.";

    let parsed = parseFloat(String(newQty).replace(",", "."));
    if (!isNaN(parsed) && parsed > 0) {
      if (effectiveStep > 1) {
        const remainder = Math.round((parsed % effectiveStep) * 100) / 100;
        if (remainder !== 0 && remainder !== effectiveStep) {
          const snapped = Math.max(effectiveStep, Math.round(parsed / effectiveStep) * effectiveStep);
          showToast(`Artikulam ${item.code} solis ir ${effectiveStep}${effectiveUnit}. Daudzums pielāgots uz ${snapped} ${effectiveUnit}.`, "info");
          parsed = snapped;
        }
      }
      item.qty = Math.round(parsed * 100) / 100;
      item.step = effectiveStep;
      item.unit = effectiveUnit;
      saveBuffer();
      renderDrawerList();
    }
  }

  function removeItem(id) {
    state.buffer = state.buffer.filter((i) => i.id !== id);
    saveBuffer();
    renderDrawerList();
  }

  function clearAllItems() {
    if (!state.buffer.length) return;
    if (confirm("Vai tiešām vēlaties dzēst visus artikulus no BC bufera?")) {
      state.buffer = [];
      saveBuffer();
      renderDrawerList();
      showToast("BC buferis ir notīrīts", "warn");
    }
  }

  // --------------------------------------------------------------------------
  // Message Handling (Context Menu & Background)
  // --------------------------------------------------------------------------
  function setupMessageListener() {
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
      if (request.action === "ADD_ITEM_FROM_SELECTION") {
        const cleanCode = cleanArticleCode(request.code);
        if (cleanCode) {
          addItemToBuffer(cleanCode, "Iezīmētais artikuls");
        }
        sendResponse({ success: true });
      }
    });
  }

  // --------------------------------------------------------------------------
  // Floating Widget (Bottom-Right Badge)
  // --------------------------------------------------------------------------
  function injectFloatingWidget() {
    if (document.getElementById("bc-bridge-widget")) return;

    const widget = document.createElement("div");
    widget.id = "bc-bridge-widget";
    widget.className = "bc-bridge-floating-widget";
    const iconUrl = chrome.runtime.getURL("icons/icon48.png");
    widget.innerHTML = `
      <div class="bc-bridge-badge-icon">
        <img src="${iconUrl}" alt="BC helperis">
        <div class="bc-bridge-badge-counter" id="bc-bridge-counter">0</div>
      </div>
      <div class="bc-bridge-badge-text">
        <span>BC helperis</span>
        <span class="bc-bridge-badge-sub" id="bc-bridge-badge-status">0 preces</span>
      </div>
    `;

    widget.addEventListener("click", () => {
      toggleDrawer(true);
    });

    document.body.appendChild(widget);
    updateWidgetBadge();
  }

  function updateWidgetBadge() {
    const counter = document.getElementById("bc-bridge-counter");
    const status = document.getElementById("bc-bridge-badge-status");
    if (!counter || !status) return;

    const totalCount = state.buffer.reduce((acc, curr) => acc + (parseFloat(curr.qty) || 1), 0);
    const uniqueCount = state.buffer.length;

    const displayCount = Math.round(totalCount * 100) / 100;
    counter.textContent = displayCount > 99 ? "99+" : String(displayCount);
    counter.classList.toggle("is-empty", totalCount <= 0);
    status.textContent = `${uniqueCount} artikuli (${displayCount} gab.)`;
  }

  function animateWidget() {
    const widget = document.getElementById("bc-bridge-widget");
    if (!widget) return;
    widget.style.transform = "scale(1.12)";
    setTimeout(() => {
      widget.style.transform = "";
    }, 200);
  }

  // --------------------------------------------------------------------------
  // Manual Item Entry Handler
  // --------------------------------------------------------------------------
  function handleManualAdd(e) {
    if (e) e.preventDefault();
    const codeInput = document.getElementById("bc-bridge-manual-code");
    const qtyInput = document.getElementById("bc-bridge-manual-qty");
    if (!codeInput) return;

    const rawCode = codeInput.value.trim();
    if (!rawCode) {
      codeInput.focus();
      return;
    }

    // Support pasted multi-line text or separated items
    const lines = rawCode.split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean);
    if (lines.length > 1) {
      let countAdded = 0;
      for (const line of lines) {
        const parts = line.split(/[\t;]+|\s{2,}/).map((p) => p.trim()).filter(Boolean);
        let c = "";
        let q = null;
        if (parts.length >= 2) {
          const possibleQ = parseFloat(parts[parts.length - 1].replace(",", "."));
          if (!isNaN(possibleQ) && possibleQ > 0) {
            q = possibleQ;
            c = cleanArticleCode(parts.slice(0, -1).join(" ")).toUpperCase();
          } else {
            c = cleanArticleCode(line).toUpperCase();
          }
        } else {
          c = cleanArticleCode(line).toUpperCase();
        }
        if (c) {
          addItemToBuffer(c, "Manuāls ieraksts", q);
          countAdded++;
        }
      }
      showToast(`Pievienoti ${countAdded} artikuli buferim!`, "success");
      codeInput.value = "";
      if (qtyInput) qtyInput.value = "1";
      codeInput.focus();
      return;
    }

    // Single item
    const cleanedCode = cleanArticleCode(rawCode).toUpperCase();
    if (!cleanedCode) {
      showToast("Lūdzu, ievadiet derīgu artikula kodu!", "warn");
      codeInput.focus();
      return;
    }

    let parsedQty = null;
    if (qtyInput && qtyInput.value.trim()) {
      const qVal = parseFloat(qtyInput.value.trim().replace(",", "."));
      if (!isNaN(qVal) && qVal > 0) {
        parsedQty = qVal;
      }
    }

    addItemToBuffer(cleanedCode, "Manuāls ieraksts", parsedQty);

    codeInput.value = "";
    if (qtyInput) qtyInput.value = "1";
    codeInput.focus();
  }

  // --------------------------------------------------------------------------
  // Slide-out Drawer Panel
  // --------------------------------------------------------------------------
  function injectDrawer() {
    if (document.getElementById("bc-bridge-drawer-container")) return;

    const iconUrl = chrome.runtime.getURL("icons/icon48.png");
    const container = document.createElement("div");
    container.id = "bc-bridge-drawer-container";
    container.innerHTML = `
      <div class="bc-bridge-drawer-overlay" id="bc-bridge-overlay"></div>
      <div class="bc-bridge-subdrawer" id="bc-bridge-subdrawer" aria-hidden="true"></div>
      <div class="bc-bridge-side-tabs" id="bc-bridge-side-tabs" aria-hidden="true">
        <div class="bc-bridge-tabs-inner">
          <button type="button" class="bc-bridge-side-tab-inner" data-tab="tandembox" title="Tandembox atvilktņu konfigurators un ORGA-LINE">
            <span class="bc-bridge-side-tab-label">Tandembox</span>
          </button>
          <button type="button" class="bc-bridge-side-tab-inner" data-tab="merivobox" title="Merivobox atvilktņu konfigurators">
            <span class="bc-bridge-side-tab-label">Merivobox</span>
          </button>
          <button type="button" class="bc-bridge-side-tab-inner" data-tab="legrabox" title="Legrabox un myLEGRABOX konfigurators">
            <span class="bc-bridge-side-tab-label">Legrabox</span>
          </button>
        </div>
        <div class="bc-bridge-tabs-outer">
          <button type="button" class="bc-bridge-side-tab-outer" data-tab="hot" title="Karstie artikuli un pielāgotie komplekti">
            <span class="bc-bridge-side-tab-accent"></span>
            <span class="bc-bridge-side-tab-label">Karstie artikuli</span>
          </button>
        </div>
      </div>
      <div class="bc-bridge-drawer" id="bc-bridge-drawer">
        <div class="bc-bridge-drawer-header">
          <div class="bc-bridge-drawer-title-wrap">
            <div class="bc-bridge-drawer-logo">
              <img src="${iconUrl}" alt="BC helperis">
            </div>
            <div>
              <h2 class="bc-bridge-drawer-title">BC helperis</h2>
              <p class="bc-bridge-drawer-subtitle" id="bc-bridge-drawer-count">0 preces gatavas pasūtījumam</p>
            </div>
          </div>
          <div class="bc-bridge-header-actions">
            <button class="bc-bridge-icon-btn" id="bc-bridge-btn-settings" title="Iestatījumi">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                <path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/>
              </svg>
            </button>
            <button class="bc-bridge-icon-btn" id="bc-bridge-btn-close" title="Aizvērt paneli" aria-label="Aizvērt">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/>
              </svg>
            </button>
          </div>
        </div>

        <div class="bc-bridge-drawer-body" id="bc-bridge-drawer-body">
          <!-- Items injected dynamically -->
        </div>

        <div class="bc-bridge-drawer-footer">
          <div class="bc-bridge-summary-bar">
            <span>Kopā buferī:</span>
            <span id="bc-bridge-total-stat">0 artikuli</span>
          </div>

          <!-- Manuāla artikula pievienošana -->
          <div class="bc-bridge-manual-box">
            <div class="bc-bridge-manual-label">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
                <path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/>
              </svg>
              <span>Manuāla pievienošana (no galvas):</span>
            </div>
            <form id="bc-bridge-manual-form" class="bc-bridge-manual-form" autocomplete="off">
              <div class="bc-bridge-manual-row">
                <input 
                  type="text" 
                  id="bc-bridge-manual-code" 
                  class="bc-bridge-manual-input-code" 
                  placeholder="Artikuls (piem., 70T3550)" 
                  autocomplete="off" 
                  spellcheck="false" 
                />
                <input 
                  type="text" 
                  inputmode="decimal" 
                  id="bc-bridge-manual-qty" 
                  class="bc-bridge-manual-input-qty" 
                  placeholder="Skaits" 
                  value="1" 
                  title="Daudzums (solis/gab)" 
                />
                <button 
                  type="submit" 
                  id="bc-bridge-manual-btn-add" 
                  class="bc-bridge-manual-btn" 
                  title="Pievienot artikulu buferim (Enter)"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/>
                  </svg>
                  <span>Pievienot</span>
                </button>
              </div>
            </form>
          </div>

          <!-- Primary: Copy for BC -->
          <button class="bc-bridge-btn-main" id="bc-bridge-btn-copy" title="Nokopē starpliktuvē formātā priekš BC rindām (Ctrl+V)">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
              <path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/>
            </svg>
            <span>Kopēt priekš BC (Ctrl+V)</span>
          </button>

          <!-- Secondary: Switch to BC tab / Visual Tab Selector -->
          <button class="bc-bridge-btn-secondary" id="bc-bridge-btn-switch-tab" title="Atvērt BC cilni un ielīmēt">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19 3H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16H5V7h14v12zm-2-7h-4V8h-2v4H7v2h4v4h2v-4h4v-2z"/>
            </svg>
            <span>Pārslēgties uz BC pasūtījumu</span>
          </button>

          <div class="bc-bridge-footer-row">
            <button class="bc-bridge-link-btn" id="bc-bridge-btn-export-csv" style="color: #0078d4;">
              Lejupielādēt CSV (Excel)
            </button>
            <button class="bc-bridge-link-btn" id="bc-bridge-btn-clear-all">
              Notīrīt sarakstu
            </button>
          </div>

          <div class="bc-bridge-drawer-feedback" style="margin-top: 10px; padding-top: 10px; border-top: 1px dashed #ffd0b8; text-align: center; font-size: 11px; color: #64748b; line-height: 1.5;">
            <span>Ziņot par kļūdām vai ieteikt:</span><br>
            <a href="mailto:kasparsciematnieks@amf.lv?subject=BC%20helperis%20atsauksme" style="color: #ff5501; font-weight: 700; text-decoration: none;">kasparsciematnieks@amf.lv</a>
            <div style="margin-top: 4px; font-size: 10px; color: #94a3b8;">
              v${CURRENT_VERSION} · <a href="#" id="bc-bridge-check-updates-btn" style="color: #ff5501; text-decoration: underline;" title="Pārbaudīt atjauninājumus">Pārbaudīt</a> · <a href="https://github.com/${GITHUB_REPO}" target="_blank" style="color: #94a3b8; text-decoration: underline;">GitHub</a>
            </div>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(container);

    // Event Listeners
    document.getElementById("bc-bridge-overlay").addEventListener("click", () => toggleDrawer(false));
    document.getElementById("bc-bridge-btn-close").addEventListener("click", () => toggleDrawer(false));
    document.getElementById("bc-bridge-manual-form").addEventListener("submit", handleManualAdd);
    document.getElementById("bc-bridge-btn-copy").addEventListener("click", copyRowsToClipboard);
    document.getElementById("bc-bridge-btn-switch-tab").addEventListener("click", handleSwitchToBCTab);
    document.getElementById("bc-bridge-btn-export-csv").addEventListener("click", exportToCSV);
    document.getElementById("bc-bridge-btn-clear-all").addEventListener("click", clearAllItems);
    document.getElementById("bc-bridge-btn-settings").addEventListener("click", () => openSettingsModal());
    document.getElementById("bc-bridge-check-updates-btn")?.addEventListener("click", (e) => {
      e.preventDefault();
      showToast("Pārbauda atjauninājumus...", "info");
      checkForUpdates(true);
    });

    const sideTabs = document.getElementById("bc-bridge-side-tabs");
    if (sideTabs) {
      sideTabs.addEventListener("click", (e) => {
        const tabBtn = e.target.closest("[data-tab]");
        if (!tabBtn) return;
        setActiveTab(tabBtn.dataset.tab);
      });
    }

    // Event delegation for drawer item cards
    const drawerBody = document.getElementById("bc-bridge-drawer-body");
    if (drawerBody) {
      drawerBody.addEventListener("click", (e) => {
        const pinBtn = e.target.closest(".bc-bridge-pin-btn");
        if (pinBtn) {
          togglePinBufferItem(pinBtn.dataset.id);
          return;
        }
        const delBtn = e.target.closest(".bc-bridge-item-delete");
        if (delBtn) {
          removeItem(delBtn.dataset.id);
          return;
        }
        const qtyBtn = e.target.closest(".bc-bridge-qty-btn");
        if (qtyBtn) {
          const delta = qtyBtn.dataset.action === "inc" ? 1 : -1;
          updateItemQty(qtyBtn.dataset.id, delta);
        }
      });

      drawerBody.addEventListener("change", (e) => {
        const target = e.target;
        if (target.classList.contains("bc-bridge-item-code-input")) {
          const item = state.buffer.find((i) => i.id === target.dataset.id);
          const val = cleanArticleCode(target.value);
          if (item && val) {
            item.code = val;
            saveBuffer();
            renderDrawerList();
          }
          return;
        }
        if (target.classList.contains("bc-bridge-qty-input")) {
          setItemQty(target.dataset.id, target.value);
        }
      });
    }
  }

  function setActiveTab(tab) {
    if (!state.drawerOpen) return;
    if (state.activeTab === tab) {
      state.activeTab = null;
    } else {
      state.activeTab = tab;
    }
    syncSideTabsAndSubdrawer();
  }

  function syncSideTabsAndSubdrawer() {
    const sideTabs = document.getElementById("bc-bridge-side-tabs");
    const subdrawer = document.getElementById("bc-bridge-subdrawer");
    if (!sideTabs || !subdrawer) return;

    const isOpen = !!state.drawerOpen;
    const hasActiveSub = isOpen && !!state.activeTab;

    sideTabs.classList.toggle("active", isOpen);
    sideTabs.classList.toggle("has-subdrawer-open", hasActiveSub);
    sideTabs.setAttribute("aria-hidden", String(!isOpen));

    sideTabs.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.classList.toggle("active", hasActiveSub && btn.dataset.tab === state.activeTab);
    });

    if (hasActiveSub) {
      subdrawer.classList.add("active");
      subdrawer.setAttribute("aria-hidden", "false");
      renderSubDrawer();
    } else {
      subdrawer.classList.remove("active");
      subdrawer.setAttribute("aria-hidden", "true");
    }
  }

  function toggleDrawer(open) {
    state.drawerOpen = open;
    const overlay = document.getElementById("bc-bridge-overlay");
    const drawer = document.getElementById("bc-bridge-drawer");
    if (!overlay || !drawer) return;

    if (open) {
      renderDrawerList();
      overlay.classList.add("active");
      drawer.classList.add("active");
    } else {
      state.activeTab = null;
      overlay.classList.remove("active");
      drawer.classList.remove("active");
    }
    syncSideTabsAndSubdrawer();
  }

  function updateHotBufferButtons() {
    const count = bufferToHotSetItems(state.buffer).length;

    const fromBufferBtn = document.getElementById("bc-bridge-hot-from-buffer");
    if (fromBufferBtn) {
      fromBufferBtn.textContent = `+ Saglabāt buferi kā komplektu (${count} poz.)`;
      fromBufferBtn.disabled = count === 0;
    }

    const fillBufferBtn = document.getElementById("bc-bridge-hot-s-fill-buffer");
    if (fillBufferBtn) {
      fillBufferBtn.textContent = `+ No bufera (${count})`;
      fillBufferBtn.disabled = count === 0;
    }
  }

  function renderDrawerList() {
    const body = document.getElementById("bc-bridge-drawer-body");
    const countEl = document.getElementById("bc-bridge-drawer-count");
    const totalStatEl = document.getElementById("bc-bridge-total-stat");
    if (!body) return;

    const totalCount = state.buffer.reduce((acc, curr) => acc + (parseFloat(curr.qty) || 1), 0);
    const uniqueCount = state.buffer.length;
    const displayTotal = Math.round(totalCount * 100) / 100;

    if (countEl) countEl.innerText = `${uniqueCount} dažādi artikuli (${displayTotal} vienības)`;
    if (totalStatEl) totalStatEl.innerText = `${uniqueCount} artikuli · ${displayTotal} vienības`;

    updateHotBufferButtons();

    if (state.buffer.length === 0) {
      body.innerHTML = `
        <div class="bc-bridge-empty-state">
          <svg class="bc-bridge-empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
            <path stroke-linecap="round" stroke-linejoin="round" d="M15.75 10.5V6a3.75 3.75 0 10-7.5 0v4.5m11.356-1.993l1.263 12c.07.665-.45 1.243-1.119 1.243H4.25a1.125 1.125 0 01-1.12-1.243l1.264-12A1.125 1.125 0 015.513 7.5h12.974c.576 0 1.059.435 1.119 1.007zM8.625 10.5a.375.375 0 11-.75 0 .375.375 0 01.75 0zm7.5 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z" />
          </svg>
          <div class="bc-bridge-empty-title">Buferis ir tukšs</div>
          <div class="bc-bridge-empty-text">
            Pārlūkojiet eamf.lv katalogus un spiediet <b>+ BC</b> pogu pie precēm, vai iezīmējiet jebkuru artikulu un nospiediet peles labo taustiņu.
          </div>
        </div>
      `;
      return;
    }

    const frag = document.createDocumentFragment();
    state.buffer.forEach((item) => {
      const detected = getProductQuantityAndStep(item.code, item.name);
      const effectiveStep = item.step || detected.step || 1;
      const effectiveUnit = item.unit || detected.unit || "gab.";
      const pinned = isCodePinned(item.code);

      const card = document.createElement("div");
      card.className = "bc-bridge-item-card";
      card.innerHTML = `
        <div class="bc-bridge-item-top">
          <input type="text" class="bc-bridge-item-code-input" value="${escapeHtml(item.code)}" title="Klikšķiniet, lai labotu artikula kodu pirms kopēšanas" data-id="${escapeHtml(item.id)}">
          <div class="bc-bridge-item-actions">
            <button type="button" class="bc-bridge-pin-btn ${pinned ? "is-pinned" : ""}" title="${pinned ? "Noņemt no karstajiem artikuliem" : "Piespraust karstajiem artikuliem"}" data-id="${escapeHtml(item.id)}">⭐</button>
            <button type="button" class="bc-bridge-item-delete" title="Dzēst artikulu" data-id="${escapeHtml(item.id)}">✕</button>
          </div>
        </div>
        <p class="bc-bridge-item-name">${escapeHtml(item.name || "Furnitūras prece")}</p>
        <div class="bc-bridge-item-bottom">
          <div class="bc-bridge-item-price-wrap">
            <span class="bc-bridge-item-price">${escapeHtml(item.price || "")}</span>
            ${effectiveStep && effectiveStep !== 1 ? `<span class="bc-bridge-item-step-badge" title="Preces solis: ${effectiveStep}${effectiveUnit}">solis: ${effectiveStep}${effectiveUnit}</span>` : ""}
          </div>
          <div class="bc-bridge-qty-controls">
            <button class="bc-bridge-qty-btn" data-action="dec" data-id="${escapeHtml(item.id)}" title="Samazināt par ${effectiveStep}">–</button>
            <input type="number" class="bc-bridge-qty-input" value="${escapeHtml(item.qty)}" min="${effectiveStep}" step="${effectiveStep}" data-id="${escapeHtml(item.id)}" title="Solis: ${effectiveStep}${effectiveUnit}">
            <button class="bc-bridge-qty-btn" data-action="inc" data-id="${escapeHtml(item.id)}" title="Palielināt par ${effectiveStep}">+</button>
          </div>
        </div>
      `;

      frag.appendChild(card);
    });
    body.innerHTML = "";
    body.appendChild(frag);
  }

  // --------------------------------------------------------------------------
  // Left Sub-Drawer: Configurator (Tandembox, Merivobox, Legrabox) & Karstie Artikuli
  // --------------------------------------------------------------------------
  function resolveConfiguratorState(sysId) {
    const catalog = window.BCDrawerCatalog;
    if (!catalog || !catalog.SYSTEMS || !catalog.SYSTEMS[sysId]) return null;

    const sys = catalog.SYSTEMS[sysId];
    const cfg = state.configurator[sysId] || (state.configurator[sysId] = {});
    const series = sys.series.find((s) => s.id === cfg.seriesId) || sys.series[0];
    cfg.seriesId = series.id;

    const typeObj = series.types.find((t) => t.typeId === cfg.typeId) || series.types[0];
    cfg.typeId = typeObj.typeId;

    const typeBundles = catalog.findBundles({
      system: sysId,
      series: series.id,
      typeId: typeObj.typeId
    });

    const validColors = (typeObj.colorCodes || []).filter((c) =>
      typeBundles.some((b) => b.colorCode === c)
    );
    const colorChoices = validColors.length ? validColors : (typeObj.colorCodes || []);
    if (!colorChoices.includes(cfg.colorCode)) {
      cfg.colorCode = colorChoices[0];
    }

    const validDepths = (typeObj.depths || []).filter((d) =>
      typeBundles.some((b) => b.colorCode === cfg.colorCode && b.depth === d)
    );
    const depthChoices = validDepths.length ? validDepths : (typeObj.depths || []);
    if (!depthChoices.includes(cfg.depth)) {
      cfg.depth = depthChoices[0];
    }

    const bundle =
      catalog.findBundles({
        system: sysId,
        series: series.id,
        typeId: typeObj.typeId,
        colorCode: cfg.colorCode,
        depth: cfg.depth
      })[0] || null;

    const canToggleHeavy = !!(bundle && bundle.heavyRunnerOverride && bundle.heavyLoadKg);
    const isLockedHeavy = !!(bundle && !canToggleHeavy && bundle.defaultLoadKg >= 65);
    if (!canToggleHeavy) {
      cfg.heavyLoad = false;
    }

    const rawQty = parseInt(cfg.qty, 10);
    cfg.qty = Number.isFinite(rawQty) && rawQty >= 1 ? rawQty : 1;

    const effectiveHeavy = canToggleHeavy ? !!cfg.heavyLoad : false;
    const expanded = bundle
      ? catalog.expandDrawerCode(bundle.code, { qty: cfg.qty, heavyLoad: effectiveHeavy })
      : null;

    const colorDict = catalog.COLORS[series.colorKey] || catalog.COLORS[sysId] || {};

    return {
      catalog,
      sys,
      cfg,
      series,
      typeObj,
      colorChoices,
      depthChoices,
      colorDict,
      bundle,
      canToggleHeavy,
      isLockedHeavy,
      effectiveHeavy,
      expanded
    };
  }

  function renderSubDrawer() {
    const sub = document.getElementById("bc-bridge-subdrawer");
    if (!sub || !state.activeTab) return;

    if (state.activeTab === "hot") {
      renderHotDrawer(sub);
      return;
    }

    renderConfiguratorDrawer(sub, state.activeTab);
  }

  function buildConfiguratorSearchResultsHtml(sysId, query) {
    const catalog = window.BCDrawerCatalog;
    if (!catalog) return "";
    const trimmed = String(query || "").trim();
    if (!trimmed) return "";

    const hits = catalog.searchCatalog(trimmed, { system: sysId }).slice(0, 25);
    if (hits.length === 0) {
      return `<div class="bc-bridge-search-results"><div class="bc-bridge-search-row"><span class="bc-bridge-search-name">Nekas netika atrasts vaicājumam "${escapeHtml(trimmed)}"</span></div></div>`;
    }

    const rowsHtml = hits
      .map((hit) => {
        if (hit.kind === "orgaline") {
          return `
            <div class="bc-bridge-search-row" data-search-kind="orgaline" data-code="${escapeHtml(hit.code)}" data-group="${escapeHtml(hit.group || "")}">
              <div class="bc-bridge-search-row-info">
                <span class="bc-bridge-search-code">${escapeHtml(hit.code)} · ORGA-LINE</span>
                <span class="bc-bridge-search-name" title="${escapeHtml(hit.name)}">${escapeHtml(hit.name)}</span>
              </div>
              <button type="button" class="bc-bridge-search-pick-btn" data-action="quick-add-orga" data-code="${escapeHtml(hit.code)}">+ BC</button>
            </div>
          `;
        }

        const cDict =
          hit.series === "mylegrabox"
            ? catalog.COLORS.mylegrabox
            : catalog.COLORS[hit.system] || {};
        const colMeta = cDict[hit.colorCode];
        const metaTxt = `${colMeta ? colMeta.short : hit.colorCode} · ${hit.depth} mm · ${hit.defaultLoadKg} kg`;

        return `
          <div class="bc-bridge-search-row" data-search-kind="bundle" data-code="${escapeHtml(hit.code)}" data-series="${escapeHtml(hit.series)}" data-type="${escapeHtml(hit.typeId)}" data-color="${escapeHtml(hit.colorCode)}" data-depth="${escapeHtml(hit.depth)}" style="cursor: pointer !important;">
            <div class="bc-bridge-search-row-info">
              <span class="bc-bridge-search-code">${escapeHtml(hit.code)} · ${escapeHtml(metaTxt)}</span>
              <span class="bc-bridge-search-name" title="${escapeHtml(hit.name)}">${escapeHtml(hit.name)}</span>
            </div>
            <button type="button" class="bc-bridge-search-pick-btn" data-action="pick-bundle">Izvēlēties</button>
          </div>
        `;
      })
      .join("");

    return `<div class="bc-bridge-search-results">${rowsHtml}</div>`;
  }

  function renderOrgaLineSectionHtml(catalog, sys, cfg) {
    const groups = sys.orgaLineGroups || [];
    const activeGroup = cfg.orgaGroup || "all";
    const orgaItems = catalog.ORGA_LINE || [];

    const pillsHtml = `
      <div class="bc-bridge-hot-pills">
        <button type="button" class="bc-bridge-hot-pill ${activeGroup === "all" ? "active" : ""}" data-orga-group="all">Visi (${orgaItems.length})</button>
        ${groups
          .map((g) => {
            const cnt = orgaItems.filter((it) => it.group === g.id).length;
            return `<button type="button" class="bc-bridge-hot-pill ${activeGroup === g.id ? "active" : ""}" data-orga-group="${escapeHtml(g.id)}">${escapeHtml(g.label)} (${cnt})</button>`;
          })
          .join("")}
      </div>
    `;

    const visibleGroups = activeGroup === "all" ? groups : groups.filter((g) => g.id === activeGroup);
    const groupsHtml = visibleGroups
      .map((g) => {
        const items = orgaItems.filter((it) => it.group === g.id);
        if (!items.length) return "";
        const cardsHtml = items
          .map((item) => {
            const itemQty =
              cfg.orgaQty && cfg.orgaQty[item.code] && cfg.orgaQty[item.code] > 0
                ? cfg.orgaQty[item.code]
                : 1;
            const dimBadge = item.width
              ? `${item.width} mm${item.depth ? ` × ${item.depth} mm` : ""}`
              : "";
            return `
              <div class="bc-bridge-orga-card" data-orga-code="${escapeHtml(item.code)}">
                <div class="bc-bridge-orga-top">
                  <span class="bc-bridge-search-code">${escapeHtml(item.code)}</span>
                  <div class="bc-bridge-item-actions">
                    ${dimBadge ? `<span class="bc-bridge-hot-cat-tag">${escapeHtml(dimBadge)}</span>` : ""}
                    ${item.bookletPrice ? `<span class="bc-bridge-hot-cat-tag">${escapeHtml(item.bookletPrice)} €</span>` : ""}
                  </div>
                </div>
                <p class="bc-bridge-item-name">${escapeHtml(item.name)}</p>
                <div class="bc-bridge-orga-bottom">
                  <div class="bc-bridge-qty-controls">
                    <button type="button" class="bc-bridge-qty-btn" data-orga-qty="dec" data-code="${escapeHtml(item.code)}">–</button>
                    <input type="number" class="bc-bridge-qty-input" data-orga-qty-input="${escapeHtml(item.code)}" value="${escapeHtml(itemQty)}" min="1" step="1">
                    <button type="button" class="bc-bridge-qty-btn" data-orga-qty="inc" data-code="${escapeHtml(item.code)}">+</button>
                  </div>
                  <button type="button" class="bc-bridge-search-pick-btn" data-action="add-orga" data-code="${escapeHtml(item.code)}">+ BC</button>
                </div>
              </div>
            `;
          })
          .join("");

        return `
          <div class="bc-bridge-orga-group">
            <div class="bc-bridge-orga-group-title">${escapeHtml(g.label)}</div>
            ${cardsHtml}
          </div>
        `;
      })
      .join("");

    return `${pillsHtml}${groupsHtml}`;
  }

  function renderConfiguratorDrawer(sub, sysId) {
    const resolved = resolveConfiguratorState(sysId);
    if (!resolved) {
      sub.innerHTML = `
        <div class="bc-bridge-sub-header">
          <div class="bc-bridge-sub-title-wrap">
            <h3 class="bc-bridge-sub-title">${escapeHtml(sysId.toUpperCase())}</h3>
            <p class="bc-bridge-sub-subtitle">Katalogs nav ielādēts</p>
          </div>
          <button type="button" class="bc-bridge-sub-close" id="bc-bridge-sub-close" title="Aizvērt">✕</button>
        </div>
        <div class="bc-bridge-sub-body">
          <div class="bc-bridge-hot-empty">Neizdevās ielādēt lokālo katalogu (BCDrawerCatalog).</div>
        </div>
      `;
      document.getElementById("bc-bridge-sub-close")?.addEventListener("click", () => setActiveTab(state.activeTab));
      return;
    }

    const {
      catalog,
      sys,
      cfg,
      series,
      typeObj,
      colorChoices,
      depthChoices,
      colorDict,
      bundle,
      canToggleHeavy,
      isLockedHeavy,
      effectiveHeavy,
      expanded
    } = resolved;

    const isTandembox = sysId === "tandembox";
    const isOrgaMode = isTandembox && cfg.section === "orgaline";

    const seriesSwitchHtml =
      sys.series.length > 1
        ? `
          <div class="bc-bridge-seg-tabs">
            ${sys.series
              .map(
                (s) =>
                  `<button type="button" class="bc-bridge-seg-tab ${s.id === series.id ? "active" : ""}" data-cfg-series="${escapeHtml(s.id)}">${escapeHtml(s.label)}</button>`
              )
              .join("")}
          </div>
        `
        : "";

    const tandemSectionSwitchHtml = isTandembox
      ? `
        <div class="bc-bridge-seg-tabs">
          <button type="button" class="bc-bridge-seg-tab ${!isOrgaMode ? "active" : ""}" data-tb-section="drawers">Atvilktņu komplekti</button>
          <button type="button" class="bc-bridge-seg-tab ${isOrgaMode ? "active" : ""}" data-tb-section="orgaline">ORGA-LINE sadalītāji</button>
        </div>
      `
      : "";

    let mainBodyHtml = "";
    if (isOrgaMode) {
      mainBodyHtml = renderOrgaLineSectionHtml(catalog, sys, cfg);
    } else {
      const typesHtml = series.types
        .map(
          (t) => `
            <button type="button" class="bc-bridge-cfg-btn bc-bridge-cfg-type-btn ${t.typeId === typeObj.typeId ? "active" : ""}" data-cfg-type="${escapeHtml(t.typeId)}" title="${escapeHtml(t.description || t.label)}">
              <span>${escapeHtml(t.label)}</span>
            </button>
          `
        )
        .join("");

      const colorsHtml = colorChoices
        .map((cCode) => {
          const meta = colorDict[cCode] || { code: cCode, label: cCode, short: cCode, hex: "#cbd5e1" };
          return `
            <button type="button" class="bc-bridge-cfg-btn ${cCode === cfg.colorCode ? "active" : ""}" data-cfg-color="${escapeHtml(cCode)}" title="${escapeHtml(meta.label)}">
              <span class="bc-bridge-color-swatch" style="background-color: ${escapeHtml(meta.hex)} !important;"></span>
              <span>${escapeHtml(meta.label)} (${escapeHtml(meta.short)})</span>
            </button>
          `;
        })
        .join("");

      const depthsHtml = depthChoices
        .map(
          (d) => `
            <button type="button" class="bc-bridge-cfg-btn ${d === cfg.depth ? "active" : ""}" data-cfg-depth="${escapeHtml(d)}">${escapeHtml(d)} mm</button>
          `
        )
        .join("");

      let loadBtnClass = "bc-bridge-load-btn";
      let loadDisabledAttr = "";
      let loadBtnText = `${escapeHtml(sys.heavyLabel)}`;
      let loadNote = "";

      if (isLockedHeavy && bundle) {
        loadBtnClass += " locked-default";
        loadDisabledAttr = "disabled";
        loadBtnText = `✓ ${escapeHtml(bundle.defaultLoadKg)} kg (noklusējums)`;
        loadNote = "Šajā dziļumā smagās vadotnes jau ir iekļautas";
      } else if (canToggleHeavy && bundle) {
        if (effectiveHeavy) {
          loadBtnClass += " active";
          loadBtnText = `✓ ${escapeHtml(bundle.heavyLoadKg)} kg aktīvs`;
          loadNote = `Pārslēgts no ${bundle.defaultLoadKg} kg uz ${bundle.heavyRunnerOverride.code}`;
        } else {
          loadBtnText = `Pārslēgt uz ${escapeHtml(bundle.heavyLoadKg)} kg`;
          loadNote = `Pašlaik: ${bundle.defaultLoadKg} kg (eamf.lv noklusējums)`;
        }
      } else {
        loadDisabledAttr = "disabled";
        if (bundle && bundle.depth < 500) {
          loadNote = `${sys.heavyLabel} vadotnes no 500 mm`;
        } else {
          loadNote = `Tikai ${bundle ? bundle.defaultLoadKg + " kg" : sys.defaultLabel}`;
        }
      }

      const previewHtml =
        bundle && expanded && expanded.matched
          ? `
            <div class="bc-bridge-preview-box">
              <div class="bc-bridge-preview-head">
                <span class="bc-bridge-preview-code">${escapeHtml(bundle.code)}</span>
                <span class="bc-bridge-preview-meta">
                  ${escapeHtml(expanded.loadKg)} kg · ${escapeHtml(expanded.items.length)} sastāvdaļas${bundle.bookletPrice ? ` · ~${escapeHtml(bundle.bookletPrice)} €` : ""}${expanded.heavyApplied ? " · Smagās vadotnes" : ""}
                </span>
              </div>
              <div class="bc-bridge-preview-list">
                ${expanded.items
                  .map(
                    (comp) => `
                      <div class="bc-bridge-preview-row">
                        <span class="bc-bridge-preview-qty">${escapeHtml(comp.qty)}×</span>
                        <span class="bc-bridge-preview-sku">${escapeHtml(comp.code)}</span>
                        <span class="bc-bridge-preview-name">— ${escapeHtml(comp.name)}</span>
                      </div>
                    `
                  )
                  .join("")}
              </div>
            </div>
          `
          : `<div class="bc-bridge-hot-empty">Šī kombinācija nav pieejama katalogā.</div>`;

      mainBodyHtml = `
        <div class="bc-bridge-cfg-section">
          <div class="bc-bridge-cfg-label">
            <span>1. Tips / augstums</span>
            <span>${escapeHtml(typeObj.description || "")}</span>
          </div>
          <div class="bc-bridge-cfg-grid">${typesHtml}</div>
        </div>

        <div class="bc-bridge-cfg-section">
          <div class="bc-bridge-cfg-label"><span>2. Krāsa</span></div>
          <div class="bc-bridge-cfg-grid">${colorsHtml}</div>
        </div>

        <div class="bc-bridge-cfg-section">
          <div class="bc-bridge-cfg-label"><span>3. Dziļums (mm)</span></div>
          <div class="bc-bridge-cfg-grid">${depthsHtml}</div>
        </div>

        <div class="bc-bridge-cfg-section">
          <div class="bc-bridge-cfg-label"><span>4. Vadotņu slodze</span></div>
          <div class="bc-bridge-load-row">
            <button type="button" class="${loadBtnClass}" id="bc-bridge-cfg-load-toggle" ${loadDisabledAttr}>${loadBtnText}</button>
            <span class="bc-bridge-load-note">${escapeHtml(loadNote)}</span>
          </div>
        </div>

        <div class="bc-bridge-cfg-section">
          <div class="bc-bridge-cfg-label"><span>5. Daudzums un pievienošana</span></div>
          <div class="bc-bridge-cfg-action-row">
            <div class="bc-bridge-qty-controls">
              <button type="button" class="bc-bridge-qty-btn" id="bc-bridge-cfg-qty-dec">–</button>
              <input type="number" class="bc-bridge-qty-input" id="bc-bridge-cfg-qty-input" value="${escapeHtml(cfg.qty)}" min="1" step="1">
              <button type="button" class="bc-bridge-qty-btn" id="bc-bridge-cfg-qty-inc">+</button>
            </div>
            <button type="button" class="bc-bridge-cfg-add-btn" id="bc-bridge-cfg-add" ${!bundle ? "disabled" : ""}>
              + Pievienot buferim
            </button>
          </div>
        </div>

        ${previewHtml}
      `;
    }

    sub.innerHTML = `
      <div class="bc-bridge-sub-header">
        <div class="bc-bridge-sub-title-wrap">
          <h3 class="bc-bridge-sub-title">${escapeHtml(sys.label)} konfigurators</h3>
          <p class="bc-bridge-sub-subtitle">${escapeHtml(series.label)} · Verificēts pret eamf.lv</p>
        </div>
        <button type="button" class="bc-bridge-sub-close" id="bc-bridge-sub-close" title="Aizvērt">✕</button>
      </div>
      <div class="bc-bridge-sub-body" id="bc-bridge-sub-body">
        <div class="bc-bridge-sub-search-wrap">
          <input type="text" class="bc-bridge-sub-input" id="bc-bridge-cfg-search" placeholder="Meklēt pēc koda vai nosaukuma (piem., 55.50, ZSI, izlietnes)..." value="${escapeHtml(cfg.search || "")}" autocomplete="off" spellcheck="false">
          ${cfg.search ? `<button type="button" class="bc-bridge-sub-search-clear" id="bc-bridge-cfg-search-clear">✕</button>` : ""}
        </div>
        <div id="bc-bridge-cfg-search-results">${buildConfiguratorSearchResultsHtml(sysId, cfg.search)}</div>
        ${seriesSwitchHtml}
        ${tandemSectionSwitchHtml}
        ${mainBodyHtml}
      </div>
    `;

    wireConfiguratorEvents(sub, sysId, resolved);
  }

  function wireConfiguratorEvents(sub, sysId, resolved) {
    const { cfg, catalog, bundle, effectiveHeavy } = resolved;

    document.getElementById("bc-bridge-sub-close")?.addEventListener("click", () => {
      setActiveTab(state.activeTab);
    });

    const searchInput = document.getElementById("bc-bridge-cfg-search");
    const searchResultsEl = document.getElementById("bc-bridge-cfg-search-results");
    const clearSearchBtn = document.getElementById("bc-bridge-cfg-search-clear");

    if (searchInput && searchResultsEl) {
      searchInput.addEventListener("input", () => {
        cfg.search = searchInput.value;
        searchResultsEl.innerHTML = buildConfiguratorSearchResultsHtml(sysId, cfg.search);
      });
    }

    if (clearSearchBtn) {
      clearSearchBtn.addEventListener("click", () => {
        cfg.search = "";
        renderConfiguratorDrawer(sub, sysId);
      });
    }

    if (searchResultsEl) {
      searchResultsEl.addEventListener("click", (e) => {
        const quickOrgaBtn = e.target.closest("[data-action='quick-add-orga']");
        if (quickOrgaBtn) {
          e.stopPropagation();
          const code = quickOrgaBtn.dataset.code;
          const item = (catalog.ORGA_LINE || []).find((it) => it.code === code);
          if (item) {
            addItemToBuffer(item.code, item.name, 1, item.bookletPrice || "", 1, "gab.");
          }
          return;
        }

        const row = e.target.closest(".bc-bridge-search-row");
        if (!row) return;
        const kind = row.dataset.searchKind;
        if (kind === "bundle") {
          cfg.seriesId = row.dataset.series;
          cfg.typeId = row.dataset.type;
          cfg.colorCode = row.dataset.color;
          cfg.depth = Number(row.dataset.depth);
          cfg.search = "";
          if (sysId === "tandembox") cfg.section = "drawers";
          renderConfiguratorDrawer(sub, sysId);
        } else if (kind === "orgaline" && sysId === "tandembox") {
          cfg.section = "orgaline";
          cfg.orgaGroup = row.dataset.group || "all";
          cfg.search = "";
          renderConfiguratorDrawer(sub, sysId);
        }
      });
    }

    sub.querySelectorAll("[data-cfg-series]").forEach((btn) => {
      btn.addEventListener("click", () => {
        cfg.seriesId = btn.dataset.cfgSeries;
        renderConfiguratorDrawer(sub, sysId);
      });
    });

    sub.querySelectorAll("[data-tb-section]").forEach((btn) => {
      btn.addEventListener("click", () => {
        cfg.section = btn.dataset.tbSection;
        renderConfiguratorDrawer(sub, sysId);
      });
    });

    sub.querySelectorAll("[data-cfg-type]").forEach((btn) => {
      btn.addEventListener("click", () => {
        cfg.typeId = btn.dataset.cfgType;
        renderConfiguratorDrawer(sub, sysId);
      });
    });

    sub.querySelectorAll("[data-cfg-color]").forEach((btn) => {
      btn.addEventListener("click", () => {
        cfg.colorCode = btn.dataset.cfgColor;
        renderConfiguratorDrawer(sub, sysId);
      });
    });

    sub.querySelectorAll("[data-cfg-depth]").forEach((btn) => {
      btn.addEventListener("click", () => {
        cfg.depth = Number(btn.dataset.cfgDepth);
        renderConfiguratorDrawer(sub, sysId);
      });
    });

    document.getElementById("bc-bridge-cfg-load-toggle")?.addEventListener("click", () => {
      cfg.heavyLoad = !cfg.heavyLoad;
      renderConfiguratorDrawer(sub, sysId);
    });

    document.getElementById("bc-bridge-cfg-qty-dec")?.addEventListener("click", () => {
      cfg.qty = Math.max(1, (parseInt(cfg.qty, 10) || 1) - 1);
      renderConfiguratorDrawer(sub, sysId);
    });

    document.getElementById("bc-bridge-cfg-qty-inc")?.addEventListener("click", () => {
      cfg.qty = (parseInt(cfg.qty, 10) || 1) + 1;
      renderConfiguratorDrawer(sub, sysId);
    });

    document.getElementById("bc-bridge-cfg-qty-input")?.addEventListener("change", (e) => {
      const val = parseInt(e.target.value, 10);
      cfg.qty = Number.isFinite(val) && val >= 1 ? val : 1;
      renderConfiguratorDrawer(sub, sysId);
    });

    document.getElementById("bc-bridge-cfg-add")?.addEventListener("click", () => {
      if (!bundle) return;
      addItemToBuffer(
        bundle.code,
        bundle.name,
        cfg.qty,
        bundle.bookletPrice || "",
        1,
        "gab.",
        { heavyLoad: effectiveHeavy }
      );
    });

    // ORGA-LINE controls
    sub.querySelectorAll("[data-orga-group]").forEach((btn) => {
      btn.addEventListener("click", () => {
        cfg.orgaGroup = btn.dataset.orgaGroup;
        renderConfiguratorDrawer(sub, sysId);
      });
    });

    sub.querySelectorAll("[data-orga-qty]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const code = btn.dataset.code;
        if (!cfg.orgaQty) cfg.orgaQty = {};
        const cur = cfg.orgaQty[code] || 1;
        cfg.orgaQty[code] = btn.dataset.orgaQty === "inc" ? cur + 1 : Math.max(1, cur - 1);
        const inp = sub.querySelector(`[data-orga-qty-input="${CSS.escape(code)}"]`);
        if (inp) inp.value = String(cfg.orgaQty[code]);
      });
    });

    sub.querySelectorAll("[data-orga-qty-input]").forEach((inp) => {
      inp.addEventListener("change", () => {
        const code = inp.dataset.orgaQtyInput;
        if (!cfg.orgaQty) cfg.orgaQty = {};
        const val = parseInt(inp.value, 10);
        cfg.orgaQty[code] = Number.isFinite(val) && val >= 1 ? val : 1;
        inp.value = String(cfg.orgaQty[code]);
      });
    });

    sub.querySelectorAll("[data-action='add-orga']").forEach((btn) => {
      btn.addEventListener("click", () => {
        const code = btn.dataset.code;
        const item = (catalog.ORGA_LINE || []).find((it) => it.code === code);
        if (!item) return;
        const qty = (cfg.orgaQty && cfg.orgaQty[code]) || 1;
        addItemToBuffer(item.code, item.name, qty, item.bookletPrice || "", 1, "gab.");
      });
    });
  }

  // --------------------------------------------------------------------------
  // Karstie Artikuli (Hot Items & Custom Sets) Sub-Drawer
  // --------------------------------------------------------------------------
  function getHotCategories() {
    const cats = new Set();
    (state.hot.items || []).forEach((it) => {
      if (it.category) cats.add(it.category);
    });
    (state.hot.sets || []).forEach((s) => {
      if (s.category) cats.add(s.category);
    });
    return ["Visi", ...Array.from(cats).sort((a, b) => a.localeCompare(b))];
  }

  function renderHotSetCardHtml(s, sections, insideSection) {
    const isExpanded = !!(state.hotUI.expandedSetIds && state.hotUI.expandedSetIds[s.id]);
    const secList = sections || [];

    const previewHtml = isExpanded
      ? `<div class="bc-bridge-preview-list">
          ${(s.items || [])
            .map(
              (row) => `
                <div class="bc-bridge-preview-row">
                  <span class="bc-bridge-preview-qty">${escapeHtml(row.qty)}×</span>
                  <span class="bc-bridge-preview-sku">${escapeHtml(row.code)}</span>
                  ${row.name ? `<span class="bc-bridge-preview-name">— ${escapeHtml(row.name)}</span>` : ""}
                </div>
              `
            )
            .join("")}
        </div>`
      : "";

    const badgeHtml =
      insideSection && s.category === "Komplekti"
        ? `${escapeHtml(s.items.length)} poz.`
        : `${escapeHtml(s.category)} · ${escapeHtml(s.items.length)} poz.`;

    const moveSelectHtml = secList.length
      ? `<select class="bc-bridge-hot-move-select" data-hot-move-set="${escapeHtml(s.id)}" title="Pārvietot uz sadaļu">
          <option value="">Bez sadaļas</option>
          ${secList
            .map(
              (sec) =>
                `<option value="${escapeHtml(sec.id)}"${(s.sectionId || "") === sec.id ? " selected" : ""}>${escapeHtml(sec.name)}</option>`
            )
            .join("")}
        </select>`
      : "";

    return `
      <div class="bc-bridge-hot-card" data-hot-set-id="${escapeHtml(s.id)}">
        <div class="bc-bridge-hot-card-top bc-bridge-hot-set-toggle" data-hot-action="toggle-set" data-id="${escapeHtml(s.id)}" role="button" tabindex="0" aria-expanded="${isExpanded ? "true" : "false"}" title="${isExpanded ? "Sakļaut artikulus" : "Parādīt artikulus"}">
          <span class="bc-bridge-hot-set-title-wrap">
            <span class="bc-bridge-hot-set-chevron">${isExpanded ? "▾" : "▸"}</span>
            <strong style="font-size: 12.5px !important; color: #0f172a !important;">${escapeHtml(s.name)}</strong>
          </span>
          <span class="bc-bridge-hot-cat-tag">${badgeHtml}</span>
        </div>
        ${previewHtml}
        <div class="bc-bridge-hot-card-actions">
          <button type="button" class="bc-bridge-search-pick-btn" data-hot-action="add-set" data-id="${escapeHtml(s.id)}">+ Visu komplektu BC</button>
          <div class="bc-bridge-hot-mini-btns">
            ${moveSelectHtml}
            <button type="button" class="bc-bridge-hot-icon-btn" data-hot-action="edit-set" data-id="${escapeHtml(s.id)}" title="Rediģēt komplektu">✎ Rediģēt</button>
            <button type="button" class="bc-bridge-hot-icon-btn danger" data-hot-action="del-set" data-id="${escapeHtml(s.id)}" title="Dzēst komplektu">🗑 Dzēst</button>
          </div>
        </div>
      </div>
    `;
  }

  function buildHotListsHtml() {
    const q = (state.hotUI.search || "").trim().toLowerCase();
    const cat = state.hotUI.category || "Visi";
    const sections = state.hot.sections || [];

    const sectionNameById = new Map();
    sections.forEach((sec) => sectionNameById.set(sec.id, sec.name || ""));

    const items = (state.hot.items || []).filter((it) => {
      if (cat !== "Visi" && it.category !== cat) return false;
      if (!q) return true;
      const hay = `${it.code} ${it.name} ${it.category}`.toLowerCase();
      return hay.includes(q);
    });

    const sets = (state.hot.sets || []).filter((s) => {
      if (cat !== "Visi" && s.category !== cat) return false;
      if (!q) return true;
      const compHay = (s.items || []).map((si) => `${si.code} ${si.name}`).join(" ");
      const sectionName = sectionNameById.get(s.sectionId) || "";
      const hay = `${s.name} ${s.category} ${compHay} ${sectionName}`.toLowerCase();
      return hay.includes(q);
    });

    const emptyHtml = `<div class="bc-bridge-hot-empty">Nav pielāgoto komplektu${cat !== "Visi" || q ? " šim filtram" : ""}.</div>`;

    const sectionBarHtml = `
      <div class="bc-bridge-hot-section-bar">
        <div class="bc-bridge-hot-section-title">Pielāgotie komplekti (${sets.length})</div>
        <button type="button" class="bc-bridge-hot-btn bc-bridge-hot-add-sec-btn" data-hot-action="new-section" id="bc-bridge-hot-new-section">+ Jauna sadaļa</button>
      </div>
    `;

    const isRenamingSection = Boolean(state.hotUI.editingSectionId);
    const sectionFormHtml = state.hotUI.showSectionForm
      ? `<form class="bc-bridge-hot-form bc-bridge-hot-section-form" id="bc-bridge-hot-section-form">
          <div class="bc-bridge-hot-form-title">${isRenamingSection ? "Pārsaukt sadaļu" : "Jauna komplektu sadaļa"}</div>
          <input type="text" class="bc-bridge-sub-input" id="bc-bridge-hot-sec-name" placeholder="Sadaļas nosaukums (piem., HF TOP)" value="${escapeHtml(state.hotUI.sectionNameDraft || "")}" required>
          <div class="bc-bridge-hot-form-row" style="justify-content: flex-end !important;">
            <button type="button" class="bc-bridge-hot-btn" data-hot-action="cancel-section">Atcelt</button>
            <button type="submit" class="bc-bridge-hot-btn bc-bridge-hot-btn-primary">Saglabāt</button>
          </div>
        </form>`
      : "";

    let setsHtml = "";
    if (sections.length > 0) {
      const validSectionIds = new Set(sections.map((sec) => sec.id));
      const setsBySection = new Map();
      const ungroupedSets = [];

      sets.forEach((s) => {
        const sid = s.sectionId || "";
        if (sid && validSectionIds.has(sid)) {
          if (!setsBySection.has(sid)) setsBySection.set(sid, []);
          setsBySection.get(sid).push(s);
        } else {
          ungroupedSets.push(s);
        }
      });

      const sectionsFoldersHtml = sections
        .map((sec) => {
          const secSets = setsBySection.get(sec.id) || [];
          if (!secSets.length && (Boolean(q) || cat !== "Visi")) return "";

          const isSecExpanded =
            Boolean(q) || !!(state.hotUI.expandedSectionIds && state.hotUI.expandedSectionIds[sec.id]);

          const secBodyHtml = secSets.length
            ? secSets.map((s) => renderHotSetCardHtml(s, sections, true)).join("")
            : `<div class="bc-bridge-hot-section-empty">Sadaļa ir tukša — spiediet "+" vai pārvietojiet komplektu šeit.</div>`;

          return `
            <div class="bc-bridge-hot-section-folder${isSecExpanded ? " is-open" : ""}">
              <div class="bc-bridge-hot-section-header" data-hot-action="toggle-section" data-id="${escapeHtml(sec.id)}" role="button" tabindex="0" aria-expanded="${isSecExpanded ? "true" : "false"}">
                <span class="bc-bridge-hot-section-left">
                  <span class="bc-bridge-hot-set-chevron">${isSecExpanded ? "▾" : "▸"}</span>
                  <strong class="bc-bridge-hot-section-name">${escapeHtml(sec.name)}</strong>
                </span>
                <span class="bc-bridge-hot-section-meta">
                  <span class="bc-bridge-hot-cat-tag">${escapeHtml(secSets.length)} kompl.</span>
                  <span class="bc-bridge-hot-mini-btns">
                    <button type="button" class="bc-bridge-hot-icon-btn" data-hot-action="add-set-in-section" data-id="${escapeHtml(sec.id)}" title="Pievienot komplektu sadaļai">+</button>
                    <button type="button" class="bc-bridge-hot-icon-btn" data-hot-action="edit-section" data-id="${escapeHtml(sec.id)}" title="Pārsaukt sadaļu">✎</button>
                    <button type="button" class="bc-bridge-hot-icon-btn danger" data-hot-action="del-section" data-id="${escapeHtml(sec.id)}" title="Dzēst sadaļu">🗑</button>
                  </span>
                </span>
              </div>
              ${isSecExpanded ? `<div class="bc-bridge-hot-section-body">${secBodyHtml}</div>` : ""}
            </div>
          `;
        })
        .join("");

      const ungroupedHtml = ungroupedSets.map((s) => renderHotSetCardHtml(s, sections, false)).join("");
      const showFilterEmpty = (Boolean(q) || cat !== "Visi") && sets.length === 0;
      setsHtml = `${sectionsFoldersHtml}${ungroupedHtml}${showFilterEmpty ? emptyHtml : ""}`;
    } else {
      setsHtml = sets.length
        ? sets.map((s) => renderHotSetCardHtml(s, sections, false)).join("")
        : emptyHtml;
    }

    const itemsHtml = items.length
      ? items
          .map(
            (it) => `
              <div class="bc-bridge-hot-card" data-hot-item-id="${escapeHtml(it.id)}">
                <div class="bc-bridge-hot-card-top">
                  <span class="bc-bridge-search-code">${escapeHtml(it.code)}</span>
                  <div class="bc-bridge-item-actions">
                    <span class="bc-bridge-hot-cat-tag">×${escapeHtml(it.defaultQty)}</span>
                    <span class="bc-bridge-hot-cat-tag">${escapeHtml(it.category)}</span>
                  </div>
                </div>
                <p class="bc-bridge-item-name">${escapeHtml(it.name || it.code)}</p>
                <div class="bc-bridge-hot-card-actions">
                  <button type="button" class="bc-bridge-search-pick-btn" data-hot-action="add-item" data-id="${escapeHtml(it.id)}">+ BC (×${escapeHtml(it.defaultQty)})</button>
                  <div class="bc-bridge-hot-mini-btns">
                    <button type="button" class="bc-bridge-hot-icon-btn" data-hot-action="edit-item" data-id="${escapeHtml(it.id)}" title="Rediģēt">✎ Rediģēt</button>
                    <button type="button" class="bc-bridge-hot-icon-btn danger" data-hot-action="del-item" data-id="${escapeHtml(it.id)}" title="Dzēst">🗑 Dzēst</button>
                  </div>
                </div>
              </div>
            `
          )
          .join("")
      : `<div class="bc-bridge-hot-empty">Nav saglabātu karsto artikulu. Izmantojiet ⭐ pie precēm buferī vai spiediet "+ Jauns artikuls".</div>`;

    return `
      ${sectionBarHtml}
      ${sectionFormHtml}
      ${setsHtml}
      <div class="bc-bridge-hot-section-title">Atsevišķie artikuli (${items.length})</div>
      ${itemsHtml}
    `;
  }

  function renderHotDrawer(sub) {
    const categories = getHotCategories();
    if (!categories.includes(state.hotUI.category)) {
      state.hotUI.category = "Visi";
    }

    const totalItems = (state.hot.items || []).length;
    const totalSets = (state.hot.sets || []).length;
    const bufferCount = bufferToHotSetItems(state.buffer).length;

    const datalistHtml = `
      <datalist id="bc-bridge-hot-cat-list">
        ${categories
          .filter((c) => c !== "Visi")
          .map((c) => `<option value="${escapeHtml(c)}"></option>`)
          .join("")}
      </datalist>
    `;

    let itemFormHtml = "";
    if (state.hotUI.showItemForm) {
      const editing = state.hotUI.editingItemId
        ? (state.hot.items || []).find((i) => i.id === state.hotUI.editingItemId)
        : null;
      itemFormHtml = `
        <form class="bc-bridge-hot-form" id="bc-bridge-hot-item-form">
          <div class="bc-bridge-hot-form-title">${editing ? "Rediģēt karsto artikulu" : "Jauns karstais artikuls"}</div>
          <div class="bc-bridge-hot-form-row">
            <input type="text" class="bc-bridge-sub-input" id="bc-bridge-hot-f-code" placeholder="Artikula kods (piem., 70T3550)" value="${escapeHtml(editing ? editing.code : "")}" required>
            <input type="number" step="0.01" min="0.01" class="bc-bridge-sub-input" id="bc-bridge-hot-f-qty" style="width: 82px !important; flex-shrink: 0 !important;" value="${escapeHtml(editing ? editing.defaultQty : 1)}" title="Noklusējuma daudzums" required>
          </div>
          <input type="text" class="bc-bridge-sub-input" id="bc-bridge-hot-f-name" placeholder="Nosaukums" value="${escapeHtml(editing ? editing.name : "")}">
          <input type="text" class="bc-bridge-sub-input" id="bc-bridge-hot-f-cat" list="bc-bridge-hot-cat-list" placeholder="Kategorija (piem., Eņģes)" value="${escapeHtml(editing ? editing.category : "Vispārīgi")}">
          <div class="bc-bridge-hot-form-row" style="justify-content: flex-end !important;">
            <button type="button" class="bc-bridge-hot-btn" id="bc-bridge-hot-f-cancel">Atcelt</button>
            <button type="submit" class="bc-bridge-hot-btn bc-bridge-hot-btn-primary">Saglabāt</button>
          </div>
        </form>
      `;
    }

    let setFormHtml = "";
    if (state.hotUI.showSetForm) {
      const hotSections = state.hot.sections || [];
      const draft = state.hotUI.setDraft || {
        name: "",
        category: "Komplekti",
        sectionId: "",
        items: [{ code: "", name: "", qty: 1 }]
      };
      const rowsHtml = (draft.items || [])
        .map(
          (row, idx) => `
            <div class="bc-bridge-hot-form-row" data-set-row="${idx}">
              <input type="text" class="bc-bridge-sub-input" data-set-field="code" data-idx="${idx}" placeholder="Kods" value="${escapeHtml(row.code)}" style="flex: 1 1 110px !important;">
              <input type="text" class="bc-bridge-sub-input" data-set-field="name" data-idx="${idx}" placeholder="Nosaukums" value="${escapeHtml(row.name || "")}" style="flex: 1 1 120px !important;">
              <input type="number" step="0.01" min="0.01" class="bc-bridge-sub-input" data-set-field="qty" data-idx="${idx}" value="${escapeHtml(row.qty || 1)}" style="width: 60px !important; flex-shrink: 0 !important;">
              <button type="button" class="bc-bridge-hot-icon-btn danger" data-set-del-row="${idx}" title="Noņemt rindu">✕</button>
            </div>
          `
        )
        .join("");

      const sectionSelectHtml =
        hotSections.length > 0
          ? `<div class="bc-bridge-hot-form-row">
              <select class="bc-bridge-sub-input" id="bc-bridge-hot-s-section" title="Sadaļa">
                <option value="">Bez sadaļas</option>
                ${hotSections
                  .map(
                    (sec) =>
                      `<option value="${escapeHtml(sec.id)}"${(draft.sectionId || "") === sec.id ? " selected" : ""}>${escapeHtml(sec.name || "")}</option>`
                  )
                  .join("")}
              </select>
            </div>`
          : "";

      setFormHtml = `
        <form class="bc-bridge-hot-form" id="bc-bridge-hot-set-form">
          <div class="bc-bridge-hot-form-title">${state.hotUI.editingSetId ? "Rediģēt komplektu" : "Jauns pielāgotais komplekts"}</div>
          <div class="bc-bridge-hot-form-row">
            <input type="text" class="bc-bridge-sub-input" id="bc-bridge-hot-s-name" placeholder="Komplekta nosaukums" value="${escapeHtml(draft.name)}" required>
            <input type="text" class="bc-bridge-sub-input" id="bc-bridge-hot-s-cat" list="bc-bridge-hot-cat-list" placeholder="Kategorija" value="${escapeHtml(draft.category || "Komplekti")}" style="width: 120px !important; flex-shrink: 0 !important;">
          </div>
          ${sectionSelectHtml}
          <div class="bc-bridge-hot-set-rows">${rowsHtml}</div>
          <div class="bc-bridge-hot-form-row" style="justify-content: space-between !important; flex-wrap: wrap !important;">
            <div class="bc-bridge-hot-mini-btns">
              <button type="button" class="bc-bridge-hot-btn" id="bc-bridge-hot-s-add-row">+ Pievienot rindu</button>
              <button type="button" class="bc-bridge-hot-btn" id="bc-bridge-hot-s-fill-buffer" ${bufferCount === 0 ? "disabled" : ""} title="Ielādēt pašreizējā bufera pozīcijas formā">+ No bufera (${bufferCount})</button>
            </div>
            <div class="bc-bridge-hot-mini-btns">
              <button type="button" class="bc-bridge-hot-btn" id="bc-bridge-hot-s-cancel">Atcelt</button>
              <button type="submit" class="bc-bridge-hot-btn bc-bridge-hot-btn-primary">Saglabāt komplektu</button>
            </div>
          </div>
        </form>
      `;
    }

    let importPanelHtml = "";
    if (state.hotUI.showImportPanel) {
      importPanelHtml = `
        <div class="bc-bridge-hot-form" id="bc-bridge-hot-import-panel">
          <div class="bc-bridge-hot-form-title">Importēt karstos artikulus un komplektus (JSON)</div>
          <input type="file" accept=".json,application/json" id="bc-bridge-hot-import-file" class="bc-bridge-sub-input" style="padding: 5px !important;">
          <textarea class="bc-bridge-hot-textarea" id="bc-bridge-hot-import-text" placeholder="Ielīmējiet eksportēto JSON šeit vai augšupielādējiet .json failu...">${escapeHtml(state.hotUI.importText || "")}</textarea>
          <div class="bc-bridge-hot-form-row" style="justify-content: flex-end !important; flex-wrap: wrap !important;">
            <button type="button" class="bc-bridge-hot-btn" id="bc-bridge-hot-import-cancel">Atcelt</button>
            <button type="button" class="bc-bridge-hot-btn bc-bridge-hot-btn-primary" id="bc-bridge-hot-import-merge">Apvienot (Merge)</button>
            <button type="button" class="bc-bridge-hot-btn" id="bc-bridge-hot-import-replace" style="color: #dc2626 !important; border-color: #fca5a5 !important;">Aizstāt visus</button>
          </div>
        </div>
      `;
    }

    const pillsHtml = `
      <div class="bc-bridge-hot-pills">
        ${categories
          .map(
            (c) =>
              `<button type="button" class="bc-bridge-hot-pill ${state.hotUI.category === c ? "active" : ""}" data-hot-cat="${escapeHtml(c)}">${escapeHtml(c)}</button>`
          )
          .join("")}
      </div>
    `;

    sub.innerHTML = `
      <div class="bc-bridge-sub-header">
        <div class="bc-bridge-sub-title-wrap">
          <h3 class="bc-bridge-sub-title">Karstie artikuli</h3>
          <p class="bc-bridge-sub-subtitle">${escapeHtml(String(totalItems))} artikuli · ${escapeHtml(String(totalSets))} komplekti</p>
        </div>
        <button type="button" class="bc-bridge-sub-close" id="bc-bridge-sub-close" title="Aizvērt">✕</button>
      </div>
      <div class="bc-bridge-sub-body">
        ${datalistHtml}
        <div class="bc-bridge-hot-toolbar">
          <button type="button" class="bc-bridge-hot-btn bc-bridge-hot-btn-primary" id="bc-bridge-hot-new-item">+ Jauns artikuls</button>
          <button type="button" class="bc-bridge-hot-btn bc-bridge-hot-btn-primary" id="bc-bridge-hot-new-set">+ Jauns komplekts</button>
          <button type="button" class="bc-bridge-hot-btn" id="bc-bridge-hot-export">Eksportēt JSON</button>
          <button type="button" class="bc-bridge-hot-btn" id="bc-bridge-hot-import-toggle">Importēt JSON</button>
        </div>
        <button type="button" class="bc-bridge-hot-btn bc-bridge-hot-buffer-btn" id="bc-bridge-hot-from-buffer" ${bufferCount === 0 ? "disabled" : ""} title="Saglabāt visas pašreizējā bufera pozīcijas kā jaunu komplektu">+ Saglabāt buferi kā komplektu (${bufferCount} poz.)</button>

        ${itemFormHtml}
        ${setFormHtml}
        ${importPanelHtml}

        <div class="bc-bridge-sub-search-wrap">
          <input type="text" class="bc-bridge-sub-input" id="bc-bridge-hot-search" placeholder="Meklēt pēc koda, nosaukuma vai kategorijas..." value="${escapeHtml(state.hotUI.search || "")}" autocomplete="off" spellcheck="false">
          ${state.hotUI.search ? `<button type="button" class="bc-bridge-sub-search-clear" id="bc-bridge-hot-search-clear">✕</button>` : ""}
        </div>

        ${pillsHtml}

        <div id="bc-bridge-hot-list-container" style="display: flex !important; flex-direction: column !important; gap: 8px !important;">
          ${buildHotListsHtml()}
        </div>
      </div>
    `;

    wireHotDrawerEvents(sub);
  }

  function wireHotDrawerEvents(sub) {
    document.getElementById("bc-bridge-sub-close")?.addEventListener("click", () => {
      setActiveTab(state.activeTab);
    });

    const searchInput = document.getElementById("bc-bridge-hot-search");
    const listContainer = document.getElementById("bc-bridge-hot-list-container");
    if (searchInput && listContainer) {
      searchInput.addEventListener("input", () => {
        state.hotUI.search = searchInput.value;
        listContainer.innerHTML = buildHotListsHtml();
      });
    }

    document.getElementById("bc-bridge-hot-search-clear")?.addEventListener("click", () => {
      state.hotUI.search = "";
      renderHotDrawer(sub);
    });

    sub.querySelectorAll("[data-hot-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.hotUI.category = btn.dataset.hotCat;
        renderHotDrawer(sub);
      });
    });

    document.getElementById("bc-bridge-hot-new-item")?.addEventListener("click", () => {
      state.hotUI.showItemForm = !state.hotUI.showItemForm;
      state.hotUI.editingItemId = null;
      state.hotUI.showSetForm = false;
      state.hotUI.showImportPanel = false;
      renderHotDrawer(sub);
    });

    document.getElementById("bc-bridge-hot-new-set")?.addEventListener("click", () => {
      state.hotUI.showSetForm = !state.hotUI.showSetForm;
      state.hotUI.editingSetId = null;
      state.hotUI.setDraft = {
        name: "",
        category: "Komplekti",
        items: [{ code: "", name: "", qty: 1 }]
      };
      state.hotUI.showItemForm = false;
      state.hotUI.showImportPanel = false;
      renderHotDrawer(sub);
    });

    document.getElementById("bc-bridge-hot-from-buffer")?.addEventListener("click", () => {
      const bufItems = bufferToHotSetItems(state.buffer);
      if (bufItems.length === 0) {
        showToast("Buferis ir tukšs! Vispirms pievienojiet preces buferim.", "warn");
        return;
      }
      state.hotUI.showSetForm = true;
      state.hotUI.editingSetId = null;
      state.hotUI.showItemForm = false;
      state.hotUI.showImportPanel = false;
      state.hotUI.setDraft = {
        name: "",
        category: "Komplekti",
        items: bufItems
      };
      renderHotDrawer(sub);
      document.getElementById("bc-bridge-hot-s-name")?.focus();
    });

    document.getElementById("bc-bridge-hot-s-fill-buffer")?.addEventListener("click", () => {
      syncSetDraftFromDom();
      const bufItems = bufferToHotSetItems(state.buffer);
      if (bufItems.length === 0) {
        showToast("Buferis ir tukšs!", "warn");
        return;
      }
      const draft = state.hotUI.setDraft || { name: "", category: "Komplekti", items: [] };
      const existing = (draft.items || []).filter((r) => cleanArticleCode(r.code || "") !== "");

      let mergedItems;
      if (existing.length === 0) {
        mergedItems = bufItems.map((r) => ({
          code: r.code,
          name: r.name || "",
          qty: Math.round((parseFloat(r.qty) || 1) * 100) / 100
        }));
      } else {
        mergedItems = existing.map((r) => ({
          code: cleanArticleCode(r.code),
          name: r.name || "",
          qty: Math.round((parseFloat(r.qty) || 1) * 100) / 100
        }));
        const indexByCode = new Map();
        mergedItems.forEach((r, i) => {
          const key = cleanArticleCode(r.code).toUpperCase();
          if (!indexByCode.has(key)) indexByCode.set(key, i);
        });
        bufItems.forEach((bufRow) => {
          const key = cleanArticleCode(bufRow.code).toUpperCase();
          const bufQty = parseFloat(bufRow.qty) || 1;
          if (indexByCode.has(key)) {
            const idx = indexByCode.get(key);
            mergedItems[idx].qty = Math.round(((mergedItems[idx].qty || 0) + bufQty) * 100) / 100;
            if (!mergedItems[idx].name && bufRow.name) mergedItems[idx].name = bufRow.name;
          } else {
            indexByCode.set(key, mergedItems.length);
            mergedItems.push({
              code: bufRow.code,
              name: bufRow.name || "",
              qty: Math.round(bufQty * 100) / 100
            });
          }
        });
      }

      state.hotUI.setDraft = { ...draft, items: mergedItems };
      renderHotDrawer(sub);
      showToast(`Ielādētas ${bufItems.length} pozīcijas no bufera.`, "info");
    });

    document.getElementById("bc-bridge-hot-export")?.addEventListener("click", () => {
      const jsonStr = serializeHotExport(state.hot);
      const blob = new Blob([jsonStr], { type: "application/json;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `bc-helperis-karstie-artikuli-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast("Karstie artikuli eksportēti JSON failā!", "success");
    });

    document.getElementById("bc-bridge-hot-import-toggle")?.addEventListener("click", () => {
      state.hotUI.showImportPanel = !state.hotUI.showImportPanel;
      state.hotUI.showItemForm = false;
      state.hotUI.showSetForm = false;
      renderHotDrawer(sub);
    });

    // Item form events
    document.getElementById("bc-bridge-hot-f-cancel")?.addEventListener("click", () => {
      state.hotUI.showItemForm = false;
      state.hotUI.editingItemId = null;
      renderHotDrawer(sub);
    });

    document.getElementById("bc-bridge-hot-item-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const rawCode = document.getElementById("bc-bridge-hot-f-code")?.value || "";
      const rawQty = document.getElementById("bc-bridge-hot-f-qty")?.value || "1";
      const rawName = document.getElementById("bc-bridge-hot-f-name")?.value || "";
      const rawCat = document.getElementById("bc-bridge-hot-f-cat")?.value || "Vispārīgi";

      const norm = normalizeHotItem(
        {
          id: state.hotUI.editingItemId || undefined,
          code: rawCode,
          name: rawName,
          defaultQty: rawQty,
          category: rawCat
        },
        { ensureId: true, ensureCreatedAt: true }
      );

      if (!norm) {
        showToast("Lūdzu, ievadiet derīgu artikula kodu!", "warn");
        return;
      }

      const nextItems = (state.hot.items || []).map((it) => ({ ...it }));
      if (state.hotUI.editingItemId) {
        const idx = nextItems.findIndex((i) => i.id === state.hotUI.editingItemId);
        if (idx >= 0) {
          nextItems[idx] = { ...nextItems[idx], ...norm };
        } else {
          nextItems.push(norm);
        }
      } else {
        const dupIdx = nextItems.findIndex(
          (i) => (i.code || "").toUpperCase() === norm.code.toUpperCase()
        );
        if (dupIdx >= 0) {
          nextItems[dupIdx] = {
            ...nextItems[dupIdx],
            name: norm.name,
            defaultQty: norm.defaultQty,
            category: norm.category
          };
        } else {
          nextItems.push(norm);
        }
      }

      await saveHotStorage({ items: nextItems, sets: state.hot.sets });
      state.hotUI.showItemForm = false;
      state.hotUI.editingItemId = null;
      if (state.drawerOpen) renderDrawerList();
      renderHotDrawer(sub);
      showToast(`Saglabāts karstais artikuls: ${norm.code}`, "success");
    });

    // Set form events
    const syncSetDraftFromDom = () => {
      if (!state.hotUI.setDraft) return;
      state.hotUI.setDraft.name = document.getElementById("bc-bridge-hot-s-name")?.value || "";
      state.hotUI.setDraft.category = document.getElementById("bc-bridge-hot-s-cat")?.value || "Komplekti";
      const secEl = document.getElementById("bc-bridge-hot-s-section");
      if (secEl) state.hotUI.setDraft.sectionId = secEl.value || "";
      const rows = [];
      sub.querySelectorAll("[data-set-row]").forEach((rowEl) => {
        const code = rowEl.querySelector('[data-set-field="code"]')?.value || "";
        const name = rowEl.querySelector('[data-set-field="name"]')?.value || "";
        const qty = rowEl.querySelector('[data-set-field="qty"]')?.value || "1";
        rows.push({ code, name, qty });
      });
      state.hotUI.setDraft.items = rows;
    };

    document.getElementById("bc-bridge-hot-s-add-row")?.addEventListener("click", () => {
      syncSetDraftFromDom();
      state.hotUI.setDraft.items.push({ code: "", name: "", qty: 1 });
      renderHotDrawer(sub);
    });

    sub.querySelectorAll("[data-set-del-row]").forEach((btn) => {
      btn.addEventListener("click", () => {
        syncSetDraftFromDom();
        const idx = Number(btn.dataset.setDelRow);
        if (state.hotUI.setDraft.items.length <= 1) {
          state.hotUI.setDraft.items = [{ code: "", name: "", qty: 1 }];
        } else {
          state.hotUI.setDraft.items.splice(idx, 1);
        }
        renderHotDrawer(sub);
      });
    });

    document.getElementById("bc-bridge-hot-s-cancel")?.addEventListener("click", () => {
      state.hotUI.showSetForm = false;
      state.hotUI.editingSetId = null;
      state.hotUI.setDraft = null;
      renderHotDrawer(sub);
    });

    document.getElementById("bc-bridge-hot-set-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      syncSetDraftFromDom();
      const draft = state.hotUI.setDraft;
      const normSet = normalizeHotSet(
        {
          id: state.hotUI.editingSetId || undefined,
          name: draft.name,
          category: draft.category,
          sectionId: draft.sectionId || "",
          items: draft.items
        },
        { ensureId: true, ensureCreatedAt: true }
      );

      if (!normSet) {
        showToast("Norādiet komplekta nosaukumu un vismaz vienu derīgu artikulu ar daudzumu > 0!", "warn");
        return;
      }

      const nextSets = (state.hot.sets || []).map((s) => ({
        ...s,
        items: (s.items || []).map((si) => ({ ...si }))
      }));

      if (state.hotUI.editingSetId) {
        const idx = nextSets.findIndex((s) => s.id === state.hotUI.editingSetId);
        if (idx >= 0) nextSets[idx] = { ...nextSets[idx], ...normSet };
        else nextSets.push(normSet);
      } else {
        nextSets.push(normSet);
      }

      if (normSet.sectionId) {
        state.hotUI.expandedSectionIds = state.hotUI.expandedSectionIds || {};
        state.hotUI.expandedSectionIds[normSet.sectionId] = true;
      }

      await saveHotStorage({ items: state.hot.items, sets: nextSets, sections: state.hot.sections || [] });
      state.hotUI.showSetForm = false;
      state.hotUI.editingSetId = null;
      state.hotUI.setDraft = null;
      renderHotDrawer(sub);
      showToast(`Saglabāts komplekts: ${normSet.name}`, "success");
    });

    // Import events
    const importTextEl = document.getElementById("bc-bridge-hot-import-text");
    const importFileEl = document.getElementById("bc-bridge-hot-import-file");

    if (importTextEl) {
      importTextEl.addEventListener("input", () => {
        state.hotUI.importText = importTextEl.value;
      });
    }

    if (importFileEl) {
      importFileEl.addEventListener("change", async () => {
        const file = importFileEl.files && importFileEl.files[0];
        if (!file) return;
        try {
          const text = await file.text();
          state.hotUI.importText = text;
          if (importTextEl) importTextEl.value = text;
        } catch (err) {
          showToast("Neizdevās nolasīt JSON failu.", "warn");
        }
      });
    }

    document.getElementById("bc-bridge-hot-import-cancel")?.addEventListener("click", () => {
      state.hotUI.showImportPanel = false;
      state.hotUI.importText = "";
      renderHotDrawer(sub);
    });

    const runImport = async (mode) => {
      const raw = importTextEl ? importTextEl.value : state.hotUI.importText;
      const parsed = parseHotImport(raw);
      if (!parsed.ok) {
        showToast(parsed.error || "Nederīgs JSON imports.", "warn");
        return;
      }
      if (mode === "replace" && (state.hot.items.length > 0 || state.hot.sets.length > 0)) {
        if (!confirm("Vai tiešām aizstāt visus esošos karstos artikulus un komplektus?")) return;
      }
      const merged = mergeHotStates(state.hot, parsed, mode);
      await saveHotStorage(merged);
      state.hotUI.showImportPanel = false;
      state.hotUI.importText = "";
      if (state.drawerOpen) renderDrawerList();
      renderHotDrawer(sub);
      const warnings = parsed.warnings || [];
      const sectionsCount = (parsed.sections || []).length;
      const sectionsNote = sectionsCount > 0 ? ` un ${sectionsCount} sadaļas` : "";
      const warnNote = warnings.length ? ` (${warnings.length} brīdinājumi)` : "";
      showToast(
        `Importēti ${parsed.items.length} artikuli un ${parsed.sets.length} komplekti${sectionsNote}${warnNote}!`,
        "success"
      );
    };

    document.getElementById("bc-bridge-hot-import-merge")?.addEventListener("click", () => runImport("merge"));
    document.getElementById("bc-bridge-hot-import-replace")?.addEventListener("click", () => runImport("replace"));

    // List card actions (delegation)
    if (listContainer) {
      listContainer.addEventListener("click", async (e) => {
        const btn = e.target.closest("[data-hot-action]");
        if (!btn) return;
        const action = btn.dataset.hotAction;
        const id = btn.dataset.id;

        if (action === "toggle-set") {
          if (!state.hotUI.expandedSetIds) state.hotUI.expandedSetIds = {};
          if (state.hotUI.expandedSetIds[id]) {
            delete state.hotUI.expandedSetIds[id];
          } else {
            state.hotUI.expandedSetIds[id] = true;
          }
          listContainer.innerHTML = buildHotListsHtml();
          return;
        }

        if (action === "toggle-section") {
          if (!state.hotUI.expandedSectionIds) state.hotUI.expandedSectionIds = {};
          if (state.hotUI.expandedSectionIds[id]) {
            delete state.hotUI.expandedSectionIds[id];
          } else {
            state.hotUI.expandedSectionIds[id] = true;
          }
          listContainer.innerHTML = buildHotListsHtml();
          return;
        }

        if (action === "add-item") {
          const it = (state.hot.items || []).find((i) => i.id === id);
          if (it) addItemToBuffer(it.code, it.name || it.code, it.defaultQty, "");
          return;
        }
        if (action === "edit-item") {
          const it = (state.hot.items || []).find((i) => i.id === id);
          if (!it) return;
          state.hotUI.showItemForm = true;
          state.hotUI.editingItemId = it.id;
          state.hotUI.showSetForm = false;
          state.hotUI.showImportPanel = false;
          renderHotDrawer(sub);
          return;
        }
        if (action === "del-item") {
          const nextItems = (state.hot.items || []).filter((i) => i.id !== id);
          await saveHotStorage({ items: nextItems, sets: state.hot.sets, sections: state.hot.sections || [] });
          if (state.drawerOpen) renderDrawerList();
          renderHotDrawer(sub);
          showToast("Karstais artikuls dzēsts.", "info");
          return;
        }
        if (action === "add-set") {
          const s = (state.hot.sets || []).find((x) => x.id === id);
          if (s) addCustomSetToBuffer(s);
          return;
        }
        if (action === "edit-set") {
          const s = (state.hot.sets || []).find((x) => x.id === id);
          if (!s) return;
          state.hotUI.showSetForm = true;
          state.hotUI.editingSetId = s.id;
          state.hotUI.setDraft = {
            name: s.name,
            category: s.category,
            sectionId: s.sectionId || "",
            items: (s.items || []).map((si) => ({ ...si }))
          };
          state.hotUI.showItemForm = false;
          state.hotUI.showImportPanel = false;
          renderHotDrawer(sub);
          return;
        }
        if (action === "del-set") {
          const nextSets = (state.hot.sets || []).filter((x) => x.id !== id);
          await saveHotStorage({ items: state.hot.items, sets: nextSets, sections: state.hot.sections || [] });
          if (state.hotUI.expandedSetIds) delete state.hotUI.expandedSetIds[id];
          renderHotDrawer(sub);
          showToast("Komplekts dzēsts.", "info");
          return;
        }

        if (action === "new-section") {
          const wasEditing = Boolean(state.hotUI.editingSectionId);
          state.hotUI.showSectionForm = wasEditing ? true : !state.hotUI.showSectionForm;
          state.hotUI.editingSectionId = null;
          state.hotUI.sectionNameDraft = "";
          listContainer.innerHTML = buildHotListsHtml();
          if (state.hotUI.showSectionForm) {
            document.getElementById("bc-bridge-hot-sec-name")?.focus();
          }
          return;
        }

        if (action === "cancel-section") {
          state.hotUI.showSectionForm = false;
          state.hotUI.editingSectionId = null;
          state.hotUI.sectionNameDraft = "";
          listContainer.innerHTML = buildHotListsHtml();
          return;
        }

        if (action === "add-set-in-section") {
          state.hotUI.showSetForm = true;
          state.hotUI.editingSetId = null;
          state.hotUI.showItemForm = false;
          state.hotUI.showImportPanel = false;
          state.hotUI.setDraft = {
            name: "",
            category: "Komplekti",
            sectionId: id || "",
            items: [{ code: "", name: "", qty: 1 }]
          };
          renderHotDrawer(sub);
          document.getElementById("bc-bridge-hot-s-name")?.focus();
          return;
        }

        if (action === "edit-section") {
          const sec = (state.hot.sections || []).find((x) => x.id === id);
          if (!sec) return;
          state.hotUI.showSectionForm = true;
          state.hotUI.editingSectionId = sec.id;
          state.hotUI.sectionNameDraft = sec.name || "";
          listContainer.innerHTML = buildHotListsHtml();
          document.getElementById("bc-bridge-hot-sec-name")?.focus();
          return;
        }

        if (action === "del-section") {
          const sec = (state.hot.sections || []).find((x) => x.id === id);
          if (!sec) return;
          if (!confirm(`Dzēst sadaļu "${sec.name}"? Tajā esošie komplekti netiks dzēsti, bet pārcelti uz "Bez sadaļas".`)) {
            return;
          }
          const nextSections = (state.hot.sections || []).filter((x) => x.id !== id);
          const nextSets = (state.hot.sets || []).map((s) => {
            if (s.sectionId !== id) return s;
            const copy = { ...s };
            delete copy.sectionId;
            return copy;
          });
          await saveHotStorage({ items: state.hot.items, sets: nextSets, sections: nextSections });
          if (state.hotUI.expandedSectionIds) delete state.hotUI.expandedSectionIds[id];
          if (state.hotUI.editingSectionId === id) {
            state.hotUI.editingSectionId = null;
            state.hotUI.showSectionForm = false;
            state.hotUI.sectionNameDraft = "";
          }
          if (state.hotUI.showSetForm && state.hotUI.setDraft && state.hotUI.setDraft.sectionId === id) {
            state.hotUI.setDraft.sectionId = "";
          }
          if (state.drawerOpen) renderDrawerList();
          renderHotDrawer(sub);
          showToast("Sadaļa dzēsta.", "info");
        }
      });

      listContainer.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        const setTarget = e.target.closest('[data-hot-action="toggle-set"]');
        const sectionTarget = e.target.closest('[data-hot-action="toggle-section"]');
        const target = setTarget || sectionTarget;
        if (!target) return;
        e.preventDefault();
        const id = target.dataset.id;
        if (setTarget) {
          if (!state.hotUI.expandedSetIds) state.hotUI.expandedSetIds = {};
          if (state.hotUI.expandedSetIds[id]) {
            delete state.hotUI.expandedSetIds[id];
          } else {
            state.hotUI.expandedSetIds[id] = true;
          }
        } else {
          if (!state.hotUI.expandedSectionIds) state.hotUI.expandedSectionIds = {};
          if (state.hotUI.expandedSectionIds[id]) {
            delete state.hotUI.expandedSectionIds[id];
          } else {
            state.hotUI.expandedSectionIds[id] = true;
          }
        }
        listContainer.innerHTML = buildHotListsHtml();
      });

      listContainer.addEventListener("submit", async (e) => {
        if (e.target.id !== "bc-bridge-hot-section-form") return;
        e.preventDefault();
        const nameInput = e.target.querySelector("#bc-bridge-hot-sec-name");
        const rawName = (nameInput ? nameInput.value : state.hotUI.sectionNameDraft) || "";
        const name = rawName.trim();
        if (!name) {
          showToast("Ievadiet sadaļas nosaukumu.", "warn");
          return;
        }
        const existing = state.hot.sections || [];
        const editingId = state.hotUI.editingSectionId || null;
        const duplicate = existing.some(
          (sec) => sec.id !== editingId && String(sec.name || "").trim().toLowerCase() === name.toLowerCase()
        );
        if (duplicate) {
          showToast("Sadaļa ar šādu nosaukumu jau eksistē.", "warn");
          return;
        }

        let nextSections;
        let targetSectionId = editingId;
        if (editingId) {
          nextSections = existing.map((sec) =>
            sec.id === editingId ? normalizeHotSection({ ...sec, name }) : sec
          );
        } else {
          const created = normalizeHotSection(
            { name },
            { ensureId: true, ensureCreatedAt: true }
          );
          targetSectionId = created.id;
          nextSections = [...existing, created];
        }

        await saveHotStorage({ items: state.hot.items, sets: state.hot.sets, sections: nextSections });
        if (targetSectionId) {
          if (!state.hotUI.expandedSectionIds) state.hotUI.expandedSectionIds = {};
          state.hotUI.expandedSectionIds[targetSectionId] = true;
        }
        state.hotUI.showSectionForm = false;
        state.hotUI.editingSectionId = null;
        state.hotUI.sectionNameDraft = "";
        if (state.drawerOpen) renderDrawerList();
        renderHotDrawer(sub);
        showToast(editingId ? "Sadaļa pārsaukta." : "Sadaļa pievienota.", "success");
      });

      listContainer.addEventListener("change", async (e) => {
        const moveSel = e.target.closest(".bc-bridge-hot-move-select");
        if (!moveSel) return;
        const setId = moveSel.dataset.hotMoveSet || moveSel.dataset.id || "";
        if (!setId) return;
        const targetSectionId = moveSel.value || "";
        const nextSets = (state.hot.sets || []).map((s) => {
          if (s.id !== setId) return s;
          if (targetSectionId) return { ...s, sectionId: targetSectionId };
          const copy = { ...s };
          delete copy.sectionId;
          return copy;
        });
        await saveHotStorage({ items: state.hot.items, sets: nextSets, sections: state.hot.sections || [] });
        if (targetSectionId) {
          if (!state.hotUI.expandedSectionIds) state.hotUI.expandedSectionIds = {};
          state.hotUI.expandedSectionIds[targetSectionId] = true;
        }
        if (state.drawerOpen) renderDrawerList();
        renderHotDrawer(sub);
        const secObj = (state.hot.sections || []).find((x) => x.id === targetSectionId);
        showToast(secObj ? `Pārvietots uz sadaļu: ${secObj.name}` : "Pārvietots uz: Bez sadaļas", "success");
      });
    }
  }

  // --------------------------------------------------------------------------
  // Multi-Tab Visual Selector Modal
  // --------------------------------------------------------------------------
  function injectTabModal() {
    if (document.getElementById("bc-bridge-modal-overlay")) return;

    const overlay = document.createElement("div");
    overlay.id = "bc-bridge-modal-overlay";
    overlay.className = "bc-bridge-modal-overlay";
    overlay.innerHTML = `
      <div class="bc-bridge-modal">
        <div class="bc-bridge-modal-header">
          <div>
            <h3 class="bc-bridge-modal-title">Izvēlies Business Central pasūtījumu</h3>
            <span style="font-size: 12px; color: #64748b;" id="bc-bridge-modal-subtitle">Atrastās atvērtās cilnes</span>
          </div>
          <button class="bc-bridge-icon-btn" id="bc-bridge-modal-close" title="Aizvērt">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/>
            </svg>
          </button>
        </div>
        <div class="bc-bridge-modal-body" id="bc-bridge-modal-tab-list">
          <!-- Injected tab cards -->
        </div>
        <div class="bc-bridge-modal-footer">
          <button class="bc-bridge-link-btn" id="bc-bridge-btn-open-new-bc" style="color: #0078d4;">
            + Atvērt Business Central pasūtījumus
          </button>
          <button class="bc-bridge-btn-secondary" id="bc-bridge-modal-cancel" style="width: auto; padding: 6px 14px;">
            Atcelt
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    document.getElementById("bc-bridge-modal-close").addEventListener("click", () => closeTabModal());
    document.getElementById("bc-bridge-modal-cancel").addEventListener("click", () => closeTabModal());
    document.getElementById("bc-bridge-btn-open-new-bc").addEventListener("click", () => {
      chrome.runtime.sendMessage({ action: "OPEN_NEW_BC_TAB" });
      closeTabModal();
      showToast("Tiek atvērta Business Central cilne", "info");
    });
  }

  function formatTabCardTitle(title) {
    return cleanBCTabTitle(title);
  }

  function openTabModal(tabs) {
    const overlay = document.getElementById("bc-bridge-modal-overlay");
    const list = document.getElementById("bc-bridge-modal-tab-list");
    const subtitle = document.getElementById("bc-bridge-modal-subtitle");
    if (!overlay || !list) return;

    subtitle.innerText = `Atrastas ${tabs.length} atvērtas Business Central cilnes`;
    list.innerHTML = "";

    tabs.forEach((tab) => {
      const isLastTarget = state.settings.lastTargetTabId === tab.id;
      const displayTitle = formatTabCardTitle(tab.cleanTitle || tab.rawTitle);
      const card = document.createElement("div");
      card.className = "bc-bridge-tab-card";
      card.innerHTML = `
        <div class="bc-bridge-tab-info">
          <div class="bc-bridge-tab-icon"><img src="${chrome.runtime.getURL('icons/icon32.png')}" alt="BC"></div>
          <div class="bc-bridge-tab-details">
            <span class="bc-bridge-tab-title" title="${escapeHtml(tab.rawTitle)}">${escapeHtml(displayTitle)}</span>
            <span class="bc-bridge-tab-url">${escapeHtml(tab.url)}</span>
          </div>
        </div>
        <div>
          ${isLastTarget ? '<span class="bc-bridge-tab-badge recent">Pēdējais aktīvais</span>' : ""}
          ${tab.active ? '<span class="bc-bridge-tab-badge">Aktīvā cilne</span>' : ""}
        </div>
      `;

      card.addEventListener("click", async () => {
        // 1. Copy lines to clipboard if buffer has items
        if (state.buffer.length > 0) {
          try {
            await copyRowsToClipboard(false);
          } catch (e) {
            console.warn("Kopēšanas kļūda:", e);
          }
        }

        // 2. Remember tab as last target
        state.settings.lastTargetTabId = tab.id;
        await saveSettings();

        // 3. Focus that tab
        try {
          chrome.runtime.sendMessage(
            { action: "FOCUS_BC_TAB", tabId: tab.id, windowId: tab.windowId },
            () => {
              closeTabModal();
              toggleDrawer(false);
              const msg = state.buffer.length > 0
                ? `Nokopēts! Pārslēgts uz: ${tab.cleanTitle}. Nospiediet Ctrl+V rindās!`
                : `Pārslēgts uz: ${tab.cleanTitle}`;
              showToast(msg, "success");
            }
          );
        } catch (e) {
          alert("Lūdzu, pārlādējiet šo lapu (F5), lai atjaunotu paplašinājuma savienojumu.");
        }
      });

      list.appendChild(card);
    });

    overlay.classList.add("active");
    state.modalOpen = true;
  }

  function closeTabModal() {
    const overlay = document.getElementById("bc-bridge-modal-overlay");
    if (overlay) overlay.classList.remove("active");
    state.modalOpen = false;
  }

  async function handleSwitchToBCTab() {
    // If buffer has items, copy them
    if (state.buffer.length > 0) {
      try {
        await copyRowsToClipboard(false);
      } catch (e) {
        console.warn("Kopēšanas kļūda:", e);
      }
    }

    try {
      // Query open BC tabs from background worker
      chrome.runtime.sendMessage({ action: "GET_BC_TABS" }, async (response) => {
        if (chrome.runtime.lastError) {
          console.warn("[BC helperis] GET_BC_TABS error:", chrome.runtime.lastError);
          alert("Paplašinājums tika atjaunināts! Lūdzu, nospiediet F5 (Atsvaidzināt) lapā eamf.lv, lai savienojums atjaunotos.");
          return;
        }

        if (!response || !response.success || !response.tabs || response.tabs.length === 0) {
          // No BC tabs open: ask to open
          const confirmed = confirm(
            "Pārlūkā nav atvērta neviena Business Central cilne.\n\nVai atvērt Business Central jaunā cilnē?"
          );
          if (confirmed) {
            chrome.runtime.sendMessage({ action: "OPEN_NEW_BC_TAB" });
          }
          return;
        }

        const tabs = response.tabs;

        if (tabs.length === 1) {
          // Only 1 BC tab: switch directly!
          const singleTab = tabs[0];
          chrome.runtime.sendMessage(
            { action: "FOCUS_BC_TAB", tabId: singleTab.id, windowId: singleTab.windowId },
            () => {
              toggleDrawer(false);
              const msg = state.buffer.length > 0
                ? `Nokopēts! Pārslēgts uz: ${singleTab.cleanTitle}. Nospiediet Ctrl+V rindās!`
                : `Pārslēgts uz: ${singleTab.cleanTitle}`;
              showToast(msg, "success");
            }
          );
        } else {
          // Multiple BC tabs: Show visual selection modal!
          openTabModal(tabs);
        }
      });
    } catch (err) {
      console.error("[BC helperis] Kļūda pārslēdzoties uz BC:", err);
      alert("Paplašinājums tika atjaunināts! Lūdzu, nospiediet F5 (Atsvaidzināt) lapā eamf.lv, lai savienojums atjaunotos.");
    }
  }

  // --------------------------------------------------------------------------
  // Clipboard Formatting & Copy
  // --------------------------------------------------------------------------
  function formatRowsForBC() {
    return sharedFormatRowsForBC(state.buffer, state.settings);
  }

  async function copyRowsToClipboard(showFeedback = true) {
    if (state.buffer.length === 0) {
      if (showFeedback) showToast("Buferis ir tukšs! Pievienojiet preces.", "warn");
      return;
    }

    const tsvData = formatRowsForBC();
    try {
      await navigator.clipboard.writeText(tsvData);
      if (showFeedback) {
        showToast(
          `Nokopētas ${state.buffer.length} rindas! BC uzklikšķiniet uz ailes 'Tips' un spiediet Ctrl+V.`,
          "success"
        );
      }
    } catch (e) {
      // Fallback copy using textarea
      const textarea = document.createElement("textarea");
      textarea.value = tsvData;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);

      if (showFeedback) {
        showToast(
          `Nokopētas ${state.buffer.length} rindas! BC uzklikšķiniet uz ailes 'Tips' un spiediet Ctrl+V.`,
          "success"
        );
      }
    }
  }

  // --------------------------------------------------------------------------
  // CSV Export
  // --------------------------------------------------------------------------
  function exportToCSV() {
    if (state.buffer.length === 0) {
      showToast("Buferis ir tukšs!", "warn");
      return;
    }

    // Include UTF-8 BOM so Excel opens Latvian letters (ā, č, ē, etc.) perfectly
    let csvContent = "\uFEFFArtikuls;Nosaukums;Daudzums;Cena;Pievienots\r\n";
    state.buffer.forEach((i) => {
      const qtyStr = String(i.qty !== undefined && i.qty !== null ? i.qty : 1).replace(".", ",");
      const line = [
        `"${(i.code || "").replace(/"/g, '""')}"`,
        `"${(i.name || "").replace(/"/g, '""')}"`,
        qtyStr,
        `"${(i.price || "").replace(/"/g, '""')}"`,
        `"${i.addedAt || ""}"`
      ].join(";");
      csvContent += line + "\r\n";
    });

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `eAMF_pasutijums_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    showToast("CSV fails sagatavots un lejupielādēts", "success");
  }

  // --------------------------------------------------------------------------
  // Settings Modal
  // --------------------------------------------------------------------------
  function injectSettingsModal() {
    if (document.getElementById("bc-bridge-settings-overlay")) return;

    const overlay = document.createElement("div");
    overlay.id = "bc-bridge-settings-overlay";
    overlay.className = "bc-bridge-modal-overlay";
    overlay.innerHTML = `
      <div class="bc-bridge-modal" style="width: 460px;">
        <div class="bc-bridge-modal-header">
          <h3 class="bc-bridge-modal-title">BC rindu formāta iestatījumi</h3>
          <button class="bc-bridge-icon-btn" id="bc-bridge-settings-close" title="Aizvērt">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/>
            </svg>
          </button>
        </div>
        <div class="bc-bridge-modal-body" style="gap: 14px;">
          <p style="font-size: 13px; color: #475569; margin: 0;">
            Izvēlieties, kādā kolonnu formātā sagatavot datus starpliktuvē, lai tie precīzi ielīmētos jūsu Business Central pasūtījuma rindās:
          </p>

          <label style="display: flex; align-items: flex-start; gap: 10px; cursor: pointer; font-size: 13px;">
            <input type="radio" name="bc-format-preset" value="amf_std" style="margin-top: 3px;">
            <div>
              <b>AM Furnitūra / BC: Prece → Nr. → Pasūtītais daudzums</b>
              <div style="font-size: 11px; color: #64748b;">Formāts: Prece [TAB] Artikuls [TAB] Pasūtītais daudzums (noklusējums)</div>
            </div>
          </label>

          <label style="display: flex; align-items: flex-start; gap: 10px; cursor: pointer; font-size: 13px;">
            <input type="radio" name="bc-format-preset" value="en_std" style="margin-top: 3px;">
            <div>
              <b>Standarta BC / EN: Tips → [PVN] → Nr. → [Apraksts] → Pasūtītais daudzums</b>
              <div style="font-size: 11px; color: #64748b;">Formāts: Prece [TAB] [TAB] Artikuls [TAB] [TAB] [TAB] Pasūtītais daudzums (standarta kolonnu secība)</div>
            </div>
          </label>

          <label style="display: flex; align-items: flex-start; gap: 10px; cursor: pointer; font-size: 13px;">
            <input type="radio" name="bc-format-preset" value="compact" style="margin-top: 3px;">
            <div>
              <b>Kompakts: Numurs → Daudzums</b>
              <div style="font-size: 11px; color: #64748b;">Formāts: Artikuls [TAB] Daudzums (ja Tips kolonna ir paslēpta)</div>
            </div>
          </label>

          <label style="display: flex; align-items: flex-start; gap: 10px; cursor: pointer; font-size: 13px;">
            <input type="radio" name="bc-format-preset" value="custom" style="margin-top: 3px;">
            <div>
              <b>Pielāgota veidne</b>
              <div style="font-size: 11px; color: #64748b;">Definēt brīvi ar \\t atdalītājiem</div>
            </div>
          </label>

          <div id="bc-custom-tpl-wrap" style="display: none; flex-direction: column; gap: 6px; width: 100%; box-sizing: border-box; margin-top: 4px;">
            <span style="font-size: 12px; font-weight: 600; color: #1e293b;">Pielāgotā veidne:</span>
            <input type="text" id="bc-custom-tpl-input" class="bc-bridge-template-input" value="{Type}\\t\\t{No}\\t\\t\\t{Qty}" spellcheck="false" autocomplete="off">
            <span style="font-size: 11px; color: #64748b;">Pieejamie mainīgie: {Type}, {No}, {Qty}, {Name}, {Price}</span>
          </div>
        </div>
        <div class="bc-bridge-modal-footer">
          <button class="bc-bridge-btn-main" id="bc-bridge-settings-save" style="width: auto; padding: 8px 20px;">
            Saglabāt iestatījumus
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    const closeBtn = document.getElementById("bc-bridge-settings-close");
    const saveBtn = document.getElementById("bc-bridge-settings-save");
    const radios = overlay.querySelectorAll('input[name="bc-format-preset"]');
    const customWrap = document.getElementById("bc-custom-tpl-wrap");

    closeBtn.addEventListener("click", () => {
      overlay.classList.remove("active");
    });

    radios.forEach((r) => {
      r.addEventListener("change", () => {
        customWrap.style.display = r.value === "custom" && r.checked ? "flex" : "none";
      });
    });

    saveBtn.addEventListener("click", async () => {
      const selectedRadio = overlay.querySelector('input[name="bc-format-preset"]:checked');
      if (selectedRadio) {
        state.settings.formatPreset = selectedRadio.value;
      }
      const tplInput = document.getElementById("bc-custom-tpl-input");
      if (tplInput) {
        state.settings.customTemplate = tplInput.value;
      }
      await saveSettings();
      overlay.classList.remove("active");
      showToast("Iestatījumi saglabāti!", "success");
    });
  }

  function openSettingsModal() {
    const overlay = document.getElementById("bc-bridge-settings-overlay");
    if (!overlay) return;

    let preset = state.settings.formatPreset || "amf_std";
    if (preset === "lv_std") preset = "amf_std";
    const radio = overlay.querySelector(`input[name="bc-format-preset"][value="${preset}"]`);
    if (radio) radio.checked = true;

    const customWrap = document.getElementById("bc-custom-tpl-wrap");
    if (customWrap) {
      customWrap.style.display = preset === "custom" ? "flex" : "none";
    }

    const tplInput = document.getElementById("bc-custom-tpl-input");
    if (tplInput && state.settings.customTemplate) {
      tplInput.value = state.settings.customTemplate;
    }

    overlay.classList.add("active");
  }

  // --------------------------------------------------------------------------
  // Update Checker (GitHub Releases)
  // --------------------------------------------------------------------------
  async function checkForUpdates(force = false) {
    if (!isExtensionContextValid()) {
      if (force) showToast("Paplašinājums tika atjaunināts — lūdzu, atsvaidziniet lapu (F5).", "warn");
      return;
    }

    try {
      const now = Date.now();
      const data = await chrome.storage.local.get(["bc_update_check"]);
      const lastCheck = data.bc_update_check?.timestamp || 0;
      const cachedInfo = data.bc_update_check?.info || null;

      // Use cache if checked within last 1 hour and not forced
      if (!force && (now - lastCheck < 60 * 60 * 1000) && cachedInfo) {
        if (isNewerVersion(cachedInfo.tag, CURRENT_VERSION)) {
          showUpdateNotification(cachedInfo);
        }
        return;
      }

      const bgRes = await new Promise((resolve) => {
        chrome.runtime.sendMessage({ action: "CHECK_UPDATES", repo: GITHUB_REPO }, (response) => {
          if (chrome.runtime.lastError) {
            resolve({ success: false, error: chrome.runtime.lastError.message });
            return;
          }
          resolve(response || { success: false, error: "Nav atbildes no fona servisa" });
        });
      });

      if (!bgRes.success || !bgRes.release) {
        if (force) showToast("Neizdevās sazināties ar GitHub.", "warn");
        return;
      }

      const release = bgRes.release;
      const latestTag = release.tag_name || "";
      const cleanLatest = latestTag.replace(/^v/, "").trim();
      const cleanCurrent = CURRENT_VERSION.replace(/^v/, "").trim();

      // Determine changelog notes for latest version
      let notes = VERSION_CHANGELOG[cleanLatest] || "";
      if (!notes && release.body) {
        const match = release.body.match(/(?:Jaunumi|Uzlabojumi)[:\s*]+([^\r\n#]+)/i);
        if (match) {
          notes = match[1].replace(/[*_`]/g, "").trim();
        } else {
          const lines = release.body
            .split("\n")
            .map((l) => l.trim())
            .filter((l) => {
              if (!l || l.startsWith("#")) return false;
              if (/^(Oficiālā|Lejupielādējiet|Ar labo|Atveriet|Ieslēdziet|Spiediet|[0-9]+[\.\)])/i.test(l)) return false;
              if (/^[-*]\s*(Edge|Chrome|Safari|Firefox)/i.test(l)) return false;
              return true;
            });
          if (lines.length > 0) notes = lines[0].replace(/^[-*]\s*/, "").replace(/[*_`]/g, "").trim();
        }
      }

      const downloadAsset = (release.assets || []).find((a) => a.name && a.name.endsWith(".zip"));
      const downloadUrl = downloadAsset ? downloadAsset.browser_download_url : `https://github.com/${GITHUB_REPO}/releases/latest/download/BC-helperis.zip`;

      const updateInfo = {
        tag: latestTag,
        notes: notes,
        htmlUrl: release.html_url || `https://github.com/${GITHUB_REPO}/releases/latest`,
        downloadUrl: downloadUrl
      };

      await chrome.storage.local.set({
        bc_update_check: {
          timestamp: now,
          info: updateInfo
        }
      });

      if (isNewerVersion(latestTag, CURRENT_VERSION)) {
        showUpdateNotification(updateInfo);
        if (force) {
          const notesText = notes ? `\nJaunumi: ${notes}` : "";
          showToast(`Pieejama jauna versija: ${latestTag}!${notesText}`, "success");
        }
      } else {
        if (force) {
          const currentNotes = VERSION_CHANGELOG[cleanCurrent] ? `\nPēdējie uzlabojumi:\n${VERSION_CHANGELOG[cleanCurrent]}` : "";
          showToast(`✓ Jums ir jaunākā versija (${CURRENT_VERSION})!${currentNotes}`, "info");
        }
      }
    } catch (e) {
      if (force) showToast("Kļūda pārbaudot atjauninājumus.", "warn");
    }
  }

  function showUpdateNotification(info) {
    const drawer = document.getElementById("bc-bridge-drawer");
    if (!drawer || document.getElementById("bc-bridge-update-banner")) return;

    const banner = document.createElement("div");
    banner.id = "bc-bridge-update-banner";
    banner.className = "bc-bridge-update-banner";
    banner.innerHTML = `
      <div class="bc-bridge-update-content">
        <div style="display: flex; flex-direction: column; gap: 2px;">
          <span class="bc-bridge-update-text">🎉 Pieejama jauna versija <b>${escapeHtml(info.tag)}</b>!</span>
          ${info.notes ? `<span class="bc-bridge-update-notes"><b>Jaunumi:</b> ${escapeHtml(info.notes)}</span>` : ""}
        </div>
        <div class="bc-bridge-update-actions">
          <a href="${escapeHtml(info.downloadUrl)}" target="_blank" class="bc-bridge-update-btn">Lejupielādēt ZIP</a>
          <button class="bc-bridge-update-dismiss" id="bc-bridge-dismiss-update" title="Aizvērt">✕</button>
        </div>
      </div>
    `;

    const header = drawer.querySelector(".bc-bridge-drawer-header");
    if (header) {
      header.insertAdjacentElement("afterend", banner);
      document.getElementById("bc-bridge-dismiss-update")?.addEventListener("click", () => {
        banner.remove();
      });
    }
  }

  // --------------------------------------------------------------------------
  // Toast Feedback System
  // --------------------------------------------------------------------------
  let toastHideTimer = null;
  let toastRemoveTimer = null;

  function showToast(message, type = "info") {
    if (toastHideTimer) clearTimeout(toastHideTimer);
    if (toastRemoveTimer) clearTimeout(toastRemoveTimer);

    const existing = document.querySelector(".bc-bridge-toast");
    if (existing) existing.remove();

    const toast = document.createElement("div");
    toast.className = `bc-bridge-toast ${type}`;
    toast.innerText = message;
    document.body.appendChild(toast);

    const displayDuration = message.includes("\n") ? 6000 : 3500;
    toastHideTimer = setTimeout(() => {
      toast.style.transition = "opacity 0.3s ease, transform 0.3s ease";
      toast.style.opacity = "0";
      toast.style.transform = "translateY(15px)";
      toastRemoveTimer = setTimeout(() => toast.remove(), 300);
    }, displayDuration);
  }

  // Run on page load
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
