import { SPELLS, PRESETS, UNIT } from "./data.js";

const MOD = "pf1-dynamic-light";
const flagsOf = (doc) => doc.flags?.[MOD] ?? {};
const clamp = (n, max = 1000) => Math.max(0, Math.min(Number(n) || 0, max));

/* ============================================================
 * NÚCLEO: fontes de luz/visão guardadas no TokenDocument
 * flags.MOD.sources[key] = { label, light?, sight?, detect?, expires? }
 * flags.MOD.base         = visão original do token (restaurada ao remover tudo)
 * ============================================================ */

const pick = (o, keys) => Object.fromEntries(keys.filter(k => k in o).map(k => [k, foundry.utils.deepClone(o[k])]));

const validAnim = (a) => (a && (CONFIG.Canvas?.lightAnimations?.[a] || CONFIG.Canvas?.darknessAnimations?.[a])) ? a : null;

// Forma única de "luz" usada em tokens, itens, magias e luzes de cena
function normLight(l) {
  return {
    bright: clamp(l.bright), dim: clamp(l.dim),
    color: /^#[0-9a-f]{6}$/i.test(l.color) ? l.color : "#ffffff",
    alpha: Math.min(1, clamp(l.alpha ?? 0.3, 1)),
    luminosity: Math.min(1, clamp(l.luminosity ?? 0.5, 1)),
    attenuation: Math.min(1, clamp(l.attenuation ?? 0.2, 1)),
    angle: Math.min(360, clamp(l.angle || 360, 360)) || 360,
    negative: !!l.negative,
    anim: validAnim(l.anim), speed: Math.min(10, clamp(l.speed ?? 5, 10)), intensity: Math.min(10, clamp(l.intensity ?? 5, 10))
  };
}
const toFoundryLight = (l) => ({
  bright: l.bright, dim: l.dim, color: l.color, alpha: l.alpha, luminosity: l.luminosity,
  attenuation: l.attenuation, angle: l.angle, negative: l.negative,
  animation: { type: l.anim, speed: l.speed, intensity: l.intensity }
});
const fromFoundryLight = (l) => ({
  bright: l.bright, dim: l.dim, color: l.color, alpha: l.alpha, luminosity: l.luminosity,
  attenuation: l.attenuation, angle: l.angle, negative: l.negative,
  anim: l.animation?.type ?? null, speed: l.animation?.speed, intensity: l.animation?.intensity
});

function sanitize(src) {
  const s = { label: String(src.label ?? "?").slice(0, 80) };
  if (src.light) s.light = normLight(src.light);
  if (src.sight) s.sight = { mode: src.sight.mode === "darkvision" ? "darkvision" : "basic", range: clamp(src.sight.range) };
  if (src.detect) s.detect = src.detect.slice(0, 8).map(d => ({ id: String(d.id), range: d.range == null ? null : clamp(d.range) }));
  if (src.expires != null) s.expires = Number(src.expires);
  if (src.caster) s.caster = String(src.caster);
  if (src.spell) s.spell = String(src.spell);
  return s;
}

function compute(base, sources) {
  const list = Object.values(sources);
  const cands = list.filter(s => s.light).map(s => s.light);
  const bl = base.light ?? {};
  if ((bl.bright || 0) > 0 || (bl.dim || 0) > 0) cands.push(normLight(fromFoundryLight(bl)));
  const out = {};
  if (cands.length) {
    const w = cands.reduce((a, b) => (Math.max(b.bright, b.dim) > Math.max(a.bright, a.dim) ? b : a));
    out.light = toFoundryLight(w);
  } else out.light = base.light;

  const dv = Math.max(0, ...list.filter(s => s.sight?.mode === "darkvision").map(s => s.sight.range));
  const sight = { ...base.sight };
  if (dv > 0) {
    sight.enabled = true;
    sight.range = Math.max(base.sight?.range ?? 0, dv);
    sight.visionMode = "darkvision";
  }
  out.sight = sight;

  const modes = foundry.utils.deepClone(base.detectionModes ?? []);
  for (const d of list.flatMap(s => s.detect ?? [])) {
    const ex = modes.find(m => m.id === d.id);
    if (ex) { ex.enabled = true; if (d.range == null || ex.range == null) ex.range = null; else ex.range = Math.max(ex.range, d.range); }
    else modes.push({ id: d.id, enabled: true, range: d.range });
  }
  out.detectionModes = modes;
  return out;
}

