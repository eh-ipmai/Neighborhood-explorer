import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { buildSnesSpriteAtlas } from "../src/tileset.js";
import { getBiomeConfig } from "../src/biomes.js";

function createCountingMockDocument() {
  return {
    createElement: () => {
      const fills = [];
      const canvas = {
        width: 0,
        height: 0,
        __fills: fills,
        getContext: () => ({
          imageSmoothingEnabled: false,
          fillStyle: "",
          strokeStyle: "",
          globalAlpha: 1,
          font: "",
          textAlign: "",
          textBaseline: "",
          fillRect(x, y, w, h) {
            fills.push({ x, y, w, h, color: this.fillStyle });
          },
          clearRect() {},
          fillText() {},
          save() {},
          restore() {},
          translate() {},
          scale() {},
          rotate() {},
          beginPath() {},
          arc() {},
          ellipse() {},
          fill() {},
          stroke() {},
          moveTo() {},
          lineTo() {},
          closePath() {},
          drawImage() {},
        }),
      };
      return canvas;
    },
  };
}

test("all 12 park athletic & playground props are upgraded to 2x HD 32-bit sprites with animated swing frames", () => {
  const prevDoc = globalThis.document;
  globalThis.document = createCountingMockDocument();
  try {
    const sprites = buildSnesSpriteAtlas();
    const expectedDims = {
      hoop_left: [32, 52],
      hoop_right: [32, 52],
      hoop_top: [44, 52],
      soccer_goal_left: [32, 56],
      soccer_goal_right: [32, 56],
      tennis_net: [28, 68],
      volleyball_net: [32, 72],
      hockey_goal_left: [28, 44],
      hockey_goal_right: [28, 44],
      baseball_backstop: [80, 36],
      swing_set: [56, 44],
      swing_set_0: [56, 44],
      swing_set_1: [56, 44],
      swing_set_2: [56, 44],
      swing_set_3: [56, 44],
      park_slide: [40, 40],
    };

    for (const [key, [w, h]] of Object.entries(expectedDims)) {
      const spr = sprites[key];
      assert.ok(spr, `missing 2x HD park prop sprite: ${key}`);
      assert.equal(spr.width, w, `${key} width should be ${w}px native`);
      assert.equal(spr.height, h, `${key} height should be ${h}px native`);
      assert.equal(spr.__pixelScale, 0.5, `${key} must be tagged with __pixelScale = 0.5`);
      assert.ok(spr.__fills.length > 20, `${key} should render detailed 32-bit pixels`);
    }

    // Confirm animated swing set frames actually differ between sway poses
    const sig0 = JSON.stringify(sprites.swing_set_0.__fills.slice(-20));
    const sig1 = JSON.stringify(sprites.swing_set_1.__fills.slice(-20));
    const sig3 = JSON.stringify(sprites.swing_set_3.__fills.slice(-20));
    assert.notEqual(sig0, sig1, "swing_set_1 should sway away from resting swing_set_0");
    assert.notEqual(sig1, sig3, "swing_set_1 and swing_set_3 should sway in opposite directions");
  } finally {
    globalThis.document = prevDoc;
  }
});

