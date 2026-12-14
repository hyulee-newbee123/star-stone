const STORAGE_KEY = "dnf-xingyuanshi-workshop-v1";
const COST_KEY = "dnf-xingyuanshi-cost-v1";

const state = {
  bag: [],
  targetId: null,
  matId: null,
  lastResult: null,
  lastMaterial: null,
  search: "",
  bagLimit: 24,
  pickerLimit: 24,
  history: [],
  stats: { fuses: 0, seals: 0, treasures: 0, origins: 0, skill2: 0, skill3: 0, cost: 0 },
  washLock: -1,
  fusing: false,
  hammering: false,
  bagFilter: "all",
  bagGradeFilter: "all",
  pickerSlot: null,
  pickerFilter: "all",
  pickerGradeFilter: "all",
  canOpening: false,
  canCounts: {},
  canPulls: 0,
  canLastCount: 1,
  canLastUntil: "",
  canStop: false,
  canUntilStopped: false,
};

function $(sel, root = document) {
  return root.querySelector(sel);
}

function $$(sel, root = document) {
  return [...root.querySelectorAll(sel)];
}

function sfx(name, ...args) {
  const api = window.Sfx;
  if (api && typeof api[name] === "function") api[name](...args);
}

function toast(msg, kind) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove("show"), 2200);
  if (kind === "deny") sfx("deny");
}

function save() {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      bag: state.bag.map(serializeStone),
      targetId: state.targetId,
      matId: state.matId,
      ring: $("#use-ring").checked,
      quick: $("#quick-fuse").checked,
      stats: state.stats,
      history: state.history.slice(0, 20),
      canCounts: state.canCounts,
      canPulls: state.canPulls,
    })
  );
}

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (!raw) return;
    state.bag = (raw.bag || []).map(restoreStone);
    state.targetId = findStone(raw.targetId)?.id || null;
    const mat = findStone(raw.matId);
    state.matId = canFuse(mat) && mat.id !== state.targetId ? mat.id : null;
    $("#use-ring").checked = !!raw.ring;
    $("#quick-fuse").checked = !!raw.quick;
    state.stats = { fuses: 0, seals: 0, treasures: 0, origins: 0, skill2: 0, skill3: 0, cost: 0, ...raw.stats };
    state.history = raw.history || [];
    state.canCounts = raw.canCounts && typeof raw.canCounts === "object" ? raw.canCounts : {};
    state.canPulls = Number(raw.canPulls) || 0;
  } catch {
    /* ignore broken save */
  }
}

function findStone(id) {
  return state.bag.find((s) => s.id === id);
}

function removeStone(id) {
  state.bag = state.bag.filter((s) => s.id !== id);
  if (state.targetId === id) {
    state.targetId = null;
    state.washLock = -1;
  }
  if (state.matId === id) state.matId = null;
}

function addStone(stone, silent = false) {
  state.bag.unshift(stone);
  if (!silent) {
    if (stone.seal) state.stats.seals++;
    if (stone.treasure) state.stats.treasures++;
    if (isQuadOrigin(stone)) state.stats.origins++;
    const epicSkills = epicSkillCount(stone);
    if (epicSkills === 2) state.stats.skill2++;
    if (epicSkills === 3) state.stats.skill3++;
  }
}

function addCost(n) {
  if (!n) return;
  state.stats.cost = (state.stats.cost || 0) + n;
}

function fmtCost(n) {
  return `${Number(n || 0).toLocaleString("zh-CN")}`;
}

function costYuan(n) {
  return `${fmtCost(n)} 元`;
}

function cloneCost(src) {
  const c = src || {};
  const g = c.generate || {};
  return {
    generate: { 1: g[1], 2: g[2], 3: g[3], 4: g[4] },
    ring: c.ring,
    blade: c.blade,
    finalBlade: c.finalBlade,
  };
}

function parseYuan(raw, fallback) {
  if (raw === "" || raw == null) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return n;
}

function sanitizeCost(raw, fallback) {
  const base = cloneCost(fallback || DEFAULT_COST);
  const src = raw && typeof raw === "object" ? raw : {};
  const g = src.generate || {};
  return {
    generate: {
      1: parseYuan(g[1], base.generate[1]),
      2: parseYuan(g[2], base.generate[2]),
      3: parseYuan(g[3], base.generate[3]),
      4: parseYuan(g[4], base.generate[4]),
    },
    ring: parseYuan(src.ring, base.ring),
    blade: parseYuan(src.blade, base.blade),
    finalBlade: parseYuan(src.finalBlade, base.finalBlade),
  };
}

function applyCost(next) {
  const c = sanitizeCost(next, DEFAULT_COST);
  COST.generate[1] = c.generate[1];
  COST.generate[2] = c.generate[2];
  COST.generate[3] = c.generate[3];
  COST.generate[4] = c.generate[4];
  COST.ring = c.ring;
  COST.blade = c.blade;
  COST.finalBlade = c.finalBlade;
}

function saveCost() {
  try {
    localStorage.setItem(COST_KEY, JSON.stringify(cloneCost(COST)));
  } catch {
    /* ignore quota */
  }
}

function loadCost() {
  try {
    applyCost(JSON.parse(localStorage.getItem(COST_KEY) || "null"));
  } catch {
    applyCost(DEFAULT_COST);
  }
}

function fillCostInputs() {
  const set = (id, n) => {
    const el = $(id.startsWith("#") ? id : `#${id}`);
    if (el) el.value = String(n);
  };
  set("cost-gen-1", COST.generate[1]);
  set("cost-gen-2", COST.generate[2]);
  set("cost-gen-3", COST.generate[3]);
  set("cost-gen-4", COST.generate[4]);
  set("cost-ring", COST.ring);
  set("cost-blade", COST.blade);
  set("cost-final-blade", COST.finalBlade);
}

function readCostInputs() {
  applyCost({
    generate: {
      1: parseYuan($("#cost-gen-1")?.value, COST.generate[1]),
      2: parseYuan($("#cost-gen-2")?.value, COST.generate[2]),
      3: parseYuan($("#cost-gen-3")?.value, COST.generate[3]),
      4: parseYuan($("#cost-gen-4")?.value, COST.generate[4]),
    },
    ring: parseYuan($("#cost-ring")?.value, COST.ring),
    blade: parseYuan($("#cost-blade")?.value, COST.blade),
    finalBlade: parseYuan($("#cost-final-blade")?.value, COST.finalBlade),
  });
}

function onCostEdited(ev) {
  readCostInputs();
  saveCost();
  fillConfigCopy();
  if (ev && ev.type === "change") fillCostInputs();
}

function resetCost() {
  applyCost(DEFAULT_COST);
  saveCost();
  fillCostInputs();
  fillConfigCopy();
  toast("已恢复默认价");
}

function stoneHTML(stone, opts = {}) {
  const g = GRADE_META[stone.grade];
  const cls = [
    "stone",
    `grade-${stone.grade}`,
    stone.seal ? "seal" : "",
    opts.selectedTarget ? "selected-target" : "",
    opts.selectedMat ? "selected-mat" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const affixLis = stone.affixes
    .map(
      (a, i) => `
      <li class="${a.crown ? "crown" : ""} ${opts.lockable && state.washLock === i ? "wash-lock locked" : "wash-lock"}"
          data-lock="${i}">
        <span class="r-${a.rarity}">${formatAffix(a)}</span>
        <span class="rarity r-${a.rarity}">${RARITY_META[a.rarity].name}</span>
      </li>`
    )
    .join("");

  const tags = [
    stone.treasure ? `<span class="tag treasure">珍品</span>` : "",
    stone.seal ? `<span class="tag seal">玉玺</span>` : "",
    stone.hammered ? `<span class="tag hammer">${stone.finalHammered ? "已终炼" : "已锤炼"}</span>` : "",
    isQuadOrigin(stone) ? `<span class="tag origin-god">四起源</span>` : "",
    `<span class="tag">洗练 ${stone.washLeft}/${WASH_LIMIT}</span>`,
  ].join("");

  const actions = opts.actions
    ? `<div class="stone-actions">
        <button class="btn ${opts.selectedTarget ? "on-target" : ""}" data-act="target" data-id="${stone.id}">${opts.selectedTarget ? "已是目标" : "设为目标"}</button>
        <button class="btn ${opts.selectedMat ? "on-mat" : ""}" data-act="mat" data-id="${stone.id}">${opts.selectedMat ? "已是材料" : "设为材料"}</button>
        <button class="btn danger" data-act="drop" data-id="${stone.id}">分解</button>
      </div>`
    : opts.canDrop
      ? `<div class="stone-actions">
        <button class="btn danger" data-act="drop" data-id="${stone.id}">分解</button>
      </div>`
    : "";

  const ribbon = opts.selectedTarget
    ? `<div class="stone-ribbon target">目标</div>`
    : opts.selectedMat
      ? `<div class="stone-ribbon mat">材料</div>`
      : "";

  return `
    <article class="${cls}" data-id="${stone.id}" ${opts.picker ? 'role="button" tabindex="0"' : ""} ${opts.actions ? 'draggable="true"' : ""}>
      ${ribbon}
      <div class="stone-top">
        <div class="stone-name">${stoneTitle(stone)}</div>
        <div class="star-idx">星序 ${String(stone.starIndex).padStart(2, "0")} · ${STAR_NAMES[stone.starIndex - 1]}</div>
      </div>
      <div class="exo">抗魔 +${stone.exorcism} · ${g.name} · ${g.slots} 词条</div>
      <ul class="affixes">${affixLis}</ul>
      <div class="tags">${tags}</div>
      ${actions}
    </article>`;
}

function renderStats() {
  $("#stat-fuses").textContent = state.stats.fuses;
  $("#stat-seals").textContent = state.stats.seals;
  if ($("#stat-origins")) $("#stat-origins").textContent = state.stats.origins || 0;
  $("#stat-bag").textContent = state.bag.length;
  if ($("#stat-skill2")) $("#stat-skill2").textContent = state.stats.skill2 || 0;
  if ($("#stat-skill3")) $("#stat-skill3").textContent = state.stats.skill3 || 0;
  if ($("#stat-cost")) $("#stat-cost").textContent = costYuan(state.stats.cost);
}

function canFuse(stone) {
  return !!stone && !stone.hammered && !stone.finalHammered;
}

function matchStoneFilter(stone, filter, gradeFilter, query) {
  if (query) {
    const star = String(stone.starIndex).padStart(2, "0");
    const labels = [stoneTitle(stone), "星序 " + star, STAR_NAMES[stone.starIndex - 1],
      ...stone.affixes.map((a) => RARITY_META[a.rarity].name + formatAffix(a))];
    if (!labels.some((label) => label.includes(query))) return false;
  }
  if (gradeFilter && gradeFilter !== "all" && stone.grade !== gradeFilter) return false;
  if (filter === "treasure") return stone.treasure;
  if (filter === "seal") return stone.seal;
  if (String(filter).startsWith("crown")) {
    return crownCount(stone) === Number(String(filter).slice(5));
  }
  return true;
}

function bagVisible() {
  return state.bag.filter((s) => matchStoneFilter(s, state.bagFilter, state.bagGradeFilter, state.search));
}

function moreStones(total, limit) {
  if (total <= limit) return "";
  return `<button class="btn" data-more type="button">继续显示（已展示 ${limit} / ${total}）</button>`;
}

function renderBag() {
  const t = findStone(state.targetId);
  const m = findStone(state.matId);
  const list = bagVisible();
  const count = list.length === state.bag.length ? list.length : list.length + " / " + state.bag.length;
  const bits = [count + " 颗"];
  $("#go-forge").textContent = t && m ? "去合成 · 已配对" : "去合成";
  $$(".bag-toolbar .stone-search").forEach((field) => {
    if (field !== document.activeElement) field.value = state.search;
  });
  if (t) bits.push("已选目标");
  if (m) bits.push("已选材料");
  $$(".bag-summary").forEach((el) => {
    el.textContent = bits.join(" · ");
  });
  $$(".bag-filters [data-bag-grade]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.bagGrade === state.bagGradeFilter);
  });
  $$(".bag-filters [data-bag-filter]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.bagFilter === state.bagFilter);
  });
  const box = $(".panel.active .inventory");
  if (!box) return;
  if (!state.bag.length) {
    box.innerHTML = '<div class="empty">背包里还没有星源石<br>自定义一颗，或批量打造一组胚子</div>';
    return;
  }
  if (!list.length) {
    box.innerHTML = '<div class="empty">未找到匹配的星源石<br><button class="btn" data-reset>重置筛选</button></div>';
    return;
  }
  box.innerHTML = list.slice(0, state.bagLimit).map((s) => stoneHTML(s, {
    actions: true,
    selectedTarget: s.id === state.targetId,
    selectedMat: s.id === state.matId,
  })).join("") + moreStones(list.length, state.bagLimit);
}