async function applySource(tokenDoc, key, src) {
  if (!tokenDoc) return;
  const f = flagsOf(tokenDoc);
  const sources = foundry.utils.deepClone(f.sources ?? {});
  let base = f.base;
  const update = {};
  if (src) sources[key] = src; else delete sources[key];
  if (src) update[`flags.${MOD}.sources.${key}`] = src;
  else if (f.sources?.[key]) update[`flags.${MOD}.sources.-=${key}`] = null;

  if (!base && src) {
    const o = tokenDoc.toObject();
    base = { light: pick(o.light, ["bright", "dim", "color", "alpha", "animation", "negative", "luminosity", "attenuation", "angle"]),
             sight: pick(o.sight, ["enabled", "range", "visionMode", "angle"]),
             detectionModes: o.detectionModes ?? [] };
    update[`flags.${MOD}.base`] = base;
  }
  if (Object.keys(sources).length) Object.assign(update, compute(base, sources));
  else if (base) {
    Object.assign(update, { light: base.light, sight: base.sight, detectionModes: base.detectionModes });
    update[`flags.${MOD}.-=base`] = null;
  }
  if (Object.keys(update).length) await tokenDoc.update(update, { [MOD]: true });
}

// Jogadores pedem ao GM (só o GM pode mexer em tokens que não são seus)
async function request(tokenUuid, key, src) {
  if (game.user.isGM) {
    const t = await fromUuid(tokenUuid);
    return applySource(t, key, src ? sanitize(src) : null);
  }
  game.socket.emit(`module.${MOD}`, { action: "token", tokenUuid, key, src });
}

// Luzes de cena (magias de área / ponto). Só o GM pode criar AmbientLight.
async function createSceneLights(sceneId, lights) {
  if (!game.user.isGM) return game.socket.emit(`module.${MOD}`, { action: "lights", sceneId, lights });
  const scene = game.scenes.get(sceneId);
  if (!scene) return;
  const docs = lights.slice(0, 8).map(l => {
    const src = sanitize(l);
    return { x: Number(l.x) || 0, y: Number(l.y) || 0, walls: true, vision: false,
      config: toFoundryLight(src.light),
      flags: { [MOD]: { label: src.label, expires: src.expires ?? null, caster: l.caster ?? null,
        spell: l.spell ?? null, template: l.template ?? null } } };
  });
  await scene.createEmbeddedDocuments("AmbientLight", docs);
}

/* ============================================================
 * ITENS DE LUZ
 * ============================================================ */

const itemKey = (item) => `item-${item.id}`;
function itemSource(item) {
  const f = flagsOf(item);
  return { label: item.name, light: { bright: f.bright, dim: f.dim, color: f.color || "#ff9329",
    alpha: f.alpha ?? 0.3, angle: f.angle || 360, anim: f.anim || null, speed: f.speed ?? 5, intensity: f.intensity ?? 5 } };
}
function actorTokenUuids(actor) {
  return actor.getActiveTokens(false, true).map(t => t.uuid);
}
async function syncItem(item) {
  const actor = item.parent;
  if (!actor) return;
  const f = flagsOf(item);
  const on = f.enabled && f.active;
  for (const uuid of actorTokenUuids(actor)) await request(uuid, itemKey(item), on ? itemSource(item) : null);
}
async function toggleItem(item) {
  await item.setFlag(MOD, "active", !flagsOf(item).active);
  // updateItem hook faz o sync
}

