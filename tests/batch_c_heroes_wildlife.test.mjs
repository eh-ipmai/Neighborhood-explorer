import test from "node:test";
import assert from "node:assert/strict";

import {
  HERO_HAIR_STYLES,
  HERO_HAIR_COLORS,
  HERO_SKIN_TONES,
  HERO_HEADWEAR,
  DEFAULT_HERO_PROFILE,
  resolveHeroProfile,
  bakeSmb3HeroSprite,
  bakeSmb3HeroFanfareSprite,
  bake32BitStreetLifeSprites,
  PROTESTOR_BIOME_STYLES,
  resolveProtestorOutfitStyle,
} from "../src/characters.js";
import {
  buildStreetLife,
  updateStreetLife,
  checkStreetLifeContact,
  findNearbyStreetLife,
  findNearbySnackTarget,
  findNearbyCatchableDog,
  findNearbySwattableMosquito,
  tossSnackAtAnimal,
  interactWithStreetLife,
  bustCartoonBandit,
  performSwordAttack,
  performSiddurDispel,
  performNetCatch,
  performSwatterSwat,
  syncCaughtDogs,
  getRegionalStreetChants,
} from "../src/streetlife.js";
import { createQuestSystem } from "../src/quests.js";
import { upgradeItemsAndFxTo32Bit } from "../src/items32bit.js";
import { buildParkFeatures } from "../src/parks.js";
import { getNeighborhoodMeta } from "../src/neighborhood_meta.js";
import { BIOME_PRESETS, isMosquitoSeasonForBiome, applySeasonToBiomeConfig } from "../src/biomes.js";

function installMockCanvasDom() {
  if (typeof globalThis.document !== "undefined") return () => {};
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement(tag) {
      if (tag !== "canvas") return {};
      const calls = [];
      return {
        width: 0,
        height: 0,
        _calls: calls,
        getContext() {
          return {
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
            rotate() {},
            scale() {},
            drawImage() {},
          };
        },
      };
    },
  };
  return () => {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  };
}

function makeSyntheticParkMap({ biome = "israel_jerusalem", preset = "generic", season = "fall" } = {}) {
  const width = 48;
  const height = 48;
  const base = new Array(width * height).fill(0);
  const collision = new Array(width * height).fill(0);

  // Big park zone (rows 6..26, cols 6..36)
  for (let y = 6; y <= 26; y++) {
    for (let x = 6; x <= 36; x++) {
      base[y * width + x] = 11; // PARK
    }
  }
  // Road + sidewalk near spawn
  for (let x = 2; x < width - 2; x++) {
    base[34 * width + x] = 2;
    base[33 * width + x] = 1;
    base[35 * width + x] = 1;
  }

  return {
    tileSize: 16,
    scaleMetersPerTile: 6,
    dimensions: { width, height },
    origin: {
      lat: biome.startsWith("israel_") ? 31.7634 : 42.3192,
      lon: biome.startsWith("israel_") ? 35.2202 : -71.1927,
      name: "Home Base",
      spawnTile: { x: 24, y: 33 },
    },
    meta: {
      preset,
      biome,
      season,
      townName: biome.startsWith("israel_") ? "Jerusalem, Israel" : "Test Town",
      cityShort: biome.startsWith("israel_") ? "Jerusalem" : "TestTown",
      heroName: "Maya",
    },
    layers: { base, collision },
    buildings: [],
    streetZones: [],
  };
}