function socketContent(stone, target) {
  const role = target ? "目标石" : "材料石";
  if (!stone) {
    const hint = target ? "继承品级与星序" : "提供候选词条";
    return `<button class="socket-empty socket-pick" type="button"><b>＋</b>选择${role}<small>${hint}</small></button>`;
  }
  return stoneHTML(stone) + `<button class="btn socket-pick" type="button">更换${role}</button>`;
}

function matchingMaterial() {
  const last = state.lastMaterial;
  if (!last || !state.targetId || state.matId) return null;
  return state.bag.find((s) => canFuse(s) && s.id !== state.targetId && !s.seal &&
    s.grade === last.grade && crownCount(s) === crownCount(last) && epicSkillCount(s) === epicSkillCount(last));
}

function fuseStep(t, m) {
  const candidates = state.bag.filter(canFuse);
  if (candidates.length < 2) return { label: "去打造胚子", hint: "需要两颗未锤炼的星源石，当前可用 " + candidates.length + " 颗", tab: "craft" };
  if (!canFuse(t)) return { label: "选择目标石", hint: t ? "已锤炼的石头无法参与合成，请更换目标。" : "结果将继承目标石的品级与星序", slot: "target" };
  if (!canFuse(m)) return { label: "选择材料石", hint: "已选 " + stoneTitle(t) + "，还差一颗材料石", slot: "mat" };
  const ring = $("#use-ring").checked;
  return {
    label: "开始合成",
    hint: `消耗两颗石头 · 继承${GRADE_META[t.grade].name}星序 ${t.starIndex} · ${ring ? "固能环 " + costYuan(COST.ring) : "词条品级重随机"}`,
  };
}

function renderSockets() {
  const t = findStone(state.targetId);
  const m = findStone(state.matId);
  $("#socket-target").innerHTML = socketContent(t, true);
  $("#socket-mat").innerHTML = socketContent(m, false);
  $('[data-clear="target"]').disabled = !t;
  $('[data-clear="mat"]').disabled = !m;
  $("#swap-stones").disabled = !canFuse(t) || !canFuse(m);
  const refill = matchingMaterial();
  $("#refill-stone").hidden = !refill;
  if (refill) $("#refill-stone").textContent = "补同类 · " + stoneTitle(refill);
  const step = fuseStep(t, m);
  const preview = $("#fuse-preview");
  preview.textContent = step.hint;
  if (canFuse(t) && canFuse(m)) {
    const chance = sealChance(t, m, $("#use-ring").checked);
    const pct = (chance * 100).toLocaleString("zh-CN", { maximumFractionDigits: chance >= .01 ? 2 : 6 });
    const seal = document.createElement("strong");
    seal.textContent = (t.seal || m.seal ? "将消耗玉玺 · " : "") + "本次玉玺概率 " + pct + "%";
    preview.appendChild(seal);
  }
  $("#btn-fuse").textContent = state.fusing ? "凝结中…" : step.label;
  $("#btn-fuse").disabled = state.fusing;
  const feedback = $("#fuse-feedback");
  feedback.hidden = !state.lastResult || state.lastResult !== t;
  if (!feedback.hidden) feedback.textContent = "上次合成 · " + stoneTitle(t) + " · 抗魔 +" + t.exorcism + "，已放入目标槽";
  if (canFuse(t) && canFuse(m)) renderLiveOdds(t, m);
  else $("#live-odds").replaceChildren();
}

function renderHistory() {
  const box = $("#history");
  if (!state.history.length) {
    box.innerHTML = `<div class="empty">尚无合成记录</div>`;
    return;
  }
  box.innerHTML = state.history
    .map((h) => {
      const cls = h.seal ? "seal" : "";
      return `<div class="odds-card ${cls}">
        <div class="stone-top">
          <span class="stone-name grade-${h.grade}" style="font-family:ZCOOL XiaoWei,serif">${h.title}</span>
          <span class="star-idx">${h.when}</span>
        </div>
        <div class="hint" style="margin:0">${h.detail}</div>
      </div>`;
    })
    .join("");
}

// 玉玺要求整颗史诗石的四条全为史诗及以上技攻。不开环时还要逐条重掷品级。
function sealChance(target, material, ring) {
  if (target.grade !== "epic") return 0;
  const count = ring ? epicSkillCount : skillCount;
  const odds = skillOdds(target.grade, count(target), material.grade, count(material));
  const allSkills = odds.dist[odds.draws].p;
  if (ring) return allSkills;
  const total = Object.values(WASH_TABLE).reduce((sum, weight) => sum + weight, 0);
  return allSkills * (WASH_TABLE.epic / total) ** odds.draws;
}

function renderLiveOdds(t, m) {
  const odds = skillOdds(t.grade, crownCount(t), m.grade, crownCount(m));
  const possible = odds.dist.filter((d) => d.p > 1e-10);
  const best = possible[possible.length - 1];
  const rows = odds.dist
    .filter((d) => d.p > 1e-10)
    .map((d) => {
      const pct = (d.p * 100).toFixed(1);
      return `<div class="bar-row">
        <span>${d.k} 皇冠</span>
        <div class="bar"><i style="width:${(d.p * 100).toFixed(1)}%"></i></div>
        <span>${pct}%</span>
      </div>`;
    })
    .join("");
  $("#live-odds").innerHTML = `
    <div class="odds-card">
      <div class="odds-head"><strong>本次皇冠分布</strong><span>最多 ${best.k} 皇冠 · ${(best.p * 100).toFixed(1)}%</span></div>
      <div class="hint" style="margin-bottom:8px">
        官方单槽：目标词条 ${fmtPct(odds.weights.display.target)} · 材料词条 ${fmtPct(odds.weights.display.material)}
        <br>首槽皇冠 ${(odds.pSlot * 100).toFixed(2)}% · 不放回抽 ${odds.draws} 条
      </div>
      ${rows}
    </div>`;
}

function setTarget(id) {
  if (state.matId === id) {
    if (state.targetId && !$("#panel-hammer").classList.contains("active")) return toast("这颗已是材料，可在合成页互换", "deny");
    state.matId = null;
  }
  if ($("#panel-forge").classList.contains("active") && !canFuse(findStone(id))) return toast("已锤炼的星源石不能合成", "deny");
  state.washLock = -1;
  state.targetId = id;
  sfx("selectTarget");
  refresh();
}

function setMat(id) {
  if (!canFuse(findStone(id))) return toast("已锤炼的星源石不能作材料", "deny");
  if (state.targetId === id) {
    if (state.matId) return toast("这颗已是目标，可在合成页互换", "deny");
    state.targetId = null;
    state.washLock = -1;
  }
  state.matId = id;
  sfx("selectMat");
  refresh();
}

function toggleTarget(id) {
  if (state.targetId === id) {
    state.targetId = null;
    sfx("unslot");
    refresh();
    return;
  }
  setTarget(id);
}

function toggleMat(id) {
  if (state.matId === id) {
    state.matId = null;
    sfx("unslot");
    refresh();
    return;
  }
  setMat(id);
}

function pickerVisible() {
  const otherId = state.pickerSlot === "target" ? state.matId : state.targetId;
  const query = $("#picker-search").value.trim();
  return state.bag.filter((s) => canFuse(s) && s.id !== otherId &&
    matchStoneFilter(s, state.pickerFilter, state.pickerGradeFilter, query));
}

function openStonePicker(slot) {
  state.pickerSlot = slot;
  state.pickerLimit = 24;
  $("#picker-search").value = "";
  $("#stone-picker-list").scrollTop = 0;
  state.pickerFilter = "all";
  state.pickerGradeFilter = "all";
  const box = $("#stone-picker");
  if (!box) return;
  box.hidden = false;
  box.classList.add("show");
  document.body.classList.add("picker-open");
  renderStonePicker();
  $(".app").inert = true;
  $("#stone-picker-close").focus({ preventScroll: true });
  sfx("tab");
}

function closeStonePicker() {
  const slot = state.pickerSlot;
  state.pickerSlot = null;
  $(".app").inert = false;
  $("#socket-" + slot + " .socket-pick")?.focus({ preventScroll: true });
  const box = $("#stone-picker");
  if (!box) return;
  box.classList.remove("show");
  box.hidden = true;
  document.body.classList.remove("picker-open");
}

function renderStonePicker() {
  const title = $("#stone-picker-title");
  const list = $("#stone-picker-list");
  if (!title || !list || !state.pickerSlot) return;
  title.textContent = state.pickerSlot === "target" ? "选择目标石" : "选择材料石";
  $$("#stone-picker-filters [data-picker-grade]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.pickerGrade === state.pickerGradeFilter);
  });
  $$("#stone-picker-filters [data-picker-filter]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.pickerFilter === state.pickerFilter);
  });
  const stones = pickerVisible();
  $("#picker-count").textContent = `${stones.length} 颗可选 · 已排除另一槽和已锤炼的石头`;
  if (!stones.length) {
    list.innerHTML = '<div class="empty">没有匹配的星源石<br><button class="btn" data-reset>重置筛选</button> <button class="btn" data-craft>去打造</button></div>';
    return;
  }
  list.innerHTML = stones.slice(0, state.pickerLimit)
    .map((s) => stoneHTML(s, {
      picker: true,
      selectedTarget: s.id === state.targetId,
      selectedMat: s.id === state.matId,
    })).join("") + moreStones(stones.length, state.pickerLimit);
}

let pickerDrag = { y: 0, moved: false };