const presetFlags = (p) => ({ enabled: true, active: false, bright: p.bright, dim: p.dim, color: p.color,
  alpha: p.alpha, angle: p.angle ?? 360, anim: p.anim ?? "", speed: p.speed ?? 5, intensity: p.intensity ?? 5 });

function presetFor(name) {
  const n = name.trim().toLowerCase();
  return Object.values(PRESETS).find(p => p.names.includes(n));
}

/* ============================================================
 * MAGIAS
 * ============================================================ */

const recent = new Map();
function findSpell(name) {
  const n = name.trim().toLowerCase();
  return SPELLS.find(s => s.names.includes(n));
}

// Alcance padrão das magias (ft) conforme o nível de conjurador
const RANGE_FT = {
  close: (cl) => 25 + 5 * Math.floor(cl / 2),
  medium: (cl) => 100 + 10 * cl,
  long: (cl) => 400 + 40 * cl
};

// Distância em ft pela régua do sistema (PF1e conta diagonais 5/10/5)
function measureFt(a, b) {
  try { return canvas.grid.measurePath([a, b]).distance; }
  catch { return Math.hypot(a.x - b.x, a.y - b.y) / canvas.dimensions.size * canvas.dimensions.distance; }
}

// Posicionador próprio: anel de alcance em volta do conjurador + marcador que segue o mouse
// (verde = válido, vermelho = fora do alcance / longe demais das outras luzes).
// Clique esquerdo confirma; botão direito ou Esc termina.
async function pickPoints({ count, label, clusterFt, actor, casterToken, rangeFt, onPoint }) {
  const owns = (w) => { const d = w.document ?? w.actor ?? w.object; return d === actor || d?.parent === actor; };
  const hidden = [...Object.values(ui.windows), ...(foundry.applications?.instances?.values?.() ?? [])]
    .filter(w => w.rendered && actor && owns(w));
  for (const w of hidden) await w.minimize?.();
  ui.notifications.info(game.i18n.format("PF1DL.ClickMap", { n: count, name: label }));

  const px = canvas.dimensions.size / canvas.dimensions.distance; // px por ft
  const origin = casterToken?.object?.center ?? casterToken?.center ?? null;
  const pts = [];
  const gfx = new PIXI.Container();
  const ring = new PIXI.Graphics(), placed = new PIXI.Graphics(), cursor = new PIXI.Graphics();
  gfx.addChild(ring, placed, cursor);
  canvas.controls.addChild(gfx);
  if (origin && rangeFt) ring.lineStyle(3, 0xffb46b, 0.8).beginFill(0xffb46b, 0.05).drawCircle(origin.x, origin.y, rangeFt * px).endFill();

  const snap = (p) => { try { return canvas.grid.getSnappedPoint(p, { mode: CONST.GRID_SNAPPING_MODES.CENTER }); } catch { return p; } };
  const problem = (p) => {
    if (origin && rangeFt && measureFt(origin, p) > rangeFt) return game.i18n.format("PF1DL.OutOfRange", { ft: rangeFt });
    if (clusterFt && pts.some(q => measureFt(q, p) > clusterFt * 2)) return game.i18n.format("PF1DL.TooFar", { ft: clusterFt });
    return null;
  };
  const r = canvas.dimensions.size * 0.3;
  const drawCursor = (p) => {
    const ok = !problem(p);
    cursor.clear().lineStyle(3, ok ? 0x44dd66 : 0xdd4444, 1).beginFill(ok ? 0x44dd66 : 0xdd4444, 0.35).drawCircle(p.x, p.y, r).endFill();
  };
  const prevLayer = canvas.activeLayer;
  canvas.templates?.activate?.(); // evita selecionar/mover tokens com o clique

  const pts2 = await new Promise((resolve) => {
    const pos = (ev) => snap(ev.getLocalPosition ? ev.getLocalPosition(canvas.controls) : ev.data.getLocalPosition(canvas.controls));
    const onMove = (ev) => drawCursor(pos(ev));
    const onDown = async (ev) => {
      if ((ev.button ?? ev.data?.button ?? 0) !== 0) return;
      ev.stopPropagation?.();
      const p = pos(ev);
      const err = problem(p);
      if (err) return ui.notifications.warn(err);
      pts.push(p);
      placed.lineStyle(2, 0xffb46b, 1).beginFill(0xffb46b, 0.6).drawCircle(p.x, p.y, r * 0.7).endFill();
      if (onPoint) await onPoint(p);
      if (pts.length >= count) finish();
    };
    const onCtx = (ev) => { ev.preventDefault(); finish(); };
    const onKey = (ev) => { if (ev.key === "Escape") finish(); };
    const finish = () => {
      canvas.stage.off("pointermove", onMove);
      canvas.stage.off("pointerdown", onDown);
      canvas.app.view.removeEventListener("contextmenu", onCtx);
      document.removeEventListener("keydown", onKey);
      gfx.destroy({ children: true });
      prevLayer?.activate?.();
      resolve(pts);
    };
    canvas.stage.on("pointermove", onMove);
    canvas.stage.on("pointerdown", onDown);
    canvas.app.view.addEventListener("contextmenu", onCtx);
    document.addEventListener("keydown", onKey);
  });
  for (const w of hidden) w.maximize?.();
  return pts2;
}