test("Hero Profile resolves cleanly, preserves Newton Liam default, and bakes custom styles + Soccer Kit", () => {
  assert.equal(Object.keys(HERO_HAIR_STYLES).length, 4);
  assert.equal(Object.keys(HERO_HAIR_COLORS).length, 5);
  assert.equal(Object.keys(HERO_SKIN_TONES).length, 4);
  assert.equal(Object.keys(HERO_HEADWEAR).length, 5);

  // Newton default keeps kippah + tzitzit
  const def = resolveHeroProfile(null);
  assert.deepEqual(def, DEFAULT_HERO_PROFILE);
  assert.equal(def.headwear, "kippah");
  assert.equal(def.tzitzit, true);

  // Custom ponytail + sun hat hero disables tzitzit by default
  const maya = resolveHeroProfile({
    hairStyle: "ponytail",
    hairColor: "dark_brown",
    skinTone: "tan",
    headwear: "sun_hat",
  });
  assert.equal(maya.hairStyle, "ponytail");
  assert.equal(maya.headwear, "sun_hat");
  assert.equal(maya.tzitzit, false);

  const cleanup = installMockCanvasDom();
  try {
    const sprNormal = bakeSmb3HeroSprite("down", 0, false, "polo", { heroProfile: maya });
    const sprSoccer = bakeSmb3HeroSprite("down", 0, false, "baseball", { heroProfile: maya, soccerKit: true });
    const sprFanfare = bakeSmb3HeroFanfareSprite("baseball", { heroProfile: maya, soccerKit: true });
    assert.equal(sprNormal.width, 48);
    assert.equal(sprSoccer.width, 48);
    assert.equal(sprFanfare.height, 56);
    // Verify Soccer Kit renders royal-blue jersey pixels (#245ca8) instead of Giants orange
    assert.ok(sprSoccer._calls.some((c) => c[4] === "#245ca8"), "Soccer kit should paint blue soccer stripes");

    const streetSprites = bake32BitStreetLifeSprites(["MORE FALAFEL!"], {
      biomeConfig: BIOME_PRESETS.israel_jerusalem,
      bikerChants: ["WATCH THE E-BIKE!"],
      heroName: "Maya",
      cityShort: "Jerusalem",
    });
    for (const species of ["parakeet", "hyrax", "arctic_fox", "red_fox", "roadrunner", "mosquito"]) {
      assert.ok(streetSprites[`${species}_right_0`], `missing ${species}_right_0`);
      assert.ok(streetSprites[`${species}_left_0`], `missing ${species}_left_0`);
      assert.ok(streetSprites[`${species}_alert_right`], `missing ${species}_alert_right`);
    }
    assert.ok(streetSprites.bubble_squawk);
    assert.ok(streetSprites.bubble_squeak);
    assert.ok(streetSprites.bubble_yip);
    assert.ok(streetSprites.bubble_meep);
    assert.ok(streetSprites.bubble_buzz);
    // Caper Mode 2x HD Cartoon Bandits & Friendly Patrol Officers
    for (const v of [0, 1]) {
      assert.ok(streetSprites[`bandit_${v}_right_0`], `missing bandit_${v}_right_0`);
      assert.ok(streetSprites[`bandit_${v}_left_0`], `missing bandit_${v}_left_0`);
      assert.ok(streetSprites[`bandit_${v}_alert_right`], `missing bandit_${v}_alert_right`);
    }
    assert.ok(streetSprites.patrol_officer_right_0);
    assert.ok(streetSprites.patrol_officer_left_0);
    assert.ok(streetSprites.patrol_officer_cheer_right);
    assert.ok(streetSprites.bubble_bandit_sneak);
    assert.ok(streetSprites.bubble_bandit_swipe);
    assert.ok(streetSprites.bubble_bandit_caught);
    assert.ok(streetSprites.bubble_police_patrol);
    assert.ok(streetSprites.bubble_police_cheer);
  } finally {
    cleanup();
  }
});

