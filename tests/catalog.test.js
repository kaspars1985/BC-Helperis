const test = require("node:test");
const assert = require("node:assert/strict");
const catalog = require("../drawer-catalog.js");
const shared = require("../shared.js");

const {
  CATALOG_META,
  COLORS,
  SYSTEMS,
  BUNDLES,
  ORGA_LINE,
  getBundle,
  isBundleCode,
  expandDrawerCode,
  findBundles,
  searchCatalog
} = catalog;

test("Bukletu un sēriju pārklājums (Tandembox, Merivobox, Legrabox, myLEGRABOX, ORGA-LINE)", () => {
  const allBundles = Object.values(BUNDLES);
  assert.ok(allBundles.length >= 380, `gaidīts pilns bukletu pārklājums, atrasti ${allBundles.length}`);
  assert.equal(CATALOG_META.bundleCount, allBundles.length);

  // All 3 systems & sub-series
  const bySystem = new Set(allBundles.map((b) => b.system));
  assert.deepEqual([...bySystem].sort(), ["legrabox", "merivobox", "tandembox"]);

  const bySeries = new Set(allBundles.map((b) => b.series));
  assert.ok(bySeries.has("antaro"));
  assert.ok(bySeries.has("merivobox"));
  assert.ok(bySeries.has("standard"));
  assert.ok(bySeries.has("mylegrabox"));

  // Under-sink, SPACE TWIN, SPACE CORNER, SPACE TOWER type coverage across systems
  const requiredTypes = [
    "tb_m_sink", "tb_d_sink", "tb_stwin_mb", "tb_stwin_md", "tb_scorner_m", "tb_scorner_d", "tb_stower",
    "mv_m_sink", "mv_e_sink", "mv_e_waste", "mv_stwin_rail", "mv_stwin_boxcover", "mv_stower_rail", "mv_stower_boxcover",
    "lb_m_sink", "lb_c_sink", "lb_stwin_mc", "lb_stwin_kc", "lb_stower",
    "lb_my_m_sink", "lb_my_c_sink", "lb_my_stwin"
  ];
  for (const tid of requiredTypes) {
    assert.ok(
      allBundles.some((b) => b.typeId === tid),
      `trūkst komplektu tipam ${tid}`
    );
  }

  // Color dictionaries have valid hex swatches
  for (const dictKey of ["tandembox", "merivobox", "legrabox", "mylegrabox"]) {
    const dict = COLORS[dictKey];
    assert.ok(dict && Object.keys(dict).length > 0);
    for (const c of Object.values(dict)) {
      assert.match(c.hex, /^#[0-9a-f]{6}$/i);
    }
  }

  // ORGA-LINE: 38 items across all 4 groups + ZRU.01E0 WGR searchable by booklet code ZRU.01E0 WA-G
  assert.equal(ORGA_LINE.length, 38);
  const groupIds = SYSTEMS.tandembox.orgaLineGroups.map((g) => g.id);
  assert.equal(groupIds.length, 4);
  for (const gid of groupIds) {
    assert.ok(ORGA_LINE.some((item) => item.group === gid), `ORGA_LINE trūkst grupas ${gid}`);
  }
  const zru = ORGA_LINE.find((i) => i.code === "ZRU.01E0 WGR");
  assert.ok(zru);
  assert.equal(zru.bookletCode, "ZRU.01E0 WA-G");
  const zruHits = searchCatalog("ZRU.01E0 WA-G", { system: "tandembox" });
  assert.ok(zruHits.some((h) => h.kind === "orgaline" && h.code === "ZRU.01E0 WGR"));

  // Alias 53.50.01.08 -> 53.50.14.01
  assert.equal(isBundleCode("53.50.14.01"), true);
  assert.equal(isBundleCode("53.50.01.08"), true);
  assert.equal(getBundle("53.50.01.08").code, "53.50.14.01");
  assert.equal(getBundle("  artikuls: 53.50.01.08, ").code, "53.50.14.01");

  const expPrimary = expandDrawerCode("53.50.14.01");
  const expAlias = expandDrawerCode("53.50.01.08");
  assert.equal(expPrimary.matched, true);
  assert.deepEqual(expAlias, expPrimary);
});

test("Precīzs 55.50.84.02 sastāvdaļu sadalījums un qty: 3 reizinātājs", () => {
  const res = expandDrawerCode("55.50.84.02");
  assert.equal(res.matched, true);
  assert.equal(res.bundleCode, "55.50.84.02");
  assert.equal(res.loadKg, 30);
  assert.equal(res.heavyApplied, false);
  assert.deepEqual(
    res.items.map((i) => ({ code: i.code, qty: i.qty, step: i.step, unit: i.unit })),
    [
      { code: "578.5001M", qty: 1, step: 1, unit: "gab." },
      { code: "Z30M000S RE WA-G", qty: 1, step: 1, unit: "gab." },
      { code: "ZSF.39A2", qty: 2, step: 1, unit: "gab." },
      { code: "378M5002SA WA-G", qty: 1, step: 1, unit: "gab." },
      { code: "Z30M000S LI WA-G", qty: 1, step: 1, unit: "gab." }
    ]
  );

  const res3 = expandDrawerCode("55.50.84.02", { qty: 3 });
  assert.equal(res3.matched, true);
  assert.deepEqual(
    res3.items.map((i) => ({ code: i.code, qty: i.qty })),
    [
      { code: "578.5001M", qty: 3 },
      { code: "Z30M000S RE WA-G", qty: 3 },
      { code: "ZSF.39A2", qty: 6 },
      { code: "378M5002SA WA-G", qty: 3 },
      { code: "Z30M000S LI WA-G", qty: 3 }
    ]
  );
});

test("Smago vadotņu (65/70 kg) pārslēgšanas noteikumi pa dziļumiem un tipiem", () => {
  // 270–450 mm: heavyLoad: true nepiemēro smagās vadotnes
  for (const { code, expectedRunner, defaultKg } of [
    { code: "55.45.84.02", expectedRunner: "578.4501M", defaultKg: 30 },
    { code: "54.45.60.02", expectedRunner: "450.4501B", defaultKg: 40 },
    { code: "53.45.02.02", expectedRunner: "750.4501S", defaultKg: 40 }
  ]) {
    const r = expandDrawerCode(code, { heavyLoad: true });
    assert.equal(r.matched, true);
    assert.equal(r.heavyApplied, false, `${code} nedrīkst lietot heavy`);
    assert.equal(r.loadKg, defaultKg);
    assert.ok(r.items.some((i) => i.code === expectedRunner), `${code} jāpatur ${expectedRunner}`);
  }

  // 500–550 mm ar pieejamu smago vadotni: pārslēdzas uz 65/70 kg
  for (const { code, lightRunner, heavyRunner, heavyKg } of [
    { code: "55.50.84.02", lightRunner: "578.5001M", heavyRunner: "576.5001M", heavyKg: 65 },
    { code: "54.50.60.02", lightRunner: "450.5001B", heavyRunner: "453.5001B", heavyKg: 70 },
    { code: "53.50.02.02", lightRunner: "750.5001S", heavyRunner: "753.5001S", heavyKg: 70 }
  ]) {
    const r = expandDrawerCode(code, { heavyLoad: true });
    assert.equal(r.matched, true);
    assert.equal(r.heavyApplied, true, `${code} jāpiemēro heavy`);
    assert.equal(r.loadKg, heavyKg);
    assert.ok(r.items.some((i) => i.code === heavyRunner), `${code} jāsatur ${heavyRunner}`);
    assert.ok(!r.items.some((i) => i.code === lightRunner), `${code} nedrīkst saturēt ${lightRunner}`);
  }

  // SPACE TOWER 55.50.84.25: pēc eamf.lv noklusējumā 5 x 578.5001M (30 kg), ar heavyLoad pārslēdzas uz 5 x 576.5001M (65 kg)
  const towerDefault = expandDrawerCode("55.50.84.25");
  assert.equal(towerDefault.matched, true);
  assert.equal(towerDefault.heavyApplied, false);
  assert.equal(towerDefault.loadKg, 30);
  assert.equal(towerDefault.items.find((i) => i.code === "578.5001M")?.qty, 5);
  assert.equal(towerDefault.items.find((i) => i.code === "576.5001M"), undefined);

  const towerHeavy = expandDrawerCode("55.50.84.25", { heavyLoad: true });
  assert.equal(towerHeavy.matched, true);
  assert.equal(towerHeavy.heavyApplied, true);
  assert.equal(towerHeavy.loadKg, 65);
  assert.equal(towerHeavy.items.find((i) => i.code === "578.5001M"), undefined);
  assert.equal(towerHeavy.items.find((i) => i.code === "576.5001M")?.qty, 5);

  // 600–650 mm: jau noklusējumā 65/70 kg; heavyLoad: true saglabā heavyApplied: false
  for (const { code, runner, kg } of [
    { code: "55.60.84.02", runner: "576.6001M", kg: 65 },
    { code: "54.60.60.02", runner: "453.6001B", kg: 70 },
    { code: "53.65.02.02", runner: "753.6501S", kg: 70 }
  ]) {
    const r = expandDrawerCode(code, { heavyLoad: true });
    assert.equal(r.matched, true);
    assert.equal(r.heavyApplied, false, `${code} jau noklusējumā ir ${kg} kg`);
    assert.equal(r.loadKg, kg);
    assert.ok(r.items.some((i) => i.code === runner));
  }

  // Tikai vieglie tipi: heavyLoadKg === null un heavyLoad: true nepiemēro smagās vadotnes
  for (const typeId of ["tb_n_std", "mv_n_std", "mv_m_sink", "lb_n_std", "lb_m_sink", "lb_my_stwin"]) {
    const matches = findBundles({ typeId });
    assert.ok(matches.length > 0, `jābūt komplektiem tipam ${typeId}`);
    for (const b of matches) {
      assert.equal(b.heavyLoadKg, null, `${b.code} (${typeId}) heavyLoadKg jābūt null`);
      const exp = expandDrawerCode(b.code, { heavyLoad: true });
      assert.equal(exp.heavyApplied, false);
      assert.equal(exp.loadKg, b.defaultLoadKg);
    }
  }
});

test("findBundles, searchCatalog un shared.expandAndMergeItem integrācija", () => {
  // findBundles across all 3 systems
  assert.deepEqual(
    findBundles({ system: "tandembox", series: "antaro", typeId: "tb_m_std", colorCode: "84", depth: 500 }).map((b) => b.code),
    ["55.50.84.02"]
  );
  assert.deepEqual(
    findBundles({ system: "merivobox", typeId: "mv_m_std", colorCode: "60", depth: 500 }).map((b) => b.code),
    ["54.50.60.02"]
  );
  assert.deepEqual(
    findBundles({ system: "legrabox", series: "standard", typeId: "lb_m_std", colorCode: "02", depth: 500 }).map((b) => b.code),
    ["53.50.02.02"]
  );
  assert.ok(
    findBundles({ system: "legrabox", series: "mylegrabox", typeId: "lb_my_m_std", colorCode: "rust", depth: 500 }).length === 1
  );

  // searchCatalog: code, Latvian name, ORGA-LINE scoping
  const codeHits = searchCatalog("55.50.84.02");
  assert.equal(codeHits[0].kind, "bundle");
  assert.equal(codeHits[0].code, "55.50.84.02");

  const lvHits = searchCatalog("zem izlietnes", { system: "merivobox" });
  assert.ok(lvHits.length > 0);
  assert.ok(lvHits.every((h) => h.system === "merivobox"));

  const orgaHits = searchCatalog("galda piederumu", { system: "tandembox" });
  assert.ok(orgaHits.some((h) => h.kind === "orgaline"));

  const noOrgaInMerivobox = searchCatalog("ORGA-LINE", { system: "merivobox" });
  assert.equal(noOrgaInMerivobox.some((h) => h.kind === "orgaline"), false);

  // BCShared.expandAndMergeItem with real BCDrawerCatalog sums shared SKUs across WA-G & SW
  let buffer = [];
  const res1 = shared.expandAndMergeItem(buffer, { code: "55.50.84.02", qty: 1 }, catalog);
  assert.equal(res1.added, true);
  assert.equal(res1.expanded, true);
  buffer = res1.buffer;

  const res2 = shared.expandAndMergeItem(buffer, { code: "55.50.80.02", qty: 1 }, catalog);
  assert.equal(res2.added, true);
  assert.equal(res2.expanded, true);
  buffer = res2.buffer;

  assert.equal(buffer.find((i) => i.code === "578.5001M")?.qty, 2);
  assert.equal(buffer.find((i) => i.code === "ZSF.39A2")?.qty, 4);
  assert.equal(buffer.find((i) => i.code === "378M5002SA WA-G")?.qty, 1);
  assert.equal(buffer.find((i) => i.code === "378M5002SA SW")?.qty, 1);
});
