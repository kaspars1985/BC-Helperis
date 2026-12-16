const test = require("node:test");
const assert = require("node:assert/strict");
const {
  cleanArticleCode,
  parseArtikulsFromText,
  detectStepFromCodeAndName,
  formatRowsForBC,
  mergeBufferItem,
  expandAndMergeItem,
  cleanBCTabTitle,
  isNewerVersion,
  escapeHtml
} = require("../shared.js");

test("cleanArticleCode attīra prefiksus, atstarpes un pieturzīmes", () => {
  assert.equal(cleanArticleCode("Artikuls: 70T3550,"), "70T3550");
  assert.equal(cleanArticleCode("  SKU:\u00a074.08.23;\n"), "74.08.23");
  assert.equal(cleanArticleCode("Kods: 20K2700\t10"), "20K2700 10");
  assert.equal(cleanArticleCode(""), "");
});

test("parseArtikulsFromText izvelk kodu ar drošām robežām", () => {
  assert.equal(parseArtikulsFromText("Artikuls: 73.1234.56 Noliktavā: 10"), "73.1234.56");
  assert.equal(parseArtikulsFromText("Kods: 20K2700 Cena: 12.50 €"), "20K2700");
  assert.equal(parseArtikulsFromText("Nav koda šajā tekstā"), "");
});

test("detectStepFromCodeAndName nosaka ABS 5m, virsmas 0.5, LKSP 0.25 un standarta 1 soli", () => {
  assert.deepEqual(detectStepFromCodeAndName("74.1234.08.23", "ABS mala"), {
    step: 5,
    unit: "m",
    isAbs23mm: true
  });
  assert.deepEqual(detectStepFromCodeAndName("94.100.2.23", ""), {
    step: 5,
    unit: "m",
    isAbs23mm: true
  });
  assert.deepEqual(detectStepFromCodeAndName("76.1234.01", "Galda virsma"), {
    step: 0.5,
    unit: "gab.",
    isAbs23mm: false
  });
  assert.deepEqual(detectStepFromCodeAndName("73.5555.01", "LKSP plātne"), {
    step: 0.25,
    unit: "gab.",
    isAbs23mm: false
  });
  assert.deepEqual(detectStepFromCodeAndName("70T3550", "Eņģe"), {
    step: 1,
    unit: "gab.",
    isAbs23mm: false
  });
});

test("formatRowsForBC formatē visus presetus ar komatu decimāldaļām", () => {
  const buf = [
    { code: "70T3550", qty: 2, name: "Eņģe", price: "1,50 €" },
    { code: "73.100.01", qty: 0.25, name: "LKSP", price: "40 €" }
  ];

  assert.equal(
    formatRowsForBC(buf, { formatPreset: "amf_std" }),
    "Prece\t70T3550\t2\r\nPrece\t73.100.01\t0,25\r\n"
  );
  assert.equal(
    formatRowsForBC(buf, { formatPreset: "lv_std" }),
    "Prece\t70T3550\t2\r\nPrece\t73.100.01\t0,25\r\n"
  );
  assert.equal(
    formatRowsForBC(buf, { formatPreset: "en_std" }),
    "Prece\t\t70T3550\t\t\t2\r\nPrece\t\t73.100.01\t\t\t0,25\r\n"
  );
  assert.equal(
    formatRowsForBC(buf, { formatPreset: "compact" }),
    "70T3550\t2\r\n73.100.01\t0,25\r\n"
  );
  assert.equal(
    formatRowsForBC(buf, { formatPreset: "custom", customTemplate: "{No}\\t{Qty}\\t{Type}" }),
    "70T3550\t2\tPrece\r\n73.100.01\t0,25\tPrece\r\n"
  );
});