async function askPlacement(name) {
  const L = (k) => game.i18n.localize(k);
  const DV2 = foundry.applications?.api?.DialogV2;
  if (DV2) {
    return DV2.wait({
      window: { title: name }, content: `<p>${L("PF1DL.WhereAsk")}</p>`, rejectClose: false,
      buttons: [
        { action: "token", icon: "fas fa-user", label: L("PF1DL.OnToken"), default: true },
        { action: "point", icon: "fas fa-map-marker-alt", label: L("PF1DL.OnPoint") }
      ]
    }).catch(() => null);
  }
  return new Promise((resolve) => new Dialog({
    title: name, content: `<p>${L("PF1DL.WhereAsk")}</p>`,
    buttons: {
      token: { icon: '<i class="fas fa-user"></i>', label: L("PF1DL.OnToken"), callback: () => resolve("token") },
      point: { icon: '<i class="fas fa-map-marker-alt"></i>', label: L("PF1DL.OnPoint"), callback: () => resolve("point") }
    }, default: "token", close: () => resolve(null)
  }).render(true));
}

// actionUse vem do PF1e (pf1PostActionUse). Alvos já foram capturados em shared.targets.
async function handleSpell(actionUse) {
  if (!game.settings.get(MOD, "autoSpells")) return;
  const item = actionUse?.item;
  if (!item || item.type !== "spell") return;
  const def = findSpell(item.name);
  if (!def) return;
  const shared = actionUse.shared ?? {};
  const actor = item.actor;

  const cl = Number(shared.rollData?.cl ?? item.getRollData?.().cl ?? 1) || 1;
  let expires = null;
  if (def.perLevel) expires = game.time.worldTime + def.perLevel * cl * UNIT[def.unit];
  else if (def.fixed) expires = game.time.worldTime + def.fixed * UNIT[def.unit];
  const src = { label: item.name, light: def.light, sight: def.sight, detect: def.detect, expires,
    caster: actor?.id ?? null, spell: def.key };

  // 1) Magia com template: a luz vai no centro do template que o jogador acabou de posicionar
  const tpl = shared.template;
  if (tpl && def.light) {
    await createSceneLights(tpl.parent?.id ?? canvas.scene.id, [{ ...src, x: tpl.x, y: tpl.y, template: tpl.id }]);
    if (game.settings.get(MOD, "removeTemplate")) {
      if (tpl.isOwner) await tpl.delete(); // jogador pode apagar o próprio template
    }
    return ui.notifications.info(game.i18n.format("PF1DL.Applied", { name: item.name, targets: game.i18n.localize("PF1DL.TheArea") }));
  }

  let targets = (shared.targets ?? []).map(t => t.document ?? t).filter(Boolean);
  let mode = def.place;
  if (mode === "choice") mode = targets.length ? "token" : await askPlacement(item.name);
  if (!mode) return;

  // 2) Clique no mapa
  if (mode === "point" && def.light) {
    const casterToken = actionUse.token?.document ?? actionUse.token ?? actor?.getActiveTokens(false, true)[0] ?? null;
    const rangeFt = def.range ? RANGE_FT[def.range]?.(cl) : null;
    const pts = await pickPoints({ count: def.count ?? 1, label: item.name, clusterFt: def.cluster, actor, casterToken, rangeFt,
      onPoint: (p) => createSceneLights(canvas.scene.id, [{ ...src, x: p.x, y: p.y }]) });
    if (!pts.length) return;
    return ui.notifications.info(game.i18n.format("PF1DL.Applied", { name: item.name, targets: `${pts.length}×` }));
  }

  // 3) Token(s)
  if (!targets.length) {
    const ct = actionUse.token?.document ?? actionUse.token ?? actor?.getActiveTokens(false, true)[0];
    if (ct) targets = [ct];
  }
  if (!targets.length) return;
  for (const t of targets) await request(t.uuid, `spell-${def.key}`, src);
  ui.notifications.info(game.i18n.format("PF1DL.Applied", { name: item.name, targets: targets.map(t => t.name).join(", ") }));
}