test("Regional wildlife, chants & park sports adapt cleanly across Israel, Coastal Beach, and Winter/Desert", () => {
  const jerusalemMap = makeSyntheticParkMap({ biome: "israel_jerusalem" });
  const jStreet = buildStreetLife(jerusalemMap);
  assert.equal(jStreet.turkeys.length, 0, "Jerusalem must have zero New England turkeys");
  const jKinds = new Set(jStreet.critters.map((c) => c.kind));
  assert.ok(
    jKinds.has("cat") || jKinds.has("parakeet") || jKinds.has("hyrax"),
    "Jerusalem should spawn regional cats/parakeets/hyraxes"
  );
  assert.ok(jStreet.localChants.includes("MORE FALAFEL!"));
  assert.ok(jStreet.bikerChants.includes("WATCH THE E-BIKE!"));

  const jParks = buildParkFeatures(jerusalemMap);
  assert.ok(
    jParks.fields.every((f) => f.kind !== "baseball_diamond"),
    "Jerusalem parks should not spawn US baseball diamonds"
  );
  assert.ok(
    jParks.fields.some((f) => f.kind === "soccer_field" || f.kind === "tennis_court"),
    "Jerusalem parks should feature soccer fields or tennis courts"
  );

  // Tel Aviv Coastal gets beach volleyball / soccer / tennis
  const telAvivMap = makeSyntheticParkMap({ biome: "israel_coastal" });
  const taParks = buildParkFeatures(telAvivMap);
  assert.ok(
    taParks.fields.some((f) => f.kind === "soccer_field" || f.kind === "beach_volleyball" || f.kind === "tennis_court"),
    "Tel Aviv coastal parks should include soccer, beach volleyball, or tennis"
  );

  // Winter New England parks turn into outdoor ice rinks!
  const winterMap = makeSyntheticParkMap({ biome: "new_england_autumn", season: "winter" });
  const winterParks = buildParkFeatures(winterMap);
  assert.ok(
    winterParks.fields.some((f) => f.kind === "ice_rink"),
    "Winter New England parks should feature outdoor ice rinks"
  );

  // Regional chants helper
  const desertChants = getRegionalStreetChants(BIOME_PRESETS.southwest_desert, "Austin", false);
  assert.ok(desertChants.protestChants.includes("MORE SHADE TREES!"));

  // Neighborhood meta resolves custom heroProfile cleanly
  jerusalemMap.meta.heroProfile = { hairStyle: "curly", hairColor: "black", skinTone: "tan", headwear: "cap" };
  const meta = getNeighborhoodMeta(jerusalemMap);
  assert.equal(meta.heroProfile.hairStyle, "curly");
  assert.equal(meta.heroProfile.headwear, "cap");
  assert.equal(meta.heroProfile.tzitzit, false);
});

test("Peaceful sidewalk protestors wear distinct biome-specific outfits, headwear & footwear across all 12 biomes", () => {
  assert.equal(resolveProtestorOutfitStyle(BIOME_PRESETS.new_england_autumn, "fall"), "new_england_autumn");
  assert.equal(resolveProtestorOutfitStyle(BIOME_PRESETS.new_england_autumn, "winter"), "winter_parka");
  assert.equal(resolveProtestorOutfitStyle(BIOME_PRESETS.tundra, "summer"), "winter_parka");
  assert.equal(resolveProtestorOutfitStyle(BIOME_PRESETS.european_historic, "fall"), "european_historic");
  assert.equal(resolveProtestorOutfitStyle(BIOME_PRESETS.european_historic, "winter"), "winter_parka");
  assert.equal(resolveProtestorOutfitStyle(BIOME_PRESETS.israel_jerusalem, "winter"), "israel_jerusalem");
  assert.equal(resolveProtestorOutfitStyle(BIOME_PRESETS.israel_coastal, "summer"), "israel_coastal");
  assert.equal(resolveProtestorOutfitStyle(BIOME_PRESETS.southwest_desert, "fall"), "desert");
  assert.equal(resolveProtestorOutfitStyle(BIOME_PRESETS.tropical_coastal, "summer"), "tropical_coastal");
  assert.equal(resolveProtestorOutfitStyle(BIOME_PRESETS.alpine, "fall"), "alpine");
  assert.equal(resolveProtestorOutfitStyle(BIOME_PRESETS.east_asian_urban, "spring"), "east_asian_urban");
  assert.equal(resolveProtestorOutfitStyle(BIOME_PRESETS.temperate_green, "summer"), "temperate_green");

  // Every biome preset maps to a valid PROTESTOR_BIOME_STYLES entry & bakes distinct 32-bit sprites!
  const cleanup = installMockCanvasDom();
  try {
    const signatures = new Set();
    for (const [biomeId, cfg] of Object.entries(BIOME_PRESETS)) {
      const styleKey = resolveProtestorOutfitStyle(cfg, "fall");
      assert.ok(PROTESTOR_BIOME_STYLES[styleKey], `Missing protestor outfit style for ${biomeId} -> ${styleKey}`);
      const sprites = bake32BitStreetLifeSprites(["READ MY SIGN!!"], { biomeConfig: cfg, season: "fall" });
      for (let v = 0; v < 3; v++) {
        for (const f of [0, 1]) {
          const rSpr = sprites[`protestor_${v}_right_${f}`];
          const lSpr = sprites[`protestor_${v}_left_${f}`];
          assert.equal(rSpr.width, 48, `${biomeId} protestor_${v}_right_${f} width`);
          assert.equal(rSpr.height, 64, `${biomeId} protestor_${v}_right_${f} height`);
          assert.ok(rSpr._calls.length > 100, `${biomeId} protestor should render rich 32-bit pixel art`);
          assert.ok(lSpr && lSpr.width === 48);
        }
      }
      // Fingerprint variant 0's rendered color palette + pixel count to verify biomes are visually distinct!
      const colors = [...new Set(sprites.protestor_0_right_0._calls.map((c) => c[4]))].sort().join(",");
      signatures.add(`${styleKey}:${colors}`);
    }
    assert.ok(signatures.size >= 10, `Expected 10 distinct biome protestor outfit styles, got ${signatures.size}`);
  } finally {
    cleanup();
  }
});

