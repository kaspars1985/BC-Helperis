const test = require("node:test");
const assert = require("node:assert/strict");
const {
  utf8ByteLength,
  packHotSyncData,
  unpackHotSyncData,
  reconcileHotStorage,
  serializeHotExport,
  parseHotImport,
  mergeHotStates,
  bufferToHotSetItems,
  normalizeHotSet,
  normalizeHotSection,
  normalizeHotState
} = require("../shared.js");

function hasLoneSurrogate(str) {
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = str.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i++;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

test("utf8ByteLength pareizi skaita ASCII, latviešu diakritiku un emocijzīmes", () => {
  assert.equal(utf8ByteLength(""), 0);
  assert.equal(utf8ByteLength(null), 0);
  assert.equal(utf8ByteLength("ABC"), 3);
  // 11 Latvian diacritics * 2 bytes each = 22 bytes
  assert.equal(utf8ByteLength("āčēģīķļņšūž"), 22);
  assert.equal(utf8ByteLength("ĀČĒĢĪĶĻŅŠŪŽ"), 22);
  // ⭐ (U+2B50) is 3 bytes in UTF-8; 🚀 (U+1F680) is surrogate pair = 4 bytes
  assert.equal(utf8ByteLength("⭐"), 3);
  assert.equal(utf8ByteLength("🚀"), 4);
  assert.equal(utf8ByteLength("Aā⭐🚀"), 1 + 2 + 3 + 4);
});

test("packHotSyncData un unpackHotSyncData veic apaļo ciklu un ievēro baitu limitu", () => {
  const state = {
    schemaVersion: 1,
    updatedAt: "2026-12-16T12:00:00.000Z",
    items: Array.from({ length: 60 }, (_, idx) => ({
      id: `hot_${idx}`,
      code: `70T35${String(idx).padStart(2, "0")}`,
      name: `Āķis un eņģe ${idx} ⭐ 🚀 garais nosaukums ar āčēģīķļņšūž`,
      defaultQty: (idx % 5) + 1,
      category: "Eņģes ⭐",
      createdAt: "2026-12-16T10:00:00.000Z"
    })),
    sets: [
      {
        id: "set_1",
        name: "Virtuves komplekts 🚀",
        category: "Komplekti",
        items: [
          { code: "70T3550", name: "CLIP top eņģe", qty: 4 },
          { code: "55.50.84.02", name: "TANDEMBOX M 500", qty: 2 }
        ],
        createdAt: "2026-12-16T10:30:00.000Z"
      }
    ]
  };

  const packed = packHotSyncData(state, 7000);
  const meta = packed.bc_hot_sync_meta;
  assert.ok(meta);
  assert.equal(meta.schemaVersion, 1);
  assert.equal(meta.updatedAt, state.updatedAt);
  assert.ok(meta.chunkCount > 1, "expected multi-chunk packing for large payload");

  for (let i = 0; i < meta.chunkCount; i++) {
    const key = `bc_hot_sync_${i}`;
    assert.equal(typeof packed[key], "string");
    const entryBytes = utf8ByteLength(key) + utf8ByteLength(JSON.stringify(packed[key]));
    assert.ok(entryBytes <= 7000, `${key} exceeded maxBytesPerKey: ${entryBytes}`);
    assert.ok(entryBytes < 8192, `${key} exceeded Chrome 8192 limit: ${entryBytes}`);
    assert.equal(hasLoneSurrogate(packed[key]), false, `${key} split a surrogate pair`);
  }

  const unpacked = unpackHotSyncData(packed);
  assert.deepEqual(unpacked, state);
});

test("packHotSyncData nesadala surogātpārus pat pie ļoti maza chunk limita", () => {
  const emojiHeavy = {
    schemaVersion: 1,
    updatedAt: "2026-12-16T12:00:00.000Z",
    items: [
      {
        id: "hot_emoji",
        code: "EMJ1",
        name: "🚀🎉⭐🔥🚀🎉⭐🔥🚀🎉⭐🔥 āčēģīķļņšūž 🚀🎉⭐🔥",
        defaultQty: 1,
        category: "Test 🚀",
        createdAt: "2026-12-16T12:00:00.000Z"
      }
    ],
    sets: []
  };

  for (const limit of [64, 71, 83, 120]) {
    const packed = packHotSyncData(emojiHeavy, limit);
    const count = packed.bc_hot_sync_meta.chunkCount;
    assert.ok(count >= 2);
    for (let i = 0; i < count; i++) {
      const key = `bc_hot_sync_${i}`;
      const totalBytes = utf8ByteLength(key) + utf8ByteLength(JSON.stringify(packed[key]));
      assert.ok(totalBytes <= limit, `limit ${limit}: ${key} was ${totalBytes} bytes`);
      assert.equal(hasLoneSurrogate(packed[key]), false, `limit ${limit}: lone surrogate in ${key}`);
    }
    assert.deepEqual(unpackHotSyncData(packed), emojiHeavy);
  }
});

test("packHotSyncData/unpackHotSyncData saglabā derīgu tukšu stāvokli un atgriež null pie bojātiem datiem", () => {
  const emptyState = {
    schemaVersion: 1,
    updatedAt: "2026-12-16T12:05:00.000Z",
    items: [],
    sets: []
  };
  const packedEmpty = packHotSyncData(emptyState);
  assert.deepEqual(unpackHotSyncData(packedEmpty), emptyState);

  assert.equal(unpackHotSyncData(null), null);
  assert.equal(unpackHotSyncData({}), null);
  assert.equal(
    unpackHotSyncData({
      bc_hot_sync_meta: { schemaVersion: 1, updatedAt: "2026-12-16T12:05:00.000Z", chunkCount: 0 }
    }),
    null
  );
  assert.equal(
    unpackHotSyncData({
      bc_hot_sync_meta: { schemaVersion: 1, updatedAt: "not-a-date", chunkCount: 1 },
      bc_hot_sync_0: "{}"
    }),
    null
  );

  // Missing chunk when chunkCount = 2
  const twoChunk = packHotSyncData(
    {
      updatedAt: "2026-12-16T12:05:00.000Z",
      items: [{ id: "1", code: "A1", name: "Prece ar garu nosaukumu", defaultQty: 1, category: "Vispārīgi" }],
      sets: []
    },
    100
  );
  assert.ok(twoChunk.bc_hot_sync_meta.chunkCount >= 2);
  const missingChunk = { ...twoChunk };
  delete missingChunk.bc_hot_sync_1;
  assert.equal(unpackHotSyncData(missingChunk), null);

  // Corrupt JSON
  assert.equal(
    unpackHotSyncData({
      bc_hot_sync_meta: { schemaVersion: 1, updatedAt: "2026-12-16T12:05:00.000Z", chunkCount: 1 },
      bc_hot_sync_0: "{broken-json"
    }),
    null
  );

  // Valid JSON but missing arrays
  assert.equal(
    unpackHotSyncData({
      bc_hot_sync_meta: { schemaVersion: 1, updatedAt: "2026-12-16T12:05:00.000Z", chunkCount: 1 },
      bc_hot_sync_0: JSON.stringify({ updatedAt: "2026-12-16T12:05:00.000Z", items: [] })
    }),
    null
  );
});

test("reconcileHotStorage izvēlas jaunāko derīgo stāvokli, tai skaitā tukšu pēc dzēšanas", () => {
  const olderPopulated = {
    schemaVersion: 1,
    updatedAt: "2026-12-16T10:00:00.000Z",
    items: [{ id: "hot_1", code: "70T3550", name: "Eņģe", defaultQty: 2, category: "Eņģes" }],
    sets: []
  };
  const newerEmpty = {
    schemaVersion: 1,
    updatedAt: "2026-12-16T11:00:00.000Z",
    items: [],
    sets: []
  };

  assert.deepEqual(reconcileHotStorage(newerEmpty, olderPopulated), newerEmpty);
  assert.deepEqual(reconcileHotStorage(olderPopulated, newerEmpty), newerEmpty);

  // Tie on timestamp prefers syncState
  const syncTie = {
    schemaVersion: 1,
    updatedAt: "2026-12-16T12:00:00.000Z",
    items: [{ id: "s1", code: "SYNC1", name: "Sync", defaultQty: 1, category: "A" }],
    sets: []
  };
  const localTie = {
    schemaVersion: 1,
    updatedAt: "2026-12-16T12:00:00.000Z",
    items: [{ id: "l1", code: "LOCAL1", name: "Local", defaultQty: 1, category: "B" }],
    sets: []
  };
  assert.deepEqual(reconcileHotStorage(syncTie, localTie), syncTie);

  // Invalid fallbacks
  assert.deepEqual(reconcileHotStorage(null, olderPopulated), olderPopulated);
  assert.deepEqual(reconcileHotStorage(syncTie, { updatedAt: "bad", items: [], sets: [] }), syncTie);
  assert.deepEqual(reconcileHotStorage(null, undefined), {
    schemaVersion: 1,
    updatedAt: new Date(0).toISOString(),
    items: [],
    sets: []
  });
});

test("serializeHotExport un parseHotImport nodrošina bezzudumu ciklu, validāciju un normalizāciju", () => {
  const original = {
    schemaVersion: 1,
    updatedAt: "2026-12-16T12:00:00.000Z",
    items: [
      {
        id: "hot_a",
        code: "70T3550",
        name: "CLIP top BLUMOTION eņģe 110°",
        defaultQty: 2,
        category: "Eņģes",
        createdAt: "2026-12-16T09:00:00.000Z"
      }
    ],
    sets: [
      {
        id: "set_a",
        name: "Virtuves standarta komplekts",
        category: "Komplekti",
        items: [
          { code: "70T3550", name: "Eņģe", qty: 4 },
          { code: "173L6100", name: "Pamatne 0mm", qty: 4 }
        ],
        createdAt: "2026-12-16T09:30:00.000Z"
      }
    ]
  };

  const json = serializeHotExport(original);
  const parsedExport = JSON.parse(json);
  assert.equal(parsedExport.format, "bc-helperis-hot-items");
  assert.equal(parsedExport.schemaVersion, 1);
  assert.ok(!Number.isNaN(Date.parse(parsedExport.exportedAt)));

  const imported = parseHotImport(json);
  assert.equal(imported.ok, true);
  assert.deepEqual(imported.warnings, []);
  assert.deepEqual(imported.items, original.items);
  assert.deepEqual(imported.sets, original.sets);

  // Validation rejections
  for (const bad of ["", "   ", "{bad json", "[]", '"string"', JSON.stringify({ format: "bc-helperis-hot-items" })]) {
    const rej = parseHotImport(bad);
    assert.equal(rej.ok, false);
    assert.equal(typeof rej.error, "string");
    assert.ok(rej.error.length > 0);
  }

  // Normalization & warnings
  const messy = parseHotImport(
    JSON.stringify({
      items: [
        { code: "Artikuls: 70t3550,", name: "  Eņģe  ", defaultQty: "2,5", category: "  " },
        { code: "SKU: 173L6100", name: "Pamatne", defaultQty: -3 },
        { code: "", name: "Nederīgs" }
      ],
      sets: [
        {
          name: "  Mans komplekts  ",
          category: "",
          items: [
            { code: "Kods: 74.08.23;", name: "ABS", qty: "5" },
            { code: "BAD", name: "Nav qty", qty: 0 }
          ]
        },
        { name: "Tukšs komplekts", items: [{ code: "", qty: 1 }] }
      ]
    })
  );

  assert.equal(messy.ok, true);
  assert.equal(messy.items.length, 2);
  assert.equal(messy.items[0].code, "70T3550");
  assert.equal(messy.items[0].name, "Eņģe");
  assert.equal(messy.items[0].defaultQty, 2.5);
  assert.equal(messy.items[0].category, "Vispārīgi");
  assert.ok(messy.items[0].id);

  assert.equal(messy.items[1].code, "173L6100");
  assert.equal(messy.items[1].defaultQty, 1);

  assert.equal(messy.sets.length, 1);
  assert.equal(messy.sets[0].name, "Mans komplekts");
  assert.equal(messy.sets[0].category, "Vispārīgi");
  assert.deepEqual(messy.sets[0].items, [{ code: "74.08.23", name: "ABS", qty: 5 }]);
  assert.ok(messy.warnings.length >= 3);
});

test("mergeHotStates atbalsta gan 'merge' (pēc koda/id/nosaukuma), gan 'replace' režīmu", () => {
  const current = {
    schemaVersion: 1,
    updatedAt: "2026-12-16T10:00:00.000Z",
    items: [
      {
        id: "hot_keep",
        code: "70T3550",
        name: "Veca eņģe",
        defaultQty: 2,
        category: "Veca",
        createdAt: "2026-12-16T08:00:00.000Z"
      },
      { id: "hot_untouched", code: "173L6100", name: "Pamatne", defaultQty: 2, category: "Eņģes" }
    ],
    sets: [
      {
        id: "set_by_id",
        name: "Sākotnējais nosaukums",
        category: "Veca",
        items: [{ code: "A1", name: "One", qty: 1 }]
      },
      {
        id: "set_by_name",
        name: "Atvilktņu pāris",
        category: "Veca",
        items: [{ code: "B1", name: "Old", qty: 1 }]
      }
    ]
  };

  const incoming = {
    items: [
      { id: "imp_1", code: "70t3550", name: "Jauna eņģe", defaultQty: 6, category: "Jauna" },
      { id: "imp_2", code: "55.50.84.02", name: "Tandembox M", defaultQty: 1, category: "Atvilktnes" }
    ],
    sets: [
      {
        id: "set_by_id",
        name: "Pārsaukts komplekts",
        category: "Jauna",
        items: [{ code: "A2", name: "Two", qty: 3 }]
      },
      {
        id: "other_id",
        name: "  atvilktņu pāris ",
        category: "Atjaunots",
        items: [{ code: "B2", name: "New", qty: 2 }]
      },
      {
        id: "set_new",
        name: "Jauns komplekts",
        category: "Komplekti",
        items: [{ code: "C1", name: "Three", qty: 5 }]
      }
    ]
  };

  const merged = mergeHotStates(current, incoming, "merge");
  assert.equal(merged.items.length, 3);
  assert.deepEqual(merged.items[0], {
    id: "hot_keep",
    code: "70T3550",
    name: "Jauna eņģe",
    defaultQty: 6,
    category: "Jauna",
    createdAt: "2026-12-16T08:00:00.000Z"
  });
  assert.equal(merged.items[1].id, "hot_untouched");
  assert.equal(merged.items[2].code, "55.50.84.02");

  assert.equal(merged.sets.length, 3);
  assert.equal(merged.sets[0].id, "set_by_id");
  assert.equal(merged.sets[0].name, "Pārsaukts komplekts");
  assert.deepEqual(merged.sets[0].items, [{ code: "A2", name: "Two", qty: 3 }]);

  assert.equal(merged.sets[1].id, "set_by_name");
  assert.equal(merged.sets[1].category, "Atjaunots");
  assert.deepEqual(merged.sets[1].items, [{ code: "B2", name: "New", qty: 2 }]);

  assert.equal(merged.sets[2].id, "set_new");

  const replaced = mergeHotStates(current, incoming, "replace");
  assert.equal(replaced.items.length, 2);
  assert.equal(replaced.items[0].id, "imp_1");
  assert.equal(replaced.sets.length, 3);
  assert.ok(!replaced.items.some((i) => i.code === "173L6100"));
});

test("parseHotImport un normalizācija nepieļauj 0 daudzumu maziem pozitīviem skaitļiem (piem., 0.001)", () => {
  const res = parseHotImport(
    JSON.stringify({
      items: [{ code: "TINY1", name: "Tiny", defaultQty: 0.001 }],
      sets: [
        {
          name: "TinySet",
          items: [{ code: "TINY2", name: "Tiny2", qty: "0.004" }]
        }
      ]
    })
  );

  assert.equal(res.ok, true);
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].defaultQty, 1);
  assert.equal(res.sets.length, 0);
  assert.ok(res.warnings.length >= 2);
});

