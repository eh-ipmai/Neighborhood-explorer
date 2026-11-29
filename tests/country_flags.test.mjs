import test from "node:test";
import assert from "node:assert/strict";

import {
  BIOME_PRESETS,
  COUNTRY_FLAGS,
  SEASONS,
  applySeasonToBiomeConfig,
  getBiomeConfig,
  resolveCountryFlag,
} from "../src/biomes.js";
import { bakeSnesBuildingCanvas, drawFlagpole } from "../src/tileset.js";

function createMockCtx() {
  const calls = [];
  return {
    calls,
    ctx: {
      imageSmoothingEnabled: false,
      fillStyle: "",
      fillRect(x, y, w, h) {
        calls.push([x, y, w, h, this.fillStyle]);
      },
      beginPath() {},
      ellipse() {},
      fill() {},
      save() {},
      restore() {},
      translate() {},
      scale() {},
      drawImage() {},
    },
  };
}

function installMockCanvasDom() {
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement(tag) {
      if (tag !== "canvas") return {};
      const { calls, ctx } = createMockCtx();
      return {
        width: 0,
        height: 0,
        _calls: calls,
        getContext() {
          return ctx;
        },
      };
    },
  };
  return () => {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  };
}

test("resolveCountryFlag resolves ISO codes, aliases, biomeConfig.countryCode, and regional biome fallbacks", () => {
  // Explicit country codes (case-insensitive & trimmed)
  assert.equal(resolveCountryFlag("US").id, "us");
  assert.equal(resolveCountryFlag(" il ").id, "il");
  assert.equal(resolveCountryFlag("FR").id, "fr");
  assert.equal(resolveCountryFlag("jp").id, "jp");
  assert.equal(resolveCountryFlag("uk").id, "gb");
  assert.equal(resolveCountryFlag("GB").id, "gb");

  // Explicit countryCode overrides biome fallback
  assert.equal(resolveCountryFlag("fr", BIOME_PRESETS.european_historic).id, "fr");
  assert.equal(resolveCountryFlag("kr", BIOME_PRESETS.east_asian_urban).id, "kr");
  assert.equal(resolveCountryFlag("no", BIOME_PRESETS.tundra).id, "no");

  // Falls back to biomeConfig.countryCode when explicit countryCode is empty
  assert.equal(resolveCountryFlag("", { ...BIOME_PRESETS.european_historic, countryCode: "de" }).id, "de");
  assert.equal(resolveCountryFlag("", { ...BIOME_PRESETS.temperate_green, countryCode: "ca" }).id, "ca");

  // Regional biome fallbacks when no countryCode is provided
  assert.equal(resolveCountryFlag("", BIOME_PRESETS.israel_jerusalem).id, "il");
  assert.equal(resolveCountryFlag("", BIOME_PRESETS.israel_coastal).id, "il");
  assert.equal(resolveCountryFlag("", BIOME_PRESETS.israel_galilee).id, "il");
  assert.equal(resolveCountryFlag("", BIOME_PRESETS.israel_desert).id, "il");
  assert.equal(resolveCountryFlag("", BIOME_PRESETS.east_asian_urban).id, "jp");
  assert.equal(resolveCountryFlag("", BIOME_PRESETS.tundra).id, "is");
  assert.equal(resolveCountryFlag("", BIOME_PRESETS.alpine).id, "ch");
  assert.equal(resolveCountryFlag("", BIOME_PRESETS.european_historic).id, "eu");
  assert.equal(resolveCountryFlag("", BIOME_PRESETS.new_england_autumn).id, "us");
  assert.equal(resolveCountryFlag("", null).id, "us");
  assert.equal(resolveCountryFlag("zz", null).id, "us");
});

test("getBiomeConfig attaches countryCode for Newton, Israel, and arbitrary countries across all 4 seasons", () => {
  // Newton default -> "us"
  const newtonCfg = getBiomeConfig({
    origin: { lat: 42.3192, lon: -71.1927 },
    meta: { preset: "newton", townName: "Newton Centre" },
  });
  assert.equal(newtonCfg.countryCode, "us");
  assert.equal(resolveCountryFlag("", newtonCfg).id, "us");

  // Israel coords without explicit countryCode -> "il"
  const jerusalemCfg = getBiomeConfig({
    origin: { lat: 31.7634, lon: 35.2179 },
    meta: { preset: "generic", townName: "Jerusalem, Israel" },
  });
  assert.equal(jerusalemCfg.countryCode, "il");
  assert.equal(resolveCountryFlag("", jerusalemCfg).id, "il");

  // Explicit countryCode survives all 4 seasons in both getBiomeConfig and applySeasonToBiomeConfig
  for (const season of Object.keys(SEASONS)) {
    const parisCfg = getBiomeConfig({
      origin: { lat: 48.8566, lon: 2.3522 },
      meta: { preset: "generic", townName: "Paris, France", countryCode: "FR", season },
    });
    assert.equal(parisCfg.countryCode, "fr", `Expected countryCode "fr" in ${season}`);
    assert.equal(resolveCountryFlag("", parisCfg).id, "fr");

    const reSeasonal = applySeasonToBiomeConfig(parisCfg, "winter");
    assert.equal(reSeasonal.countryCode, "fr", "applySeasonToBiomeConfig should preserve countryCode");
  }
});