test("Buzzing mosquitoes spawn only in warmer climates & appropriate seasons, bite for 1 heart, and swat/flee cleanly", () => {
  // Tropical coast stays warm year-round (all 4 seasons)
  for (const s of ["spring", "summer", "fall", "winter"]) {
    assert.equal(isMosquitoSeasonForBiome(BIOME_PRESETS.tropical_coastal, s), true, `tropical_coastal in ${s}`);
  }
  // Israel coastal & Galilee: spring, summer, fall (not winter)
  for (const bId of ["israel_coastal", "israel_galilee"]) {
    assert.equal(isMosquitoSeasonForBiome(bId, "spring"), true);
    assert.equal(isMosquitoSeasonForBiome(bId, "summer"), true);
    assert.equal(isMosquitoSeasonForBiome(bId, "fall"), true);
    assert.equal(isMosquitoSeasonForBiome(bId, "winter"), false);
  }
  // Mid-Atlantic humid subtropical: spring & summer only
  assert.equal(isMosquitoSeasonForBiome("mid_atlantic_capital", "spring"), true);
  assert.equal(isMosquitoSeasonForBiome("mid_atlantic_capital", "summer"), true);
  assert.equal(isMosquitoSeasonForBiome("mid_atlantic_capital", "fall"), false);
  assert.equal(isMosquitoSeasonForBiome("mid_atlantic_capital", "winter"), false);
  // New England / Temperate / Europe / East Asia / Desert: peak summer only
  for (const bId of ["new_england_autumn", "temperate_green", "european_historic", "east_asian_urban", "southwest_desert", "israel_jerusalem", "israel_desert"]) {
    assert.equal(isMosquitoSeasonForBiome(bId, "summer"), true, `${bId} summer`);
    assert.equal(isMosquitoSeasonForBiome(bId, "winter"), false, `${bId} winter`);
    assert.equal(isMosquitoSeasonForBiome(bId, "fall"), false, `${bId} fall`);
  }
  // Cold biomes (tundra & alpine) never spawn mosquitoes, and snowy winter configs never do
  for (const s of ["spring", "summer", "fall", "winter"]) {
    assert.equal(isMosquitoSeasonForBiome("tundra", s), false, `tundra in ${s}`);
    assert.equal(isMosquitoSeasonForBiome("alpine", s), false, `alpine in ${s}`);
  }
  assert.equal(
    isMosquitoSeasonForBiome(applySeasonToBiomeConfig(BIOME_PRESETS.new_england_autumn, "winter"), "summer"),
    false,
    "snow-covered ground must never spawn mosquitoes"
  );

  // Tropical winter map spawns buzzing mosquitoes!
  const tropicalMap = makeSyntheticParkMap({ biome: "tropical_coastal", season: "winter" });
  const tStreet = buildStreetLife(tropicalMap);
  assert.equal(tStreet.hasMosquitoes, true);
  assert.ok(tStreet.mosquitoes.length >= 2, `expected buzzing mosquitoes in tropical_coastal (got ${tStreet.mosquitoes.length})`);

  // Default New England fall & Arctic tundra summer have zero mosquitoes!
  const newtonFallMap = makeSyntheticParkMap({ biome: "new_england_autumn", season: "fall", preset: "newton" });
  assert.equal(buildStreetLife(newtonFallMap).mosquitoes.length, 0);
  const tundraSummerMap = makeSyntheticParkMap({ biome: "tundra", season: "summer" });
  assert.equal(buildStreetLife(tundraSummerMap).mosquitoes.length, 0);

  // New England summer spawns mosquitoes!
  const neSummerMap = makeSyntheticParkMap({ biome: "new_england_autumn", season: "summer" });
  assert.ok(buildStreetLife(neSummerMap).mosquitoes.length >= 1, "New England summer should spawn mosquitoes");

  // Enemy behavior: contact takes 1 heart, not feedable with snacks, swattable via Space/E & Sword!
  const mq = tStreet.mosquitoes[0];
  assert.equal(mq.isFlying, true);
  assert.equal(mq.canFeed, false);
  // Snack targeting ignores mosquitoes
  const snackRes = tossSnackAtAnimal({ kind: "mosquito", target: mq }, mq.x - 10, mq.y, { hasSnack: true });
  assert.equal(snackRes, null, "mosquitoes must not accept snacks/acorns");
  const nearbySnack = findNearbySnackTarget({ protestors: [], turkeys: [], critters: [mq] }, mq.x - 8, mq.y, 48);
  assert.equal(nearbySnack, null, "findNearbySnackTarget should skip non-feedable mosquitoes");

  // Direct contact bites for 1 heart and knocks player back
  const player = { x: mq.x + 2, y: mq.y, facing: "right", hearts: 5, maxHearts: 5, hurtTimer: 0 };
  const bump = checkStreetLifeContact(tStreet, player);
  assert.equal(bump?.kind, "mosquito");
  let buzzed = 0;
  updateStreetLife(tStreet, 0.05, player, tropicalMap, {
    onCritterSound: (cr) => {
      if (cr.kind === "mosquito") buzzed++;
    },
  });
  assert.equal(player.hearts, 4, "mosquito bite should decrement hearts by 1");
  assert.ok(buzzed >= 1 && mq.fleeTimer > 0, "biting mosquito should buzz and zip back briefly");

  // Swatting via Space/E shoos the mosquito cleanly
  mq.fleeTimer = 0;
  const swatRes = interactWithStreetLife(tStreet, { kind: "mosquito", target: mq }, mq.x - 10, mq.y);
  assert.equal(swatRes?.kind, "mosquito");
  assert.equal(swatRes?.sound, "mosquito");
  assert.ok(mq.fleeTimer > 0, "swatted mosquito should zip away");

  // Sword swing shoos nearby mosquitoes cleanly
  mq.fleeTimer = 0;
  const swordRes = performSwordAttack(tStreet, { x: mq.x - 14, y: mq.y, facing: "right" });
  assert.ok(swordRes.scaredAnimals.some((a) => a.kind === "mosquito"), "sword swing should swat away mosquito");
  assert.ok(mq.fleeTimer > 0);
});