test("bufferToHotSetItems atmet nederīgas rindas, saglabā decimāldaļas un apvieno dublikātus bez peldošā punkta kļūdas", () => {
  assert.deepEqual(bufferToHotSetItems(null), []);
  assert.deepEqual(bufferToHotSetItems(undefined), []);
  assert.deepEqual(bufferToHotSetItems("nav masīvs"), []);
  assert.deepEqual(bufferToHotSetItems([]), []);

  const items = bufferToHotSetItems([
    null,
    { code: "", qty: 5, name: "Nav koda" },
    { code: "X1", qty: 0, name: "Nulle" },
    { code: "X1", qty: -2, name: "Negatīvs" },
    { code: "X1", qty: "abc", name: "Nederīgs" },
    { code: "X1", name: "Bez daudzuma" },
    { code: "ab-100", qty: "0.1", name: "  " },
    { code: "AB-100", qty: 0.2, name: "  Bulta  " },
    { code: "Ab-100", qty: 1, name: "Cits nosaukums" },
    { code: "cd-200", qty: "1.25", name: "Uzgrieznis" }
  ]);

  assert.deepEqual(items, [
    { code: "AB-100", name: "Bulta", qty: 1.3 },
    { code: "CD-200", name: "Uzgrieznis", qty: 1.25 }
  ]);
});