/* ---------- Dispensar magia antes do tempo ---------- */

function activeSpellKeys(actor) {
  const keys = new Set();
  if (!actor) return keys;
  for (const scene of game.scenes) {
    for (const l of scene.lights) { const f = l.flags?.[MOD]; if (f?.caster === actor.id && f.spell) keys.add(f.spell); }
    for (const t of scene.tokens) for (const s of Object.values(flagsOf(t).sources ?? {})) if (s.caster === actor.id && s.spell) keys.add(s.spell);
  }
  return keys;
}

async function dismissSpell(casterId, spellKey, userId) {
  const user = game.users.get(userId) ?? game.user;
  const actor = game.actors.get(casterId);
  if (!user.isGM && !actor?.testUserPermission(user, "OWNER")) return;
  if (!game.user.isGM) return game.socket.emit(`module.${MOD}`, { action: "dismiss", caster: casterId, spell: spellKey, userId: game.user.id });
  for (const scene of game.scenes) {
    const ids = scene.lights.filter(l => l.flags?.[MOD]?.caster === casterId && l.flags[MOD].spell === spellKey).map(l => l.id);
    if (ids.length) await scene.deleteEmbeddedDocuments("AmbientLight", ids);
    for (const t of scene.tokens) for (const [k, s] of Object.entries(flagsOf(t).sources ?? {})) {
      if (s.caster === casterId && s.spell === spellKey) await applySource(t, k, null);
    }
  }
}

async function removeSourceFor(tokenUuid, key, userId) {
  const user = game.users.get(userId) ?? game.user;
  const t = await fromUuid(tokenUuid);
  if (!t || !(user.isGM || t.testUserPermission(user, "OWNER"))) return;
  if (!game.user.isGM) return game.socket.emit(`module.${MOD}`, { action: "removeSource", tokenUuid, key, userId: game.user.id });
  await applySource(t, key, null);
}

/* ============================================================
 * HOOKS
 * ============================================================ */