function switchTab(tab) {
  const panel = $(`#panel-${tab}`);
  if (!panel) return;
  $$(".tabs [data-tab]").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  $$(".panel").forEach((p) => p.classList.toggle("active", p.id === `panel-${tab}`));
  const current = $(`.tabs [data-tab="${tab}"]`);
  const otherPage = !$(`.nav-bar [data-go-tab="${tab}"]`);
  $("#nav-more").textContent = otherPage ? current.textContent.trim() + " ▾" : "更多";
  $("#nav-more").classList.toggle("active", otherPage);
  $$(".nav-bar [data-go-tab], .tabs [data-tab]").forEach((btn) => {
    if ((btn.dataset.goTab || btn.dataset.tab) === tab) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  });
  closeSidenav();
  if (tab === "craft" || tab === "forge") renderBag();
  if (tab === "forge") renderSockets();
  if (tab === "hammer") renderHammer();
  if (window.matchMedia("(max-width: 900px)").matches) {
    $(".nav-bar")?.scrollIntoView({ block: "start" });
  }
}

function syncNavToggle() {
  const btn = $("#btn-nav-open");
  if (!btn) return;
  const open = document.body.classList.contains("sidenav-open");
  btn.textContent = open ? "关闭" : "菜单";
  btn.title = open ? "关闭菜单" : "打开菜单";
  btn.setAttribute("aria-expanded", open ? "true" : "false");
  $("#nav-more").setAttribute("aria-expanded", String(open));
}

function openSidenav() {
  const bar = $("#sidenav-backdrop");
  document.body.classList.add("sidenav-open");
  if (bar) {
    bar.hidden = false;
    bar.classList.add("show");
  }
  syncNavToggle();
}

function closeSidenav() {
  const bar = $("#sidenav-backdrop");
  document.body.classList.remove("sidenav-open");
  if (bar) {
    bar.classList.remove("show");
    bar.hidden = true;
  }
  syncNavToggle();
}

function toggleSidenav() {
  if (document.body.classList.contains("sidenav-open")) closeSidenav();
  else openSidenav();
}

function refresh() {
  renderBag();
  renderSockets();
  renderHistory();
  renderStats();
  renderWash();
  if ($("#panel-hammer").classList.contains("active")) renderHammer();
  save();
}

function defaultSlotRarity(grade) {
  if (grade === "epic") return "epic";
  if (grade === "artifact") return "artifact";
  return "rare";
}

function affixTypeOptions(selected) {
  return AFFIX_CONFIG.map(
    (t) => `<option value="${t.id}" ${t.id === selected ? "selected" : ""}>${t.name}</option>`
  ).join("");
}

function rarityOptions(selected) {
  const allowed = EMBRYO_RARITIES.includes(selected) ? selected : "epic";
  return EMBRYO_RARITIES.map(
    (key) =>
      `<option value="${key}" ${key === allowed ? "selected" : ""}>${RARITY_META[key].name}</option>`
  ).join("");
}

function renderCustomSlots() {
  const box = $("#custom-slots");
  if (!box) return;
  const grade = $("#custom-grade").value;
  const slots = GRADE_META[grade].slots;
  const rarity = defaultSlotRarity(grade);
  const prev = $$(".custom-slot", box).map((row) => ({
    typeId: $("[data-type]", row)?.value || "",
    rarity: $("[data-rarity]", row)?.value || rarity,
  }));
  const used = prev.filter((p) => p.typeId).map((p) => p.typeId);
  box.innerHTML = Array.from({ length: slots }, (_, i) => {
    let keep = prev[i];
    if (!keep || !keep.typeId) {
      keep = i === 0 ? { typeId: "skillAtk", rarity } : randomPlainSpec(used);
      used.push(keep.typeId);
    }
    return `<div class="custom-slot">
      <span class="slot-idx">槽 ${i + 1}</span>
      <select data-type>${affixTypeOptions(keep.typeId)}</select>
      <select data-rarity>${rarityOptions(keep.rarity)}</select>
    </div>`;
  }).join("");
}

function batchSize(skillN) {
  return Number($("#batch-count").value) || (skillN === 1 ? 100 : 10);
}

function showCraftPrices() {
  const skills = $$(".custom-slot").filter((row) =>
    $("[data-type]", row).value === "skillAtk" && $("[data-rarity]", row).value === "epic"
  ).length;
  $("#btn-custom").textContent = "放入背包 · " + costYuan(COST.generate[skills]);
  $$("[data-skills]").forEach((button) => {
    const skillN = Number(button.dataset.skills);
    const count = batchSize(skillN);
    button.innerHTML = `<strong>${skillN} 史诗技攻 × ${count}</strong><small>${costYuan(count * COST.generate[skillN])}</small>`;
  });
}

function doBatchEpicSkill(count, skillN) {
  const stones = spawnEpicSkillStones(count, skillN);
  // 按界面顺序放入，前两张卡片对应当前的目标和材料。
  for (let i = stones.length - 1; i >= 0; i--) addStone(stones[i]);
  addCost(count * (COST.generate[skillN] || 0));
  state.targetId = stones[0].id;
  state.matId = stones[1]?.id || null;
  state.washLock = -1;
  clearBagSearch();
  sfx("batch");
  const fee = COST.generate[skillN];
  toast(
    fee
      ? `已放入 ${count} 颗 ${skillN} 史诗技攻，花费 ${costYuan(count * fee)}`
      : `已放入 ${count} 颗 ${skillN} 史诗技攻随机石，可去合成或锤炼`
  );
  refresh();
}

function doCustom() {
  const grade = $("#custom-grade").value;
  const star = Number($("#custom-star").value);
  const specs = $$(".custom-slot").map((row) => ({
    typeId: $("[data-type]", row).value,
    rarity: $("[data-rarity]", row).value,
  }));
  const stone = makeStoneFromSpecs(grade, star, specs);
  addStone(stone);
  const fee = COST.generate[epicSkillCount(stone)] || 0;
  addCost(fee);
  if (!canFuse(findStone(state.targetId)) || (state.matId && isHammerCandidate(stone))) {
    state.targetId = stone.id;
    state.washLock = -1;
  } else if (!state.matId) {
    state.matId = stone.id;
  }
  clearBagSearch();
  sfx("craft");
  toast(
    fee
      ? `已放入背包，花费 ${costYuan(fee)}`
      : isHammerCandidate(stone)
        ? "已放入背包，可去锤炼页锻打"
        : "已放入背包，可去合成或洗练"
  );
  refresh();
}

