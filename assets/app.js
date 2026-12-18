(function () {
  "use strict";

  var TYPES = window.TYPE_ORDER;
  var NAMES = window.TYPE_NAMES;
  var CHART = window.TYPE_CHART;
  var DEX = window.POKEDEX;

  var MAX_TEAM = 6;
  var STAB = 1.5;
  var TYPE_EFF_MIN = 0;
  var TYPE_EFF_MAX = 4;
  var STORAGE_KEY = "pokecatch-helper-team";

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
  DEX.forEach(function (row) {
    byId.set(row[0], { id: row[0], key: row[1], name: row[2], types: row[3] });
  });

  // ---------- 纯逻辑 ----------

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

  // 18 种攻击属性按克制倍率降序排列（同倍率按 TYPE_ORDER 顺序）。
  function rankAttackTypes(defenderTypes) {
    return TYPES.map(function (t, idx) {
      return { type: t, mult: effectiveness(t, defenderTypes), idx: idx };
    }).sort(function (a, b) {
      return b.mult - a.mult || a.idx - b.idx;
    });
  }

  // 评估一只我方宝可梦对阵敌方属性组合（只看属性，不看等级/能力值）。
  function evaluateMember(myTypes, enemyTypes) {
    var offense = 0;
    var attackTypes = [];
    myTypes.forEach(function (t) {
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
    var incomingByType = enemyTypes.map(function (t) {
      var m = effectiveness(t, myTypes);
      if (m > incoming) {
        incoming = m;
        incomingTypes = [t];
      } else if (m === incoming && m > 0) {
        incomingTypes.push(t);
      }
      return { type: t, mult: m };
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
      incomingByType: incomingByType,
      score: score
    };
  }

  // 按推荐度（评分）从高到低排序队伍成员。
  function recommendTeam(teamMons, enemyTypes) {
    return teamMons.map(function (mon, index) {
      var ev = evaluateMember(mon.types, enemyTypes);
      return Object.assign({ mon: mon, index: index }, ev);
    }).sort(function (a, b) {
      return b.score - a.score || b.offense - a.offense || a.incoming - b.incoming || a.index - b.index;
    });
  }

  window.PokeCatchHelper = {
    effectiveness: effectiveness,
    rankAttackTypes: rankAttackTypes,
    evaluateMember: evaluateMember,
    recommendTeam: recommendTeam,
    byId: byId
  };

  if (typeof document === "undefined") return;

  // ---------- 界面 ----------

  function $(sel) { return document.querySelector(sel); }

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

  function textColor(hex) {
    var h = hex.replace("#", "");
    var r = parseInt(h.slice(0, 2), 16);
    var g = parseInt(h.slice(2, 4), 16);
    var b = parseInt(h.slice(4, 6), 16);
    var lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return lum > 0.66 ? "#12161d" : "#ffffff";
  }

  function typeChip(type) {
    var color = TYPE_COLORS[type] || "#5b6b80";
    return '<span class="type-chip" style="--tc:' + color + ";color:" + textColor(color) + '">' +
      esc(NAMES[type] || type) + "</span>";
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

  // ---------- 状态 ----------

  function loadTeam() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      var ids = JSON.parse(raw);
      if (!Array.isArray(ids)) return [];
      var seen = new Set();
      return ids.filter(function (id) {
        if (typeof id !== "number" || !byId.has(id) || seen.has(id)) return false;
        seen.add(id);
        return true;
      }).slice(0, MAX_TEAM);
    } catch (e) {
      return [];
    }
  }

  function saveTeam() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.team));
    } catch (e) {
      // 隐私模式等 localStorage 不可用时忽略
    }
  }

  var state = {
    enemyTypes: [],
    enemySpeciesId: null,
    team: loadTeam()
  };

  var toastTimer = null;
  function toast(msg) {
    var el = $("#toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 2000);
  }

  // ---------- 渲染 ----------

  function renderTypePickerState() {
    var btns = document.querySelectorAll("#enemy-type-picker .type-pick");
    Array.prototype.forEach.call(btns, function (btn) {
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
      '<span class="selection-label">' + (species ? "对手：" + esc(species.name) : "对手属性：") + "</span>" +
      state.enemyTypes.map(typeChip).join("") +
      '<button type="button" class="ghost-btn" id="clear-enemy">清空</button>';
    var clearBtn = $("#clear-enemy");
    if (clearBtn) {
      clearBtn.addEventListener("click", function () {
        state.enemyTypes = [];
        state.enemySpeciesId = null;
        renderEnemy();
      });
    }
  }

  function renderEnemyReport() {
    var el = $("#enemy-report");
    if (!state.enemyTypes.length) {
      el.innerHTML = '<p class="hint">选择对手属性后，这里会列出 18 种攻击属性的克制倍率。</p>';
      return;
    }
    var ranked = rankAttackTypes(state.enemyTypes);
    var best = ranked.filter(function (r) { return r.mult === ranked[0].mult; });
    var groups = [
      { mult: 4, tone: "great", label: "效果绝佳" },
      { mult: 2, tone: "good", label: "效果较好" },
      { mult: 1, tone: "neutral", label: "一般效果" },
      { mult: 0.5, tone: "poor", label: "效果不佳" },
      { mult: 0.25, tone: "bad", label: "效果很差" },
      { mult: 0, tone: "immune", label: "无效" }
    ];
    var html = '<h3 class="report-title">攻击属性克制排行</h3>';
    html += '<p class="best-line"><span>最佳攻击属性：</span>' +
      best.map(function (r) { return typeChip(r.type); }).join("") +
      '<span class="best-mult">×' + fmtMult(best[0].mult) + "</span></p>";

    groups.forEach(function (g) {
      var rows = ranked.filter(function (r) { return r.mult === g.mult; });
      if (!rows.length) return;
      html += '<div class="eff-group tone-' + g.tone + '">' +
        '<div class="eff-head"><span class="eff-mult">×' + fmtMult(g.mult) + '</span><span class="eff-label">' + g.label + "</span></div>" +
        '<div class="eff-chips">' + rows.map(function (r) { return typeChip(r.type); }).join("") + "</div>" +
        "</div>";
    });
    el.innerHTML = html;
  }

  function renderTeamList() {
    var list = $("#team-list");
    $("#team-count").textContent = state.team.length + " / " + MAX_TEAM;
    if (!state.team.length) {
      list.innerHTML = '<li class="hint team-empty">还没有添加宝可梦。最多可添加 ' + MAX_TEAM + " 只。</li>";
      return;
    }
    list.innerHTML = state.team.map(function (id, i) {
      var mon = byId.get(id);
      return '<li class="mon-row">' +
        '<span class="mon-order">' + (i + 1) + "</span>" +
        '<span class="mon-name">' + esc(mon.name) + "</span>" +
        '<span class="mon-types">' + mon.types.map(typeChip).join("") + "</span>" +
        '<button type="button" class="ghost-btn remove-btn" data-remove="' + mon.id + '" aria-label="移除 ' + esc(mon.name) + '">移除</button>' +
        "</li>";
    }).join("");
  }

  function renderTeamRecommendation() {
    var el = $("#team-recommendation");
    if (!state.enemyTypes.length) {
      el.innerHTML = '<p class="hint">在左侧选择对手属性后，这里会给出队伍的上场推荐。</p>';
      return;
    }
    if (!state.team.length) {
      el.innerHTML = '<p class="hint">添加你的宝可梦后，这里会按克制关系排序并推荐上场。</p>';
      return;
    }

    var mons = state.team.map(function (id) { return byId.get(id); });
    var picks = recommendTeam(mons, state.enemyTypes);
    var top = picks[0];
    var topScore = top.score;
    var tiedTop = picks.filter(function (p) { return p.score > 0 && p.score === topScore; });
    var enemyNames = state.enemyTypes.map(function (t) { return NAMES[t]; }).join("／");
    var html = "";

    if (top.score > 0) {
      var bestAtk = top.attackTypes.map(function (t) { return "<b>" + esc(NAMES[t]) + "</b>"; }).join("、");
      var incText;
      if (top.incoming === 0) {
        incText = "免疫对手全部本系属性（×0）";
      } else {
        incText = "敌方本系对你的最高倍率为 " +
          top.incomingTypes.map(function (t) { return "<b>" + esc(NAMES[t]) + "</b>"; }).join("、") +
          " ×" + fmtMult(top.incoming);
      }
      html += '<div class="pick-card">' +
        '<div class="pick-kicker">推荐上场</div>' +
        '<div class="pick-name">' + esc(top.mon.name) +
        '<span class="pick-types">' + top.mon.types.map(typeChip).join("") + "</span>" +
        (tiedTop.length > 1
          ? '<span class="pick-tie">与 ' + tiedTop.slice(1).map(function (p) { return esc(p.mon.name); }).join("、") + " 并列</span>"
          : "") +
        "</div>" +
        '<p class="pick-reason">' + bestAtk + " 本系攻击对 " + esc(enemyNames) +
        " 的倍率为 <b>×" + fmtMult(top.offense) + "</b>（含本系加成 ×" + fmtMult(top.stabOffense) + "）；" +
        incText + "。</p></div>";
    } else {
      html += '<div class="pick-card warn">' +
        '<div class="pick-kicker">无有效输出</div>' +
        '<p class="pick-reason">队伍成员的本系属性都被对手免疫（×0），无法造成伤害。</p></div>';
    }

    html += '<div class="table-wrap"><table class="picks"><thead><tr>' +
      "<th>#</th><th>宝可梦</th><th>进攻倍率</th><th>承伤倍率</th><th>评分</th>" +
      "</tr></thead><tbody>";

    html += picks.map(function (p, i) {
      var isTop = p.score > 0 && p.score === topScore;
      var atkCell = p.offense > 0
        ? '<div class="mult-val ' + attackTone(p.offense) + '">×' + fmtMult(p.offense) + "</div>" +
          '<div class="mult-sub">' + p.attackTypes.map(function (t) { return esc(NAMES[t]); }).join("、") +
          " · 本系 ×" + fmtMult(p.stabOffense) + "</div>"
        : '<div class="mult-val tone-immune">×0</div><div class="mult-sub">本系无法命中</div>';
      var incCell = p.incoming === 0
        ? '<div class="mult-val tone-great">免疫</div><div class="mult-sub">敌方本系全部 ×0</div>'
        : '<div class="mult-val ' + incomingTone(p.incoming) + '">×' + fmtMult(p.incoming) + "</div>" +
          '<div class="mult-sub">' + p.incomingTypes.map(function (t) { return esc(NAMES[t]); }).join("、") + "（敌方本系）</div>";
      return '<tr class="' + (isTop ? "top-row" : "") + '">' +
        '<td class="rank">' + (i + 1) + "</td>" +
        '<td><div class="mon-name">' + esc(p.mon.name) + (isTop ? ' <span class="rec-pill">' + (i === 0 ? "推荐" : "并列") + "</span>" : "") + "</div>" +
        '<div class="mon-types">' + p.mon.types.map(typeChip).join("") + "</div></td>" +
        "<td>" + atkCell + "</td>" +
        "<td>" + incCell + "</td>" +
        '<td class="score' + (isTop ? " score-top" : "") + '">' + fmtScore(p.score) + "</td>" +
        "</tr>";
    }).join("");

    html += "</tbody></table></div>";
    el.innerHTML = html;
  }

  function renderEnemy() {
    renderTypePickerState();
    renderEnemySelection();
    renderEnemyReport();
    renderTeamRecommendation();
  }

  function renderTeam() {
    renderTeamList();
    renderTeamRecommendation();
  }

  // ---------- 交互 ----------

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
      var hits = findMatches(query);
      if (!query.trim()) { close(); return; }
      resultsEl.hidden = false;
      if (!hits.length) {
        resultsEl.innerHTML = '<li class="result-empty">没有找到匹配的宝可梦</li>';
        return;
      }
      resultsEl.innerHTML = hits.map(function (h) {
        var row = h.row;
        var idStr = String(row[0]).padStart(3, "0");
        return '<li class="result-item" role="option" tabindex="0" data-id="' + row[0] + '">' +
          '<span class="result-id">#' + idStr + "</span>" +
          '<span class="result-name">' + esc(row[2]) + "</span>" +
          '<span class="result-key">' + esc(row[1]) + "</span>" +
          '<span class="result-types">' + row[3].map(typeChip).join("") + "</span>" +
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

  function addToTeam(mon) {
    if (state.team.indexOf(mon.id) !== -1) {
      toast("队伍里已经有 " + mon.name + " 了");
      return;
    }
    if (state.team.length >= MAX_TEAM) {
      toast("队伍最多 " + MAX_TEAM + " 只宝可梦");
      return;
    }
    state.team.push(mon.id);
    saveTeam();
    renderTeam();
  }

  function init() {
    buildTypePicker();

    setupSearch($("#enemy-search"), $("#enemy-results"), function (mon) {
      state.enemyTypes = mon.types.slice();
      state.enemySpeciesId = mon.id;
      renderEnemy();
    });

    setupSearch($("#team-search"), $("#team-results"), function (mon) {
      addToTeam(mon);
    });

    $("#team-list").addEventListener("click", function (e) {
      var btn = e.target.closest("[data-remove]");
      if (!btn) return;
      var id = Number(btn.dataset.remove);
      state.team = state.team.filter(function (x) { return x !== id; });
      saveTeam();
      renderTeam();
    });

    renderEnemy();
    renderTeam();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