test("Opt-in Caper Mode spawns Cartoon Snack Bandits & Patrol Officers with 0 heart damage and officer assist bonuses", () => {
  // Default off -> 0 bandits, 0 patrol officers
  const normalMap = makeSyntheticParkMap({ biome: "temperate_green", season: "fall" });
  const normalSl = buildStreetLife(normalMap);
  assert.equal(normalSl.caperMode, false);
  assert.equal(normalSl.bandits.length, 0);
  assert.equal(normalSl.patrolOfficers.length, 0);

  // Opt-in Caper Mode -> spawns Cartoon Bandits + Friendly Patrol Officers!
  const caperMap = makeSyntheticParkMap({ biome: "temperate_green", season: "fall" });
  caperMap.meta.caperMode = true;
  const caperSl = buildStreetLife(caperMap);
  assert.equal(caperSl.caperMode, true);
  assert.ok(caperSl.bandits.length >= 2, `expected >= 2 cartoon bandits (got ${caperSl.bandits.length})`);
  assert.ok(caperSl.patrolOfficers.length >= 1, `expected >= 1 patrol officer (got ${caperSl.patrolOfficers.length})`);

  const bandit = caperSl.bandits[0];
  const officer = caperSl.patrolOfficers[0];

  // Move officer far away first so we test solo cartoon swipe (STRICTLY 0 heart damage!)
  officer.x = 600;
  officer.y = 600;
  const player = { x: bandit.x + 2, y: bandit.y, facing: "right", hearts: 5, maxHearts: 5, hurtTimer: 0 };
  assert.equal(checkStreetLifeContact({ ...caperSl, critters: [], turkeys: [], spookyChars: [] }, player), null);
  let swiped = 0;
  updateStreetLife({ ...caperSl, critters: [], turkeys: [], spookyChars: [] }, 0.05, player, caperMap, {
    onBanditSwipe: (b) => {
      swiped++;
      b.stolenCoins = 1;
    },
  });
  assert.equal(player.hearts, 5, "Cartoon Bandits must NEVER deal heart damage!");
  assert.equal(swiped, 1, "Cartoon Bandit should trigger cheeky cartoon swipe on contact");
  assert.equal(bandit.bubbleSprite, "bubble_bandit_swipe");

  // Busting solo via Space/E returns swiped coin + awards bonus XP & coins
  const nearBandit = findNearbyStreetLife({ bandits: [bandit], protestors: [], turkeys: [], critters: [], spookyChars: [], patrolOfficers: [], locals: [] }, bandit.x - 10, bandit.y, 28);
  assert.equal(nearBandit?.kind, "bandit");
  const soloRes = interactWithStreetLife(caperSl, nearBandit, bandit.x - 10, bandit.y);
  assert.equal(soloRes?.busted, true);
  assert.equal(soloRes?.officerAssist, false);
  assert.equal(soloRes?.returnedCoins, 1);
  assert.equal(soloRes?.xpReward, 15);
  assert.equal(soloRes?.coinReward, 2);
  assert.ok(bandit.bustedTimer > 0);

  // Talking to Patrol Officer gives a compass hint toward active bandits
  const bandit2 = caperSl.bandits[1];
  const offRes = interactWithStreetLife(caperSl, { kind: "officer", target: officer }, officer.x - 10, officer.y);
  assert.equal(offRes?.kind, "officer");
  assert.ok(offRes.toast.includes("Snack Bandit"), "Patrol officer should give bandit spotting hint");

  // Busting a bandit near a Patrol Officer triggers officer cheer + higher hero bonus!
  bandit2.x = officer.x + 30;
  bandit2.y = officer.y;
  bandit2.bustedTimer = 0;
  const teamRes = bustCartoonBandit(caperSl, bandit2, bandit2.x - 12, bandit2.y);
  assert.equal(teamRes?.officerAssist, true);
  assert.equal(teamRes?.xpReward, 20);
  assert.equal(teamRes?.coinReward, 4);
  assert.ok(officer.cheerTimer > 0 && officer.bubbleSprite === "bubble_police_cheer");

  // Sword & Prayer Book also bust active bandits cleanly!
  bandit2.bustedTimer = 0;
  const swRes = performSwordAttack(caperSl, { x: bandit2.x - 14, y: bandit2.y, facing: "right" });
  assert.equal(swRes.bustedBandits.length, 1);
  bandit2.bustedTimer = 0;
  const sidRes = performSiddurDispel(caperSl, { x: bandit2.x - 20, y: bandit2.y });
  assert.equal(sidRes.bustedBandits.length, 1);
});