test("drawFlagpole renders every COUNTRY_FLAGS entry strictly inside flag bounds at both 1x and 2x HD", () => {
  const supportedLayouts = new Set([
    "us_stars",
    "israel",
    "v_tricolor",
    "canada",
    "h_tricolor",
    "spain",
    "bicolor",
    "nordic_cross",
    "swiss_cross",
    "union_jack",
    "commonwealth_uk",
    "japan",
    "south_korea",
    "brazil",
    "greece",
    "crescent",
    "canton_stars",
    "chevron_bicolor",
    "chevron_stripes",
    "eu",
  ]);

  const entries = Object.entries(COUNTRY_FLAGS);
  assert.ok(entries.length >= 50, `Expected at least 50 country flags, found ${entries.length}`);

  for (const hd of [1, 2]) {
    const x = 40;
    const baseY = 120;
    const poleH = 60;
    const topY = baseY - poleH;
    const fw = 9 * hd;
    const fh = 6 * hd;
    const fx = x + hd;
    const fy = topY + hd;

    for (const [code, spec] of entries) {
      assert.ok(supportedLayouts.has(spec.layout), `Unsupported flag layout "${spec.layout}" for "${code}"`);

      const { calls, ctx } = createMockCtx();
      drawFlagpole(ctx, x, baseY, poleH, { countryCode: code, hd, O: "#291a18" });

      // First 7 calls are pedestal (2), shaft (2), finial (2), and flag outline (1).
      assert.ok(calls.length > 7, `Flag "${code}" (hd=${hd}) should draw flag interior pixels`);
      const interiorCalls = calls.slice(7);

      for (const [rx, ry, rw, rh, col] of interiorCalls) {
        assert.ok(rw > 0 && rh > 0, `Flag "${code}" (hd=${hd}) drew empty rect (${rw}x${rh})`);
        assert.ok(typeof col === "string" && col.length > 0, `Flag "${code}" (hd=${hd}) missing color`);
        assert.ok(
          rx >= fx && rx + rw <= fx + fw && ry >= fy && ry + rh <= fy + fh,
          `Flag "${code}" (layout=${spec.layout}, hd=${hd}) drew out of flag bounds [${fx},${fx + fw})x[${fy},${fy + fh}): rect (${rx},${ry},${rw},${rh})`
        );
      }
    }
  }
});

test("bakeSnesBuildingCanvas bakes distinct country flags without clipping on school, city_hall, post_office, and civic", () => {
  const cleanup = installMockCanvasDom();
  try {
    const institutionalBuildings = [
      { id: "b_school", kind: "school", name: "Central School", bounds: { minX: 4, minY: 4, maxX: 8, maxY: 7 } },
      { id: "b_city_hall", kind: "city_hall", name: "City Hall", bounds: { minX: 4, minY: 4, maxX: 8, maxY: 7 } },
      { id: "b_post", kind: "post_office", name: "Post Office", bounds: { minX: 4, minY: 4, maxX: 7, maxY: 6 } },
      { id: "b_civic", kind: "civic", name: "Town Civic Center", bounds: { minX: 4, minY: 4, maxX: 8, maxY: 7 } },
    ];

    const countryChecks = [
      { code: "us", biome: BIOME_PRESETS.new_england_autumn, expectedColors: ["#d9362e", "#1f3d7a"] },
      { code: "il", biome: BIOME_PRESETS.israel_jerusalem, expectedColors: ["#0038b8", "#ffffff"] },
      { code: "fr", biome: BIOME_PRESETS.european_historic, expectedColors: ["#0055a4", "#ef4135"] },
      { code: "gb", biome: BIOME_PRESETS.european_historic, expectedColors: ["#012169", "#c8102e"] },
      { code: "jp", biome: BIOME_PRESETS.east_asian_urban, expectedColors: ["#bc002d", "#ffffff"] },
      { code: "ca", biome: BIOME_PRESETS.temperate_green, expectedColors: ["#d80621", "#ffffff"] },
      { code: "no", biome: BIOME_PRESETS.tundra, expectedColors: ["#ba0c2f", "#00205b"] },
      { code: "br", biome: BIOME_PRESETS.tropical_coastal, expectedColors: ["#009c3b", "#ffdf00", "#002776"] },
    ];

    for (const tileSize of [16, 32]) {
      for (const building of institutionalBuildings) {
        const renderedColorSets = new Map();

        for (const { code, biome, expectedColors } of countryChecks) {
          const cfg = { ...biome, countryCode: code };
          const { canvas } = bakeSnesBuildingCanvas(building, tileSize, {}, cfg);
          assert.ok(canvas.width > 0 && canvas.height > 0);

          // Verify zero clipping: every fillRect stays strictly within [0, canvas.width] x [0, canvas.height]
          for (const [rx, ry, rw, rh] of canvas._calls) {
            assert.ok(
              rx >= 0 && ry >= 0 && rx + rw <= canvas.width && ry + rh <= canvas.height,
              `${building.kind} (${code}, tileSize=${tileSize}) clipped outside ${canvas.width}x${canvas.height}: rect (${rx},${ry},${rw},${rh})`
            );
          }

          const colors = new Set(canvas._calls.map((c) => c[4]));
          for (const expectedCol of expectedColors) {
            assert.ok(
              colors.has(expectedCol),
              `Expected ${building.kind} in "${code}" (tileSize=${tileSize}) to include flag color ${expectedCol}`
            );
          }
          renderedColorSets.set(code, [...colors].sort().join(","));
        }

        // Verify distinct countries produce visually distinct flag palettes on the same building
        assert.notEqual(renderedColorSets.get("us"), renderedColorSets.get("il"));
        assert.notEqual(renderedColorSets.get("fr"), renderedColorSets.get("gb"));
        assert.notEqual(renderedColorSets.get("jp"), renderedColorSets.get("br"));
      }
    }
  } finally {
    cleanup();
  }
});
