(function () {
  "use strict";

  var TYPES = window.TYPE_ORDER;
  var NAMES = window.TYPE_NAMES;
  var CHART = window.TYPE_CHART;
  var DEX = window.POKEDEX;

  var STAB = 1.5;
  var TYPE_EFF_MIN = 0;
  var TYPE_EFF_MAX = 4;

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

  // 评估「把某个属性当作我方属性」时对阵敌方属性组合的攻防表现。
  // 进攻：该属性攻击招式打敌方的倍率；防守：敌方各本系属性打该属性的最高倍率。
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

  // 18 种候选属性按综合评分排序（同分依次比较进攻高、承伤低、属性表顺序）。
  function rankCandidateTypes(enemyTypes) {
    return TYPES.map(function (t, idx) {
      var ev = evaluateType(t, enemyTypes);
      ev.idx = idx;
      return ev;
    }).sort(function (a, b) {
      return b.score - a.score || b.offense - a.offense || a.incoming - b.incoming || a.idx - b.idx;
    });
  }

  window.PokeCatchHelper = {
    effectiveness: effectiveness,
    evaluateType: evaluateType,
    rankCandidateTypes: rankCandidateTypes,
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

  var state = {
    enemyTypes: [],
    enemySpeciesId: null,
    sortKey: "score",
    sortDir: "desc"
  };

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

  function sortValue(row, key) {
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
        '<div class="pick-name">' + typeChip(top.type) +
        (tied.length > 1
          ? '<span class="pick-tie">与 ' + tied.slice(1).map(function (r) { return typeChip(r.type); }).join("") + " 并列</span>"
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

    var sorted = ranked.slice().sort(function (a, b) {
      var d = sortValue(a, state.sortKey) - sortValue(b, state.sortKey);
      if (state.sortDir === "desc") d = -d;
      return d || b.score - a.score || a.idx - b.idx;
    });

    function th(key, label) {
      var active = state.sortKey === key;
      var arrow = active ? (state.sortDir === "desc" ? " ↓" : " ↑") : "";
      var aria = active ? (state.sortDir === "desc" ? "descending" : "ascending") : "none";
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
        '<td><div class="type-cell">' + typeChip(row.type) +
        (isBest ? ' <span class="rec-pill">推荐</span>' : "") + "</div></td>" +
        "<td>" + atkCell + "</td>" +
        "<td>" + incCell + "</td>" +
        '<td class="score' + (isBest ? " score-top" : "") + '">' + fmtScore(row.score) + "</td>" +
        "</tr>";
    }).join("");

    html += "</tbody></table></div>";
    el.innerHTML = html;

    Array.prototype.forEach.call(el.querySelectorAll(".sort-btn"), function (btn) {
      btn.addEventListener("click", function () {
        var key = btn.dataset.sort;
        if (state.sortKey === key) {
          state.sortDir = state.sortDir === "desc" ? "asc" : "desc";
        } else {
          state.sortKey = key;
          state.sortDir = key === "incoming" ? "asc" : "desc";
        }
        renderEnemyReport();
      });
    });
  }

  function renderEnemy() {
    renderTypePickerState();
    renderEnemySelection();
    renderEnemyReport();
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

  function init() {
    buildTypePicker();
    setupSearch($("#enemy-search"), $("#enemy-results"), function (mon) {
      state.enemyTypes = mon.types.slice();
      state.enemySpeciesId = mon.id;
      renderEnemy();
    });
    renderEnemy();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
