import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  TILE_IDS,
  rasterizeOsmData,
  enrichWorldMap,
} from "../src/generator/rasterizer.js";
import {
  getNavigationSubgrid,
  computeBuildingCollisionRectPx,
} from "../src/subgrid.js";
import { createMapCollider, DEFAULT_HITBOX } from "../src/player.js";
import { createSafetySystem } from "../src/safety.js";
import { extractVectorRoadsFromOsm } from "../src/vector_roads.js";
import { getBiomeConfig, resolveCountryFlag } from "../src/biomes.js";
import { bakeSnesBuildingCanvas } from "../src/tileset.js";

function loadNewtonWorldMap() {
  const p = path.resolve(process.cwd(), "data", "world_map.json");
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

test("QC Walkability: live Newton Centre map has zero orphan BUILDING_WALL tiles and zero invisible walls outside rendered buildings", () => {
  const wm = loadNewtonWorldMap();
  const { width, height } = wm.dimensions;
  const base = wm.layers.base;
  const tileSize = wm.tileSize || 16;

  // 1. Zero orphan BUILDING_WALL (5) tiles in base layer
  const tileCovered = new Uint8Array(width * height);
  for (const b of wm.buildings || []) {
    if (!b.bounds) continue;
    for (let y = b.bounds.minY; y <= b.bounds.maxY; y++) {
      for (let x = b.bounds.minX; x <= b.bounds.maxX; x++) {
        if (x >= 0 && y >= 0 && x < width && y < height) {
          tileCovered[y * width + x] = 1;
        }
      }
    }
  }
  let orphanWalls = 0;
  for (let i = 0; i < base.length; i++) {
    if (base[i] === TILE_IDS.BUILDING_WALL && tileCovered[i] === 0) orphanWalls++;
  }
  assert.equal(orphanWalls, 0, "Committed world_map.json must have 0 orphan BUILDING_WALL tiles");

  // 2. On the 4px subgrid, EVERY solid TILE_WALL sub-cell must lie inside a rendered building's visual rect!
  const sg = getNavigationSubgrid(wm);
  const subCovered = new Uint8Array(sg.subW * sg.subH);
  for (const b of wm.buildings || []) {
    if (!b.bounds) continue;
    const rect = computeBuildingCollisionRectPx(b, tileSize);
    const sx0 = Math.max(0, Math.floor(rect.left / sg.subCellSize));
    const sx1 = Math.min(sg.subW - 1, Math.ceil(rect.right / sg.subCellSize) - 1);
    const sy0 = Math.max(0, Math.floor(rect.top / sg.subCellSize));
    const sy1 = Math.min(sg.subH - 1, Math.ceil(rect.bottom / sg.subCellSize) - 1);
    for (let sy = sy0; sy <= sy1; sy++) {
      const off = sy * sg.subW;
      for (let sx = sx0; sx <= sx1; sx++) {
        subCovered[off + sx] = 1;
      }
    }
  }

  let invisibleWallSubcells = 0;
  for (let i = 0; i < sg.collision.length; i++) {
    if (sg.collision[i] === 1 && sg.surface[i] === TILE_IDS.BUILDING_WALL && subCovered[i] === 0) {
      invisibleWallSubcells++;
    }
  }
  assert.equal(
    invisibleWallSubcells,
    0,
    "Every solid wall sub-cell must belong to a visible rendered building sprite"
  );

  // 3. Vector road centerlines crossing water (bridges) must never be blocked by underlying water collision
  let blockedBridgeWater = 0;
  for (const r of wm.vectorRoads?.roads || []) {
    const pts = r.pts || [];
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const ax = pts[i] * sg.div;
      const ay = pts[i + 1] * sg.div;
      const bx = pts[i + 2] * sg.div;
      const by = pts[i + 3] * sg.div;
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay)));
      for (let s = 0; s <= steps; s++) {
        const sx = Math.floor(ax + (bx - ax) * (s / steps));
        const sy = Math.floor(ay + (by - ay) * (s / steps));
        if (sx < 0 || sy < 0 || sx >= sg.subW || sy >= sg.subH) continue;
        const idx = sy * sg.subW + sx;
        if (sg.collision[idx] === 1 && sg.surface[idx] === TILE_IDS.WATER) {
          blockedBridgeWater++;
        }
      }
    }
  }
  assert.equal(blockedBridgeWater, 0, "Zero road/bridge sub-cells may be blocked by underlying water");
});