test("bufferToHotSetItems rezultāts ir saderīgs ar normalizeHotSet", () => {
  const items = bufferToHotSetItems([
    { code: "ab-100", name: "Bulta", qty: 0.5 },
    { code: "AB-100", qty: "0.5" },
    { code: "cd-200", name: "  Uzgrieznis  ", qty: "2" }
  ]);

  assert.deepEqual(items, [
    { code: "AB-100", name: "Bulta", qty: 1 },
    { code: "CD-200", name: "Uzgrieznis", qty: 2 }
  ]);

  const set = normalizeHotSet({ name: "Testa komplekts", category: "Komplekti", items }, { ensureId: true, ensureCreatedAt: true });
  assert.ok(set && typeof set === "object");
  assert.ok(set.id && set.createdAt);
  assert.deepEqual(
    set.items.map((it) => ({ code: it.code, name: it.name, qty: it.qty })),
    items
  );
});

test("normalizeHotSection un normalizeHotState saglabā derīgās sadaļas un iztīra neesošu sectionId", () => {
  const section = normalizeHotSection({ name: "  HF TOP  " }, { ensureId: true });
  assert.ok(section && typeof section === "object");
  assert.equal(typeof section.id, "string");
  assert.ok(section.id.length > 0);
  assert.equal(section.name, "HF TOP");

  const state = normalizeHotState(
    {
      sections: [
        { id: "s1", name: "HF TOP" },
        { id: "s2", name: "Tandem" }
      ],
      sets: [
        {
          id: "set-1",
          name: "Komplekts A",
          items: [{ code: "AB-100", name: "Bulta", qty: 1 }],
          sectionId: "s1"
        },
        {
          id: "set-2",
          name: "Komplekts B",
          items: [{ code: "CD-200", name: "Uzgrieznis", qty: 2 }],
          sectionId: "missing-section"
        }
      ]
    },
    { ensureId: true, ensureCreatedAt: true }
  );

  assert.deepEqual(
    state.sections.map((s) => s.name),
    ["HF TOP", "Tandem"]
  );
  assert.equal(state.sets.length, 2);
  assert.equal(state.sets[0].sectionId, "s1");
  assert.ok(state.sets[1].sectionId == null, "neesošs sectionId jānoņem");

  const withoutSections = normalizeHotState(
    { sets: [{ id: "set-1", name: "Komplekts A", items: [{ code: "AB-100", name: "Bulta", qty: 1 }] }] },
    { ensureId: true, ensureCreatedAt: true }
  );
  assert.ok(!("sections" in withoutSections), "sections atslēga jāizlaiž, ja sadaļu nav");
});