Hooks.once("init", () => {
  game.settings.register(MOD, "autoSpells", {
    name: "PF1DL.AutoSpells", hint: "PF1DL.AutoSpellsHint",
    scope: "world", config: true, type: Boolean, default: true
  });
  game.settings.register(MOD, "removeTemplate", {
    name: "PF1DL.RemoveTpl", hint: "PF1DL.RemoveTplHint",
    scope: "world", config: true, type: Boolean, default: true
  });
});

Hooks.once("ready", () => {
  game.socket.on(`module.${MOD}`, (d) => {
    if (!game.users.activeGM?.isSelf) return;
    if (d.action === "lights") createSceneLights(d.sceneId, d.lights ?? []);
    else if (d.action === "dismiss") dismissSpell(d.caster, d.spell, d.userId);
    else if (d.action === "removeSource") removeSourceFor(d.tokenUuid, d.key, d.userId);
    else request(d.tokenUuid, d.key, d.src);
  });
  game.modules.get(MOD).api = { toggleItem, applySource, request, SPELLS, PRESETS };
});

// Uso de magia (PF1e v10+). Roda só no cliente de quem conjurou.
Hooks.on("pf1PostActionUse", (actionUse) => handleSpell(actionUse));

// Template apagado manualmente -> apaga a luz ligada a ele
Hooks.on("deleteMeasuredTemplate", async (tpl) => {
  if (!game.users.activeGM?.isSelf || game.settings.get(MOD, "removeTemplate")) return;
  const ids = tpl.parent.lights.filter(l => l.flags?.[MOD]?.template === tpl.id).map(l => l.id);
  if (ids.length) await tpl.parent.deleteEmbeddedDocuments("AmbientLight", ids);
});

// Expiração por tempo de jogo (só o GM ativo)
Hooks.on("updateWorldTime", async (now) => {
  if (!game.users.activeGM?.isSelf) return;
  for (const scene of game.scenes) {
    const oldL = scene.lights.filter(l => { const e = l.flags?.[MOD]?.expires; return e != null && e <= now; });
    const tpls = oldL.map(l => l.flags[MOD].template).filter(id => id && scene.templates.get(id));
    if (oldL.length) await scene.deleteEmbeddedDocuments("AmbientLight", oldL.map(l => l.id));
    if (tpls.length) await scene.deleteEmbeddedDocuments("MeasuredTemplate", tpls);
  }
  for (const scene of game.scenes) for (const t of scene.tokens) {
    for (const [k, s] of Object.entries(flagsOf(t).sources ?? {})) {
      if (s.expires != null && s.expires <= now) await applySource(t, k, null);
    }
  }
});

// Itens: sincroniza ao mudar flags / apagar / criar token
Hooks.on("updateItem", (item, change) => {
  if (change.flags?.[MOD] || change.name) syncItem(item);
});
Hooks.on("deleteItem", async (item) => {
  if (!item.parent) return;
  for (const uuid of actorTokenUuids(item.parent)) await request(uuid, itemKey(item), null);
});
Hooks.on("createItem", (item, _o, userId) => {
  if (userId !== game.user.id || !item.parent || flagsOf(item).enabled !== undefined) return;
  const p = presetFor(item.name);
  if (p) item.update({ [`flags.${MOD}`]: presetFlags(p) });
});
Hooks.on("createToken", async (tokenDoc, _o, userId) => {
  if (userId !== game.user.id || !tokenDoc.actor) return;
  for (const item of tokenDoc.actor.items) {
    const f = flagsOf(item);
    if (f.enabled && f.active) await request(tokenDoc.uuid, itemKey(item), itemSource(item));
  }
});

/* ============================================================
 * UI: ficha do item (configuração)
 * ============================================================ */

const animList = () => ["", ...Object.keys(CONFIG.Canvas?.lightAnimations ?? {})];