test("4-frame flowing water, swaying shore reeds, flickering street lamps, and 2x HD ambient/VFX sprites build cleanly across biomes", () => {
  const prevDoc = globalThis.document;
  globalThis.document = createCountingMockDocument();
  try {
    const biomes = [
      getBiomeConfig({ meta: { preset: "newton", season: "fall" } }),
      getBiomeConfig({ meta: { biome: "alpine", season: "winter", countryCode: "CH" }, origin: { lat: 46.5, lon: 7.9 } }),
      getBiomeConfig({ meta: { biome: "israel_jerusalem", season: "spring", countryCode: "IL" }, origin: { lat: 31.78, lon: 35.22 } }),
      getBiomeConfig({ meta: { biome: "tropical_coastal", season: "summer", countryCode: "US" }, origin: { lat: 25.79, lon: -80.13 } }),
    ];

    const birdSignatures = new Set();

    for (const biome of biomes) {
      const sprites = buildSnesSpriteAtlas(biome.paletteKey, biome);

      // 4-frame flowing water
      for (let f = 0; f < 4; f++) {
        for (const base of ["water_deep", "water", "water_shallow"]) {
          const key = `${base}_${f}`;
          assert.ok(sprites[key], `${biome.id}: missing ${key}`);
          assert.equal(sprites[key].__pixelScale, 0.5, `${key} should be 2x HD`);
          assert.equal(sprites[key].width, 32);
          assert.equal(sprites[key].height, 32);
        }
      }
      assert.notEqual(
        JSON.stringify(sprites.water_deep_0.__fills),
        JSON.stringify(sprites.water_deep_2.__fills),
        "4-frame water should animate smoothly across frames"
      );

      // 2-frame swaying reeds & flickering street lamps
      for (let f = 0; f < 2; f++) {
        assert.ok(sprites[`shore_reed_${f}`], `${biome.id}: missing shore_reed_${f}`);
        assert.equal(sprites[`shore_reed_${f}`].__pixelScale, 0.5);
        assert.ok(sprites[`street_lamp_${f}`], `${biome.id}: missing street_lamp_${f}`);
        assert.equal(sprites[`street_lamp_${f}`].__pixelScale, 0.5);
      }
      assert.ok(sprites.shore_reed && sprites.street_lamp, "legacy aliases must remain intact");
      assert.notEqual(
        JSON.stringify(sprites.shore_reed_0.__fills),
        JSON.stringify(sprites.shore_reed_1.__fills),
        "shore reeds should sway between frame 0 and 1"
      );
      assert.notEqual(
        JSON.stringify(sprites.street_lamp_0.__fills),
        JSON.stringify(sprites.street_lamp_1.__fills),
        "street lamps should subtly flicker between frame 0 and 1"
      );

      // New 2x HD ambient life & VFX sprites
      const fxKeys = [
        "fx_smoke_0",
        "fx_smoke_1",
        "fx_smoke_2",
        "fx_bird_0",
        "fx_bird_1",
        "fx_butterfly_0",
        "fx_butterfly_1",
        "fx_firefly_0",
        "fx_firefly_1",
        "fx_splash_0",
        "fx_splash_1",
        "fx_headlight_e",
        "fx_headlight_w",
        "fx_headlight_s",
        "fx_headlight_n",
        "fx_headlight_h",
        "fx_headlight_v",
        "fx_taillight",
        "fx_sheikah_rune",
        "fx_dizzy_star",
      ];
      for (const k of fxKeys) {
        assert.ok(sprites[k], `${biome.id}: missing ${k}`);
        assert.equal(sprites[k].__pixelScale, 0.5, `${k} must be 2x HD`);
        assert.ok(sprites[k].__fills.length > 0, `${k} must draw pixels`);
      }

      // Bird wings must flap between frame 0 and frame 1
      assert.notEqual(
        JSON.stringify(sprites.fx_bird_0.__fills),
        JSON.stringify(sprites.fx_bird_1.__fills),
        "fx_bird should flap wings between frames"
      );

      birdSignatures.add(JSON.stringify(sprites.fx_bird_0.__fills.map((f) => f.color)));
    }

    // Confirm bird palettes adapt across winter cardinal, coastal gull, and temperate robin!
    assert.ok(birdSignatures.size >= 3, "overhead birds should adapt plumage colors across biomes/seasons");
  } finally {
    globalThis.document = prevDoc;
  }
});

test("visual and animation modules stay 100% free of WebGL-only APIs outside src/renderer.js", () => {
  for (const rel of ["src/world32bit.js", "src/main.js"]) {
    const content = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
    assert.ok(!/getContext\(["']webgl/.test(content), `${rel} must not invoke WebGL directly`);
    assert.ok(!/\bWebGLRenderingContext\b/.test(content), `${rel} must stay renderer-agnostic`);
  }
});