test("packHotSyncData / unpackHotSyncData saglabā sadaļas un komplektu sectionId", () => {
  const state = normalizeHotState(
    {
      sections: [
        { id: "s1", name: "HF TOP" },
        { id: "s2", name: "HK TOP" }
      ],
      sets: [
        {
          id: "set-1",
          name: "Komplekts A",
          category: "Komplekti",
          createdAt: "2024-01-01T00:00:00.000Z",
          items: [{ code: "AB-100", name: "Bulta", qty: 2 }],
          sectionId: "s1"
        },
        {
          id: "set-2",
          name: "Komplekts B",
          category: "Komplekti",
          createdAt: "2024-01-02T00:00:00.000Z",
          items: [{ code: "CD-200", name: "Uzgrieznis", qty: 1 }]
        }
      ]
    },
    { ensureId: true, ensureCreatedAt: true }
  );

  const restored = unpackHotSyncData(packHotSyncData(state));

  assert.deepEqual(
    restored.sections.map((s) => ({ id: s.id, name: s.name })),
    [
      { id: "s1", name: "HF TOP" },
      { id: "s2", name: "HK TOP" }
    ]
  );
  assert.equal(restored.sets.length, 2);
  assert.equal(restored.sets[0].sectionId, "s1");
  assert.ok(restored.sets[1].sectionId == null);
});