Hooks.on("renderItemSheet", (app, html) => {
  const item = app.item ?? app.document;
  if (!item?.parent && !game.user.isGM) return;
  const root = html instanceof HTMLElement ? html : html[0];
  if (!root || root.querySelector(".pf1dl-section")) return;
  const f = flagsOf(item);
  const L = (k) => game.i18n.localize(k);
  const presetOpts = Object.entries(PRESETS).map(([k, p]) => `<option value="${k}">${p.label}</option>`).join("");
  const animOpts = animList().map(a => `<option value="${a}" ${f.anim === a ? "selected" : ""}>${a || "—"}</option>`).join("");
  const sec = document.createElement("fieldset");
  sec.className = "pf1dl-section";
  sec.innerHTML = `
    <legend>${L("PF1DL.Section")}</legend>
    <div class="form-group"><label>${L("PF1DL.Enabled")}</label>
      <input type="checkbox" name="flags.${MOD}.enabled" ${f.enabled ? "checked" : ""}></div>
    <div class="form-group"><label>${L("PF1DL.Preset")}</label>
      <select class="pf1dl-preset"><option value="">—</option>${presetOpts}</select></div>
    <div class="form-group"><label>${L("PF1DL.Bright")}</label>
      <input type="number" name="flags.${MOD}.bright" value="${f.bright ?? 20}"></div>
    <div class="form-group"><label>${L("PF1DL.Dim")}</label>
      <input type="number" name="flags.${MOD}.dim" value="${f.dim ?? 40}"></div>
    <div class="form-group"><label>${L("PF1DL.Color")}</label>
      <input type="color" name="flags.${MOD}.color" value="${f.color ?? "#ff9329"}"></div>
    <div class="form-group"><label>${L("PF1DL.Alpha")}</label>
      <input type="number" step="0.05" min="0" max="1" name="flags.${MOD}.alpha" value="${f.alpha ?? 0.3}"></div>
    <div class="form-group"><label>${L("PF1DL.Anim")}</label>
      <select name="flags.${MOD}.anim">${animOpts}</select></div>
    <div class="form-group"><label>${L("PF1DL.Speed")}</label>
      <input type="range" min="0" max="10" name="flags.${MOD}.speed" value="${f.speed ?? 5}"></div>
    <div class="form-group"><label>${L("PF1DL.Intensity")}</label>
      <input type="range" min="0" max="10" name="flags.${MOD}.intensity" value="${f.intensity ?? 5}"></div>
    <div class="form-group"><label>${L("PF1DL.Angle")}</label>
      <input type="number" min="1" max="360" name="flags.${MOD}.angle" value="${f.angle ?? 360}"></div>`;
  sec.querySelector(".pf1dl-preset").addEventListener("change", (ev) => {
    const p = PRESETS[ev.target.value];
    if (!p) return;
    const set = (n, v) => { sec.querySelector(`[name="flags.${MOD}.${n}"]`).value = v; };
    const pf = presetFlags(p);
    for (const k of ["bright", "dim", "color", "alpha", "anim", "speed", "intensity", "angle"]) set(k, pf[k]);
    sec.querySelector(`[name="flags.${MOD}.enabled"]`).checked = true;
  });
  const target = root.querySelector(".tab[data-tab='advanced']") ?? root.querySelector(".sheet-body") ?? root;
  target.appendChild(sec);
});

/* ============================================================
 * UI: botão acender/apagar na ficha do ator
 * ============================================================ */