test("QC Walkability: wide/tall buildings (Paris/apartments/schools) allow walking through empty yard grass outside capped visual sprite", () => {
  const width = 40;
  const height = 40;
  const base = new Array(width * height).fill(TILE_IDS.GRASS);
  const collision = new Array(width * height).fill(0);

  // A 14x8 tile apartment block (224x128px bounds), whose visual sprite caps at 96x78px centered horizontally & anchored at bottom
  const wideBuilding = {
    id: "paris_block_1",
    kind: "apartments",
    name: "Grand Haussmann Block",
    bounds: { minX: 10, minY: 10, maxX: 23, maxY: 17 },
  };
  for (let y = 10; y <= 17; y++) {
    for (let x = 10; x <= 23; x++) {
      base[y * width + x] = TILE_IDS.BUILDING_WALL;
      collision[y * width + x] = 1;
    }
  }
  // Also sprinkle an orphan BUILDING_WALL tile at (5, 5) to verify runtime protection for legacy cached packs!
  base[5 * width + 5] = TILE_IDS.BUILDING_WALL;
  collision[5 * width + 5] = 1;

  const wm = {
    tileSize: 16,
    dimensions: { width, height },
    legend: { "0": "grass", "5": "building_wall", "6": "water" },
    layers: { base, collision },
    buildings: [wideBuilding],
  };

  const collider = createMapCollider(wm);
  const rect = computeBuildingCollisionRectPx(wideBuilding, 16);

  // Inside the visible building center MUST be solid
  const centerX = (rect.left + rect.right) / 2;
  const centerY = (rect.top + rect.bottom) / 2;
  assert.equal(collider.isBoxBlocked(centerX, centerY, DEFAULT_HITBOX), true, "Visible building core must be solid");

  // Empty grass to the far left of the capped sprite (inside tile x=10, y=15) MUST be walkable!
  assert.equal(
    collider.isBoxBlocked(10 * 16 + 8, 15 * 16 + 8, DEFAULT_HITBOX),
    false,
    "Empty yard grass left of capped building sprite must be walkable"
  );

  // Empty grass to the far right (tile x=23, y=15) MUST be walkable!
  assert.equal(
    collider.isBoxBlocked(23 * 16 + 8, 15 * 16 + 8, DEFAULT_HITBOX),
    false,
    "Empty yard grass right of capped building sprite must be walkable"
  );

  // Empty grass north of the capped roof (tile x=17, y=10) MUST be walkable!
  assert.equal(
    collider.isBoxBlocked(17 * 16 + 8, 10 * 16 + 8, DEFAULT_HITBOX),
    false,
    "Empty yard grass north of capped building sprite must be walkable"
  );

  // Legacy orphan wall tile at (5, 5) MUST be walkable at runtime!
  assert.equal(
    collider.isBoxBlocked(5 * 16 + 8, 5 * 16 + 8, DEFAULT_HITBOX),
    false,
    "Orphan BUILDING_WALL tile in legacy saved packs must never create an invisible wall"
  );
});

