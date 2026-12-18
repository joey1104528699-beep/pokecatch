(function () {
  "use strict";

  var TYPES = window.TYPE_ORDER;
  var NAMES = window.TYPE_NAMES;
  var CHART = window.TYPE_CHART;
  var DEX = window.POKEDEX;

  var STAB = 1.5;
  var TYPE_EFF_MIN = 0;
  var TYPE_EFF_MAX = 4;

  var STAT_KEYS = [
    ["hp", "HP"],
    ["atk", "攻击"],
    ["def", "防御"],
    ["spa", "特攻"],
    ["spd", "特防"],
    ["spe", "速度"]
  ];
  // 游戏内稀有度（TIERS）及官中译名（lang-zh-Hans）
  var TIER_ORDER = ["common", "uncommon", "rare", "legendary", "unique", "mega"];
  var TIER_LABELS = {
    common: "常见",
    uncommon: "少见",
    rare: "稀有",
    legendary: "传说",
    unique: "独一无二",
    mega: "至尊"
  };

  var TYPE_COLORS = {
    normal: "#A8A77A",
    fire: "#EE8130",
    water: "#6390F0",
    electric: "#F7D02C",
    grass: "#7AC74C",
    ice: "#96D9D6",
    fighting: "#C22E28",
    poison: "#A33EA1",
    ground: "#E2BF65",
    flying: "#A98FF3",
    psychic: "#F95587",
    bug: "#A6B91A",
    rock: "#B6A136",
    ghost: "#735797",
    dragon: "#6F35FC",
    dark: "#705746",
    steel: "#B7B7CE",
    fairy: "#D685AD"
  };

  var byId = new Map();
  var SPECIES = [];
  DEX.forEach(function (row) {
    var st = row[4];
    var stats = { hp: st[0], atk: st[1], def: st[2], spa: st[3], spd: st[4], spe: st[5] };
    var mon = {
      id: row[0],
      key: row[1],
      name: row[2],
      types: row[3],
      stats: stats,
      total: st[0] + st[1] + st[2] + st[3] + st[4] + st[5],
      tier: row[5],
      captureRate: row[6]
    };
    byId.set(mon.id, mon);
    SPECIES.push(mon);
  });

  // 只保留当前图鉴中实际出现的稀有度（顺序与游戏一致）
  var TIERS_PRESENT = TIER_ORDER.filter(function (tier) {
    return SPECIES.some(function (mon) { return mon.tier === tier; });
  });

  // ---------- 纯逻辑 ----------

  function typeOrderIndex(t) { return TYPES.indexOf(t); }

  function canonicalTypes(types) {
    return types.slice().sort(function (a, b) { return typeOrderIndex(a) - typeOrderIndex(b); });
  }

  // 攻击属性 attackType 打防守方属性数组 defenderTypes 的倍率。
  // 与游戏内一致：对每个防守属性连乘，再截断到 [TYPE_EFF_MIN, TYPE_EFF_MAX]。
  function effectiveness(attackType, defenderTypes) {
    var m = 1;
    for (var i = 0; i < defenderTypes.length; i++) {
      var row = CHART[attackType];
      var v = row && row[defenderTypes[i]] !== undefined ? row[defenderTypes[i]] : 1;
      m *= v;
    }
    return Math.min(TYPE_EFF_MAX, Math.max(TYPE_EFF_MIN, m));
  }

  // 克制助手：评估「把某个属性当作我方属性」时对阵敌方属性组合的攻防表现。
  function evaluateType(candidateType, enemyTypes) {
    var offense = effectiveness(candidateType, enemyTypes);

    var incoming = 0;
    var incomingTypes = [];
    enemyTypes.forEach(function (t) {
      var m = effectiveness(t, [candidateType]);
      if (m > incoming) {
        incoming = m;
        incomingTypes = [t];
      } else if (m === incoming && m > 0) {
        incomingTypes.push(t);
      }
    });

    var score = 0;
    if (offense > 0) {
      var defenseFactor = incoming === 0 ? 4 : 1 / incoming;
      score = offense * defenseFactor;
    }

    return {
      type: candidateType,
      offense: offense,
      stabOffense: offense * STAB,
      incoming: incoming,
      incomingTypes: incomingTypes,
      score: score
    };
  }

  // 克制助手：18 种候选属性按综合评分排序（同分依次比较进攻高、承伤低、属性表顺序）。
  function rankCandidateTypes(enemyTypes) {
    return TYPES.map(function (t, idx) {
      var ev = evaluateType(t, enemyTypes);
      ev.idx = idx;
      return ev;
    }).sort(function (a, b) {
      return b.score - a.score || b.offense - a.offense || a.incoming - b.incoming || a.idx - b.idx;
    });
  }

  // 能力排行：从图鉴中提取实际存在的属性组合（1-2 个属性）。
  function buildCombos(species) {
    var map = new Map();
    species.forEach(function (mon) {
      var types = canonicalTypes(mon.types);
      var key = types.join("/");
      if (!map.has(key)) map.set(key, { key: key, types: types, species: [] });
      map.get(key).species.push(mon);
    });
    var combos = [];
    map.forEach(function (c) { combos.push(c); });
    combos.sort(function (a, b) {
      if (a.types.length !== b.types.length) return a.types.length - b.types.length;
      for (var i = 0; i < a.types.length && i < b.types.length; i++) {
        var d = typeOrderIndex(a.types[i]) - typeOrderIndex(b.types[i]);
        if (d) return d;
      }
      return 0;
    });
    combos.forEach(function (c, idx) { c.idx = idx; });
    return combos;
  }

  var COMBOS = buildCombos(SPECIES);

  // 通用能力（未指定对手）：
  // 进攻均倍率 = 18 种防守属性上「组合内属性最高倍率」的平均；
  // 承伤均倍率 = 18 种攻击属性打该组合（双属性连乘）的平均；
  // 评分 = 进攻均倍率 ÷ 承伤均倍率。
  function universalMetrics(comboTypes) {
    var offenseSum = 0;
    TYPES.forEach(function (defType) {
      var best = 0;
      comboTypes.forEach(function (at) {
        var m = effectiveness(at, [defType]);
        if (m > best) best = m;
      });
      offenseSum += best;
    });
    var incomingSum = 0;
    TYPES.forEach(function (atkType) {
      incomingSum += effectiveness(atkType, comboTypes);
    });
    var offense = offenseSum / TYPES.length;
    var incoming = incomingSum / TYPES.length;
    return {
      offense: offense,
      incoming: incoming,
      score: incoming > 0 ? offense / incoming : 0
    };
  }

  // 对阵当前对手：进攻 = 组合属性打对手属性组合的最高倍率；
  // 承伤 = 对手各属性打该组合的最高倍率（双属性连乘）；
  // 评分 = 进攻倍率 × 防守收益（进攻 0× 时为 0）。
  function opponentMetrics(comboTypes, enemyTypes) {
    var offense = 0;
    var attackTypes = [];
    comboTypes.forEach(function (t) {
      var m = effectiveness(t, enemyTypes);
      if (m > offense) {
        offense = m;
        attackTypes = [t];
      } else if (m === offense && m > 0) {
        attackTypes.push(t);
      }
    });

    var incoming = 0;
    var incomingTypes = [];
    enemyTypes.forEach(function (t) {
      var m = effectiveness(t, comboTypes);
      if (m > incoming) {
        incoming = m;
        incomingTypes = [t];
      } else if (m === incoming && m > 0) {
        incomingTypes.push(t);
      }
    });

    var score = 0;
    if (offense > 0) {
      var defenseFactor = incoming === 0 ? 4 : 1 / incoming;
      score = offense * defenseFactor;
    }

    return {
      offense: offense,
      stabOffense: offense * STAB,
      attackTypes: attackTypes,
      incoming: incoming,
      incomingTypes: incomingTypes,
      score: score
    };
  }

  function evaluateCombo(combo, mode, enemyTypes) {
    var m = mode === "vs" ? opponentMetrics(combo.types, enemyTypes) : universalMetrics(combo.types);
    return {
      combo: combo,
      offense: m.offense,
      incoming: m.incoming,
      score: m.score,
      stabOffense: m.stabOffense || 0,
      attackTypes: m.attackTypes || null,
      incomingTypes: m.incomingTypes || null
    };
  }

  function parseThreshold(v) {
    if (v === "" || v == null) return null;
    var n = Number(v);
    return isNaN(n) ? null : n;
  }

  function comboMatchesFilters(combo, ev, filters, mode) {
    if (filters.size === "single" && combo.types.length !== 1) return false;
    if (filters.size === "dual" && combo.types.length !== 2) return false;
    for (var i = 0; i < filters.include.length; i++) {
      if (combo.types.indexOf(filters.include[i]) === -1) return false;
    }
    for (var j = 0; j < filters.exclude.length; j++) {
      if (combo.types.indexOf(filters.exclude[j]) !== -1) return false;
    }
    if (mode === "vs") {
      var minOff = parseThreshold(filters.minOffense);
      var maxInc = parseThreshold(filters.maxIncoming);
      if (minOff != null && ev.offense < minOff) return false;
      if (maxInc != null && ev.incoming > maxInc) return false;
    }
    return true;
  }

  function rankCombos(combos, mode, enemyTypes, filters, sortKey, sortDir) {
    var rows = [];
    combos.forEach(function (combo) {
      var ev = evaluateCombo(combo, mode, enemyTypes);
      if (comboMatchesFilters(combo, ev, filters, mode)) rows.push(ev);
    });
    rows.sort(function (a, b) {
      var d = a[sortKey] - b[sortKey];
      if (sortDir === "desc") d = -d;
      return d || b.score - a.score || b.offense - a.offense || a.incoming - b.incoming || a.combo.idx - b.combo.idx;
    });
    return rows;
  }

  function filterSpeciesByTier(species, tierList) {
    if (!tierList || !tierList.length) return [];
    if (tierList.length === TIERS_PRESENT.length) return species.slice();
    return species.filter(function (mon) { return tierList.indexOf(mon.tier) !== -1; });
  }

  function sortSpecies(species, sortKey, sortDir) {
    return species.slice().sort(function (a, b) {
      var va, vb;
      if (sortKey === "total") { va = a.total; vb = b.total; }
      else if (sortKey === "id") { va = a.id; vb = b.id; }
      else if (sortKey === "captureRate") { va = a.captureRate; vb = b.captureRate; }
      else { va = a.stats[sortKey]; vb = b.stats[sortKey]; }
      var d = va - vb;
      if (sortDir === "desc") d = -d;
      return d || a.id - b.id;
    });
  }

  window.PokeCatchHelper = {
    effectiveness: effectiveness,
    evaluateType: evaluateType,
    rankCandidateTypes: rankCandidateTypes,
    universalMetrics: universalMetrics,
    opponentMetrics: opponentMetrics,
    evaluateCombo: evaluateCombo,
    rankCombos: rankCombos,
    filterSpeciesByTier: filterSpeciesByTier,
    sortSpecies: sortSpecies,
    buildCombos: buildCombos,
    COMBOS: COMBOS,
    SPECIES: SPECIES,
    TIERS_PRESENT: TIERS_PRESENT,
    byId: byId
  };

  if (typeof document === "undefined") return;

  // ---------- 界面 ----------

  function $(sel) { return document.querySelector(sel); }

  function forEachNode(sel, fn) {
    Array.prototype.forEach.call(document.querySelectorAll(sel), fn);
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function fmtMult(m) {
    return m === 0 || m === 1 || m === 2 || m === 4 || m === 0.5 || m === 0.25 || m === 0.75
      ? String(m)
      : String(+m.toFixed(2));
  }

  function fmtScore(x) {
    return Number.isInteger(x) ? String(x) : x.toFixed(2);
  }

  function fmtMean(x) {
    return x.toFixed(2);
  }

  function spriteImg(id, name, width) {
    width = width || 40;
    var height = Math.round(width * 56 / 68);
    return '<img class="sprite" src="assets/sprites/' + id + '.png" alt="' + esc(name) +
      '" width="' + width + '" height="' + height + '" loading="lazy" decoding="async">';
  }

  function textColor(hex) {
    var h = hex.replace("#", "");
    var r = parseInt(h.slice(0, 2), 16);
    var g = parseInt(h.slice(2, 4), 16);
    var b = parseInt(h.slice(4, 6), 16);
    var lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return lum > 0.66 ? "#12161d" : "#ffffff";
  }

  function typeChip(type, opts) {
    var color = TYPE_COLORS[type] || "#5b6b80";
    var label = esc(NAMES[type] || type);
    var style = 'style="--tc:' + color + ";color:" + textColor(color) + '"';
    if (opts && opts.drill) {
      return '<button type="button" class="type-chip chip-drill" data-drill="' + esc(type) + '" ' + style +
        ' title="查看含「' + label + '」属性的能力排行">' + label + "</button>";
    }
    return '<span class="type-chip" ' + style + ">" + label + "</span>";
  }

  function attackTone(m) {
    if (m >= 2) return "tone-great";
    if (m === 1) return "tone-neutral";
    if (m === 0) return "tone-immune";
    return "tone-poor";
  }

  function incomingTone(m) {
    if (m === 0) return "tone-great";
    if (m < 1) return "tone-good";
    if (m === 1) return "tone-neutral";
    return "tone-bad";
  }

  function universalOffenseTone(m) {
    if (m >= 1.15) return "tone-great";
    if (m >= 0.95) return "tone-neutral";
    return "tone-poor";
  }

  function universalIncomingTone(m) {
    if (m <= 0.7) return "tone-great";
    if (m <= 0.95) return "tone-good";
    if (m <= 1.1) return "tone-neutral";
    return "tone-bad";
  }

  var state = {
    activeTab: "helper",
    enemyTypes: [],
    enemySpeciesId: null,
    helperSortKey: "score",
    helperSortDir: "desc",
    ranking: {
      mode: "universal",
      filters: {
        size: "all",
        include: [],
        exclude: [],
        minOffense: "",
        maxIncoming: "",
        tiers: TIERS_PRESENT.slice()
      },
      sortKey: "score",
      sortDir: "desc",
      speciesSortKey: "total",
      speciesSortDir: "desc",
      expandedCombo: null
    }
  };

  // ---------- 克制助手渲染 ----------

  function renderTypePickerState() {
    forEachNode("#enemy-type-picker .type-pick", function (btn) {
      var on = state.enemyTypes.indexOf(btn.dataset.type) !== -1;
      btn.classList.toggle("on", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function renderEnemySelection() {
    var el = $("#enemy-selection");
    if (!state.enemyTypes.length) {
      el.innerHTML = '<span class="hint">尚未选择对手属性</span>';
      return;
    }
    var species = state.enemySpeciesId != null ? byId.get(state.enemySpeciesId) : null;
    el.innerHTML =
      '<span class="selection-label">' +
      (species ? spriteImg(species.id, species.name, 34) + "对手：" + esc(species.name) : "对手属性：") +
      "</span>" +
      state.enemyTypes.map(function (t) { return typeChip(t); }).join("") +
      '<button type="button" class="ghost-btn" id="clear-enemy">清空</button>';
    var clearBtn = $("#clear-enemy");
    if (clearBtn) {
      clearBtn.addEventListener("click", function () {
        state.enemyTypes = [];
        state.enemySpeciesId = null;
        state.ranking.mode = "universal";
        renderEnemy();
      });
    }
  }

  function helperSortValue(row, key) {
    return key === "incoming" ? row.incoming : row[key];
  }

  function renderEnemyReport() {
    var el = $("#enemy-report");
    if (!state.enemyTypes.length) {
      el.innerHTML = '<p class="hint">选择对手属性后，这里会列出 18 种属性的进攻、防守倍率与综合推荐。</p>';
      return;
    }

    var ranked = rankCandidateTypes(state.enemyTypes);
    var top = ranked[0];
    var bestScore = top.score;
    var tied = ranked.filter(function (r) { return r.score > 0 && r.score === bestScore; });
    var enemyNames = state.enemyTypes.map(function (t) { return NAMES[t]; }).join("／");

    var html = "";
    if (top.score > 0) {
      var incText = top.incoming === 0
        ? "免疫对手全部本系属性（×0）"
        : "敌方本系最高为 " + top.incomingTypes.map(function (t) { return "<b>" + esc(NAMES[t]) + "</b>"; }).join("、") +
          " ×" + fmtMult(top.incoming);
      html += '<div class="pick-card">' +
        '<div class="pick-kicker">综合推荐</div>' +
        '<div class="pick-name">' + typeChip(top.type, { drill: true }) +
        (tied.length > 1
          ? '<span class="pick-tie">与 ' + tied.slice(1).map(function (r) { return typeChip(r.type, { drill: true }); }).join("") + " 并列</span>"
          : "") +
        "</div>" +
        '<p class="pick-reason">进攻：对 ' + esc(enemyNames) +
        " <b>×" + fmtMult(top.offense) + "</b>（含本系 ×" + fmtMult(top.stabOffense) + "）；" +
        incText + "；综合评分 <b>" + fmtScore(top.score) + "</b>。</p></div>";
    } else {
      html += '<div class="pick-card warn">' +
        '<div class="pick-kicker">无有效进攻属性</div>' +
        '<p class="pick-reason">18 种属性的攻击都被对手免疫（×0）。</p></div>';
    }

    html += '<p class="drill-hint">点击属性标签可穿透到「能力排行」，查看含该属性的属性组合排行。</p>';

    var sorted = ranked.slice().sort(function (a, b) {
      var d = helperSortValue(a, state.helperSortKey) - helperSortValue(b, state.helperSortKey);
      if (state.helperSortDir === "desc") d = -d;
      return d || b.score - a.score || a.idx - b.idx;
    });

    function th(key, label) {
      var active = state.helperSortKey === key;
      var arrow = active ? (state.helperSortDir === "desc" ? " ↓" : " ↑") : "";
      var aria = active ? (state.helperSortDir === "desc" ? "descending" : "ascending") : "none";
      return '<th aria-sort="' + aria + '"><button type="button" class="sort-btn' + (active ? " active" : "") +
        '" data-sort="' + key + '">' + label + arrow + "</button></th>";
    }

    html += '<h3 class="report-title">18 种属性：进攻 / 防守 / 综合评分</h3>';
    html += '<div class="table-wrap"><table class="picks"><thead><tr>' +
      "<th>属性</th>" + th("offense", "进攻倍率") + th("incoming", "承伤倍率") + th("score", "综合评分") +
      "</tr></thead><tbody>";

    html += sorted.map(function (row) {
      var isBest = row.score > 0 && row.score === bestScore;
      var atkCell = row.offense > 0
        ? '<div class="mult-val ' + attackTone(row.offense) + '">×' + fmtMult(row.offense) + "</div>" +
          '<div class="mult-sub">含本系 ×' + fmtMult(row.stabOffense) + "</div>"
        : '<div class="mult-val tone-immune">×0</div><div class="mult-sub">无法命中</div>';
      var incCell = row.incoming === 0
        ? '<div class="mult-val tone-great">免疫</div><div class="mult-sub">敌方本系全部 ×0</div>'
        : '<div class="mult-val ' + incomingTone(row.incoming) + '">×' + fmtMult(row.incoming) + "</div>" +
          '<div class="mult-sub">' + row.incomingTypes.map(function (t) { return esc(NAMES[t]); }).join("、") +
          "（敌方本系）</div>";
      return '<tr class="' + (isBest ? "top-row" : "") + '">' +
        '<td><div class="type-cell">' + typeChip(row.type, { drill: true }) +
        (isBest ? ' <span class="rec-pill">推荐</span>' : "") + "</div></td>" +
        "<td>" + atkCell + "</td>" +
        "<td>" + incCell + "</td>" +
        '<td class="score' + (isBest ? " score-top" : "") + '">' + fmtScore(row.score) + "</td>" +
        "</tr>";
    }).join("");

    html += "</tbody></table></div>";
    el.innerHTML = html;

    forEachNode("#enemy-report .sort-btn", function (btn) {
      btn.addEventListener("click", function () {
        var key = btn.dataset.sort;
        if (state.helperSortKey === key) {
          state.helperSortDir = state.helperSortDir === "desc" ? "asc" : "desc";
        } else {
          state.helperSortKey = key;
          state.helperSortDir = key === "incoming" ? "asc" : "desc";
        }
        renderEnemyReport();
      });
    });
  }

  function renderEnemy() {
    renderTypePickerState();
    renderEnemySelection();
    renderEnemyReport();
    renderRanking();
  }

  // ---------- 能力排行渲染 ----------

  function renderRankingOpponent() {
    var el = $("#ranking-opponent");
    if (!state.enemyTypes.length) {
      el.innerHTML = '<span class="hint">尚未选择对手属性；在「属性克制助手」选择后，可切换到「对阵当前对手」口径。</span>' +
        '<button type="button" class="ghost-btn" id="go-helper">去选择对手</button>';
      return;
    }
    var species = state.enemySpeciesId != null ? byId.get(state.enemySpeciesId) : null;
    el.innerHTML = '<span class="selection-label">' +
      (species ? spriteImg(species.id, species.name, 34) : "") +
      "当前对手" + (species ? "（" + esc(species.name) + "）" : "") + "：" + "</span>" +
      state.enemyTypes.map(function (t) { return typeChip(t); }).join("") +
      '<button type="button" class="ghost-btn" id="go-helper">更换对手</button>';
  }

  function syncRankingControls(hasEnemy) {
    var R = state.ranking;
    forEachNode("[data-mode]", function (btn) {
      var on = btn.dataset.mode === R.mode;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      if (btn.dataset.mode === "vs") {
        btn.disabled = !hasEnemy;
        btn.title = hasEnemy ? "" : "先在属性克制助手中选择对手属性";
      }
    });
    forEachNode("[data-size]", function (btn) {
      var on = btn.dataset.size === R.filters.size;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
    forEachNode("#include-picker .chip-pick, #exclude-picker .chip-pick", function (btn) {
      var arr = R.filters[btn.dataset.pick];
      var on = arr.indexOf(btn.dataset.type) !== -1;
      btn.classList.toggle("on", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
    forEachNode("#tier-picker .tier-pill", function (btn) {
      var on = R.filters.tiers.indexOf(btn.dataset.tier) !== -1;
      btn.classList.toggle("on", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
    var minSel = $("#filter-min-offense");
    var maxSel = $("#filter-max-incoming");
    if (minSel) minSel.value = R.filters.minOffense;
    if (maxSel) maxSel.value = R.filters.maxIncoming;
    var mf = $("#matchup-filters");
    var note = $("#matchup-note");
    var isVs = R.mode === "vs";
    if (mf) mf.hidden = !isVs;
    if (note) note.hidden = isVs;
  }

  function renderRankingSummary(count) {
    var R = state.ranking;
    var el = $("#ranking-summary");
    var modeLabel = R.mode === "vs" ? "对阵当前对手" : "通用能力";
    var desc = R.mode === "vs"
      ? "评分 = 进攻倍率 × 防守收益（进攻 0× 时为 0）"
      : "通用评分 = 通用进攻均倍率 ÷ 通用承伤均倍率（18 种属性平均）";
    var hint = R.filters.include.length > 2
      ? '<p class="hint">提示：属性组合最多 2 个属性，选择 3 个及以上「属性包含」不会有结果。</p>'
      : "";
    el.innerHTML = '<div class="summary-line">' +
      '<span class="mode-badge">' + modeLabel + "</span>" +
      '<span class="summary-count">显示 <b>' + count + "</b> / " + COMBOS.length + " 个实际存在的属性组合</span>" +
      '<span class="summary-desc">' + desc + "</span></div>" + hint;
  }

  function speciesDrawerHtml(combo) {
    var R = state.ranking;
    var all = combo.species;
    var filtered = filterSpeciesByTier(all, R.filters.tiers);
    var sorted = sortSpecies(filtered, R.speciesSortKey, R.speciesSortDir);
    var comboName = combo.types.map(function (t) { return NAMES[t]; }).join("／");
    var countText = filtered.length === all.length
      ? "共 " + all.length + " 只宝可梦"
      : "稀有度筛选后 " + filtered.length + " / " + all.length + " 只宝可梦";
    var head = '<div class="drawer-head">' +
      '<span class="drawer-title">' + esc(comboName) + " 属性组合 · " + countText + "</span>" +
      '<span class="drawer-hint">点击表头按种族值排序</span></div>';
    if (!sorted.length) {
      return '<div class="species-drawer">' + head +
        '<p class="hint">当前稀有度筛选下没有该组合的宝可梦。</p></div>';
    }

    function sth(key, label) {
      var active = R.speciesSortKey === key;
      var arrow = active ? (R.speciesSortDir === "desc" ? " ↓" : " ↑") : "";
      var aria = active ? (R.speciesSortDir === "desc" ? "descending" : "ascending") : "none";
      return '<th aria-sort="' + aria + '"><button type="button" class="sort-btn species-sort' +
        (active ? " active" : "") + '" data-ssort="' + key + '">' + label + arrow + "</button></th>";
    }

    var ths = "<th>编号</th><th>名称</th><th>稀有度</th><th>捕获率</th>";
    STAT_KEYS.forEach(function (pair) { ths += sth(pair[0], pair[1]); });
    ths += sth("total", "总和");

    var body = sorted.map(function (mon) {
      var statsTd = STAT_KEYS.map(function (pair) {
        return '<td class="num-col">' + mon.stats[pair[0]] + "</td>";
      }).join("");
      return "<tr>" +
        '<td class="num-col">#' + String(mon.id).padStart(3, "0") + "</td>" +
        '<td><span class="species-name-wrap">' + spriteImg(mon.id, mon.name, 40) +
        '<span class="species-name">' + esc(mon.name) + "</span></span></td>" +
        '<td><span class="tier-badge tier-' + mon.tier + '">' + TIER_LABELS[mon.tier] + "</span></td>" +
        '<td class="num-col">' + mon.captureRate + "</td>" +
        statsTd +
        '<td class="num-col species-total">' + mon.total + "</td>" +
        "</tr>";
    }).join("");

    return '<div class="species-drawer">' + head +
      '<div class="species-wrap"><table class="species-table"><thead><tr>' + ths +
      "</tr></thead><tbody>" + body + "</tbody></table></div></div>";
  }

  function renderRanking() {
    var R = state.ranking;
    var hasEnemy = state.enemyTypes.length > 0;
    if (!hasEnemy && R.mode === "vs") R.mode = "universal";

    syncRankingControls(hasEnemy);
    renderRankingOpponent();

    var rows = rankCombos(COMBOS, R.mode, state.enemyTypes, R.filters, R.sortKey, R.sortDir);
    var wrap = $("#ranking-table-wrap");
    renderRankingSummary(rows.length);

    if (!rows.length) {
      wrap.innerHTML = '<div class="empty-box">没有符合当前筛选条件的属性组合。' +
        '<button type="button" class="ghost-btn" data-reset-inline>重置筛选</button></div>';
      return;
    }

    if (R.expandedCombo && !rows.some(function (r) { return r.combo.key === R.expandedCombo; })) {
      R.expandedCombo = null;
    }

    var isUniversal = R.mode !== "vs";
    var maxScore = 0;
    rows.forEach(function (r) { if (r.score > maxScore) maxScore = r.score; });

    var colLabels = isUniversal
      ? { offense: "进攻均倍率", incoming: "承伤均倍率", score: "通用评分" }
      : { offense: "进攻倍率", incoming: "承伤倍率", score: "对阵评分" };

    function rth(key, label) {
      var active = R.sortKey === key;
      var arrow = active ? (R.sortDir === "desc" ? " ↓" : " ↑") : "";
      var aria = active ? (R.sortDir === "desc" ? "descending" : "ascending") : "none";
      return '<th aria-sort="' + aria + '"><button type="button" class="sort-btn' + (active ? " active" : "") +
        '" data-rsort="' + key + '">' + label + arrow + "</button></th>";
    }

    var html = '<div class="table-wrap"><table class="picks ranking-table">' +
      '<colgroup><col class="col-combo"><col class="col-offense"><col class="col-incoming"><col class="col-score"></colgroup>' +
      "<thead><tr>" +
      "<th>属性组合</th>" + rth("offense", colLabels.offense) + rth("incoming", colLabels.incoming) +
      rth("score", colLabels.score) + "</tr></thead><tbody>";

    html += rows.map(function (row) {
      var combo = row.combo;
      var isBest = row.score > 0 && row.score === maxScore;
      var expandedNow = R.expandedCombo === combo.key;
      var chips = combo.types.map(function (t) { return typeChip(t); }).join("");
      var comboBtn = '<button type="button" class="combo-toggle" data-combo="' + esc(combo.key) +
        '" aria-expanded="' + (expandedNow ? "true" : "false") + '">' +
        '<span class="combo-chips">' + chips + "</span>" +
        (isBest ? ' <span class="rec-pill">最高分</span>' : "") +
        '<span class="caret" aria-hidden="true">' + (expandedNow ? "▾" : "▸") + "</span></button>";

      var atkHtml, incHtml;
      if (isUniversal) {
        atkHtml = '<div class="mult-val ' + universalOffenseTone(row.offense) + '">×' + fmtMean(row.offense) + "</div>";
        incHtml = '<div class="mult-val ' + universalIncomingTone(row.incoming) + '">×' + fmtMean(row.incoming) + "</div>";
      } else if (row.offense > 0) {
        atkHtml = '<div class="mult-val ' + attackTone(row.offense) + '">×' + fmtMult(row.offense) + "</div>" +
          '<div class="mult-sub">' + row.attackTypes.map(function (t) { return esc(NAMES[t]); }).join("、") +
          " · 本系 ×" + fmtMult(row.stabOffense) + "</div>";
      } else {
        atkHtml = '<div class="mult-val tone-immune">×0</div><div class="mult-sub">无法命中</div>';
      }
      if (!isUniversal) {
        if (row.incoming === 0) {
          incHtml = '<div class="mult-val tone-great">免疫</div><div class="mult-sub">敌方本系全部 ×0</div>';
        } else {
          incHtml = '<div class="mult-val ' + incomingTone(row.incoming) + '">×' + fmtMult(row.incoming) + "</div>" +
            '<div class="mult-sub">' + row.incomingTypes.map(function (t) { return esc(NAMES[t]); }).join("、") +
            "（敌方本系）</div>";
        }
      }

      var tr = '<tr class="combo-row' + (expandedNow ? " expanded" : "") + (isBest ? " top-row" : "") +
        '" data-combo="' + esc(combo.key) + '">' +
        "<td>" + comboBtn + "</td>" +
        "<td>" + atkHtml + "</td>" +
        "<td>" + incHtml + "</td>" +
        '<td class="score' + (isBest ? " score-top" : "") + '">' + fmtScore(row.score) + "</td>" +
        "</tr>";
      if (expandedNow) {
        tr += '<tr class="drawer-row"><td colspan="4">' + speciesDrawerHtml(combo) + "</td></tr>";
      }
      return tr;
    }).join("");

    html += "</tbody></table></div>";
    wrap.innerHTML = html;
  }

  // ---------- 筛选控件 ----------

  function buildFilterPickers() {
    ["include", "exclude"].forEach(function (kind) {
      var container = kind === "include" ? $("#include-picker") : $("#exclude-picker");
      TYPES.forEach(function (t) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "type-chip chip-pick";
        btn.dataset.pick = kind;
        btn.dataset.type = t;
        btn.style.setProperty("--tc", TYPE_COLORS[t]);
        btn.style.color = textColor(TYPE_COLORS[t]);
        btn.textContent = NAMES[t];
        btn.setAttribute("aria-pressed", "false");
        btn.addEventListener("click", function () {
          var arr = state.ranking.filters[kind];
          var idx = arr.indexOf(t);
          if (idx >= 0) arr.splice(idx, 1);
          else arr.push(t);
          renderRanking();
        });
        container.appendChild(btn);
      });
    });

    var tierBox = $("#tier-picker");
    TIERS_PRESENT.forEach(function (tier) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tier-pill tier-" + tier;
      btn.dataset.tier = tier;
      btn.textContent = TIER_LABELS[tier];
      btn.setAttribute("aria-pressed", "true");
      btn.addEventListener("click", function () {
        var arr = state.ranking.filters.tiers;
        var idx = arr.indexOf(tier);
        if (idx >= 0) arr.splice(idx, 1);
        else arr.push(tier);
        renderRanking();
      });
      tierBox.appendChild(btn);
    });
  }

  function bindRankingControls() {
    forEachNode("[data-mode]", function (btn) {
      btn.addEventListener("click", function () {
        if (btn.dataset.mode === "vs" && !state.enemyTypes.length) return;
        state.ranking.mode = btn.dataset.mode;
        renderRanking();
      });
    });
    forEachNode("[data-size]", function (btn) {
      btn.addEventListener("click", function () {
        state.ranking.filters.size = btn.dataset.size;
        renderRanking();
      });
    });
    $("#filter-min-offense").addEventListener("change", function (e) {
      state.ranking.filters.minOffense = e.target.value;
      renderRanking();
    });
    $("#filter-max-incoming").addEventListener("change", function (e) {
      state.ranking.filters.maxIncoming = e.target.value;
      renderRanking();
    });
    $("#reset-filters").addEventListener("click", resetRankingFilters);
    $("#ranking-opponent").addEventListener("click", function (e) {
      if (e.target.closest("#go-helper")) switchTab("helper");
    });
    $("#ranking-table-wrap").addEventListener("click", function (e) {
      var sortBtn = e.target.closest("[data-rsort]");
      if (sortBtn) {
        var key = sortBtn.dataset.rsort;
        var R = state.ranking;
        if (R.sortKey === key) {
          R.sortDir = R.sortDir === "desc" ? "asc" : "desc";
        } else {
          R.sortKey = key;
          R.sortDir = key === "incoming" ? "asc" : "desc";
        }
        renderRanking();
        return;
      }
      var speciesSort = e.target.closest("[data-ssort]");
      if (speciesSort) {
        var skey = speciesSort.dataset.ssort;
        var RR = state.ranking;
        if (RR.speciesSortKey === skey) {
          RR.speciesSortDir = RR.speciesSortDir === "desc" ? "asc" : "desc";
        } else {
          RR.speciesSortKey = skey;
          RR.speciesSortDir = "desc";
        }
        renderRanking();
        return;
      }
      if (e.target.closest("[data-reset-inline]")) {
        resetRankingFilters();
        return;
      }
      var comboEl = e.target.closest("[data-combo]");
      if (comboEl) {
        var comboKey = comboEl.dataset.combo;
        var S = state.ranking;
        S.expandedCombo = S.expandedCombo === comboKey ? null : comboKey;
        renderRanking();
      }
    });
  }

  function resetRankingFilters() {
    var f = state.ranking.filters;
    f.size = "all";
    f.include = [];
    f.exclude = [];
    f.minOffense = "";
    f.maxIncoming = "";
    f.tiers = TIERS_PRESENT.slice();
    renderRanking();
  }

  // ---------- 标签与穿透 ----------

  function switchTab(tab) {
    if (tab !== "helper" && tab !== "ranking") return;
    state.activeTab = tab;
    forEachNode(".tab-btn", function (btn) {
      var on = btn.dataset.tab === tab;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-selected", on ? "true" : "false");
      btn.tabIndex = on ? 0 : -1;
    });
    $("#panel-helper").hidden = tab !== "helper";
    $("#panel-ranking").hidden = tab !== "ranking";
    if (tab === "ranking") renderRanking();
    if (typeof window.scrollTo === "function") {
      try { window.scrollTo({ top: 0, behavior: "auto" }); } catch (e) { window.scrollTo(0, 0); }
    }
  }

  function drillToRanking(type) {
    if (!type) return;
    var R = state.ranking;
    R.filters.include = [type];
    R.filters.exclude = [];
    R.filters.size = "all";
    R.filters.minOffense = "";
    R.filters.maxIncoming = "";
    R.sortKey = "score";
    R.sortDir = "desc";
    R.expandedCombo = null;
    R.mode = state.enemyTypes.length ? "vs" : "universal";
    switchTab("ranking");
  }

  // ---------- 克制助手交互 ----------

  function toggleEnemyType(type) {
    var idx = state.enemyTypes.indexOf(type);
    if (idx !== -1) {
      state.enemyTypes.splice(idx, 1);
    } else if (state.enemyTypes.length < 2) {
      state.enemyTypes.push(type);
    } else {
      // 已选 2 个属性时，替换最早选的属性，保持最多 2 个
      state.enemyTypes = [state.enemyTypes[1], type];
    }
    state.enemySpeciesId = null;
    state.ranking.mode = state.enemyTypes.length ? "vs" : "universal";
    renderEnemy();
  }

  function buildTypePicker() {
    var picker = $("#enemy-type-picker");
    TYPES.forEach(function (t) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "type-pick";
      btn.dataset.type = t;
      btn.style.setProperty("--tc", TYPE_COLORS[t]);
      btn.style.color = textColor(TYPE_COLORS[t]);
      btn.textContent = NAMES[t];
      btn.setAttribute("aria-pressed", "false");
      btn.addEventListener("click", function () { toggleEnemyType(t); });
      picker.appendChild(btn);
    });
  }

  function findMatches(query) {
    var q = query.trim().toLowerCase();
    if (!q) return [];
    var hits = [];
    for (var i = 0; i < DEX.length; i++) {
      var row = DEX[i];
      var idStr = String(row[0]);
      var key = row[1];
      var name = row[2];
      var rank = -1;
      if (idStr === q) rank = 0;
      else if (name === q) rank = 1;
      else if (name.indexOf(q) !== -1) rank = 2;
      else if (key.indexOf(q) === 0) rank = 3;
      else if (key.indexOf(q) !== -1) rank = 4;
      else if (idStr.indexOf(q) !== -1) rank = 5;
      if (rank >= 0) hits.push({ row: row, rank: rank });
    }
    hits.sort(function (a, b) { return a.rank - b.rank || a.row[0] - b.row[0]; });
    return hits.slice(0, 12);
  }

  function setupSearch(input, resultsEl, onPick) {
    function close() {
      resultsEl.hidden = true;
      resultsEl.innerHTML = "";
    }

    function pick(id) {
      var mon = byId.get(id);
      if (!mon) return;
      input.value = "";
      close();
      onPick(mon);
    }

    function render(query) {
      if (!query.trim()) { close(); return; }
      var hits = findMatches(query);
      resultsEl.hidden = false;
      if (!hits.length) {
        resultsEl.innerHTML = '<li class="result-empty">没有找到匹配的宝可梦</li>';
        return;
      }
      resultsEl.innerHTML = hits.map(function (h) {
        var row = h.row;
        var idStr = String(row[0]).padStart(3, "0");
        return '<li class="result-item" role="option" tabindex="0" data-id="' + row[0] + '">' +
          '<span class="result-sprite">' + spriteImg(row[0], row[2], 40) + "</span>" +
          '<span class="result-id">#' + idStr + "</span>" +
          '<span class="result-name">' + esc(row[2]) + "</span>" +
          '<span class="result-key">' + esc(row[1]) + "</span>" +
          '<span class="result-types">' + row[3].map(function (t) { return typeChip(t); }).join("") + "</span>" +
          "</li>";
      }).join("");
      Array.prototype.forEach.call(resultsEl.querySelectorAll(".result-item"), function (li) {
        li.addEventListener("mousedown", function (e) { e.preventDefault(); });
        li.addEventListener("click", function () { pick(Number(li.dataset.id)); });
      });
    }

    input.addEventListener("input", function () { render(input.value); });
    input.addEventListener("focus", function () {
      if (input.value.trim()) render(input.value);
    });
    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        var first = resultsEl.querySelector(".result-item");
        if (first) {
          e.preventDefault();
          pick(Number(first.dataset.id));
        }
      } else if (e.key === "Escape") {
        close();
      }
    });
    input.addEventListener("blur", function () {
      setTimeout(close, 120);
    });
  }

  function init() {
    buildTypePicker();
    buildFilterPickers();
    bindRankingControls();

    setupSearch($("#enemy-search"), $("#enemy-results"), function (mon) {
      state.enemyTypes = mon.types.slice();
      state.enemySpeciesId = mon.id;
      state.ranking.mode = "vs";
      renderEnemy();
    });

    forEachNode(".tab-btn", function (btn) {
      btn.addEventListener("click", function () { switchTab(btn.dataset.tab); });
    });

    $("#enemy-report").addEventListener("click", function (e) {
      var chip = e.target.closest("[data-drill]");
      if (chip) drillToRanking(chip.dataset.drill);
    });

    renderEnemy();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