function shuffleCopy(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function consumeAffix(pool, drawn) {
  if (!pool.length || !drawn) return;
  let idx = drawn.id ? pool.findIndex((a) => a.id === drawn.id) : -1;
  if (idx < 0) idx = pool.findIndex((a) => a.typeId === drawn.typeId && a.rarity === drawn.rarity);
  if (idx < 0) idx = pool.findIndex((a) => a.typeId === drawn.typeId);
  if (idx >= 0) pool.splice(idx, 1);
}

function randomReelAffix() {
  const type = pick(AFFIX_CONFIG);
  const rarity = pick(EMBRYO_RARITIES);
  return { typeId: type.id, rarity, crown: shouldHaveCrown(type) };
}

function reelItemHTML(affix) {
  return `<div class="fuse-reel-item${affix.crown ? " crown" : ""}">
    <span class="r-${affix.rarity}">${formatAffix(affix)}</span>
    <span class="rarity r-${affix.rarity}">${RARITY_META[affix.rarity].name}</span>
  </div>`;
}

function fillReelStrip(reel, pool) {
  const source = pool.length ? pool : [randomReelAffix()];
  const cycle = shuffleCopy(source);
  const items = cycle.concat(cycle);
  const strip = $(".fuse-reel-strip", reel);
  strip.innerHTML = items.map(reelItemHTML).join("");
  strip.style.setProperty("--reel-step", `${cycle.length * 48}px`);
  strip.style.setProperty("--reel-duration", `${Math.max(0.22, cycle.length * 0.11)}s`);
  reel.classList.remove("rolling");
  void strip.offsetWidth;
  reel.classList.add("rolling");
}

function lockReel(reel, affix) {
  if (reel.classList.contains("locked")) return;
  reel.classList.remove("rolling");
  $(".fuse-reel-strip", reel).innerHTML = reelItemHTML(affix);
  reel.classList.add("locked");
  if (affix.typeId === "skillAtk") reel.classList.add("hit-skill");
  if (affix.crown) reel.classList.add("hit-crown");
  sfx("reelLock", affix);
}

function playFuseReveal(stone, sourcePool = []) {
  const overlay = $("#fuse-reveal");
  const g = GRADE_META[stone.grade];
  overlay.innerHTML = `
    <div class="fuse-reveal-card grade-${stone.grade}${stone.seal ? " is-seal" : ""}">
      <div class="fuse-reveal-eyebrow">星核共鸣</div>
      <div class="fuse-reveal-title" id="fuse-reveal-title">星源凝结中</div>
      <div class="fuse-reveal-meta">${g.name} · 星序 ${String(stone.starIndex).padStart(2, "0")} · ${STAR_NAMES[stone.starIndex - 1]}</div>
      <ul class="fuse-reels">
        ${stone.affixes
          .map(
            (_, i) => `<li class="fuse-reel rolling" data-reel="${i}">
              <div class="fuse-reel-mask"><div class="fuse-reel-strip"></div></div>
            </li>`
          )
          .join("")}
      </ul>
      <div class="fuse-reveal-tags" id="fuse-reveal-tags"></div>
      <div class="fuse-reveal-actions">
        <button class="btn" type="button" id="btn-skip-reveal">跳过动画</button>
      </div>
    </div>`;
  overlay.classList.add("show");
  sfx("fuseStart");

  const remaining = sourcePool.map(cloneAffix);
  const reels = $$(".fuse-reel", overlay);
  const spinOpenReels = () => {
    reels.forEach((reel) => {
      if (!reel.classList.contains("locked")) fillReelStrip(reel, remaining);
    });
  };
  spinOpenReels();

  return new Promise((resolve) => {
    let settled = false;
    const timers = [];
    const finish = (delay) => {
      if (settled) return;
      settled = true;
      timers.forEach(clearTimeout);
      setTimeout(() => {
        overlay.onclick = null;
        overlay.classList.remove("show");
        overlay.innerHTML = "";
        resolve();
      }, delay);
    };

    const showTags = () => {
      sfx("fuseDone", stone);
      const title = $("#fuse-reveal-title");
      if (title) {
        title.textContent = "凝结完成";
        title.classList.add("done");
      }
      const tags = $("#fuse-reveal-tags");
      if (!tags) return;
      tags.innerHTML = [
        stone.treasure ? `<span class="tag treasure">珍品</span>` : "",
        stone.seal ? `<span class="tag seal">玉玺</span>` : "",
      ].join("");
      requestAnimationFrame(() => tags.classList.add("show"));
    };

    const lockSlot = (i) => {
      const affix = stone.affixes[i];
      lockReel(reels[i], affix);
      consumeAffix(remaining, affix);
      spinOpenReels();
    };

    stone.affixes.forEach((_, i) => {
      timers.push(setTimeout(() => lockSlot(i), 720 + i * 640));
    });

    timers.push(
      setTimeout(() => {
        showTags();
        finish(stone.seal ? 1100 : 800);
      }, 720 + (stone.affixes.length - 1) * 640 + 560)
    );

    const skip = () => {
      if (settled) return;
      sfx("skip");
      stone.affixes.forEach((affix, i) => lockReel(reels[i], affix));
      showTags();
      finish(360);
    };
    $("#btn-skip-reveal")?.addEventListener("click", skip);
    overlay.onclick = (e) => {
      if (e.target === overlay) skip();
    };
    $("#btn-skip-reveal").focus({ preventScroll: true });
  });
}

async function doFuse() {
  if (state.fusing || state.hammering) return;
  const t = findStone(state.targetId);
  const m = findStone(state.matId);
  const step = fuseStep(t, m);
  if (step.tab) return switchTab(step.tab);
  if (step.slot) return openStonePicker(step.slot);
  if (t.id === m.id) return toast("请选两颗不同的星源石", "deny");
  const useRing = $("#use-ring").checked;
  const before = `${stoneTitle(t)} + ${stoneTitle(m)}`;
  const sourcePool = [...t.affixes, ...m.affixes].map(cloneAffix);
  const { result, error } = synthesize(t, m, useRing);
  if (error) return toast(error, "deny");

  removeStone(t.id);
  removeStone(m.id);
  addStone(result);
  if (useRing) addCost(COST.ring);
  state.targetId = result.id;
  state.matId = null;
  state.lastResult = result;
  state.lastMaterial = m;
  state.washLock = -1;
  state.stats.fuses++;
  state.history.unshift({
    title: stoneTitle(result),
    grade: result.grade,
    seal: result.seal,
    detail: `${before}${useRing ? " · 固能环" : ""} → ${stoneTitle(result)} · 抗魔 +${result.exorcism}`,
    when: new Date().toLocaleTimeString(),
  });
  state.history.length = Math.min(20, state.history.length);

  state.fusing = true;
  $("#btn-fuse").disabled = true;
  $("#btn-fuse").textContent = "凝结中…";
  const quick = $("#quick-fuse").checked;
  try {
    save();
    if (quick) sfx("fuseDone", result);
    else {
      $(".app").inert = true;
      await playFuseReveal(result, sourcePool);
    }
  } finally {
    state.fusing = false;
    $(".app").inert = false;
    refresh();
  }
  if (!quick) $("#btn-fuse").focus({ preventScroll: true });
  if (result.seal && !quick) flashSeal();
}

function fillBurstLayer(el, count, shardRatio = 0.28) {
  if (!el) return;
  const bits = [];
  for (let i = 0; i < count; i++) {
    const ang = (Math.PI * 2 * i) / count + Math.random() * 0.55;
    const dist = 26 + Math.random() * 68;
    const tx = (Math.cos(ang) * dist).toFixed(1);
    const ty = (Math.sin(ang) * dist).toFixed(1);
    const delay = (Math.random() * 0.28).toFixed(2);
    const dur = (0.55 + Math.random() * 0.95).toFixed(2);
    const shard = Math.random() < shardRatio;
    const w = shard ? (2 + Math.random() * 3).toFixed(1) : (3 + Math.random() * 9).toFixed(1);
    const h = shard ? (16 + Math.random() * 34).toFixed(1) : w;
    bits.push(
      `<i class="fx-spark${shard ? " shard" : ""}" style="--tx:${tx}vmin;--ty:${ty}vmin;--rot:${((ang * 180) / Math.PI).toFixed(1)}deg;width:${w}px;height:${h}px;animation-delay:${delay}s;animation-duration:${dur}s"></i>`
    );
  }
  el.innerHTML = bits.join("");
}

function replayOverlay(el) {
  el.classList.remove("show", "boom");
  void el.offsetWidth;
  el.classList.add("show");
}

function flashSeal() {
  sfx("seal");
  const el = $("#seal-flash");
  fillBurstLayer($("#seal-sparks"), 56, 0.22);
  replayOverlay(el);
  setTimeout(() => {
    el.classList.remove("show");
    const sparks = $("#seal-sparks");
    if (sparks) sparks.innerHTML = "";
  }, 2200);
}

function fillHammerStrip(reel, typeId) {
  const pool = ["artifact", "epic", "transcendent", "origin"];
  const items = Array.from({ length: 12 }, () => {
    const rarity = pick(pool);
    return { typeId, rarity, crown: shouldHaveCrown(getAffixType(typeId)) };
  });
  const strip = $(".fuse-reel-strip", reel);
  strip.innerHTML = items.map(reelItemHTML).join("");
  strip.style.setProperty("--reel-step", "48px");
  strip.style.setProperty("--reel-duration", "0.14s");
}

function lockHammerReel(reel, before, after) {
  if (reel.classList.contains("locked")) return;
  const steps = RARITY_META[after.rarity].rank - RARITY_META[before.rarity].rank;
  let extra = "";
  if (steps >= 2) extra = " · 连升";
  else if (steps === 1) extra = " · 升";
  reel.classList.remove("rolling");
  $(".fuse-reel-strip", reel).innerHTML = `
    <div class="fuse-reel-item${after.crown ? " crown" : ""}">
      <span class="r-${after.rarity}">${formatAffix(after)}</span>
      <span class="rarity r-${after.rarity}">${RARITY_META[after.rarity].name}${extra}</span>
    </div>`;
  reel.classList.add("locked");
  if (steps >= 1) reel.classList.add("hit-up");
  if (steps >= 2) reel.classList.add("hit-double");
  if (after.rarity === "origin") reel.classList.add("hit-origin");
  if (steps <= 0) reel.classList.add("miss");
  sfx("hammerLock", steps, after.rarity);
}

function playOriginGodFlash() {
  sfx("originGod");
  const el = $("#origin-flash");
  const box = $("#origin-sparks");
  fillBurstLayer(box, 84, 0.38);
  replayOverlay(el);
  const boomT = setTimeout(() => {
    el.classList.add("boom");
    fillBurstLayer(box, 96, 0.45);
  }, 1720);
  return new Promise((resolve) => {
    setTimeout(() => {
      clearTimeout(boomT);
      el.classList.remove("show", "boom");
      box.innerHTML = "";
      resolve();
    }, 4000);
  });
}

function playHammerReveal(stone, beforeAffixes) {
  const overlay = $("#fuse-reveal");
  const g = GRADE_META[stone.grade];
  const quad = isQuadOrigin(stone);
  overlay.innerHTML = `
    <div class="fuse-reveal-card grade-${stone.grade}" id="hammer-reveal-card">
      <div class="fuse-reveal-eyebrow">${stone.finalHammered ? "星核终炼" : "星核锻打"}</div>
      <div class="fuse-reveal-title" id="fuse-reveal-title">${stone.finalHammered ? "终炼进行中" : "锤炼进行中"}</div>
      <div class="fuse-reveal-meta">${g.name} · 星序 ${String(stone.starIndex).padStart(2, "0")} · ${STAR_NAMES[stone.starIndex - 1]}</div>
      <ul class="fuse-reels">
        ${stone.affixes
          .map(
            (a, i) => `<li class="fuse-reel rolling" data-reel="${i}">
              <div class="fuse-reel-mask"><div class="fuse-reel-strip"></div></div>
            </li>`
          )
          .join("")}
      </ul>
      <div class="fuse-reveal-tags" id="fuse-reveal-tags"></div>
      <div class="fuse-reveal-actions">
        <button class="btn" type="button" id="btn-skip-reveal">跳过动画</button>
      </div>
    </div>`;
  overlay.classList.add("show");
  sfx("hammerStart");

  const reels = $$(".fuse-reel", overlay);
  reels.forEach((reel, i) => fillHammerStrip(reel, stone.affixes[i].typeId));

  return new Promise((resolve) => {
    let settled = false;
    const timers = [];
    const finish = async (delay, playGod) => {
      if (settled) return;
      settled = true;
      timers.forEach(clearTimeout);
      sfx("reelStop");
      overlay.onclick = null;
      if (playGod) await playOriginGodFlash();
      setTimeout(() => {
        overlay.classList.remove("show");
        overlay.innerHTML = "";
        resolve();
      }, delay);
    };

    const showTags = () => {
      if (!quad) sfx("fuseDone", stone);
      const title = $("#fuse-reveal-title");
      const card = $("#hammer-reveal-card");
      if (title) {
        title.textContent = quad ? "神铸天成" : stone.finalHammered ? "终炼完成" : "锤炼完成";
        title.classList.add("done");
      }
      if (quad && card) card.classList.add("is-origin-god");
      const tags = $("#fuse-reveal-tags");
      if (!tags) return;
      tags.innerHTML = [
        `<span class="tag hammer">${stone.finalHammered ? "已终炼" : "已锤炼"}</span>`,
        quad ? `<span class="tag origin-god">四起源</span>` : "",
      ].join("");
      requestAnimationFrame(() => tags.classList.add("show"));
    };

    const lockAll = () => {
      stone.affixes.forEach((affix, i) => lockHammerReel(reels[i], beforeAffixes[i], affix));
    };

    stone.affixes.forEach((affix, i) => {
      timers.push(setTimeout(() => lockHammerReel(reels[i], beforeAffixes[i], affix), 720 + i * 640));
    });

    timers.push(
      setTimeout(() => {
        showTags();
        finish(quad ? 400 : 800, quad);
      }, 720 + (stone.affixes.length - 1) * 640 + 560)
    );

    const skip = () => {
      if (settled) return;
      sfx("skip");
      lockAll();
      showTags();
      finish(quad ? 200 : 360, quad);
    };
    $("#btn-skip-reveal")?.addEventListener("click", skip);
    overlay.onclick = (e) => {
      if (e.target === overlay) skip();
    };
    $("#btn-skip-reveal").focus({ preventScroll: true });
  });
}

function doWash() {
  const t = findStone(state.targetId);
  if (!t) return toast("请先在背包将一颗石设为目标", "deny");
  const useLock = $("#use-lock").checked;
  const { result, error } = washStone(t, useLock ? state.washLock : -1);
  if (error) return toast(error, "deny");
  sfx("wash");
  const idx = state.bag.findIndex((s) => s.id === t.id);
  state.bag[idx] = result;
  toast(`洗练完成，剩余 ${result.washLeft} 次`);
  refresh();
}

function hammerRank(stone) {
  if (stone.finalHammered) return 2;
  if (stone.hammered) return 1;
  return 0;
}

function hammerCandidates() {
  return state.bag
    .filter(isHammerCandidate)
    .sort((a, b) => hammerRank(a) - hammerRank(b));
}

function usingFinalBlade() {
  return !!$("#use-final-blade")?.checked;
}

function eligibleHammerList() {
  const finalBlade = usingFinalBlade();
  return hammerCandidates().filter((s) =>
    finalBlade ? s.hammered && !s.finalHammered : !s.hammered
  );
}

function pickHammerStone() {
  const list = eligibleHammerList();
  return list.find((s) => s.id === state.targetId) || (list.length === 1 ? list[0] : null);
}

function syncHammerSelection() {
  const picked = pickHammerStone();
  if (picked) {
    if (state.matId === picked.id) state.matId = null;
    state.targetId = picked.id;
    return;
  }
  const cur = findStone(state.targetId);
  if (!cur) return;
  if (!eligibleHammerList().some((s) => s.id === cur.id)) state.targetId = null;
}

async function doHammer() {
  if (state.hammering || state.fusing) return;
  const finalBlade = usingFinalBlade();
  const t = pickHammerStone();
  if (!t) {
    return toast(
      finalBlade ? "请点选一颗已锤炼、尚未终炼的珍品" : "请先在锤炼页点选一颗带史诗皇冠的珍品",
      "deny"
    );
  }
  const beforeAffixes = t.affixes.map(cloneAffix);
  const useBlade = !!$("#use-blade")?.checked;
  const { result, error, upgraded, doubled, hits } = hammerStone(t, useBlade, finalBlade);
  if (error) return toast(error, "deny");
  if (finalBlade) addCost(COST.finalBlade);
  else if (useBlade) addCost(COST.blade);
  const idx = state.bag.findIndex((s) => s.id === t.id);
  state.bag[idx] = result;
  if (!isQuadOrigin(t) && isQuadOrigin(result)) state.stats.origins++;

  state.hammering = true;
  const btn = $("#btn-hammer");
  btn.disabled = true;
  btn.textContent = "锻打中…";

  if (state.matId === t.id) state.matId = null;
  syncHammerSelection();
  $(".app").inert = true;
  try {
    save();
    await playHammerReveal(result, beforeAffixes);
  } finally {
    $(".app").inert = false;
    state.hammering = false;
    btn.disabled = false;
    btn.textContent = "锤炼";
    btn.focus({ preventScroll: true });
  }

  if (isQuadOrigin(result)) toast("神铸天成：四起源");
  else {
    const bits = [`命中 ${hits} 次`, `${upgraded} 条`];
    if (doubled) bits.push(`${doubled} 条连升`);
    toast(`${finalBlade ? "终炼" : "锤炼"}完成：${bits.join(" · ")}`);
  }
  refresh();
}

function renderWash() {
  const t = findStone(state.targetId);
  const box = $("#wash-stone");
  const btn = $("#btn-wash");
  if (!box) return;
  const blocked = !!(t && (t.hammered || t.finalHammered));
  if (btn) btn.disabled = blocked;
  if (!t) {
    box.innerHTML = `<div class="empty">将背包中的星源石设为目标后洗练</div>`;
    return;
  }
  if (blocked) {
    box.innerHTML = `${stoneHTML(t, { canDrop: true })}<div class="empty">已锤炼，不能再洗练</div>`;
    return;
  }
  box.innerHTML = stoneHTML(t, { lockable: true, canDrop: true });
}

function renderHammer() {
  const box = $("#hammer-stone");
  if (!box) return;
  const list = hammerCandidates();
  if (!list.length) {
    box.innerHTML = `<div class="empty">背包里还没有带史诗皇冠的珍品<br>史诗词条带皇冠即可出现在这里</div>`;
    return;
  }
  const picked = pickHammerStone();
  box.innerHTML = list
    .map((s) =>
      stoneHTML(s, {
        canDrop: true,
        selectedTarget: !!(picked && s.id === picked.id),
      })
    )
    .join("");
}

function fillSkillSelects() {
  const sync = () => {
    const g = $("#calc-tg").value;
    const slots = GRADE_META[g].slots;
    const sel = $("#calc-ts");
    sel.innerHTML = Array.from({ length: slots + 1 }, (_, i) => `<option value="${i}">${i} 技攻</option>`).join("");
    const g2 = $("#calc-mg").value;
    const slots2 = GRADE_META[g2].slots;
    const sel2 = $("#calc-ms");
    sel2.innerHTML = Array.from({ length: slots2 + 1 }, (_, i) => `<option value="${i}">${i} 技攻</option>`).join("");
  };
  $("#calc-tg").addEventListener("change", sync);
  $("#calc-mg").addEventListener("change", sync);
  sync();
}

function renderCalc(odds, extra = "") {
  const rows = odds.dist
    .filter((d) => d.p > 1e-10)
    .map((d) => {
      const pct = (d.p * 100).toFixed(2);
      return `<div class="bar-row">
        <span>${d.k} 技攻</span>
        <div class="bar"><i style="width:${Math.min(100, d.p * 100)}%"></i></div>
        <span>${pct}%</span>
      </div>`;
    })
    .join("");
  $("#calc-out").innerHTML = `
    <div class="odds-card">
      <div class="hint">首槽技攻 ${(odds.pSlot * 100).toFixed(2)}% · 不放回抽 ${odds.draws} 条 · 目标词条 ${fmtPct(odds.weights.display.target)} / 材料词条 ${fmtPct(odds.weights.display.material)}</div>
      ${rows}
      ${extra}
    </div>`;
}

function runCalc(silent) {
  if (!silent) sfx("calc");
  const tg = $("#calc-tg").value;
  const ts = Number($("#calc-ts").value);
  const mg = $("#calc-mg").value;
  const ms = Number($("#calc-ms").value);
  renderCalc(skillOdds(tg, ts, mg, ms));
}

function runBatch() {
  sfx("sim");
  const tg = $("#calc-tg").value;
  const ts = Number($("#calc-ts").value);
  const mg = $("#calc-mg").value;
  const ms = Number($("#calc-ms").value);
  const n = Number($("#calc-n").value);
  const useRing = $("#calc-ring").checked;
  const { counts, seals, times } = simulateBatch(tg, ts, mg, ms, n, useRing);
  const odds = skillOdds(tg, ts, mg, ms);
  const extra = `<div class="hint" style="margin-top:8px">
    模拟 ${times} 次 · 玉玺 ${seals} 次（${((seals / times) * 100).toFixed(2)}%）
    <br>实证分布：${counts.map((c, i) => `${i}技${c}`).join(" / ")}
  </div>`;
  renderCalc(odds, extra);
}

function applyPreset(name) {
  const map = {
    r1: ["rare", 1, "rare", 1],
    a2: ["artifact", 2, "rare", 2],
    e3: ["epic", 2, "artifact", 3],
    seal: ["epic", 3, "artifact", 3],
  };
  const [tg, ts, mg, ms] = map[name];
  $("#calc-tg").value = tg;
  $("#calc-mg").value = mg;
  fillSkillSelectsNow();
  $("#calc-ts").value = String(ts);
  $("#calc-ms").value = String(ms);
  runCalc(true);
}

function aiWant() {
  return [0, 1, 2, 3, 4].map((k) => {
    if (!k) return 0;
    const n = Number($(`#ai-want-${k}`)?.value);
    return Number.isFinite(n) ? Math.min(30, Math.max(0, Math.round(n))) : 0;
  });
}

function fmtAvg(n) {
  return String(Math.round(Number(n) || 0));
}

function describeAiPlan(row) {
  const buys = [1, 2, 3, 4]
    .filter((k) => row.bought[k] >= 0.5)
    .map((k) => `买 ${fmtAvg(row.bought[k])} 颗 ${k}史技`);
  const fuseKeys = Object.entries(row.fuses)
    .filter(([, n]) => n >= 0.5)
    .sort((a, b) => b[1] - a[1])
    .map(([key, n]) => {
      const [a, b] = key.split("+");
      return `${a}史技 + ${b}史技 × ${fmtAvg(n)} 次`;
    });
  const left = [1, 2, 3, 4]
    .filter((k) => row.leftover[k] >= 0.5)
    .map((k) => `${k}史技 ${fmtAvg(row.leftover[k])} 颗`);
  const parts = [];
  if (buys.length) parts.push(buys.join("，"));
  if (fuseKeys.length) parts.push(`固能环合成 ${fuseKeys.join("；")}`);
  if (!parts.length) return "目标已满足，不用再做。";
  let text = parts.join("。") + `。平均固能环 ${fmtAvg(row.fuseN)} 次。`;
  if (left.length) text += ` 额外剩下 ${left.join("、")}。`;
  return text;
}

function renderAiEval(report) {
  const box = $("#ai-out");
  if (!box) return;
  const goals = [1, 2, 3, 4]
    .filter((k) => report.want[k] > 0)
    .map((k) => `${k}条技能攻击 × ${report.want[k]}`);
  const best = report.best;
  const direct = report.rows.find((r) => r.id === "direct");
  if (!best || !best.ok || !direct) {
    box.innerHTML = `<div class="odds-card"><div class="hint">这组目标没能在步数上限内凑齐，请把数量调小再试。</div></div>`;
    return;
  }
  const bestCost = Math.round(best.mean);
  const buyCost = Math.round(direct.mean);
  const diff = buyCost - bestCost;
  const diffHint = diff > 0
    ? `比直购少 ${costYuan(diff)}`
    : diff < 0
      ? `比直购多 ${costYuan(-diff)}`
      : "和直购一样";
  box.innerHTML = `
    <div class="odds-card ai-best">
      <div class="stone-top">
        <span class="stone-name">合成最佳方案</span>
        <span class="star-idx">${costYuan(bestCost)}</span>
      </div>
      <div class="hint">目标 ${goals.join("，")} · ${diffHint}</div>
      <p class="ai-plan">${describeAiPlan(best)}</p>
    </div>
    <div class="odds-card ai-compare">
      <div class="stone-top">
        <span class="stone-name">直购对照</span>
        <span class="star-idx">${costYuan(buyCost)}</span>
      </div>
      <p class="ai-plan">${describeAiPlan(direct)}</p>
    </div>`;
}

function runAiEval() {
  const want = aiWant();
  const total = want[1] + want[2] + want[3] + want[4];
  if (!total) return toast("先填至少一种目标数量");
  sfx("calc");
  const n = Number($("#ai-n")?.value) || 200;
  const box = $("#ai-out");
  if (box) box.innerHTML = `<div class="hint">评测中…</div>`;
  setTimeout(() => {
    const report = evaluateEpicSkillPlans(want, n);
    renderAiEval(report);
    sfx("sim");
  }, 30);
}

function fillSkillSelectsNow() {
  const g = $("#calc-tg").value;
  const slots = GRADE_META[g].slots;
  $("#calc-ts").innerHTML = Array.from({ length: slots + 1 }, (_, i) => `<option value="${i}">${i} 技攻</option>`).join("");
  const g2 = $("#calc-mg").value;
  const slots2 = GRADE_META[g2].slots;
  $("#calc-ms").innerHTML = Array.from({ length: slots2 + 1 }, (_, i) => `<option value="${i}">${i} 技攻</option>`).join("");
}

function loadStarterBag() {
  /* 不再预置随机鉴定石，背包从自定义胚子开始 */
}

function syncSfxButton() {
  const btn = $("#btn-sfx");
  if (!btn || !window.Sfx) return;
  btn.textContent = Sfx.label();
  btn.classList.toggle("is-off", Sfx.level() === "off");
  btn.classList.toggle("is-on", Sfx.level() === "on");
}

function clearBagSearch() {
  state.search = "";
  state.bagFilter = "all";
  state.bagGradeFilter = "all";
  state.bagLimit = 24;
  $$(".inventory").forEach((box) => { box.scrollTop = 0; });
}

function bind() {
  $("#btn-sfx")?.addEventListener("click", (e) => {
    e.stopPropagation();
    Sfx.unlock();
    Sfx.cycle();
    syncSfxButton();
  });
  const unlockAudio = () => {
    if (!window.Sfx) return;
    Sfx.unlock();
  };
  document.addEventListener("pointerdown", unlockAudio);
  document.addEventListener("keydown", (e) => {
    unlockAudio();
    if (e.key === "Escape") {
      if (state.fusing || state.hammering) $("#btn-skip-reveal")?.click();
      else if (!$("#can-run")?.hidden) stopCanRun();
      else if (!$("#can-modal")?.hidden) closeCanModal();
      else if (state.pickerSlot) closeStonePicker();
      else if (document.body.classList.contains("sidenav-open")) closeSidenav();
    }
  });
  document.addEventListener("click", (e) => {
    if (e.target.closest("#btn-sfx")) return;
    if (e.target.closest("button, .btn, .tabs button")) sfx("click");
  });
  document.addEventListener("pointerenter", (e) => {
    if (e.target.closest && e.target.closest("button, .btn")) sfx("hover");
  }, true);
  document.addEventListener("change", (e) => {
    if (e.target.matches("select")) sfx("change");
    if (e.target.matches("input[type='checkbox']")) sfx("check");
  });

  $$(".tabs button[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      switchTab(btn.dataset.tab);
      sfx("tab");
    });
  });
  $("#btn-nav-open")?.addEventListener("click", () => {
    toggleSidenav();
    sfx("tab");
  });
  $("#sidenav-backdrop")?.addEventListener("click", closeSidenav);
  $("#nav-more").addEventListener("click", openSidenav);

  $$("[data-go-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      switchTab(btn.dataset.goTab);
      sfx("tab");
    });
  });

  $$(".bag-toolbar .stone-search").forEach((input) => {
    input.addEventListener("input", () => {
      state.search = input.value.trim();
      state.bagLimit = 24;
      renderBag();
    });
  });
  const onBagClick = (e) => {
    if (e.target.closest("[data-more]")) {
      state.bagLimit += 24;
      renderBag();
      return;
    }
    if (e.target.closest("[data-reset]")) {
      clearBagSearch();
      renderBag();
      return;
    }
    const btn = e.target.closest("[data-act]");
    if (btn) {
      const id = btn.dataset.id;
      if (btn.dataset.act === "target") toggleTarget(id);
      if (btn.dataset.act === "mat") toggleMat(id);
      if (btn.dataset.act === "drop") {
        if (!confirm("分解「" + stoneTitle(findStone(id)) + "」？分解后无法恢复。")) return;
        removeStone(id);
        sfx("decompose");
        toast("已分解");
        refresh();
      }
      return;
    }
    const card = e.target.closest("[data-id]");
    if (!card) return;
    if (e.shiftKey) toggleMat(card.dataset.id);
    else toggleTarget(card.dataset.id);
  };
  $$(".inventory").forEach((box) => {
    box.addEventListener("click", onBagClick);
    box.addEventListener("dragstart", (e) => {
      const card = e.target.closest("[data-id]");
      if (!card) return;
      e.dataTransfer.setData("text/plain", card.dataset.id);
      e.dataTransfer.effectAllowed = "move";
      card.classList.add("dragging");
      sfx("drag");
    });
    box.addEventListener("dragend", (e) => {
      e.target.closest("[data-id]")?.classList.remove("dragging");
    });
  });

  $(".sockets")?.addEventListener("click", (e) => {
    if (e.target.closest("[data-clear]")) return;
    const socket = e.target.closest("[data-drop]");
    if (!socket) return;
    openStonePicker(socket.dataset.drop);
  });

  const picker = $("#stone-picker");
  $("#picker-search").addEventListener("input", () => {
    state.pickerLimit = 24;
    renderStonePicker();
  });
  picker.addEventListener("keydown", (e) => {
    const card = e.target.closest('[role="button"]');
    if (card && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      card.click();
    }
    if (e.key === "Tab") {
      const items = picker.querySelectorAll('button, input, [tabindex="0"]');
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && e.target === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && e.target === last) { e.preventDefault(); first.focus(); }
    }
  });
  picker?.addEventListener("pointerdown", (e) => {
    if (!e.target.closest("#stone-picker-list")) return;
    pickerDrag = { y: e.clientY, moved: false };
  });
  picker?.addEventListener("pointermove", (e) => {
    if (Math.abs(e.clientY - pickerDrag.y) > 10) pickerDrag.moved = true;
  });
  picker?.addEventListener("click", (e) => {
    if (e.target.closest("[data-picker-close]") || e.target.closest("#stone-picker-close")) {
      closeStonePicker();
      return;
    }
    if (e.target.closest("[data-craft]")) {
      closeStonePicker();
      switchTab("craft");
      return;
    }
    if (e.target.closest("[data-reset]")) return openStonePicker(state.pickerSlot);
    if (e.target.closest("[data-more]")) {
      state.pickerLimit += 24;
      renderStonePicker();
      return;
    }
    const grade = e.target.closest("[data-picker-grade]");
    if (grade) {
      state.pickerGradeFilter = grade.dataset.pickerGrade;
      sfx("tab");
      renderStonePicker();
      return;
    }
    const filter = e.target.closest("[data-picker-filter]");
    if (filter) {
      state.pickerFilter = filter.dataset.pickerFilter;
      sfx("tab");
      renderStonePicker();
      return;
    }
    const card = e.target.closest("#stone-picker-list [data-id]");
    if (!card || !state.pickerSlot || (e.detail > 0 && pickerDrag.moved)) return;
    if (state.pickerSlot === "target") setTarget(card.dataset.id);
    else setMat(card.dataset.id);
    closeStonePicker();
  });

  $$("[data-drop]").forEach((socket) => {
    socket.addEventListener("dragover", (e) => {
      e.preventDefault();
      socket.classList.add("drag-over");
    });
    socket.addEventListener("dragleave", () => socket.classList.remove("drag-over"));
    socket.addEventListener("drop", (e) => {
      e.preventDefault();
      socket.classList.remove("drag-over");
      const id = e.dataTransfer.getData("text/plain");
      if (!id || !findStone(id)) return;
      sfx("drop");
      if (socket.dataset.drop === "target") setTarget(id);
      else setMat(id);
    });
  });

  $$(".bag-toolbar").forEach((el) => {
    el.addEventListener("click", (e) => {
      const grade = e.target.closest("[data-bag-grade]");
      if (grade) {
        state.bagGradeFilter = grade.dataset.bagGrade;
        sfx("tab");
        renderBag();
        return;
      }
      const btn = e.target.closest("[data-bag-filter]");
      if (!btn) return;
      state.bagFilter = btn.dataset.bagFilter;
      sfx("tab");
      renderBag();
    });
  });

  $("#panel-forge").addEventListener("click", (e) => {
    const clear = e.target.closest("[data-clear]");
    if (!clear) return;
    if (clear.dataset.clear === "target") state.targetId = null;
    if (clear.dataset.clear === "mat") state.matId = null;
    sfx("unslot");
    refresh();
  });

  $("#wash-stone").addEventListener("click", (e) => {
    const drop = e.target.closest("[data-act='drop']");
    if (drop) {
      if (!confirm("分解「" + stoneTitle(findStone(drop.dataset.id)) + "」？分解后无法恢复。")) return;
      removeStone(drop.dataset.id);
      state.washLock = -1;
      sfx("decompose");
      toast("已分解");
      refresh();
      return;
    }
    const li = e.target.closest("[data-lock]");
    if (!li) return;
    const idx = Number(li.dataset.lock);
    if (state.washLock === idx) {
      state.washLock = -1;
      sfx("unslot");
    } else {
      state.washLock = idx;
      sfx("lock");
    }
    renderWash();
  });

  $("#hammer-stone").addEventListener("click", (e) => {
    const drop = e.target.closest("[data-act='drop']");
    if (drop) {
      if (!confirm("分解「" + stoneTitle(findStone(drop.dataset.id)) + "」？分解后无法恢复。")) return;
      removeStone(drop.dataset.id);
      sfx("decompose");
      toast("已分解");
      refresh();
      return;
    }
    const card = e.target.closest("[data-id]");
    if (!card) return;
    const stone = findStone(card.dataset.id);
    if (!stone) return;
    if (!eligibleHammerList().some((s) => s.id === stone.id)) {
      return toast(
        usingFinalBlade() ? "终炼只能选已锤炼、尚未终炼的珍品" : "这颗已经锤炼过了，勾选终炼之刃可再锻一次",
        "deny"
      );
    }
    setTarget(card.dataset.id);
  });

  $("#btn-custom").addEventListener("click", doCustom);
  $(".craft-form").addEventListener("change", showCraftPrices);
  $$("[data-skills]").forEach((button) => {
    const skills = Number(button.dataset.skills);
    button.addEventListener("click", () => doBatchEpicSkill(batchSize(skills), skills));
  });
  $("#swap-stones").addEventListener("click", () => {
    [state.targetId, state.matId] = [state.matId, state.targetId];
    state.washLock = -1;
    sfx("selectTarget");
    refresh();
  });
  $("#refill-stone").addEventListener("click", () => {
    const stone = matchingMaterial();
    if (stone) setMat(stone.id);
  });
  $("#use-ring").addEventListener("change", () => { renderSockets(); save(); });
  $("#quick-fuse").addEventListener("change", save);
  $("#btn-fuse").addEventListener("click", doFuse);
  $("#btn-wash").addEventListener("click", doWash);
  $("#btn-hammer").addEventListener("click", doHammer);
  $("#use-final-blade")?.addEventListener("change", () => {
    if ($("#use-final-blade").checked && $("#use-blade")) $("#use-blade").checked = false;
    syncHammerSelection();
    refresh();
  });
  $("#use-blade")?.addEventListener("change", () => {
    if ($("#use-blade").checked && $("#use-final-blade")) $("#use-final-blade").checked = false;
    syncHammerSelection();
    refresh();
  });
  $("#btn-hammer-epic4").addEventListener("click", () => doBatchEpicSkill(10, 4));
  $$("[data-can-n]").forEach((btn) => {
    btn.addEventListener("click", () => doOpenCan(Number(btn.dataset.canN) || 1));
  });
  $$("[data-can-until]").forEach((btn) => {
    btn.addEventListener("click", () => doOpenCan(0, btn.dataset.canUntil));
  });
  $("#btn-can-again")?.addEventListener("click", () => doOpenCan(state.canLastCount || 1, state.canLastUntil));
  $$("[data-can-close]").forEach((el) => {
    el.addEventListener("click", closeCanModal);
  });
  $("#btn-can-clear")?.addEventListener("click", clearCanTally);
  $("#btn-can-stop")?.addEventListener("click", stopCanRun);
  $("#btn-calc").addEventListener("click", runCalc);
  $("#btn-batch").addEventListener("click", runBatch);
  $("#btn-ai-eval")?.addEventListener("click", runAiEval);
  $$("#cost-gen-1, #cost-gen-2, #cost-gen-3, #cost-gen-4, #cost-ring, #cost-blade, #cost-final-blade").forEach((el) => {
    el.addEventListener("change", onCostEdited);
    el.addEventListener("input", onCostEdited);
  });
  $("#btn-cost-reset")?.addEventListener("click", resetCost);
  $("#stat-cost-wrap")?.addEventListener("click", () => switchTab("cost"));
  $$("[data-clear-bag]").forEach((el) => {
    el.addEventListener("click", () => {
      if (!confirm("清空背包与统计？")) return;
      sfx("clear");
      state.bag = [];
      state.targetId = null;
      state.matId = null;
      state.history = [];
      state.lastMaterial = state.lastResult = null;
      clearBagSearch();
      state.stats = { fuses: 0, seals: 0, treasures: 0, origins: 0, skill2: 0, skill3: 0, cost: 0 };
      refresh();
    });
  });

  $$("[data-preset]").forEach((b) =>
    b.addEventListener("click", () => {
      applyPreset(b.dataset.preset);
      sfx("tab");
      sfx("calc");
    })
  );
  $("#custom-grade").addEventListener("change", renderCustomSlots);
}