test("QC Walkability: Old City diagonal city_wall renders visibly in segments, gates stay open, bridges cross water, and culverts/tunnels stay underground", () => {
  const origin = { lat: 31.7767, lon: 35.23 };
  const dLat = 6 / 111320;
  const dLon = 6 / (111320 * Math.cos((origin.lat * Math.PI) / 180));
  const elements = [];
  const pt = (id, tx, ty) =>
    elements.push({
      type: "node",
      id,
      lat: origin.lat - (ty - 32) * dLat,
      lon: origin.lon + (tx - 32) * dLon,
    });

  // Main surface street E-W at y=32 crossing both the Old City wall (gate!) and a river (bridge!)
  pt(1, 4, 32);
  pt(2, 60, 32);
  elements.push({
    type: "way",
    id: 100,
    nodes: [1, 2],
    tags: { highway: "residential", name: "Jaffa Gate Road", bridge: "yes" },
  });

  // River N-S at x=42..46 (crossed by the bridge at y=32)
  pt(10, 42, 6);
  pt(11, 46, 6);
  pt(12, 46, 58);
  pt(13, 42, 58);
  elements.push({ type: "way", id: 101, nodes: [10, 11, 12, 13, 10], tags: { natural: "water" } });

  // Diagonal Old City stone wall crossing near Jaffa Gate Road
  pt(20, 10, 14);
  pt(21, 24, 32);
  pt(22, 10, 50);
  elements.push({
    type: "way",
    id: 102,
    nodes: [20, 21, 22],
    tags: { barrier: "city_wall", name: "Old City Wall" },
  });

  // Buried underground stream culvert (must NOT become solid surface water!)
  pt(30, 52, 10);
  pt(31, 52, 26);
  elements.push({
    type: "way",
    id: 103,
    nodes: [30, 31],
    tags: { waterway: "stream", tunnel: "culvert" },
  });

  // Underground highway tunnel running beneath surface grass (must NOT spawn surface road/median!)
  pt(40, 8, 54);
  pt(41, 56, 54);
  elements.push({
    type: "way",
    id: 104,
    nodes: [40, 41],
    tags: { highway: "motorway", tunnel: "yes", layer: "-1", name: "Underground Bypass" },
  });

  const wm = enrichWorldMap(
    rasterizeOsmData(elements, {
      width: 64,
      height: 64,
      scaleMetersPerTile: 6,
      origin: { lat: origin.lat, lon: origin.lon, name: "Home Base" },
      mapCenter: origin,
      meta: { preset: "generic", quirks: ["jerusalem_old_city"] },
    })
  );

  const { width, height } = wm.dimensions;
  const base = wm.layers.base;

  // 1. City wall rampart segments must be preserved visibly in buildings[] (never dropped into invisible walls!)
  const cityWalls = wm.buildings.filter((b) => b.kind === "city_wall");
  assert.ok(cityWalls.length >= 2, `Expected visible segmented city_wall buildings, got ${cityWalls.length}`);

  // 2. Zero orphan BUILDING_WALL tiles across entire map
  const covered = new Uint8Array(width * height);
  for (const b of wm.buildings) {
    for (let y = b.bounds.minY; y <= b.bounds.maxY; y++) {
      for (let x = b.bounds.minX; x <= b.bounds.maxX; x++) {
        covered[y * width + x] = 1;
      }
    }
  }
  let orphans = 0;
  for (let i = 0; i < base.length; i++) {
    if (base[i] === TILE_IDS.BUILDING_WALL && covered[i] === 0) orphans++;
  }
  assert.equal(orphans, 0, "Zero orphan wall tiles should exist on Old City map");

  // 3. Bridge across the river at (x=44, y=32) must be walkable on the 4px subgrid!
  const collider = createMapCollider(wm);
  assert.equal(
    collider.isBoxBlocked(44 * 16 + 8, 32 * 16 + 8, DEFAULT_HITBOX),
    false,
    "Paved bridge road crossing river must NOT be blocked by underlying water collision"
  );
  // Open river water well off the bridge (x=44, y=14) MUST still be solid without wetsuit!
  assert.equal(
    collider.isBoxBlocked(44 * 16 + 8, 14 * 16 + 8, DEFAULT_HITBOX),
    true,
    "Open water away from the bridge must stay solid until wetsuit is unlocked"
  );

  // 4. City gate road passing through the wall at (x=24, y=32) must be open and walkable!
  assert.equal(
    collider.isBoxBlocked(24 * 16 + 8, 32 * 16 + 8, DEFAULT_HITBOX),
    false,
    "Road passing through Old City gate must remain open and walkable"
  );

  // 5. Buried culvert at x=52, y=12..24 must NOT produce solid water tiles
  let culvertWater = 0;
  for (let y = 12; y <= 24; y++) {
    if (base[y * width + 52] === TILE_IDS.WATER) culvertWater++;
  }
  assert.equal(culvertWater, 0, "Underground culvert stream must not create surface water");

  // 6. Underground highway tunnel at y=54 must NOT be extracted into vectorRoads
  assert.equal(
    wm.vectorRoads.roads.some((r) => r.name === "Underground Bypass"),
    false,
    "Underground tunnel=yes highways must not appear as surface roads"
  );
});