test("serializeHotExport / parseHotImport saglabā sadaļas un pieņem vecu JSON bez sadaļām", () => {
  const state = normalizeHotState(
    {
      sections: [{ id: "s1", name: "Tandem" }],
      sets: [
        {
          id: "set-1",
          name: "Komplekts A",
          category: "Komplekti",
          createdAt: "2024-01-01T00:00:00.000Z",
          items: [{ code: "AB-100", name: "Bulta", qty: 2 }],
          sectionId: "s1"
        }
      ]
    },
    { ensureId: true, ensureCreatedAt: true }
  );

  const exported = serializeHotExport(state);
  const imported = parseHotImport(exported);
  assert.equal(imported.ok, true);
  assert.deepEqual(
    imported.sections.map((s) => ({ id: s.id, name: s.name })),
    [{ id: "s1", name: "Tandem" }]
  );
  assert.equal(imported.sets.length, 1);
  assert.equal(imported.sets[0].sectionId, "s1");
  assert.deepEqual(imported.warnings, []);

  const legacyText = JSON.stringify({
    sets: [
      {
        id: "set-1",
        name: "Komplekts A",
        category: "Komplekti",
        items: [{ code: "AB-100", name: "Bulta", qty: 1 }]
      }
    ]
  });

  const legacy = parseHotImport(legacyText);
  assert.equal(legacy.ok, true);
  assert.equal(legacy.sets.length, 1);
  assert.deepEqual(legacy.sections, []);
  assert.deepEqual(legacy.warnings, []);
});