function paintSky() {
  const c = $("#sky");
  const ctx = c.getContext("2d");
  const stars = [];

  function resize() {
    c.width = window.innerWidth;
    c.height = window.innerHeight;
  }

  function spawn() {
    stars.length = 0;
    const n = Math.floor((c.width * c.height) / 9000);
    for (let i = 0; i < n; i++) {
      stars.push({
        x: Math.random() * c.width,
        y: Math.random() * c.height,
        r: Math.random() * 1.3 + 0.2,
        a: Math.random(),
        s: Math.random() * 0.02 + 0.005,
      });
    }
  }

  function tick() {
    ctx.fillStyle = "#07060c";
    ctx.fillRect(0, 0, c.width, c.height);
    const g = ctx.createRadialGradient(c.width * 0.5, c.height * 0.15, 20, c.width * 0.5, c.height * 0.2, c.width * 0.55);
    g.addColorStop(0, "rgba(80, 60, 20, 0.16)");
    g.addColorStop(1, "transparent");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, c.width, c.height);
    for (const s of stars) {
      s.a += s.s;
      ctx.fillStyle = `rgba(232, 220, 196, ${0.25 + Math.abs(Math.sin(s.a)) * 0.6})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    requestAnimationFrame(tick);
  }

  resize();
  spawn();
  window.addEventListener("resize", () => {
    resize();
    spawn();
  });
  tick();
}

function initCustomForm() {
  $("#custom-star").innerHTML = STAR_NAMES.map(
    (n, i) => `<option value="${i + 1}">星序 ${String(i + 1).padStart(2, "0")} · ${n}</option>`
  ).join("");
}

function formatConfigCell(type, key) {
  const raw = type.values[key];
  if (raw == null || raw === "") return "待填";
  return formatAffixNumber(type, raw);
}

function formatExoCell(type, key) {
  const raw = type.exo ? type.exo[key] : null;
  if (raw == null || raw === "") return "待填";
  return String(raw);
}

function fmtPct(p) {
  return `${+(Number(p) * 100).toFixed(2)}%`;
}

function fillConfigCopy() {
  const pct = (table) =>
    Object.entries(table)
      .sort((a, b) => Number(a[0]) - Number(b[0]))
      .map(([n, p]) => `${n} 条 ${fmtPct(p)}`)
      .join(" / ");

  const costWrap = $("#stat-cost-wrap");
  if (costWrap) {
    costWrap.title = `点击修改价格。固能环 ${costYuan(COST.ring)} / 1史技 ${costYuan(COST.generate[1])} / 2史技 ${costYuan(COST.generate[2])} / 3史技 ${costYuan(COST.generate[3])} / 4史技 ${costYuan(COST.generate[4])} / 锤炼之刃 ${costYuan(COST.blade)} / 终炼之刃 ${costYuan(COST.finalBlade)}`;
  }

  const craftHint = $("#craft-hint");
  if (craftHint) {
    craftHint.textContent = "自定义品级和词条，或批量生成。每批前两颗自动放入合成槽。";
  }
  showCraftPrices();
  renderSockets();

  const washHint = $("#wash-hint");
  if (washHint) {
    washHint.textContent = `只改词条品级，不改种类与星序。每石 ${WASH_LIMIT} 次，每条独立随机：史诗 ${fmtPct(WASH_TABLE.epic)} / 神器 ${fmtPct(WASH_TABLE.artifact)} / 稀有 ${fmtPct(WASH_TABLE.rare)} / 高级 ${fmtPct(WASH_TABLE.advanced)} / 普通 ${fmtPct(WASH_TABLE.common)}。最高洗到史诗。勾选稳定剂并点击一条词条即可锁定。已锤炼的星源石不能洗练。`;
  }

  const hammerHint = $("#hammer-hint");
  if (hammerHint) {
    const stay = fmtPct(1 - HAMMER_DOUBLE_P);
    hammerHint.textContent = `背包里所有带史诗皇冠的珍品都会出现在这里，点选后锤炼。锤炼之刃：${pct(HAMMER_COUNT_TABLE.blade)}。空锤：${pct(HAMMER_COUNT_TABLE.raw)}。终炼之刃：只能打已锤炼过的石，概率同锤炼之刃，每石一次。起源已是满级，不会被选中；一条最多升到起源，整石最多四起源。第一次若已命中 7 次，终炼只打剩下那 1 次。被选中且未满级的每条有 ${fmtPct(HAMMER_DOUBLE_P)} 连升两级、${stay} 升一级。锤炼后不可再合成、不可再洗练。`;
  }

  const blade = $("#label-blade");
  if (blade) blade.textContent = `使用锤炼之刃（${costYuan(COST.blade)}）`;
  const finalBlade = $("#label-final-blade");
  if (finalBlade) finalBlade.textContent = `使用终炼之刃（${costYuan(COST.finalBlade)}）`;

  const ruleRing = $("#rule-ring");
  if (ruleRing) {
    ruleRing.innerHTML = `<b>固能环</b>：抽中的词条保留来源数值；不使用时，抽中词条会按目标石品级重随机稀有度。勾选时每次合成计成本 ${costYuan(COST.ring)}；合成本身不计成本。`;
  }
  const ruleCost = $("#rule-cost");
  if (ruleCost) {
    ruleCost.innerHTML = `<b>成本</b>：价格在「成本」页填写，按拍卖行现价保存到本机。当前：生成 1 / 2 / 3 / 4 条史诗技攻分别计 ${costYuan(COST.generate[1])} / ${costYuan(COST.generate[2])} / ${costYuan(COST.generate[3])} / ${costYuan(COST.generate[4])}。固能环 ${costYuan(COST.ring)}。锤炼之刃 ${costYuan(COST.blade)}，终炼之刃 ${costYuan(COST.finalBlade)}，空锤不计。顶栏「清空」只清背包和统计，不清价格。顶栏 2史技、3史技、玉玺为累计获得颗数。下表是「只买 1 史诗技攻再往上合」的期望，不是生成按钮的标价。`;
  }
  const ruleSynth = $("#rule-synth-expect");
  if (ruleSynth) {
    ruleSynth.innerHTML = `<b>从 1 史诗技攻往上合的期望成本</b>：只买 1 史诗技攻（${costYuan(COST.generate[1])}），每次合成用固能环（${costYuan(COST.ring)}）保住史诗，合成本身不计。副产物回炉，0 技攻丢掉。配方链：1+1 → 2 技，2+2 → 3 技，3+3 → 4 技（玉玺）；做玉玺时 2+2 偶尔直接出的 4 技也计入。不用环的话洗完基本不再是史诗，此表不作参考。`;
  }
  const expectBody = $("#synth-expect-body");
  if (expectBody && typeof SYNTH_COST_EXPECT !== "undefined") {
    const rows = [
      [2, "2 史诗技攻"],
      [3, "3 史诗技攻"],
      [4, "4 史诗技攻（玉玺）"],
    ];
    const qty = (n) => `${+Number(n).toFixed(2)}`;
    expectBody.innerHTML = rows
      .map(([k, name]) => {
        const row = SYNTH_COST_EXPECT[k];
        const yuan = Math.round(row.ones * COST.generate[1] + row.fuses * COST.ring);
        return `<tr>
          <td>${name}</td>
          <td>${costYuan(yuan)}</td>
          <td>${qty(row.ones)} 颗</td>
          <td>${qty(row.fuses)} 次</td>
        </tr>`;
      })
      .join("");
  }
}

function canIconHTML(drop) {
  const bind = drop.bind ? `<span class="ico-bind" title="账号绑定">绑</span>` : "";
  return `<span class="can-ico ico-${drop.icon} q-${drop.quality}${drop.bind ? " is-bind" : ""}" aria-hidden="true"><i class="ico-glow"></i><i class="ico-a"></i><i class="ico-b"></i><i class="ico-c"></i><i class="ico-d"></i><i class="ico-shine"></i>${bind}</span>`;
}

function canDropTitle(drop) {
  const qty = drop.count > 1 ? `*${drop.count}` : "";
  return `${drop.name}${qty}`;
}

function canPrizeHTML(drop, compact = false) {
  const q = CAN_QUALITY_META[drop.quality] || { name: drop.quality };
  const bind = drop.bind ? "账号绑定" : "可交易";
  return `<div class="can-prize q-${drop.quality}">
    ${canIconHTML(drop)}
    <div class="can-prize-copy">
      <b>${canDropTitle(drop)}</b>
      <span>${q.name} · ${bind}${compact ? "" : ` · ${+(canDropRate(drop) * 100).toFixed(4)}%`}</span>
    </div>
  </div>`;
}

const CAN_Q_RANK = { rainbow: 0, yellow: 1, pink: 2, purple: 3, blue: 4 };

function summarizeCanDrops(drops) {
  const map = new Map();
  for (const d of drops) {
    const cur = map.get(d.id) || { drop: d, n: 0 };
    cur.n += 1;
    map.set(d.id, cur);
  }
  return [...map.values()].sort((a, b) => {
    const qa = (CAN_Q_RANK[a.drop.quality] ?? 9) - (CAN_Q_RANK[b.drop.quality] ?? 9);
    if (qa) return qa;
    return b.n - a.n;
  });
}

function canPullLabel(n, until) {
  if (until === "blade") {
    if (state.canUntilStopped) return `已停止 · ${n} 次`;
    return `开到锤炼之刃 · ${n} 次`;
  }
  if (n >= 100) return "100连";
  if (n >= 10) return "10连";
  return "单开";
}

function isCanBlade(drop) {
  return drop && String(drop.id).startsWith("blade_");
}

function showCanRun(n) {
  const box = $("#can-run");
  const num = $("#can-run-n");
  if (num) num.textContent = String(n);
  if (!box) return;
  box.hidden = false;
  box.classList.add("show");
  document.body.classList.add("can-run-open");
}

function hideCanRun() {
  const box = $("#can-run");
  if (!box) return;
  box.hidden = true;
  box.classList.remove("show");
  document.body.classList.remove("can-run-open");
}

function stopCanRun() {
  if (!$("#can-run")?.hidden) state.canStop = true;
}

function waitFrame() {
  return new Promise((resolve) => requestAnimationFrame(resolve));
}

async function openUntilBladeLive(limit = 200000) {
  state.canStop = false;
  const drops = [];
  const chunk = 80;
  showCanRun(0);
  await waitFrame();
  while (!state.canStop && drops.length < limit) {
    const take = Math.min(chunk, limit - drops.length);
    let hit = false;
    for (let i = 0; i < take; i++) {
      const drop = pickCanDrop();
      drops.push(drop);
      if (isCanBlade(drop)) {
        hit = true;
        break;
      }
    }
    showCanRun(drops.length);
    if (hit) break;
    await waitFrame();
  }
  hideCanRun();
  const stopped = state.canStop || !drops.some(isCanBlade);
  state.canStop = false;
  return { drops, stopped };
}

function setCanButtonsDisabled(on) {
  $$("[data-can-n], [data-can-until], #btn-can-again").forEach((btn) => {
    btn.disabled = on;
  });
}

function closeCanModal() {
  const box = $("#can-modal");
  if (!box) return;
  box.hidden = true;
  box.classList.remove("show", "glow-pink", "glow-yellow", "glow-rainbow");
  document.body.classList.remove("can-modal-open");
  const king = $("#can-king-flash");
  if (king) king.classList.remove("show");
}

function canBindTag(drop) {
  return drop.bind
    ? `<span class="can-bind-tag is-bind">账号绑定</span>`
    : `<span class="can-bind-tag is-trade">可交易</span>`;
}

function canSumRowHTML(drop, count) {
  return `<div class="can-sum-row q-${drop.quality}">
    ${canIconHTML(drop)}
    <div class="can-sum-copy">
      <b>${canDropTitle(drop)}</b>
      ${canBindTag(drop)}
    </div>
    <em>×${count}</em>
  </div>`;
}

function canGlowKind(drops) {
  if (drops.some((d) => d.id.startsWith("blade_"))) return "rainbow";
  if (drops.some((d) => d.id.startsWith("ore_"))) return "yellow";
  if (drops.some((d) => d.id.startsWith("ring_"))) return "pink";
  return "";
}

function flashCanKing() {
  const el = $("#can-king-flash");
  if (!el) return;
  fillBurstLayer($("#can-king-sparks"), 64, 0.3);
  replayOverlay(el);
  sfx("seal");
  clearTimeout(flashCanKing._t);
  flashCanKing._t = setTimeout(() => {
    el.classList.remove("show");
    const sparks = $("#can-king-sparks");
    if (sparks) sparks.innerHTML = "";
  }, 2400);
}

function openCanModal(drops) {
  const box = $("#can-modal");
  const title = $("#can-modal-title");
  const sum = $("#can-modal-sum");
  const again = $("#btn-can-again");
  if (!box || !title || !sum) return;
  const n = drops.length;
  const until = state.canLastUntil;
  title.textContent = `开罐结果 · ${canPullLabel(n, until)}`;
  if (again) {
    again.textContent = until === "blade" ? "再开到锤炼之刃" : n === 1 ? "再开一次" : `再来${canPullLabel(n)}`;
  }
  const groups = summarizeCanDrops(drops);
  const trade = groups.filter((g) => !g.drop.bind);
  const bind = groups.filter((g) => g.drop.bind);
  const block = (label, rows, kind) =>
    rows.length
      ? `<section class="can-sum-group ${kind}">
          <h3>${label}<span>${rows.reduce((a, r) => a + r.n, 0)} 件</span></h3>
          ${rows.map(({ drop, n: count }) => canSumRowHTML(drop, count)).join("")}
        </section>`
      : "";
  sum.innerHTML = `${block("可交易", trade, "is-trade")}${block("账号绑定", bind, "is-bind")}`;
  box.classList.remove("glow-pink", "glow-yellow", "glow-rainbow");
  const glow = canGlowKind(drops);
  if (glow) box.classList.add(`glow-${glow}`);
  box.hidden = false;
  box.classList.add("show");
  document.body.classList.add("can-modal-open");
  if (glow === "rainbow") flashCanKing();
}

function renderCanOdds() {
  const body = $("#can-odds-body");
  const cards = $("#can-odds-cards");
  if (!body && !cards) return;
  const rows = CAN_DROPS.map((d) => {
    const q = CAN_QUALITY_META[d.quality] || { name: d.quality };
    const pct = +(canDropRate(d) * 100).toFixed(6);
    return {
      tr: `<tr>
        <td class="can-odds-name">${canIconHTML(d)}<span>${canDropTitle(d)}</span></td>
        <td>${d.bind ? "账号绑定" : "可交易"}</td>
        <td>${q.name}</td>
        <td>${d.weight}</td>
        <td>${pct}%</td>
      </tr>`,
      card: `<div class="can-odds-card q-${d.quality}">
        ${canIconHTML(d)}
        <div class="can-odds-copy">
          <b>${canDropTitle(d)}</b>
          <span>${canBindTag(d)} · ${q.name}</span>
        </div>
        <em>${+pct.toFixed(4)}%</em>
      </div>`,
    };
  });
  if (body) body.innerHTML = rows.map((r) => r.tr).join("");
  if (cards) cards.innerHTML = rows.map((r) => r.card).join("");
}

function renderCanTally() {
  const box = $("#can-tally");
  const total = $("#can-tally-total");
  if (total) total.textContent = `共开 ${state.canPulls} 次`;
  if (!box) return;
  box.innerHTML = CAN_DROPS.map((d) => {
    const n = Number(state.canCounts[d.id]) || 0;
    return `<div class="can-odds-card q-${d.quality}${n ? "" : " is-zero"}">
      ${canIconHTML(d)}
      <div class="can-odds-copy">
        <b>${canDropTitle(d)}</b>
        ${canBindTag(d)}
      </div>
      <em>×${n}</em>
    </div>`;
  }).join("");
}

function clearCanTally() {
  if (!state.canPulls && !Object.values(state.canCounts).some((n) => n > 0)) {
    return toast("汇总还是空的");
  }
  if (!confirm("清空本页开罐汇总？背包和顶栏统计不受影响。")) return;
  sfx("clear");
  state.canCounts = {};
  state.canPulls = 0;
  save();
  renderCanTally();
  toast("已清空开罐汇总");
}

function addCanTally(drops) {
  for (const d of drops) {
    state.canCounts[d.id] = (Number(state.canCounts[d.id]) || 0) + 1;
  }
  state.canPulls += drops.length;
  save();
  renderCanTally();
}

async function doOpenCan(count = 1, until = "") {
  const untilBlade = until === "blade";
  const n = untilBlade ? 0 : Math.max(1, Math.min(100, Number(count) || 1));
  if (state.canOpening) return;
  const jar = $("#can-jar");
  const stage = $("#can-stage");
  if (!jar) return;
  state.canOpening = true;
  state.canLastCount = n;
  state.canLastUntil = untilBlade ? "blade" : "";
  state.canUntilStopped = false;
  setCanButtonsDisabled(true);
  closeCanModal();
  jar.classList.remove("is-open");
  stage?.classList.remove("is-burst");
  let drops;
  if (untilBlade) {
    const run = await openUntilBladeLive();
    drops = run.drops;
    state.canUntilStopped = run.stopped;
    if (!drops.length) {
      state.canOpening = false;
      setCanButtonsDisabled(false);
      return toast("已停止");
    }
  } else {
    void jar.offsetWidth;
    jar.classList.add("is-shake");
    sfx("canShake");
    await new Promise((r) => setTimeout(r, 780));
    drops = Array.from({ length: n }, () => pickCanDrop());
  }
  jar.classList.remove("is-shake");
  jar.classList.add("is-open");
  stage?.classList.add("is-burst");
  const rare = drops.some((d) => d.quality === "rainbow" || d.quality === "yellow");
  if (rare) sfx("canRare");
  else sfx("canOpen");
  addCanTally(drops);
  openCanModal(drops);
  state.canOpening = false;
  setCanButtonsDisabled(false);
  setTimeout(() => {
    jar.classList.remove("is-open");
    stage?.classList.remove("is-burst");
  }, 700);
}

function renderOddsTables() {
  const synthHTML = GRADES.flatMap((tg) =>
    GRADES.map((mg) => {
      const w = SYNTH_AFFIX_P[tg][mg];
      const ts = GRADE_META[tg].slots;
      const ms = GRADE_META[mg].slots;
      return `<tr>
        <td>${GRADE_META[tg].name} · ${ts} 条</td>
        <td>${GRADE_META[mg].name} · ${ms} 条</td>
        <td>${fmtPct(w.target)}</td>
        <td>${fmtPct(w.material)}</td>
        <td>100%</td>
      </tr>`;
    })
  ).join("");
  $$(".synth-odds-body").forEach((el) => {
    el.innerHTML = synthHTML;
  });

  const washBody = $("#wash-odds-body");
  if (washBody) {
    washBody.innerHTML = `<tr>
      <td>每条独立</td>
      <td>${fmtPct(WASH_TABLE.common)}</td>
      <td>${fmtPct(WASH_TABLE.advanced)}</td>
      <td>${fmtPct(WASH_TABLE.rare)}</td>
      <td>${fmtPct(WASH_TABLE.artifact)}</td>
      <td>${fmtPct(WASH_TABLE.epic)}</td>
    </tr>`;
  }

  const hammerBody = $("#hammer-odds-body");
  if (hammerBody) {
    const cell = (table, n) => (table[n] == null ? "—" : fmtPct(table[n]));
    hammerBody.innerHTML = `
      <tr>
        <td>锤炼之刃</td>
        <td>${cell(HAMMER_COUNT_TABLE.blade, 1)}</td>
        <td>${cell(HAMMER_COUNT_TABLE.blade, 2)}</td>
        <td>${cell(HAMMER_COUNT_TABLE.blade, 3)}</td>
        <td>${cell(HAMMER_COUNT_TABLE.blade, 4)}</td>
        <td rowspan="3">${fmtPct(HAMMER_DOUBLE_P)}</td>
      </tr>
      <tr>
        <td>终炼之刃</td>
        <td>${cell(HAMMER_COUNT_TABLE.blade, 1)}</td>
        <td>${cell(HAMMER_COUNT_TABLE.blade, 2)}</td>
        <td>${cell(HAMMER_COUNT_TABLE.blade, 3)}</td>
        <td>${cell(HAMMER_COUNT_TABLE.blade, 4)}</td>
      </tr>
      <tr>
        <td>空锤</td>
        <td>${cell(HAMMER_COUNT_TABLE.raw, 1)}</td>
        <td>${cell(HAMMER_COUNT_TABLE.raw, 2)}</td>
        <td>${cell(HAMMER_COUNT_TABLE.raw, 3)}</td>
        <td>${cell(HAMMER_COUNT_TABLE.raw, 4)}</td>
      </tr>`;
  }
  renderCanOdds();
}

function renderAffixValueTable() {
  const keys = ["common", "advanced", "rare", "artifact", "epic", "transcendent", "origin"];
  const rows = (pick) =>
    AFFIX_CONFIG.map((type) => {
      const tierName = (typeof TIER_META !== "undefined" && TIER_META[type.tier]) || `档${type.tier}`;
      return `<tr><td>${type.name}</td><td>T${type.tier} ${tierName}</td>${keys
        .map((k) => `<td>${pick(type, k)}</td>`)
        .join("")}</tr>`;
    }).join("");
  const body = $("#affix-value-body");
  if (body) body.innerHTML = rows(formatConfigCell);
  const exoBody = $("#affix-exo-body");
  if (exoBody) exoBody.innerHTML = rows(formatExoCell);
}

load();
loadCost();
loadStarterBag();
bind();
initCustomForm();
renderCustomSlots();
renderAffixValueTable();
renderOddsTables();
renderCanTally();
fillCostInputs();
fillConfigCopy();
fillSkillSelects();
applyPreset("seal");
refresh();
paintSky();
syncSfxButton();