test("QC Walkability: left-hand traffic extracts dual-carriageway medians on the right side and safety system detects map boundary bumps", () => {
  const origin = { lat: 51.5074, lon: -0.1278 };
  const dLat = 6 / 111320;
  const dLon = 6 / (111320 * Math.cos((origin.lat * Math.PI) / 180));
  const elements = [];
  const pt = (id, tx, ty) =>
    elements.push({
      type: "node",
      id,
      lat: origin.lat - (ty - 32) * dLat,
      lon: origin.lon + (tx - 32) * dLon,
    });

  // Left-hand traffic (UK): Eastbound carriageway is NORTH (y=30), Westbound is SOUTH (y=32) -> median sits to the RIGHT of travel!
  pt(1, 5, 30);
  pt(2, 55, 30);
  pt(3, 55, 32);
  pt(4, 5, 32);
  elements.push({ type: "way", id: 201, nodes: [1, 2], tags: { highway: "trunk", oneway: "yes", lanes: "2" } });
  elements.push({ type: "way", id: 202, nodes: [3, 4], tags: { highway: "trunk", oneway: "yes", lanes: "2" } });

  const vrLeft = extractVectorRoadsFromOsm(elements, {
    width: 64,
    height: 64,
    origin,
    scaleMetersPerTile: 6,
    drivingSide: "left",
  });
  assert.ok(vrLeft.medians.length >= 1, "Left-hand dual carriageway should detect its central median");

  // Boundary feedback check in createRoadAwareBlocker
  const wm = {
    tileSize: 16,
    dimensions: { width: 10, height: 10 },
    legend: { "0": "grass" },
    layers: { base: new Array(100).fill(0), collision: new Array(100).fill(0) },
  };
  const collider = createMapCollider(wm);
  const safety = createSafetySystem(wm);
  const blocker = safety.createRoadAwareBlocker(
    (nx, ny, hb) => collider.isBoxBlocked(nx, ny, hb),
    10,
    80,
    true,
    DEFAULT_HITBOX
  );
  assert.equal(blocker.isBoxBlocked(2, 80, DEFAULT_HITBOX), true);
  assert.equal(blocker.wasBlockedByBoundary(), true, "Bumping the map boundary must set wasBlockedByBoundary()");
});