Hooks.on("renderActorSheet", (app, html) => {
  const actor = app.actor ?? app.document;
  if (!actor?.isOwner) return;
  const root = html instanceof HTMLElement ? html : html[0];
  const activeSpells = activeSpellKeys(actor);
  for (const row of root.querySelectorAll("[data-item-id]")) {
    const item = actor.items.get(row.dataset.itemId);
    if (!item) continue;
    if (item.type === "spell") {
      const def = findSpell(item.name);
      if (def && activeSpells.has(def.key) && !row.querySelector(".pf1dl-dismiss")) {
        const b = document.createElement("a");
        b.className = "pf1dl-dismiss pf1dl-toggle active fas fa-lightbulb";
        b.title = game.i18n.localize("PF1DL.Dismiss");
        b.style.marginLeft = "4px";
        b.addEventListener("click", async (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          await dismissSpell(actor.id, def.key, game.user.id);
          ui.notifications.info(game.i18n.format("PF1DL.Dismissed", { name: item.name }));
        });
        (row.querySelector(".item-controls, .item-actions") ?? row.querySelector(".item-name") ?? row).appendChild(b);
      }
      continue;
    }
    const f = flagsOf(item);
    if (!f.enabled || row.querySelector(".pf1dl-toggle")) continue;
    const btn = document.createElement("a");
    btn.className = `pf1dl-toggle fas fa-fire ${f.active ? "active" : ""}`;
    btn.title = game.i18n.localize("PF1DL.Toggle");
    btn.style.marginLeft = "4px";
    btn.addEventListener("click", (ev) => { ev.preventDefault(); ev.stopPropagation(); toggleItem(item); });
    const slot = row.querySelector(".item-controls, .item-actions") ?? row.querySelector(".item-name") ?? row;
    slot.appendChild(btn);
  }
});

const rerenderCaster = (casterId) => { const a = game.actors.get(casterId); if (a?.sheet?.rendered) a.sheet.render(); };
for (const h of ["createAmbientLight", "deleteAmbientLight"]) Hooks.on(h, (l) => { const c = l.flags?.[MOD]?.caster; if (c) rerenderCaster(c); });
Hooks.on("updateToken", (t, change) => {
  if (!change.flags?.[MOD]) return;
  const ids = new Set(Object.values(flagsOf(t).sources ?? {}).map(s => s.caster).filter(Boolean));
  for (const a of game.actors) if (a.sheet?.rendered && a.type !== "basic") ids.add(a.id);
  for (const id of ids) if (id) rerenderCaster(id);
});

// Re-renderiza fichas abertas quando o estado muda
Hooks.on("updateItem", (item, change) => {
  if (change.flags?.[MOD] && item.parent?.sheet?.rendered) item.parent.sheet.render();
});

/* ============================================================
 * UI: lista de efeitos ativos no HUD do token (remover manualmente)
 * ============================================================ */

Hooks.on("renderTokenHUD", (hud, html) => {
  const root = html instanceof HTMLElement ? html : html[0];
  const tokenDoc = hud.object?.document;
  if (!tokenDoc || !tokenDoc.isOwner) return;
  const col = root.querySelector(".col.right") ?? root.querySelector(".right");
  if (!col || col.querySelector(".pf1dl-hud")) return;
  const b = document.createElement("div");
  b.className = "control-icon pf1dl-hud";
  b.title = game.i18n.localize("PF1DL.Sources");
  b.innerHTML = `<i class="fas fa-lightbulb"></i>`;
  b.addEventListener("click", () => showSources(tokenDoc));
  col.appendChild(b);
});

function showSources(tokenDoc) {
  const srcs = Object.entries(flagsOf(tokenDoc).sources ?? {});
  const body = srcs.length
    ? `<ul class="pf1dl-list" style="list-style:none;padding:0">${srcs.map(([k, s]) =>
        `<li><span>${foundry.utils.escapeHTML(s.label)}</span>
         <a data-key="${k}"><i class="fas fa-trash"></i> ${game.i18n.localize("PF1DL.Remove")}</a></li>`).join("")}</ul>`
    : `<p>${game.i18n.localize("PF1DL.NoSources")}</p>`;
  new Dialog({
    title: `${game.i18n.localize("PF1DL.Sources")} — ${tokenDoc.name}`,
    content: body, buttons: {},
    render: (h) => h.find("a[data-key]").on("click", async (ev) => {
      await removeSourceFor(tokenDoc.uuid, ev.currentTarget.dataset.key, game.user.id);
      ev.currentTarget.closest("li").remove();
    })
  }).render(true);
}
