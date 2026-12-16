/**
 * eAMF -> Business Central Bridge
 * Shared pure utilities for Content Script, Popup, Background Worker, and Tests.
 */
(function (root) {
  "use strict";

  function cleanArticleCode(code) {
    if (!code) return "";
    return String(code)
      .replace(/\u00a0/g, " ")
      .replace(/[\r\n\t]+/g, " ")
      .trim()
      .replace(/^(artikuls|kods|sku)[:\s]*/i, "")
      .replace(/[,;]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function parseArtikulsFromText(text) {
    if (!text) return "";
    const lineMatch = String(text).match(/(?:artikuls|kods|sku)[:\s]+([^\r\n<]+)/i);
    if (!lineMatch) return "";
    let raw = lineMatch[1].trim();
    raw = raw.split(/(?:^|\s)(?:noliktav[āa]|skaits|cena|pieejam[īi]ba|nav pieejams|pievienot|solis|€|eur)(?=$|[\s:])/i)[0].trim();
    const cleaned = cleanArticleCode(raw);
    if (/^[A-Z0-9\.\-\/]+(?:\s+[A-Z0-9\.\-\/]+)*$/i.test(cleaned)) {
      return cleaned;
    }
    return "";
  }

  function isAbs23mmItem(code, name) {
    const cleanCode = (code || "").trim();
    const cleanName = (name || "").trim();
    return (
      /(?:\.08\.23|\.0,8\.23|\.0\.8\.23|\.2\.23|\.1\.23|\.1\.5\.23|\.1,5\.23)$/i.test(cleanCode) ||
      /(?:74|74P|94)\..*?\.(?:08|0\.8|0,8|1|1\.5|1,5|2)\.23$/i.test(cleanCode) ||
      (cleanCode.endsWith(".23") && /^(?:74|74P|94)\./i.test(cleanCode)) ||
      (/\bABS\b/i.test(cleanName) && /(?:0[,\.]8|1|1[,\.]5|2)[\s\/\*x]+23\s*mm/i.test(cleanName))
    );
  }

  function detectStepFromCodeAndName(code, name) {
    const cleanCode = (code || "").trim();
    const cleanName = (name || "").trim();
    const isAbs23mm = isAbs23mmItem(cleanCode, cleanName);

    let step = 1;
    let unit = "gab.";

    if (isAbs23mm) {
      step = 5;
      unit = "m";
    } else if (
      /^76\./i.test(cleanCode) ||
      /^79\./i.test(cleanCode) ||
      /\b(?:galda\s*virsm|sienas\s*panel)/i.test(cleanName)
    ) {
      step = 0.5;
    } else if (
      /^73\./i.test(cleanCode) ||
      /\blksp\b/i.test(cleanName)
    ) {
      step = 0.25;
    }

    return { step, unit, isAbs23mm };
  }

  function formatRowsForBC(buffer, settings = {}) {
    const list = Array.isArray(buffer) ? buffer : [];
    const preset = settings.formatPreset || "amf_std";
    const customTpl = settings.customTemplate || "{Type}\t\t{No}\t\t\t{Qty}";

    const lines = list.map((item) => {
      const code = (item.code || "").trim();
      const rawQty = item.qty !== undefined && item.qty !== null ? item.qty : 1;
      // Business Central Latvian locale expects comma (,) for decimals e.g. 0,5 or 21
      const qty = String(rawQty).replace(".", ",");
      const name = item.name || "";
      const price = item.price || "";

      if (preset === "amf_std" || preset === "lv_std") {
        return `Prece\t${code}\t${qty}`;
      }
      if (preset === "compact") {
        return `${code}\t${qty}`;
      }
      if (preset === "en_std") {
        return `Prece\t\t${code}\t\t\t${qty}`;
      }
      if (preset === "custom") {
        return customTpl
          .replace(/\{Type\}/g, "Prece")
          .replace(/\{No\}/g, code)
          .replace(/\{Qty\}/g, qty)
          .replace(/\{Price\}/g, price)
          .replace(/\{Name\}/g, name)
          .replace(/\\t/g, "\t");
      }
      return `Prece\t${code}\t${qty}`;
    });

    return lines.join("\r\n") + "\r\n";
  }

  function mergeBufferItem(buffer, { code, name = "", qty = null, price = "", step = null, unit = null } = {}) {
    const list = Array.isArray(buffer) ? buffer : [];
    const cleanCode = cleanArticleCode(code);
    if (!cleanCode) return { buffer: list, added: false };

    const detected = detectStepFromCodeAndName(cleanCode, name);
    const finalStep = step !== null && step !== undefined ? step : (detected.step || 1);
    const finalUnit = unit !== null && unit !== undefined ? unit : (detected.unit || "gab.");
    const finalQty = qty !== null && qty !== undefined ? qty : finalStep;

    const existingIndex = list.findIndex(
      (i) => (i.code || "").toLowerCase() === cleanCode.toLowerCase()
    );

    if (existingIndex >= 0) {
      const existing = list[existingIndex];
      const prevQty = parseFloat(existing.qty) || 0;
      existing.qty = Math.round((prevQty + finalQty) * 100) / 100;
      if (name && !existing.name) existing.name = name;
      if (price && !existing.price) existing.price = price;
      if (finalStep && finalStep !== 1 && (!existing.step || existing.step === 1)) {
        existing.step = finalStep;
        existing.unit = finalUnit;
      }
    } else {
      list.push({
        id: "item_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
        code: cleanCode,
        name: name || "Furnitūras prece",
        qty: finalQty,
        step: finalStep,
        unit: finalUnit,
        price: price || "",
        addedAt: new Date().toISOString()
      });
    }

    return {
      buffer: list,
      added: true,
      code: cleanCode,
      qty: finalQty,
      step: finalStep,
      unit: finalUnit
    };
  }

  function expandAndMergeItem(buffer, input = {}, catalog = null) {
    const list = Array.isArray(buffer) ? buffer : [];
    const opts = input && typeof input === "object" ? input : {};
    const cleanedCode = cleanArticleCode(opts.code);
    if (!cleanedCode) {
      return { buffer: list, added: false, expanded: false };
    }

    const activeCatalog =
      catalog ||
      (typeof globalThis !== "undefined" && globalThis.BCDrawerCatalog
        ? globalThis.BCDrawerCatalog
        : null);

    if (activeCatalog && typeof activeCatalog.expandDrawerCode === "function") {
      const drawerQty =
        typeof opts.qty === "number" && Number.isFinite(opts.qty) && opts.qty > 0
          ? opts.qty
          : 1;
      const expanded = activeCatalog.expandDrawerCode(cleanedCode, {
        qty: drawerQty,
        heavyLoad: !!opts.heavyLoad
      });

      if (expanded && expanded.matched && Array.isArray(expanded.items)) {
        let nextBuffer = list;
        for (let i = 0; i < expanded.items.length; i++) {
          const comp = expanded.items[i];
          const stepRes = mergeBufferItem(nextBuffer, {
            code: comp.code,
            name: comp.name,
            qty: comp.qty,
            step: 1,
            unit: "gab."
          });
          nextBuffer = stepRes.buffer;
        }
        return {
          buffer: nextBuffer,
          added: true,
          expanded: true,
          code: expanded.bundleCode,
          qty: drawerQty,
          step: 1,
          unit: "gab.",
          bundleCode: expanded.bundleCode,
          componentsAdded: expanded.items,
          loadKg: expanded.loadKg,
          heavyApplied: expanded.heavyApplied
        };
      }
    }

    const res = mergeBufferItem(list, opts);
    return { ...res, expanded: false };
  }

  const sharedTextEncoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;

  function utf8ByteLength(str) {
    const text = str === undefined || str === null ? "" : String(str);
    if (sharedTextEncoder) {
      return sharedTextEncoder.encode(text).length;
    }
    if (typeof Buffer !== "undefined" && typeof Buffer.byteLength === "function") {
      return Buffer.byteLength(text, "utf8");
    }
    let bytes = 0;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (code < 0x80) bytes += 1;
      else if (code < 0x800) bytes += 2;
      else if (code >= 0xd800 && code <= 0xdbff) {
        bytes += 4;
        i++;
      } else bytes += 3;
    }
    return bytes;
  }

  function generateHotId(prefix) {
    return prefix + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
  }

  function parsePositiveNumber(val) {
    let num = NaN;
    if (typeof val === "number") {
      num = val;
    } else if (typeof val === "string") {
      const trimmed = val.trim().replace(",", ".");
      if (!trimmed) return null;
      num = Number(trimmed);
    } else {
      return null;
    }
    if (!Number.isFinite(num) || num <= 0) return null;
    const rounded = Math.round(num * 100) / 100;
    return rounded > 0 ? rounded : null;
  }

  function normalizeHotItem(raw, options = {}) {
    if (!raw || typeof raw !== "object") return null;
    const code = cleanArticleCode(raw.code).toUpperCase();
    if (!code) return null;

    const parsedQty = parsePositiveNumber(raw.defaultQty);
    const defaultQty = parsedQty !== null ? parsedQty : 1;
    const name = typeof raw.name === "string" ? raw.name.trim() : String(raw.name || "").trim();
    const category =
      typeof raw.category === "string" && raw.category.trim()
        ? raw.category.trim()
        : "Vispārīgi";

    const out = {
      code,
      name,
      defaultQty,
      category
    };

    if (typeof raw.id === "string" && raw.id.trim()) {
      out.id = raw.id.trim();
    } else if (options.ensureId) {
      out.id = generateHotId("hot_");
    }

    if (typeof raw.createdAt === "string" && !Number.isNaN(Date.parse(raw.createdAt))) {
      out.createdAt = raw.createdAt;
    } else if (options.ensureCreatedAt) {
      out.createdAt = options.nowIso || new Date().toISOString();
    }

    return out;
  }

  function normalizeHotSetItem(raw) {
    if (!raw || typeof raw !== "object") return null;
    const code = cleanArticleCode(raw.code).toUpperCase();
    if (!code) return null;
    const qty = parsePositiveNumber(raw.qty);
    if (qty === null) return null;
    const name = typeof raw.name === "string" ? raw.name.trim() : String(raw.name || "").trim();
    return { code, name, qty };
  }

  function normalizeHotSection(raw, options = {}) {
    if (!raw || typeof raw !== "object") return null;
    const name = typeof raw.name === "string" ? raw.name.trim() : String(raw.name || "").trim();
    if (!name) return null;

    const out = { name };

    if (typeof raw.id === "string" && raw.id.trim()) {
      out.id = raw.id.trim();
    } else if (options.ensureId) {
      out.id = generateHotId("sec_");
    }

    if (typeof raw.createdAt === "string" && !Number.isNaN(Date.parse(raw.createdAt))) {
      out.createdAt = raw.createdAt;
    } else if (options.ensureCreatedAt) {
      out.createdAt = options.nowIso || new Date().toISOString();
    }

    return out;
  }

  function normalizeHotSet(raw, options = {}) {
    if (!raw || typeof raw !== "object") return null;
    const name = typeof raw.name === "string" ? raw.name.trim() : String(raw.name || "").trim();
    if (!name) return null;

    const rawItems = Array.isArray(raw.items) ? raw.items : [];
    const items = [];
    for (let i = 0; i < rawItems.length; i++) {
      const normalizedItem = normalizeHotSetItem(rawItems[i]);
      if (normalizedItem) items.push(normalizedItem);
    }
    if (items.length === 0) return null;

    const category =
      typeof raw.category === "string" && raw.category.trim()
        ? raw.category.trim()
        : "Vispārīgi";

    const out = {
      name,
      category,
      items
    };

    if (typeof raw.id === "string" && raw.id.trim()) {
      out.id = raw.id.trim();
    } else if (options.ensureId) {
      out.id = generateHotId("set_");
    }

    if (typeof raw.sectionId === "string" && raw.sectionId.trim()) {
      out.sectionId = raw.sectionId.trim();
    }

    if (typeof raw.createdAt === "string" && !Number.isNaN(Date.parse(raw.createdAt))) {
      out.createdAt = raw.createdAt;
    } else if (options.ensureCreatedAt) {
      out.createdAt = options.nowIso || new Date().toISOString();
    }

    return out;
  }

  function bufferToHotSetItems(buffer) {
    if (!Array.isArray(buffer)) return [];

    const result = [];
    const indexByCode = new Map();

    for (const row of buffer) {
      const code = (cleanArticleCode(row && row.code) || "").toUpperCase();
      if (!code) continue;

      const qty = parsePositiveNumber(row && row.qty);
      if (qty == null || !(qty > 0)) continue;

      const name = row && typeof row.name === "string" ? row.name.trim() : String((row && row.name) || "").trim();

      const existingIdx = indexByCode.get(code);
      if (existingIdx === undefined) {
        indexByCode.set(code, result.length);
        result.push({ code, name, qty });
        continue;
      }

      const existing = result[existingIdx];
      existing.qty = Math.round((existing.qty + qty) * 100) / 100;
      if (!existing.name && name) existing.name = name;
    }

    return result;
  }

  function normalizeHotState(state, options = {}) {
    const st = state && typeof state === "object" ? state : {};
    const nowIso = options.nowIso || new Date().toISOString();
    const updatedAt =
      typeof st.updatedAt === "string" && !Number.isNaN(Date.parse(st.updatedAt))
        ? st.updatedAt
        : nowIso;

    const rawItems = Array.isArray(st.items) ? st.items : [];
    const rawSets = Array.isArray(st.sets) ? st.sets : [];
    const rawSections = Array.isArray(st.sections) ? st.sections : [];

    const items = [];
    for (let i = 0; i < rawItems.length; i++) {
      const norm = normalizeHotItem(rawItems[i], options);
      if (norm) items.push(norm);
    }

    const sections = [];
    const sectionIds = new Set();
    for (let i = 0; i < rawSections.length; i++) {
      const norm = normalizeHotSection(rawSections[i], options);
      if (!norm) continue;
      if (norm.id) {
        if (sectionIds.has(norm.id)) continue;
        sectionIds.add(norm.id);
      }
      sections.push(norm);
    }

    const sets = [];
    for (let i = 0; i < rawSets.length; i++) {
      const norm = normalizeHotSet(rawSets[i], options);
      if (!norm) continue;
      if (sections.length === 0 || (norm.sectionId && !sectionIds.has(norm.sectionId))) {
        delete norm.sectionId;
      }
      sets.push(norm);
    }

    const out = {
      schemaVersion: 1,
      updatedAt,
      items,
      sets
    };

    if (sections.length > 0) {
      out.sections = sections;
    }

    return out;
  }

  function packHotSyncData(state, maxBytesPerKey = 7000) {
    const st = state && typeof state === "object" ? state : {};
    const updatedAt =
      typeof st.updatedAt === "string" && !Number.isNaN(Date.parse(st.updatedAt))
        ? st.updatedAt
        : new Date().toISOString();

    const payload = {
      schemaVersion: 1,
      updatedAt,
      items: Array.isArray(st.items) ? st.items : [],
      sets: Array.isArray(st.sets) ? st.sets : []
    };

    if (Array.isArray(st.sections) && st.sections.length > 0) {
      const sections = [];
      for (let i = 0; i < st.sections.length; i++) {
        const norm = normalizeHotSection(st.sections[i]);
        if (norm) sections.push(norm);
      }
      if (sections.length > 0) payload.sections = sections;
    }

    const json = JSON.stringify(payload);
    const codePoints = Array.from(json);
    const limit = typeof maxBytesPerKey === "number" && maxBytesPerKey > 32 ? maxBytesPerKey : 7000;
    const out = {};

    let idx = 0;
    let pos = 0;
    while (pos < codePoints.length || idx === 0) {
      const key = "bc_hot_sync_" + idx;
      const keyBytes = utf8ByteLength(key);
      let chunkBytes = keyBytes + 2; // quotes added by JSON.stringify(chunk)
      let end = pos;

      while (end < codePoints.length) {
        const cp = codePoints[end];
        const cpBytes = utf8ByteLength(JSON.stringify(cp)) - 2;
        if (end > pos && chunkBytes + cpBytes > limit) {
          break;
        }
        chunkBytes += cpBytes;
        end++;
      }

      let chunkStr = codePoints.slice(pos, end).join("");
      while (end > pos + 1 && utf8ByteLength(key) + utf8ByteLength(JSON.stringify(chunkStr)) > limit) {
        end--;
        chunkStr = codePoints.slice(pos, end).join("");
      }

      out[key] = chunkStr;
      pos = end;
      idx++;
    }

    out.bc_hot_sync_meta = {
      schemaVersion: 1,
      updatedAt,
      chunkCount: idx
    };

    return out;
  }

  function unpackHotSyncData(syncObj) {
    if (!syncObj || typeof syncObj !== "object") return null;
    const meta = syncObj.bc_hot_sync_meta;
    if (!meta || typeof meta !== "object") return null;
    if (
      typeof meta.chunkCount !== "number" ||
      !Number.isInteger(meta.chunkCount) ||
      meta.chunkCount < 1
    ) {
      return null;
    }
    if (typeof meta.updatedAt !== "string" || Number.isNaN(Date.parse(meta.updatedAt))) {
      return null;
    }

    const parts = [];
    for (let i = 0; i < meta.chunkCount; i++) {
      const chunk = syncObj["bc_hot_sync_" + i];
      if (typeof chunk !== "string") return null;
      parts.push(chunk);
    }

    let parsed;
    try {
      parsed = JSON.parse(parts.join(""));
    } catch (e) {
      return null;
    }

    if (
      !parsed ||
      typeof parsed !== "object" ||
      !Array.isArray(parsed.items) ||
      !Array.isArray(parsed.sets)
    ) {
      return null;
    }

    const updatedAt =
      typeof parsed.updatedAt === "string" && !Number.isNaN(Date.parse(parsed.updatedAt))
        ? parsed.updatedAt
        : meta.updatedAt;

    const items = [];
    for (let i = 0; i < parsed.items.length; i++) {
      const norm = normalizeHotItem(parsed.items[i]);
      if (norm) items.push(norm);
    }

    const sets = [];
    for (let i = 0; i < parsed.sets.length; i++) {
      const norm = normalizeHotSet(parsed.sets[i]);
      if (norm) sets.push(norm);
    }

    const sections = [];
    if (Array.isArray(parsed.sections)) {
      for (let i = 0; i < parsed.sections.length; i++) {
        const norm = normalizeHotSection(parsed.sections[i]);
        if (norm) sections.push(norm);
      }
    }

    const out = {
      schemaVersion: typeof parsed.schemaVersion === "number" ? parsed.schemaVersion : 1,
      updatedAt,
      items,
      sets
    };

    if (sections.length > 0) {
      out.sections = sections;
    }

    return out;
  }

  function isValidHotState(st) {
    return Boolean(
      st &&
        typeof st === "object" &&
        typeof st.updatedAt === "string" &&
        !Number.isNaN(Date.parse(st.updatedAt)) &&
        Array.isArray(st.items) &&
        Array.isArray(st.sets)
    );
  }

  function reconcileHotStorage(syncState, localBackupState) {
    const syncValid = isValidHotState(syncState);
    const localValid = isValidHotState(localBackupState);

    if (!syncValid && !localValid) {
      return {
        schemaVersion: 1,
        updatedAt: new Date(0).toISOString(),
        items: [],
        sets: []
      };
    }
    if (syncValid && !localValid) return syncState;
    if (!syncValid && localValid) return localBackupState;

    return Date.parse(syncState.updatedAt) >= Date.parse(localBackupState.updatedAt)
      ? syncState
      : localBackupState;
  }

  function serializeHotExport(state) {
    const normalized = normalizeHotState(state);
    return JSON.stringify(
      {
        format: "bc-helperis-hot-items",
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        items: normalized.items,
        sets: normalized.sets,
        sections: Array.isArray(normalized.sections) ? normalized.sections : []
      },
      null,
      2
    );
  }

  function parseHotImport(jsonString) {
    if (typeof jsonString !== "string" || !jsonString.trim()) {
      return { ok: false, error: "Tukšs JSON imports." };
    }

    let parsed;
    try {
      parsed = JSON.parse(jsonString);
    } catch (e) {
      return { ok: false, error: "Nederīgs JSON formāts: " + (e && e.message ? e.message : "parse error") };
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, error: "Importa JSON pamatstruktūrai jābūt objektam." };
    }

    if (!Array.isArray(parsed.items) && !Array.isArray(parsed.sets)) {
      return { ok: false, error: "Importa datos trūkst 'items' vai 'sets' masīvu." };
    }

    const nowIso = new Date().toISOString();
    const warnings = [];
    const items = [];
    const sets = [];
    const sections = [];

    const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
    for (let i = 0; i < rawItems.length; i++) {
      const raw = rawItems[i];
      if (!raw || typeof raw !== "object") {
        warnings.push(`Artikuls #${i + 1} izlaists: nederīgs ieraksts.`);
        continue;
      }
      const code = cleanArticleCode(raw.code).toUpperCase();
      if (!code) {
        warnings.push(`Artikuls #${i + 1} izlaists: trūkst artikula koda.`);
        continue;
      }
      const parsedQty = parsePositiveNumber(raw.defaultQty);
      if (raw.defaultQty !== undefined && raw.defaultQty !== null && parsedQty === null) {
        warnings.push(`Artikulam ${code} nederīgs noklusējuma daudzums — iestatīts 1.`);
      }
      const norm = normalizeHotItem(raw, { ensureId: true, ensureCreatedAt: true, nowIso });
      if (norm) items.push(norm);
    }

    const rawSets = Array.isArray(parsed.sets) ? parsed.sets : [];
    for (let i = 0; i < rawSets.length; i++) {
      const rawSet = rawSets[i];
      if (!rawSet || typeof rawSet !== "object") {
        warnings.push(`Komplekts #${i + 1} izlaists: nederīgs ieraksts.`);
        continue;
      }
      const setName = typeof rawSet.name === "string" ? rawSet.name.trim() : String(rawSet.name || "").trim();
      if (!setName) {
        warnings.push(`Komplekts #${i + 1} izlaists: trūkst nosaukuma.`);
        continue;
      }
      const rawSetItems = Array.isArray(rawSet.items) ? rawSet.items : [];
      const validSetItems = [];
      for (let j = 0; j < rawSetItems.length; j++) {
        const siNorm = normalizeHotSetItem(rawSetItems[j]);
        if (siNorm) {
          validSetItems.push(siNorm);
        } else {
          warnings.push(`Komplektā "${setName}" izlaista nederīga sastāvdaļa #${j + 1}.`);
        }
      }
      if (validSetItems.length === 0) {
        warnings.push(`Komplekts "${setName}" izlaists: nav derīgu sastāvdaļu.`);
        continue;
      }
      const normSet = normalizeHotSet(
        { ...rawSet, name: setName, items: validSetItems },
        { ensureId: true, ensureCreatedAt: true, nowIso }
      );
      if (normSet) sets.push(normSet);
    }

    const rawSections = Array.isArray(parsed.sections) ? parsed.sections : [];
    for (let i = 0; i < rawSections.length; i++) {
      const rawSection = rawSections[i];
      const normSection = rawSection && typeof rawSection === "object"
        ? normalizeHotSection(rawSection, { ensureId: true, ensureCreatedAt: true, nowIso })
        : null;
      if (normSection) {
        sections.push(normSection);
      } else {
        warnings.push(`Sadaļa #${i + 1} izlaista: nederīgs ieraksts.`);
      }
    }

    const sectionIds = new Set();
    for (let i = 0; i < sections.length; i++) {
      if (sections[i].id) sectionIds.add(sections[i].id);
    }
    for (let i = 0; i < sets.length; i++) {
      if (sets[i].sectionId && !sectionIds.has(sets[i].sectionId)) {
        delete sets[i].sectionId;
      }
    }

    return { ok: true, items, sets, sections, warnings };
  }

  function mergeHotStates(currentState, importedData, mode = "merge") {
    const nowIso = new Date().toISOString();
    const imp = importedData && typeof importedData === "object" ? importedData : {};
    const incomingItemsRaw = Array.isArray(imp.items) ? imp.items : [];
    const incomingSetsRaw = Array.isArray(imp.sets) ? imp.sets : [];
    const incomingSectionsRaw = Array.isArray(imp.sections) ? imp.sections : [];

    const incomingItems = [];
    for (let i = 0; i < incomingItemsRaw.length; i++) {
      const norm = normalizeHotItem(incomingItemsRaw[i], { ensureId: true, ensureCreatedAt: true, nowIso });
      if (norm) incomingItems.push(norm);
    }

    const incomingSets = [];
    for (let i = 0; i < incomingSetsRaw.length; i++) {
      const norm = normalizeHotSet(incomingSetsRaw[i], { ensureId: true, ensureCreatedAt: true, nowIso });
      if (norm) incomingSets.push(norm);
    }

    const incomingSections = [];
    for (let i = 0; i < incomingSectionsRaw.length; i++) {
      const norm = normalizeHotSection(
        incomingSectionsRaw[i],
        { ensureId: true, ensureCreatedAt: true, nowIso }
      );
      if (norm) incomingSections.push(norm);
    }

    if (mode === "replace") {
      const incomingSectionIds = new Set();
      for (let i = 0; i < incomingSections.length; i++) {
        if (incomingSections[i].id) incomingSectionIds.add(incomingSections[i].id);
      }
      for (let i = 0; i < incomingSets.length; i++) {
        const set = incomingSets[i];
        if (set.sectionId && !incomingSectionIds.has(set.sectionId)) {
          const cleaned = { ...set };
          delete cleaned.sectionId;
          incomingSets[i] = cleaned;
        }
      }

      const replaced = {
        schemaVersion: 1,
        updatedAt: nowIso,
        items: incomingItems,
        sets: incomingSets
      };
      if (incomingSections.length > 0) {
        replaced.sections = incomingSections;
      }
      return replaced;
    }

    const cur = normalizeHotState(currentState, { ensureId: true, ensureCreatedAt: true, nowIso });
    const mergedItems = cur.items.map((it) => ({ ...it }));
    const mergedSets = cur.sets.map((s) => ({
      ...s,
      items: s.items.map((si) => ({ ...si }))
    }));
    const curSections = Array.isArray(cur.sections) ? cur.sections : [];
    const mergedSections = curSections.map((s) => ({ ...s }));
    const idMap = new Map();

    for (let i = 0; i < incomingSections.length; i++) {
      const incSec = incomingSections[i];
      const incNameKey = (incSec.name || "").trim().toLowerCase();
      const existingIdx = mergedSections.findIndex((ex) => {
        if (ex.id && incSec.id && ex.id === incSec.id) return true;
        const exNameKey = (ex.name || "").trim().toLowerCase();
        return incNameKey !== "" && exNameKey === incNameKey;
      });
      if (existingIdx >= 0) {
        const targetSec = mergedSections[existingIdx];
        const targetId = targetSec.id || incSec.id;
        const updatedSec = { ...targetSec, ...incSec, id: targetId };
        if (targetSec.createdAt) updatedSec.createdAt = targetSec.createdAt;
        mergedSections[existingIdx] = updatedSec;
        if (incSec.id && targetId) idMap.set(incSec.id, targetId);
      } else {
        mergedSections.push({ ...incSec });
        if (incSec.id) idMap.set(incSec.id, incSec.id);
      }
    }

    for (let i = 0; i < incomingItems.length; i++) {
      const inc = incomingItems[i];
      const existingIdx = mergedItems.findIndex(
        (ex) => (ex.code || "").toLowerCase() === inc.code.toLowerCase()
      );
      if (existingIdx >= 0) {
        mergedItems[existingIdx] = {
          ...mergedItems[existingIdx],
          code: inc.code,
          name: inc.name,
          defaultQty: inc.defaultQty,
          category: inc.category
        };
      } else {
        mergedItems.push({ ...inc });
      }
    }

    for (let i = 0; i < incomingSets.length; i++) {
      const incSet = incomingSets[i];
      const remappedSectionId = incSet.sectionId && idMap.has(incSet.sectionId)
        ? idMap.get(incSet.sectionId)
        : undefined;
      const existingIdx = mergedSets.findIndex((ex) => {
        if (ex.id && incSet.id && ex.id === incSet.id) return true;
        return (ex.name || "").trim().toLowerCase() === incSet.name.trim().toLowerCase();
      });
      if (existingIdx >= 0) {
        const updatedSet = {
          ...mergedSets[existingIdx],
          name: incSet.name,
          category: incSet.category,
          items: incSet.items.map((si) => ({ ...si }))
        };
        if (remappedSectionId) updatedSet.sectionId = remappedSectionId;
        mergedSets[existingIdx] = updatedSet;
      } else {
        const newSet = {
          ...incSet,
          items: incSet.items.map((si) => ({ ...si }))
        };
        if (remappedSectionId) {
          newSet.sectionId = remappedSectionId;
        } else {
          delete newSet.sectionId;
        }
        mergedSets.push(newSet);
      }
    }

    const merged = {
      schemaVersion: 1,
      updatedAt: nowIso,
      items: mergedItems,
      sets: mergedSets
    };
    if (mergedSections.length > 0) {
      merged.sections = mergedSections;
    }
    return merged;
  }

  function cleanBCTabTitle(rawTitle) {
    if (!rawTitle) return "Business Central pasūtījums";
    return (
      String(rawTitle)
        .replace(/\s*·\s*Dynamics 365 Business Central\s*/gi, "")
        .replace(/\s*-\s*Dynamics 365 Business Central\s*/gi, "")
        .replace(/\s*\|\s*Dynamics 365 Business Central\s*/gi, "")
        .replace(/\s*Dynamics 365 Business Central\s*/gi, "")
        .replace(/^\s*(pārdošanas pasūtījums|pirkuma pasūtījums|sales order|purchase order)\s*[-–—:]*\s*/gi, "")
        .trim() || "Business Central pasūtījums"
    );
  }

  function isNewerVersion(latestTag, currentVer) {
    if (!latestTag || !currentVer) return false;
    const cleanLatest = String(latestTag).replace(/^v/i, "").trim();
    const cleanCurrent = String(currentVer).replace(/^v/i, "").trim();
    const p1 = cleanLatest.split(".").map((n) => parseInt(n, 10) || 0);
    const p2 = cleanCurrent.split(".").map((n) => parseInt(n, 10) || 0);
    const len = Math.max(p1.length, p2.length);
    for (let i = 0; i < len; i++) {
      const n1 = p1[i] || 0;
      const n2 = p2[i] || 0;
      if (n1 > n2) return true;
      if (n1 < n2) return false;
    }
    return false;
  }

  function escapeHtml(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  const api = {
    cleanArticleCode,
    parseArtikulsFromText,
    isAbs23mmItem,
    detectStepFromCodeAndName,
    formatRowsForBC,
    mergeBufferItem,
    expandAndMergeItem,
    utf8ByteLength,
    normalizeHotItem,
    normalizeHotSection,
    normalizeHotSet,
    bufferToHotSetItems,
    normalizeHotState,
    packHotSyncData,
    unpackHotSyncData,
    reconcileHotStorage,
    serializeHotExport,
    parseHotImport,
    mergeHotStates,
    cleanBCTabTitle,
    isNewerVersion,
    escapeHtml
  };

  root.BCShared = api;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : self);