test("mergeBufferItem pievieno jaunu preci un summē esošo bez peldošā punkta kļūdām", () => {
  let buffer = [];
  let res = mergeBufferItem(buffer, { code: "Artikuls: 74.08.23", name: "ABS" });
  assert.equal(res.added, true);
  assert.equal(res.buffer.length, 1);
  assert.equal(res.buffer[0].code, "74.08.23");
  assert.equal(res.buffer[0].qty, 5);
  assert.equal(res.buffer[0].step, 5);
  assert.equal(res.buffer[0].unit, "m");

  res = mergeBufferItem(res.buffer, { code: "74.08.23", qty: 5 });
  assert.equal(res.buffer.length, 1);
  assert.equal(res.buffer[0].qty, 10);

  res = mergeBufferItem(res.buffer, { code: "73.100", qty: 0.1 });
  res = mergeBufferItem(res.buffer, { code: "73.100", qty: 0.2 });
  assert.equal(res.buffer[1].qty, 0.3);
});

test("cleanBCTabTitle attīra Business Central cilņu virsrakstus", () => {
  assert.equal(
    cleanBCTabTitle("Pārdošanas pasūtījums - PPAS001234 · SIA Test · Dynamics 365 Business Central"),
    "PPAS001234 · SIA Test"
  );
  assert.equal(cleanBCTabTitle(""), "Business Central pasūtījums");
});

test("isNewerVersion korekti salīdzina semantiskās versijas", () => {
  assert.equal(isNewerVersion("v1.4.1", "1.4.0"), true);
  assert.equal(isNewerVersion("v1.4.0", "1.4.0"), false);
  assert.equal(isNewerVersion("v1.3.9", "1.4.0"), false);
  assert.equal(isNewerVersion("v2.0.0", "1.9.9"), true);
});

test("escapeHtml eskeipo visus bīstamos simbolus", () => {
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#039;&amp;&#039;&lt;/a&gt;");
});

test("expandAndMergeItem izvērš komplektu ar mock katalogu, nodod heavyLoad un summē sastāvdaļas", () => {
  const calls = [];
  const mockCatalog = {
    expandDrawerCode(code, opts) {
      calls.push({ code, opts });
      if (code === "55.50.84.02") {
        const mult = opts.qty || 1;
        const runner = opts.heavyLoad
          ? { code: "576.5001M", name: "TANDEMBOX vadotnes 65 kg, 500 mm" }
          : { code: "578.5001M", name: "TANDEMBOX vadotnes 30 kg, 500 mm" };
        return {
          matched: true,
          bundleCode: "55.50.84.02",
          loadKg: opts.heavyLoad ? 65 : 30,
          heavyApplied: !!opts.heavyLoad,
          items: [
            { code: runner.code, name: runner.name, qty: 1 * mult, step: 1, unit: "gab." },
            { code: "ZSF.39A2", name: "Fasādes stiprinājums", qty: 2 * mult, step: 1, unit: "gab." }
          ]
        };
      }
      return { matched: false, bundleCode: code, loadKg: 0, heavyApplied: false, items: [] };
    }
  };

  // Tukšs kods atgriež added: false, expanded: false
  const emptyRes = expandAndMergeItem([], { code: "   " }, mockCatalog);
  assert.deepEqual(emptyRes, { buffer: [], added: false, expanded: false });

  // Noklusējuma qty (null -> 1) un heavyLoad: false
  const r1 = expandAndMergeItem([], { code: "Artikuls: 55.50.84.02,", qty: null }, mockCatalog);
  assert.equal(r1.added, true);
  assert.equal(r1.expanded, true);
  assert.equal(r1.code, "55.50.84.02");
  assert.equal(r1.bundleCode, "55.50.84.02");
  assert.equal(r1.qty, 1);
  assert.equal(r1.step, 1);
  assert.equal(r1.unit, "gab.");
  assert.equal(r1.loadKg, 30);
  assert.equal(r1.heavyApplied, false);
  assert.equal(r1.componentsAdded.length, 2);
  assert.equal(r1.buffer.length, 2);
  assert.equal(r1.buffer[0].code, "578.5001M");
  assert.equal(r1.buffer[0].qty, 1);
  assert.equal(r1.buffer[1].code, "ZSF.39A2");
  assert.equal(r1.buffer[1].qty, 2);

  // Atkārtota pievienošana ar qty: 2 un heavyLoad: true summē vienādos kodus (ZSF.39A2: 2 + 4 = 6)
  const r2 = expandAndMergeItem(r1.buffer, { code: "55.50.84.02", qty: 2, heavyLoad: true }, mockCatalog);
  assert.equal(r2.added, true);
  assert.equal(r2.expanded, true);
  assert.equal(r2.qty, 2);
  assert.equal(r2.loadKg, 65);
  assert.equal(r2.heavyApplied, true);
  assert.equal(r2.buffer.length, 3);
  assert.equal(r2.buffer.find((i) => i.code === "578.5001M").qty, 1);
  assert.equal(r2.buffer.find((i) => i.code === "ZSF.39A2").qty, 6);
  assert.equal(r2.buffer.find((i) => i.code === "576.5001M").qty, 2);

  assert.deepEqual(calls, [
    { code: "55.50.84.02", opts: { qty: 1, heavyLoad: false } },
    { code: "55.50.84.02", opts: { qty: 2, heavyLoad: true } }
  ]);

  // Nepazīstams kods iekrīt fallback režīmā (expanded: false) un saglabā soļa detektēšanu
  const rFallback = expandAndMergeItem(r2.buffer, { code: "74.08.23", name: "ABS" }, mockCatalog);
  assert.equal(rFallback.added, true);
  assert.equal(rFallback.expanded, false);
  assert.equal(rFallback.code, "74.08.23");
  assert.equal(rFallback.step, 5);
  assert.equal(rFallback.unit, "m");
  assert.equal(rFallback.qty, 5);

  // Bez kataloga arī izmanto mergeBufferItem ar expanded: false
  const noCat = expandAndMergeItem([], { code: "70T3550", qty: 3 }, null);
  assert.equal(noCat.added, true);
  assert.equal(noCat.expanded, false);
  assert.equal(noCat.code, "70T3550");
  assert.equal(noCat.qty, 3);
});