test("Country flags adapt automatically to neighborhood countryCode and biome across Schools, City Halls, Post Offices & Civic Halls", () => {
  // Direct country code resolution
  assert.equal(resolveCountryFlag("us").layout, "us_stars");
  assert.equal(resolveCountryFlag("il").layout, "israel");
  assert.equal(resolveCountryFlag("fr").layout, "v_tricolor");
  assert.equal(resolveCountryFlag("fr").c1, "#0055a4");
  assert.equal(resolveCountryFlag("it").c1, "#009246");
  assert.equal(resolveCountryFlag("gb").layout, "union_jack");
  assert.equal(resolveCountryFlag("jp").layout, "japan");
  assert.equal(resolveCountryFlag("kr").layout, "south_korea");
  assert.equal(resolveCountryFlag("no").layout, "nordic_cross");
  assert.equal(resolveCountryFlag("is").layout, "nordic_cross");
  assert.equal(resolveCountryFlag("ch").layout, "swiss_cross");
  assert.equal(resolveCountryFlag("ca").layout, "canada");
  assert.equal(resolveCountryFlag("br").layout, "brazil");
  assert.equal(resolveCountryFlag("de").layout, "h_tricolor");

  // Biome fallback when countryCode is omitted
  assert.equal(resolveCountryFlag("", { id: "israel_jerusalem" }).id, "il");
  assert.equal(resolveCountryFlag("", { id: "east_asian_urban" }).id, "jp");
  assert.equal(resolveCountryFlag("", { id: "tundra" }).id, "is");
  assert.equal(resolveCountryFlag("", { id: "alpine" }).id, "ch");
  assert.equal(resolveCountryFlag("", { id: "european_historic" }).id, "eu");
  assert.equal(resolveCountryFlag("", { id: "new_england_autumn" }).id, "us");

  // getBiomeConfig threads worldMap.meta.countryCode onto biomeConfig automatically
  const parisBiome = getBiomeConfig({
    origin: { lat: 48.86, lon: 2.34 },
    meta: { countryCode: "fr", townName: "Paris, France" },
  });
  assert.equal(parisBiome.countryCode, "fr");
  assert.equal(resolveCountryFlag("", parisBiome).id, "fr");

  const osloBiome = getBiomeConfig({
    origin: { lat: 59.91, lon: 10.75 },
    meta: { countryCode: "no", townName: "Oslo, Norway" },
  });
  assert.equal(osloBiome.countryCode, "no");
  assert.equal(resolveCountryFlag("", osloBiome).id, "no");

  // Baking City Hall / School / Post Office / Civic Hall across different countries renders distinct country flag pixels
  const prevDocument = globalThis.document;
  const drawnColors = new Set();
  globalThis.document = {
    createElement() {
      return {
        width: 0,
        height: 0,
        getContext() {
          const ctx = {
            fillStyle: "",
            strokeStyle: "",
            lineWidth: 1,
            font: "",
            textAlign: "left",
            textBaseline: "alphabetic",
            globalAlpha: 1,
            imageSmoothingEnabled: false,
            fillRect() {
              if (this.fillStyle) drawnColors.add(String(this.fillStyle).toLowerCase());
            },
            strokeRect() {},
            clearRect() {},
            fillText() {},
            measureText(t) { return { width: String(t || "").length * 6 }; },
            beginPath() {},
            moveTo() {},
            lineTo() {},
            closePath() {},
            arc() {},
            ellipse() {},
            quadraticCurveTo() {},
            fill() {
              if (this.fillStyle) drawnColors.add(String(this.fillStyle).toLowerCase());
            },
            stroke() {},
            save() {},
            restore() {},
            translate() {},
            rotate() {},
            scale() {},
            setLineDash() {},
            drawImage() {},
          };
          return ctx;
        },
      };
    },
  };
  try {
    const sampleBuilding = {
      id: "test_city_hall",
      kind: "city_hall",
      name: "Town Hall",
      bounds: { minX: 10, minY: 10, maxX: 14, maxY: 13 },
    };
    for (const kind of ["city_hall", "school", "post_office", "civic"]) {
      for (const cc of ["us", "il", "fr", "gb", "jp", "no", "ca", "br", "kr", "ch", "de", "es"]) {
        drawnColors.clear();
        const cfg = getBiomeConfig({ origin: { lat: 48.86, lon: 2.34 }, meta: { countryCode: cc } });
        const baked = bakeSnesBuildingCanvas({ ...sampleBuilding, kind }, 32, {}, cfg);
        assert.ok(baked.canvas.width > 0 && baked.canvas.height > 0, `Baked ${kind} for ${cc}`);
        if (cc === "il") assert.ok(drawnColors.has("#0038b8"), `${kind} in Israel should draw Israeli blue flag stripe`);
        if (cc === "fr") assert.ok(drawnColors.has("#0055a4") && drawnColors.has("#ef4135"), `${kind} in France should draw Tricolore`);
        if (cc === "jp") assert.ok(drawnColors.has("#bc002d"), `${kind} in Japan should draw crimson sun disc`);
        if (cc === "br") assert.ok(drawnColors.has("#009c3b") && drawnColors.has("#ffdf00"), `${kind} in Brazil should draw green/gold flag`);
        if (cc === "no") assert.ok(drawnColors.has("#ba0c2f") && drawnColors.has("#00205b"), `${kind} in Norway should draw Nordic cross`);
      }
    }
  } finally {
    globalThis.document = prevDocument;
  }
});