test("Players start with Pup-Catching Net, catch loose dogs cleanly, and persist rescued pups in Dog Inventory", () => {
  const map = makeSyntheticParkMap({ biome: "temperate_green", season: "fall" });
  const store = new Map();
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  };

  // 1. Starter inventory always includes pup_net and empty caughtDogs list
  const qs = createQuestSystem({ landmarks: [], quests: [], worldMap: map, storage: mockStorage });
  assert.equal(qs.hasPupNet(), true, "explorer must start with the Pup-Catching Net");
  assert.ok(qs.state.inventory.has("pup_net"));
  assert.equal(qs.getCaughtDogs().length, 0);

  // 2. Catching a loose dog via performNetCatch marks it caught, removes hazard, and adds it to Dog Inventory
  const sl = buildStreetLife(map);
  assert.ok(sl.dogs.length >= 1, "map should spawn at least 1 loose runaway dog");
  const dog = sl.dogs[0];
  const nearDog = findNearbyCatchableDog(sl, dog.x - 18, dog.y, 60);
  assert.equal(nearDog?.target?.id, dog.id);

  const catchRes = performNetCatch(sl, { x: dog.x - 18, y: dog.y, facing: "right" }, { reachPx: 48 });
  assert.equal(catchRes.caughtCount, 1);
  assert.equal(dog.caught, true, "caught dog should be marked caught");
  assert.equal(findNearbyCatchableDog(sl, dog.x, dog.y, 24)?.target?.id === dog.id, false, "already-caught dog must not re-match");
  assert.equal(checkStreetLifeContact({ ...sl, critters: [dog], turkeys: [], spookyChars: [] }, { x: dog.x, y: dog.y, hurtTimer: 0 }), null, "caught dog must no longer hurt player");

  const added = qs.addCaughtDog(catchRes.caughtDogs[0]);
  assert.equal(added.added, true);
  assert.equal(qs.getCaughtDogs().length, 1);
  assert.equal(qs.getCaughtDogs()[0].id, dog.id);
  assert.ok(qs.getCaughtDogs()[0].name.length > 0);
  assert.equal(qs.state.safetyXP, 15);
  assert.equal(qs.state.coins, 2);

  // 3. Reloading save restores caughtDogs & syncCaughtDogs hides already-rescued pups
  const reloaded = createQuestSystem({ landmarks: [], quests: [], worldMap: map, storage: mockStorage });
  assert.equal(reloaded.hasPupNet(), true);
  assert.equal(reloaded.getCaughtDogs().length, 1);
  assert.equal(reloaded.getCaughtDogs()[0].name, added.dog.name);
  const freshSl = buildStreetLife(map);
  const synced = syncCaughtDogs(freshSl, reloaded.getCaughtDogs());
  assert.equal(synced, 1);
  assert.equal(freshSl.dogs.find((d) => d.id === dog.id)?.caught, true);

  // 4. 2x HD item_net and directional fx_net_sweep sprites + bubble_dog_caught bake cleanly
  const cleanup = installMockCanvasDom();
  try {
    const itemSprites = {};
    upgradeItemsAndFxTo32Bit(itemSprites);
    assert.ok(itemSprites.item_net, "missing 2x HD item_net");
    assert.equal(itemSprites.item_net.__pixelScale, 0.5);
    for (const dir of ["right", "left", "down", "up"]) {
      assert.ok(itemSprites[`fx_net_sweep_${dir}`], `missing fx_net_sweep_${dir}`);
      assert.equal(itemSprites[`fx_net_sweep_${dir}`].__pixelScale, 0.5);
    }
    const streetSprites = bake32BitStreetLifeSprites(["MORE SNACKS!"]);
    assert.ok(streetSprites.bubble_dog_caught, "missing bubble_dog_caught");
  } finally {
    cleanup();
  }
});