test("expandAndMergeItem izmanto globalThis.BCDrawerCatalog, ja katalogs nav padots tieši", () => {
  const prev = globalThis.BCDrawerCatalog;
  try {
    globalThis.BCDrawerCatalog = {
      expandDrawerCode(code, opts) {
        if (code !== "54.50.60.02") return { matched: false };
        return {
          matched: true,
          bundleCode: "54.50.60.02",
          loadKg: 40,
          heavyApplied: false,
          items: [{ code: "450.5001B", name: "MERIVOBOX 40 kg", qty: opts.qty, step: 1, unit: "gab." }]
        };
      }
    };
    const res = expandAndMergeItem([], { code: "54.50.60.02", qty: -2 });
    assert.equal(res.expanded, true);
    assert.equal(res.qty, 1);
    assert.equal(res.buffer[0].code, "450.5001B");
    assert.equal(res.buffer[0].qty, 1);
  } finally {
    if (prev === undefined) delete globalThis.BCDrawerCatalog;
    else globalThis.BCDrawerCatalog = prev;
  }
});

test("expandAndMergeItem integrācija ar reālo drawer-catalog.js, ja tas ir pieejams", (t) => {
  let realCatalog = null;
  try {
    realCatalog = require("../drawer-catalog.js");
  } catch (e) {
    t.skip("drawer-catalog.js vēl nav izveidots (gaida M1)");
    return;
  }

  const res = expandAndMergeItem([], { code: "55.50.84.02", qty: 1 }, realCatalog);
  assert.equal(res.added, true);
  assert.equal(res.expanded, true);
  assert.equal(res.bundleCode, "55.50.84.02");
  assert.equal(res.componentsAdded.length, 5);
  assert.equal(res.buffer.find((i) => i.code === "578.5001M")?.qty, 1);
  assert.equal(res.buffer.find((i) => i.code === "ZSF.39A2")?.qty, 2);
});