test("mergeHotStates apvieno sadaļas pēc nosaukuma, pāradresē sectionId un izlaiž tukšas sadaļas", () => {
  const local = normalizeHotState(
    {
      sections: [{ id: "loc-s1", name: "HF TOP" }],
      sets: [
        {
          id: "set-1",
          name: "Komplekts A",
          items: [{ code: "AB-100", name: "Bulta", qty: 1 }],
          sectionId: "loc-s1"
        }
      ]
    },
    { ensureId: true, ensureCreatedAt: true }
  );

  const incoming = normalizeHotState(
    {
      sections: [
        { id: "rem-s1", name: "hf top" },
        { id: "rem-s2", name: "Tandem" }
      ],
      sets: [
        {
          id: "set-2",
          name: "Komplekts B",
          items: [{ code: "CD-200", name: "Uzgrieznis", qty: 2 }],
          sectionId: "rem-s1"
        }
      ]
    },
    { ensureId: true, ensureCreatedAt: true }
  );

  const merged = mergeHotStates(local, incoming, "merge");
  const mergedSections = merged.sections || [];
  assert.equal(mergedSections.length, 2, "vienādas sadaļas bez reģistra jāapvieno");

  const hfTop = mergedSections.filter((s) => s.name.toLowerCase() === "hf top");
  assert.equal(hfTop.length, 1);

  const setA = merged.sets.find((s) => s.name === "Komplektas A" || s.name === "Komplekts A");
  const setB = merged.sets.find((s) => s.name === "Komplekts B");
  assert.ok(setA && setB);
  assert.equal(setA.sectionId, hfTop[0].id);
  assert.equal(setB.sectionId, hfTop[0].id, "importētā komplekta sectionId jāpāradresē uz lokālo sadaļu");

  const replaced = mergeHotStates(local, incoming, "replace");
  assert.deepEqual(
    replaced.sets.map((s) => s.name),
    ["Komplekts B"]
  );
  assert.ok((replaced.sections || []).length >= 1);

  const plain = mergeHotStates(
    normalizeHotState(
      { sets: [{ id: "set-1", name: "Komplekts A", items: [{ code: "AB-100", name: "Bulta", qty: 1 }] }] },
      { ensureId: true, ensureCreatedAt: true }
    ),
    normalizeHotState(
      { sets: [{ id: "set-2", name: "Komplekts B", items: [{ code: "CD-200", name: "Uzgrieznis", qty: 2 }] }] },
      { ensureId: true, ensureCreatedAt: true }
    ),
    "merge"
  );
  assert.equal(plain.sets.length, 2);
  assert.ok(!("sections" in plain), "sections atslēga jāizlaiž, ja sadaļu nav");
});