test("Players start with Fly Swatter, swat buzzing mosquitoes cleanly, earn XP/coins, and bake 2x HD swatter sprites", () => {
  const map = makeSyntheticParkMap({ biome: "tropical_coastal", season: "summer" });
  const store = new Map();
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  };

  // 1. Starter inventory always includes fly_swatter and mosquitoesSwatted starts at 0
  const qs = createQuestSystem({ landmarks: [], quests: [], worldMap: map, storage: mockStorage });
  assert.equal(qs.hasFlySwatter(), true, "explorer must start with the Fly Swatter");
  assert.ok(qs.state.inventory.has("fly_swatter"));
  assert.equal(qs.state.mosquitoesSwatted, 0);

  // 2. Swatting a buzzing mosquito via performSwatterSwat knocks it out cleanly without affecting other critters
  const sl = buildStreetLife(map);
  assert.ok(sl.mosquitoes.length >= 1, "warm map should spawn at least 1 buzzing mosquito");
  const mq = sl.mosquitoes[0];
  const nonMosquito = sl.critters.find((c) => c.kind !== "mosquito");
  if (nonMosquito) {
    nonMosquito.x = mq.x;
    nonMosquito.y = mq.y;
  }

  const nearBug = findNearbySwattableMosquito(sl, mq.x - 18, mq.y, 68);
  assert.equal(nearBug?.target?.id, mq.id);

  const swatRes = performSwatterSwat(sl, { x: mq.x - 18, y: mq.y, facing: "right" }, { reachPx: 48, respawnSec: 10 });
  assert.ok(swatRes.swattedCount >= 1, "fly swatter should swat nearby mosquito");
  assert.ok(swatRes.swattedMosquitoes.some((m) => m.id === mq.id));
  assert.ok(swatRes.toast.includes("SMACK"));
  assert.ok(mq.swattedTimer > 0, "swatted mosquito must enter swattedTimer cooldown");
  if (nonMosquito) {
    assert.ok(!nonMosquito.swattedTimer, "fly swatter must not swat non-mosquito wildlife");
  }

  // Swatted mosquito cannot be re-targeted or deal bite damage while swattedTimer > 0
  assert.equal(findNearbySwattableMosquito({ critters: [mq] }, mq.x, mq.y, 48), null);
  assert.equal(
    checkStreetLifeContact({ ...sl, critters: [mq], turkeys: [], spookyChars: [] }, { x: mq.x, y: mq.y, hurtTimer: 0 }),
    null,
    "swatted mosquito must not bite player"
  );

  // 3. Recording swats awards XP & coins and persists across reloads
  const rec = qs.recordMosquitoSwat(swatRes.swattedCount);
  assert.equal(rec.totalSwatted, swatRes.swattedCount);
  assert.equal(qs.state.safetyXP, swatRes.swattedCount * 10);
  assert.equal(qs.state.coins, swatRes.swattedCount);

  const reloaded = createQuestSystem({ landmarks: [], quests: [], worldMap: map, storage: mockStorage });
  assert.equal(reloaded.hasFlySwatter(), true);
  assert.equal(reloaded.state.mosquitoesSwatted, swatRes.swattedCount);

  // 4. updateStreetLife ticks swattedTimer down and respawns mosquito at home cleanly
  updateStreetLife(sl, 11, { x: mq.homeX + 500, y: mq.homeY + 500, hearts: 5, maxHearts: 5, hurtTimer: 0 }, map);
  assert.equal(mq.swattedTimer, 0, "mosquito should respawn after swattedTimer expires");
  assert.equal(mq.x, mq.homeX);
  assert.equal(mq.y, mq.homeY);

  // 5. 2x HD item_swatter, directional fx_swatter_swing_*, fx_swat_pow, and bubble_swatted bake cleanly
  const cleanup = installMockCanvasDom();
  try {
    const itemSprites = {};
    upgradeItemsAndFxTo32Bit(itemSprites);
    assert.ok(itemSprites.item_swatter, "missing 2x HD item_swatter");
    assert.equal(itemSprites.item_swatter.__pixelScale, 0.5);
    assert.ok(itemSprites.fx_swat_pow, "missing 2x HD fx_swat_pow");
    assert.equal(itemSprites.fx_swat_pow.__pixelScale, 0.5);
    for (const dir of ["right", "left", "down", "up"]) {
      assert.ok(itemSprites[`fx_swatter_swing_${dir}`], `missing fx_swatter_swing_${dir}`);
      assert.equal(itemSprites[`fx_swatter_swing_${dir}`].__pixelScale, 0.5);
    }
    const streetSprites = bake32BitStreetLifeSprites(["MORE SNACKS!"]);
    assert.ok(streetSprites.bubble_swatted, "missing bubble_swatted");
  } finally {
    cleanup();
  }
});
