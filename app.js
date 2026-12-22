/* App Minha Carteira — Frontend interativo */

let DATA = null;
const CHARTS = {};

let state = {
  tab: "overview",
  serieDays: 0,
  moversPeriod: "var_dia",
  portfolioClass: "todos",
  portfolioSearch: "",
  portfolioSort: "total:desc",
  radarOrigin: "todos",
  radarSituacao: "todos",
  radarDirection: "todos",
  radarSearch: "",
  rfConta: "todas",
  rfLiq: "todos",
  txType: "compra",
};

const TAB_META = {
  overview: ["Visão Geral", "Resumo consolidado do seu patrimônio, composição e desempenho"],
  portfolio: ["Minha Carteira", "Posições atuais, preço médio, variações, DY e preço-teto"],
  recommendations: ["Altas, Baixas & Recomendações", "Aporte sugerido do mês e radar completo de ativos"],
  dividends: ["Projeção de Dividendos", "Previsão mensal de proventos e maiores pagadores da carteira"],
  "fixed-income": ["Renda Fixa & Meta", "Títulos XP/Nubank, liquidez diária e simulador da entrada"],
  transactions: ["Lançamentos", "Registre operações para importar automaticamente no atualizar_carteira.py"],
};

// Formatadores
const brl = (v, dec = 2) => {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return "—";
  return Number(v).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  });
};

const pct = (v, dec = 2, signed = false) => {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return "—";
  const num = Number(v) * 100;
  const sign = signed && num > 0 ? "+" : "";
  return `${sign}${num.toLocaleString("pt-BR", { minimumFractionDigits: dec, maximumFractionDigits: dec })}%`;
};

const clsNum = (v) => {
  if (v === null || v === undefined) return "neu";
  return v > 0 ? "pos" : v < 0 ? "neg" : "neu";
};

const arrowPct = (v) => {
  if (v === null || v === undefined) return '<span class="neu">—</span>';
  const cls = clsNum(v);
  const arrow = v > 0 ? "▲" : v < 0 ? "▼" : "■";
  return `<span class="${cls}">${arrow} ${pct(v, 2, true)}</span>`;
};

const fmtDateBR = (iso) => {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return d ? `${d}/${m}/${y}` : iso;
};

const fmtMesAno = (iso) => {
  if (!iso) return "—";
  const meses = ["", "Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
  const [y, m] = iso.slice(0, 7).split("-");
  return `${meses[Number(m)]}/${y.slice(2)}`;
};

const badgeClass = (sit) => `badge badge-${sit || "sem_dados"}`;

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add("hidden"), 4000);
}

// Deduplica ativos mantendo o que tem posição (qtd > 0) caso exista duplicata na planilha (ex: SBSP3)
function getUniqueAssets() {
  const map = new Map();
  for (const a of DATA.ativos || []) {
    const prev = map.get(a.t);
    if (!prev || (a.qtd > 0 && prev.qtd <= 0)) {
      map.set(a.t, a);
    }
  }
  return Array.from(map.values());
}

function getPortfolioAssets() {
  return getUniqueAssets().filter((a) => a.qtd > 0);
}

// =============================================================================
// Descriptografia AES-256-GCM (para GitHub Pages estático)
// =============================================================================
const IS_STATIC_HOST = window.location.hostname.endsWith("github.io") || window.location.protocol === "file:";

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function decryptEnvelope(env, pin) {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveKey"]);
  const aesKey = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: b64ToBytes(env.salt), iterations: 100000, hash: "SHA-256" },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"]
  );
  const plainBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64ToBytes(env.iv) }, aesKey, b64ToBytes(env.ct));
  return JSON.parse(new TextDecoder().decode(plainBuf));
}

function askPin(env) {
  return new Promise((resolve) => {
    const modal = document.getElementById("pinModal");
    const form = document.getElementById("pinForm");
    const input = document.getElementById("pinInput");
    const err = document.getElementById("pinErr");
    const remember = document.getElementById("pinRemember");
    modal.classList.remove("hidden");
    input.value = "";
    err.classList.add("hidden");
    setTimeout(() => input.focus(), 80);

    const onSubmit = async (e) => {
      e.preventDefault();
      const pin = input.value.trim();
      try {
        const dados = await decryptEnvelope(env, pin);
        if (remember.checked) localStorage.setItem("mc_pin", pin);
        modal.classList.add("hidden");
        form.removeEventListener("submit", onSubmit);
        resolve(dados);
      } catch {
        err.classList.remove("hidden");
        input.select();
      }
    };
    form.addEventListener("submit", onSubmit);
  });
}

async function fetchDadosRaw() {
  if (!IS_STATIC_HOST) {
    try {
      const resp = await fetch("/api/dados", { cache: "no-store" });
      if (resp.ok) return await resp.json();
    } catch {}
  }
  const ts = Date.now();
  const respEnc = await fetch(`./dados.enc.json?t=${ts}`, { cache: "no-store" });
  if (respEnc.ok) {
    const env = await respEnc.json();
    const savedPin = localStorage.getItem("mc_pin");
    let dados = null;
    if (savedPin) {
      try {
        dados = await decryptEnvelope(env, savedPin);
      } catch {
        localStorage.removeItem("mc_pin");
      }
    }
    if (!dados) dados = await askPin(env);
    dados._meta_app = { fonte: "github", pode_atualizar: false };
    return dados;
  }
  const respPlain = await fetch(`./dados.json?t=${ts}`, { cache: "no-store" });
  if (!respPlain.ok) throw new Error("Falha ao carregar dados da carteira");
  const dados = await respPlain.json();
  dados._meta_app = { fonte: "github", pode_atualizar: false };
  return dados;
}

// =============================================================================
// Carregamento inicial
// =============================================================================
async function loadData() {
  DATA = await fetchDadosRaw();

  // Header & Sync info
  const meta = DATA._meta_app || {};
  document.getElementById("syncTime").textContent = DATA.gerado_em
    ? DATA.gerado_em.replace("T", " às ")
    : "—";
  document.getElementById("syncSource").textContent =
    meta.fonte === "vivo"
      ? "● Conectado à pasta Matias/ações"
      : meta.fonte === "github"
      ? "● GitHub Pages (criptografado)"
      : "● Snapshot local (fallback)";

  if (meta.fonte === "github") {
    const btnAt = document.getElementById("btnAtualizar");
    const btnMob = document.getElementById("btnMobile");
    if (btnAt) {
      document.getElementById("btnAtualizarText").textContent = "Recarregar Dados";
      btnAt.dataset.mode = "reload";
    }
    if (btnMob) btnMob.classList.add("hidden");
  }

  if (DATA.resumo && DATA.resumo.ibov) {
    document.getElementById("ibovPill").textContent =
      `IBOV: ${Math.round(DATA.resumo.ibov).toLocaleString("pt-BR")} pts`;
  }

  // Inicializa valores padrão do formulário de saldo
  if (DATA.contas) {
    const xpInput = document.getElementById("txXp");
    const nuInput = document.getElementById("txNubank");
    if (xpInput && !xpInput.value && DATA.contas.XP) xpInput.placeholder = DATA.contas.XP.toFixed(2);
    if (nuInput && !nuInput.value && DATA.contas.NUBANK) nuInput.placeholder = DATA.contas.NUBANK.toFixed(2);
  }

  // Inicializa valores padrão do simulador RF + RV
  const allocCdi = document.getElementById("allocCdi");
  const allocDy = document.getElementById("allocDy");
  if (allocCdi && DATA.meta?.cdi) allocCdi.value = (DATA.meta.cdi * 100).toFixed(2);
  if (allocDy && DATA.resumo?.dy) allocDy.value = (DATA.resumo.dy * 100).toFixed(1);

  renderAll();
}

function renderAll() {
  renderOverview();
  renderPortfolio();
  renderRecommendations();
  renderDividends();
  renderFixedIncome();
}

// =============================================================================
// 1. VISÃO GERAL
// =============================================================================
function renderOverview() {
  const r = DATA.resumo;
  const rfLivre = DATA.meta ? DATA.meta.livre_hoje : (DATA.rf ? DATA.rf.livre_hoje : 0);
  const metaValor = DATA.meta ? DATA.meta.valor : 100000;
  const metaPct = Math.min(100, (rfLivre / metaValor) * 100);

  const kpis = [
    {
      label: "Patrimônio Total",
      value: brl(r.patrimonio_total),
      sub: `RF ${pct(r.rf / r.patrimonio_total, 1)} · RV ${pct(r.rv / r.patrimonio_total, 1)}`,
    },
    {
      label: "Renda Variável",
      value: brl(r.rv),
      sub: `Hoje: <span class="${clsNum(r.ganho_dia)}">${r.ganho_dia >= 0 ? "+" : ""}${brl(r.ganho_dia)}</span> · Res: <span class="${clsNum(r.resultado)}">${pct(r.resultado_pct, 1, true)}</span>`,
    },
    {
      label: "Renda Fixa",
      value: brl(r.rf),
      sub: DATA.contas ? `XP ${brl(DATA.contas.XP, 0)} · Nu ${brl(DATA.contas.NUBANK, 0)}` : "Consolidado",
    },
    {
      label: "Renda Passiva / Mês",
      value: brl(r.renda_mes),
      sub: `DY anual: <strong class="pos">${pct(r.dy, 1)}</strong> · ${brl(r.renda_mes * 12, 0)}/ano`,
    },
    {
      label: `Meta Entrada (${fmtMesAno(DATA.meta?.data)})`,
      value: `${metaPct.toFixed(1).replace(".", ",")}%`,
      sub: `${brl(rfLivre, 0)} livre de ${brl(metaValor, 0)}`,
      progress: metaPct,
    },
  ];

  document.getElementById("overviewKpis").innerHTML = kpis
    .map(
      (k) => `
      <div class="kpi-card">
        <div class="kpi-label">${k.label}</div>
        <div class="kpi-value">${k.value}</div>
        <div class="kpi-sub">${k.sub}</div>
        ${
          k.progress !== undefined
            ? `<div class="progress-track"><div class="progress-fill" style="width:${k.progress}%"></div></div>`
            : ""
        }
      </div>`
    )
    .join("");

  renderEvolucaoChart();
  renderClassesChart();
  renderSetoresChart();
  renderOverviewMovers();
}

function chartColors() {
  const isLight = document.documentElement.getAttribute("data-theme") === "light";
  return {
    text: isLight ? "#475569" : "#9ca3af",
    grid: isLight ? "rgba(15,23,42,0.08)" : "rgba(255,255,255,0.07)",
  };
}

function destroyChart(id) {
  if (CHARTS[id]) {
    CHARTS[id].destroy();
    delete CHARTS[id];
  }
}

function renderEvolucaoChart() {
  if (typeof Chart === "undefined") return;
  const serie = (DATA.serie || []).filter((p) => p.total !== null);
  const slice = state.serieDays > 0 ? serie.slice(-state.serieDays) : serie;
  const c = chartColors();

  destroyChart("evolucao");
  CHARTS.evolucao = new Chart(document.getElementById("chartEvolucao"), {
    type: "line",
    data: {
      labels: slice.map((p) => p.d.slice(5).split("-").reverse().join("/")),
      datasets: [
        {
          label: "Patrimônio Total",
          data: slice.map((p) => p.total),
          borderColor: "#3b82f6",
          backgroundColor: "rgba(59, 130, 246, 0.14)",
          fill: true,
          tension: 0.25,
          pointRadius: 1.5,
          borderWidth: 2.5,
        },
        {
          label: "Renda Fixa",
          data: slice.map((p) => p.rf),
          borderColor: "#8b5cf6",
          backgroundColor: "rgba(139, 92, 246, 0.08)",
          fill: true,
          tension: 0.25,
          pointRadius: 1.5,
          borderWidth: 2,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { labels: { color: c.text } },
        tooltip: {
          callbacks: { label: (ctx) => `${ctx.dataset.label}: ${brl(ctx.raw, 0)}` },
        },
      },
      scales: {
        x: { ticks: { color: c.text, maxTicksLimit: 10 }, grid: { display: false } },
        y: {
          ticks: { color: c.text, callback: (v) => `R$ ${(v / 1000).toFixed(0)}k` },
          grid: { color: c.grid },
        },
      },
    },
  });
}

function renderClassesChart() {
  if (typeof Chart === "undefined") return;
  const pos = getPortfolioAssets();
  const sumBy = (cl) => pos.filter((a) => a.classe === cl).reduce((s, a) => s + (a.total || 0), 0);
  const items = [
    { label: "Renda Fixa", val: DATA.resumo.rf, color: "#8b5cf6" },
    { label: "FIIs", val: sumBy("FII"), color: "#3b82f6" },
    { label: "Ações", val: sumBy("Ação"), color: "#f97316" },
    { label: "BDRs", val: sumBy("BDR"), color: "#10b981" },
  ].filter((x) => x.val > 0);

  const total = items.reduce((s, x) => s + x.val, 0);

  destroyChart("classes");
  CHARTS.classes = new Chart(document.getElementById("chartClasses"), {
    type: "doughnut",
    data: {
      labels: items.map((i) => i.label),
      datasets: [{ data: items.map((i) => i.val), backgroundColor: items.map((i) => i.color), borderWidth: 0 }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "66%",
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: (ctx) => `${ctx.label}: ${brl(ctx.raw)} (${pct(ctx.raw / total, 1)})` } },
      },
    },
  });

  document.getElementById("legendClasses").innerHTML = items
    .map(
      (i) => `
      <div class="legend-row">
        <span class="legend-left"><span class="legend-dot" style="background:${i.color}"></span>${i.label}</span>
        <span><strong>${brl(i.val, 0)}</strong> <span class="muted">(${pct(i.val / total, 1)})</span></span>
      </div>`
    )
    .join("");
}

function renderSetoresChart() {
  if (typeof Chart === "undefined") return;
  const pos = getPortfolioAssets();
  const rv = DATA.resumo.rv || 1;
  const map = {};
  for (const a of pos) {
    const s = a.setor || a.classe;
    map[s] = (map[s] || 0) + (a.total || 0);
  }
  const sorted = Object.entries(map).sort((a, b) => b[1] - a[1]);
  const c = chartColors();

  destroyChart("setores");
  CHARTS.setores = new Chart(document.getElementById("chartSetores"), {
    type: "bar",
    data: {
      labels: sorted.map(([k]) => k),
      datasets: [
        {
          label: "% da RV",
          data: sorted.map(([, v]) => Number(((v / rv) * 100).toFixed(1))),
          backgroundColor: sorted.map(([, v]) => (v / rv > 0.3 ? "#f59e0b" : "#3b82f6")),
          borderRadius: 6,
        },
      ],
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (ctx) => `${ctx.raw}% (${brl(sorted[ctx.dataIndex][1], 0)})`,
          },
        },
      },
      scales: {
        x: { ticks: { color: c.text, callback: (v) => `${v}%` }, grid: { color: c.grid } },
        y: { ticks: { color: c.text }, grid: { display: false } },
      },
    },
  });
}

function renderOverviewMovers() {
  const key = state.moversPeriod;
  const pos = getPortfolioAssets().filter((a) => a[key] !== null && a[key] !== undefined);
  const up = [...pos].sort((a, b) => b[key] - a[key]).slice(0, 5);
  const down = [...pos].sort((a, b) => a[key] - b[key]).slice(0, 5);

  const renderItem = (a) => `
    <div class="mover-item" onclick="openAssetModal('${a.t}')">
      <div>
        <div class="mover-ticker">${a.t} <span class="${badgeClass(a.situacao)}">${a.sit_txt || "—"}</span></div>
        <div class="mover-sub">${a.setor} · ${brl(a.preco)}</div>
      </div>
      <div class="num">
        <div>${arrowPct(a[key])}</div>
        <div class="mover-sub">DY ${pct(a.dy, 1)}</div>
      </div>
    </div>`;

  document.getElementById("overviewMovers").innerHTML = `
    <div class="mover-col">
      <h4>▲ Maiores Altas</h4>
      ${up.map(renderItem).join("")}
    </div>
    <div class="mover-col">
      <h4>▼ Maiores Baixas / Menor Alta</h4>
      ${down.map(renderItem).join("")}
    </div>`;
}

// =============================================================================
// 2. MINHA CARTEIRA
// =============================================================================
function renderPortfolio() {
  const rv = DATA.resumo.rv || 1;
  let list = getPortfolioAssets().map((a) => {
    const custo = a.qtd * a.pm;
    const resultado = a.total - custo;
    const resultadoPct = custo > 0 ? resultado / custo : 0;
    return { ...a, custo, resultado, resultadoPct, peso: a.total / rv };
  });

  if (state.portfolioClass !== "todos") {
    list = list.filter((a) => a.classe === state.portfolioClass);
  }
  if (state.portfolioSearch) {
    const q = state.portfolioSearch.toLowerCase();
    list = list.filter((a) => a.t.toLowerCase().includes(q) || (a.setor || "").toLowerCase().includes(q));
  }

  const [field, dir] = state.portfolioSort.split(":");
  list.sort((a, b) => {
    const av = a[field] ?? -999999;
    const bv = b[field] ?? -999999;
    return dir === "asc" ? av - bv : bv - av;
  });

  document.getElementById("portfolioBody").innerHTML = list
    .map((a) => {
      const margemTeto = a.teto && a.preco ? (a.teto / a.preco - 1) : null;
      const ganhoMes1 = a.rend_cota || 0;
      const ganhoAno1 = ganhoMes1 * 12;
      return `
      <tr class="clickable" onclick="openAssetModal('${a.t}')">
        <td>
          <strong>${a.t}</strong>
          <div class="muted">${a.classe} · ${a.setor}</div>
        </td>
        <td class="num">${a.qtd}</td>
        <td class="num">${brl(a.pm)}</td>
        <td class="num"><strong>${brl(a.preco)}</strong></td>
        <td class="num">
          <div class="${ganhoMes1 > 0 ? "pos" : "neu"}">+${brl(ganhoMes1)}/mês</div>
          <div class="muted">${brl(ganhoAno1)}/ano · ${a.classe === "FII" ? "último" : "média 12m"}</div>
        </td>
        <td class="num">
          <strong>${brl(a.total)}</strong>
          <div class="muted">${pct(a.peso, 1)}${a.peso > 0.2 ? " ⚠️" : ""}</div>
        </td>
        <td class="num">
          <div class="${clsNum(a.resultado)}">${a.resultado >= 0 ? "+" : ""}${brl(a.resultado)}</div>
          <div class="muted ${clsNum(a.resultadoPct)}">${pct(a.resultadoPct, 1, true)}</div>
        </td>
        <td class="num">${arrowPct(a.var_dia)}</td>
        <td class="num">${arrowPct(a.var_1m)}</td>
        <td class="num">${arrowPct(a.var_12m)}</td>
        <td class="num"><strong>${pct(a.dy, 1)}</strong></td>
        <td class="num pos">${brl(a.renda_mes)}</td>
        <td class="num">
          ${a.teto ? `<div>${brl(a.teto)}</div><div class="muted ${clsNum(margemTeto)}">${pct(margemTeto, 0, true)}</div>` : "—"}
        </td>
        <td><span class="${badgeClass(a.situacao)}">${a.sit_txt || "—"}</span></td>
      </tr>`;
    })
    .join("");

  runAllocSimulator();
}

function runAllocSimulator() {
  if (!DATA) return;
  const apRf = Number(document.getElementById("allocRf").value) || 0;
  const apRv = Number(document.getElementById("allocRv").value) || 0;
  const meses = Number(document.getElementById("allocMeses").value) || 24;
  const cdiAnual = (Number(document.getElementById("allocCdi").value) || 13.65) / 100;
  const dyAnual = (Number(document.getElementById("allocDy").value) || 9.5) / 100;
  const reinvest = document.getElementById("allocReinvest").checked;

  document.getElementById("allocRfVal").textContent = brl(apRf, 0);
  document.getElementById("allocRvVal").textContent = brl(apRv, 0);
  const anosTxt = meses >= 12 ? ` (${(meses / 12).toFixed(meses % 12 === 0 ? 0 : 1).replace(".", ",")} ${meses === 12 ? "ano" : "anos"})` : "";
  document.getElementById("allocMesesVal").textContent = `${meses} meses${anosTxt}`;

  // Taxa líquida mensal da RF (IR médio 17,5% para horizontes médios/longos)
  const irRf = meses <= 6 ? 0.225 : meses <= 12 ? 0.20 : meses <= 24 ? 0.175 : 0.15;
  const taxaRfMes = (Math.pow(1 + cdiAnual, 1 / 12) - 1) * (1 - irRf);
  const taxaDyMes = dyAnual / 12;

  let rf = DATA.resumo.rf || 0;
  let rv = DATA.resumo.rv || 0;

  const labels = ["Hoje"];
  const serieRf = [rf];
  const serieRv = [rv];
  const serieTotal = [rf + rv];

  const hoje = new Date();
  const mesesAbrev = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

  for (let i = 1; i <= meses; i++) {
    const rendRf = rf * taxaRfMes;
    rf = rf + rendRf + apRf;

    const divRv = rv * taxaDyMes;
    rv = rv + apRv + (reinvest ? divRv : 0);

    const d = new Date(hoje.getFullYear(), hoje.getMonth() + i, 1);
    labels.push(`${mesesAbrev[d.getMonth()]}/${String(d.getFullYear()).slice(2)}`);
    serieRf.push(Math.round(rf));
    serieRv.push(Math.round(rv));
    serieTotal.push(Math.round(rf + rv));
  }

  const totalFinal = rf + rv;
  const totalAportado = (apRf + apRv) * meses;
  const rendaRvFinal = rv * taxaDyMes;
  const rendaRfFinal = rf * taxaRfMes;
  const rendaTotalFinal = rendaRvFinal + rendaRfFinal;

  document.getElementById("allocKpis").innerHTML = `
    <div class="alloc-kpi">
      <span>Patrimônio em ${meses}m</span>
      <strong>${brl(totalFinal, 0)}</strong>
      <small>Aportes: ${brl(totalAportado, 0)}</small>
    </div>
    <div class="alloc-kpi">
      <span>Renda Fixa (X)</span>
      <strong style="color:#8b5cf6">${brl(rf, 0)}</strong>
      <small>Rende ~${brl(rendaRfFinal, 0)}/mês líq.</small>
    </div>
    <div class="alloc-kpi">
      <span>Renda Variável (Y)</span>
      <strong style="color:#3b82f6">${brl(rv, 0)}</strong>
      <small>Dividendos: ~${brl(rendaRvFinal, 0)}/mês</small>
    </div>
    <div class="alloc-kpi">
      <span>Renda Passiva Total</span>
      <strong class="pos">${brl(rendaTotalFinal, 0)}/mês</strong>
      <small>RF líq. + Dividendos RV</small>
    </div>
  `;

  if (typeof Chart === "undefined") return;
  const c = chartColors();
  destroyChart("allocSim");
  CHARTS.allocSim = new Chart(document.getElementById("chartAllocSim"), {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: "Patrimônio Total",
          data: serieTotal,
          borderColor: "#10b981",
          backgroundColor: "rgba(16, 185, 129, 0.12)",
          fill: true,
          tension: 0.25,
          pointRadius: meses > 36 ? 0 : 2,
          borderWidth: 2.5,
        },
        {
          label: "Renda Fixa (X)",
          data: serieRf,
          borderColor: "#8b5cf6",
          tension: 0.25,
          pointRadius: 0,
          borderWidth: 2,
        },
        {
          label: "Renda Variável (Y)",
          data: serieRv,
          borderColor: "#3b82f6",
          tension: 0.25,
          pointRadius: 0,
          borderWidth: 2,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { labels: { color: c.text } },
        tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${brl(ctx.raw, 0)}` } },
      },
      scales: {
        x: { ticks: { color: c.text, maxTicksLimit: 10 }, grid: { display: false } },
        y: { ticks: { color: c.text, callback: (v) => `R$ ${(v / 1000).toFixed(0)}k` }, grid: { color: c.grid } },
      },
    },
  });
}

// =============================================================================
// 3. ALTAS, BAIXAS & RECOMENDAÇÕES
// =============================================================================
function renderRecommendations() {
  const sug = DATA.sugestao || { compras: [] };
  document.getElementById("sugestaoResumo").innerHTML = `
    <span class="pill">Aporte RF planejado: <strong>${brl(sug.rf, 0)}</strong></span>
    <span class="pill">Necessário p/ meta: <strong>${brl(sug.necessario_rf, 0)}/mês</strong></span>
  `;

  document.getElementById("sugestaoCards").innerHTML = (sug.compras || [])
    .map(
      (c) => `
      <div class="sug-card" onclick="openAssetModal('${c.t}')">
        <div class="sug-top">
          <span class="sug-ticker">${c.t}</span>
          <span class="badge badge-comprar">${c.classe}</span>
        </div>
        <div><strong>${c.qtd} cotas</strong> · ${brl(c.valor)}</div>
        <div class="pos" style="font-size:12px;margin-top:2px;">+${brl(c.renda)}/mês de renda</div>
        <div class="sug-meta">${c.rec || "Critérios da carteira"}</div>
      </div>`
    )
    .join("");

  let list = getUniqueAssets();
  if (state.radarOrigin === "carteira") list = list.filter((a) => a.qtd > 0);
  if (state.radarOrigin === "fora") list = list.filter((a) => a.qtd <= 0);
  if (state.radarSituacao !== "todos") list = list.filter((a) => a.situacao === state.radarSituacao);

  if (state.radarDirection === "up_dia") list = list.filter((a) => (a.var_dia || 0) > 0).sort((a, b) => b.var_dia - a.var_dia);
  else if (state.radarDirection === "down_dia") list = list.filter((a) => (a.var_dia || 0) < 0).sort((a, b) => a.var_dia - b.var_dia);
  else if (state.radarDirection === "up_1m") list = list.filter((a) => (a.var_1m || 0) > 0).sort((a, b) => b.var_1m - a.var_1m);
  else if (state.radarDirection === "down_1m") list = list.filter((a) => (a.var_1m || 0) < 0).sort((a, b) => a.var_1m - b.var_1m);
  else if (state.radarDirection === "up_12m") list = list.filter((a) => (a.var_12m || 0) > 0).sort((a, b) => b.var_12m - a.var_12m);
  else if (state.radarDirection === "down_12m") list = list.filter((a) => (a.var_12m || 0) < 0).sort((a, b) => a.var_12m - b.var_12m);

  if (state.radarSearch) {
    const q = state.radarSearch.toLowerCase();
    list = list.filter(
      (a) =>
        a.t.toLowerCase().includes(q) ||
        (a.setor || "").toLowerCase().includes(q) ||
        (a.rec || "").toLowerCase().includes(q)
    );
  }

  document.getElementById("radarGrid").innerHTML = list.length
    ? list
        .map(
          (a) => `
      <div class="radar-card" onclick="openAssetModal('${a.t}')">
        <div class="radar-head">
          <div>
            <strong>${a.t}</strong> ${a.qtd > 0 ? '<span class="muted">· Na carteira</span>' : '<span class="muted">· Radar</span>'}
            <div class="muted">${a.classe} · ${a.setor}</div>
          </div>
          <span class="${badgeClass(a.situacao)}">${a.sit_txt || "—"}</span>
        </div>
        <div class="radar-metrics">
          <div><div class="muted">Preço</div><strong>${brl(a.preco)}</strong></div>
          <div><div class="muted">Teto</div><strong>${a.teto ? brl(a.teto) : "—"}</strong></div>
          <div><div class="muted">DY 12m</div><strong class="pos">${pct(a.dy, 1)}</strong></div>
          <div><div class="muted">Hoje</div>${arrowPct(a.var_dia)}</div>
          <div><div class="muted">30 dias</div>${arrowPct(a.var_1m)}</div>
          <div><div class="muted">12 meses</div>${arrowPct(a.var_12m)}</div>
        </div>
        <div class="radar-rec">🏛️ ${a.rec || "Sem recomendação nas casas acompanhadas"}</div>
      </div>`
        )
        .join("")
    : `<div class="card muted">Nenhum ativo encontrado com esses filtros.</div>`;
}

// =============================================================================
// 4. PROJEÇÃO DE DIVIDENDOS
// =============================================================================
function renderDividends() {
  const p = DATA.proventos;
  if (!p) return;

  document.getElementById("provChartTitle").textContent = `Projeção Mensal de Proventos (${p.ano})`;
  const mediaMes = p.total / (p.meses.length || 12);

  const kpis = [
    { label: `Total Projetado (${p.ano})`, value: brl(p.total), sub: "Com reinvestimento e aportes" },
    { label: "Cenário Conservador", value: brl(p.cons), sub: "Sem contar novos aportes" },
    { label: `Média Mensal (${p.ano})`, value: brl(mediaMes), sub: `vs. ${brl(DATA.resumo.renda_mes)} hoje` },
    { label: "DY Atual da RV", value: pct(DATA.resumo.dy, 1), sub: `Base RV: ${brl(DATA.resumo.rv, 0)}` },
  ];

  document.getElementById("dividendsKpis").innerHTML = kpis
    .map(
      (k) => `
      <div class="kpi-card">
        <div class="kpi-label">${k.label}</div>
        <div class="kpi-value">${k.value}</div>
        <div class="kpi-sub">${k.sub}</div>
      </div>`
    )
    .join("");

  const c = chartColors();
  if (typeof Chart !== "undefined") {
    destroyChart("proventos");
    CHARTS.proventos = new Chart(document.getElementById("chartProventos"), {
      type: "bar",
      data: {
        labels: p.meses.map((m) => fmtMesAno(m.mes)),
        datasets: [
          { label: "FIIs", data: p.meses.map((m) => m.fii), backgroundColor: "#3b82f6", borderRadius: 4 },
          { label: "Ações", data: p.meses.map((m) => m.acao), backgroundColor: "#f97316", borderRadius: 4 },
          { label: "Novos Aportes", data: p.meses.map((m) => m.novos), backgroundColor: "#10b981", borderRadius: 4 },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { color: c.text } },
          tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${brl(ctx.raw)}` } },
        },
        scales: {
          x: { stacked: true, ticks: { color: c.text }, grid: { display: false } },
          y: { stacked: true, ticks: { color: c.text, callback: (v) => `R$ ${v}` }, grid: { color: c.grid } },
        },
      },
    });

    const pagadores = getPortfolioAssets()
      .filter((a) => a.renda_mes > 0)
      .sort((a, b) => b.renda_mes - a.renda_mes)
      .slice(0, 10);

    destroyChart("pagadores");
    CHARTS.pagadores = new Chart(document.getElementById("chartPagadores"), {
      type: "bar",
      data: {
        labels: pagadores.map((a) => a.t),
        datasets: [
          {
            label: "Renda/mês",
            data: pagadores.map((a) => a.renda_mes),
            backgroundColor: pagadores.map((a) => (a.classe === "FII" ? "#3b82f6" : "#f97316")),
            borderRadius: 6,
          },
        ],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: (ctx) => `${brl(ctx.raw)}/mês` } },
        },
        scales: {
          x: { ticks: { color: c.text, callback: (v) => `R$ ${v}` }, grid: { color: c.grid } },
          y: { ticks: { color: c.text }, grid: { display: false } },
        },
      },
    });
  }

  document.getElementById("proventosBody").innerHTML = p.meses
    .map(
      (m) => `
      <tr>
        <td><strong>${fmtMesAno(m.mes)}</strong></td>
        <td class="num">${brl(m.fii)}</td>
        <td class="num">${brl(m.acao)}</td>
        <td class="num pos">${brl(m.novos)}</td>
        <td class="num"><strong>${brl(m.total)}</strong></td>
      </tr>`
    )
    .join("");
}

// =============================================================================
// 5. RENDA FIXA & META
// =============================================================================
function renderFixedIncome() {
  const rf = DATA.rf;
  if (!rf) return;

  const kpis = [
    { label: "Total em Renda Fixa", value: brl(rf.total), sub: `${rf.titulos.length} títulos ativos` },
    { label: "Liquidez Diária Hoje", value: brl(rf.livre_hoje), sub: `Livre até a meta: ${brl(rf.livre_meta)}` },
    { label: "Preso após a Meta", value: brl(rf.preso_hoje), sub: "Vencimento posterior a dez/27" },
    { label: "Rendimento Anual Líq.", value: brl(rf.rend_ano_liq), sub: `Bruto estimado: ${brl(rf.rend_ano_bruto)}` },
  ];

  document.getElementById("rfKpis").innerHTML = kpis
    .map(
      (k) => `
      <div class="kpi-card">
        <div class="kpi-label">${k.label}</div>
        <div class="kpi-value">${k.value}</div>
        <div class="kpi-sub">${k.sub}</div>
      </div>`
    )
    .join("");

  if (DATA.contas) {
    document.getElementById("rfContasResumo").textContent =
      `XP: ${brl(DATA.contas.XP)} · Nubank: ${brl(DATA.contas.NUBANK)} (em ${fmtDateBR(DATA.contas.data)})`;
  }

  renderCenariosChart();
  runSimulator();
  renderRfTable();
}

function renderCenariosChart() {
  if (typeof Chart === "undefined" || !DATA.cenarios) return;
  const keys = Object.keys(DATA.cenarios);
  if (!keys.length) return;
  const labels = DATA.cenarios[keys[0]].map((x) => fmtMesAno(x.mes));
  const metaVal = DATA.meta?.valor || 100000;
  const colors = { "Seu plano": "#3b82f6", "CDI 12%": "#f97316", "CDI 15%": "#10b981" };
  const c = chartColors();

  const datasets = keys.map((k) => ({
    label: k,
    data: DATA.cenarios[k].map((x) => x.rf),
    borderColor: colors[k] || "#8b5cf6",
    tension: 0.25,
    pointRadius: 2,
    borderWidth: k === "Seu plano" ? 3 : 2,
  }));

  datasets.push({
    label: `Meta (${brl(metaVal, 0)})`,
    data: labels.map(() => metaVal),
    borderColor: "#ef4444",
    borderDash: [6, 6],
    pointRadius: 0,
    borderWidth: 2,
  });

  destroyChart("cenarios");
  CHARTS.cenarios = new Chart(document.getElementById("chartCenarios"), {
    type: "line",
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { labels: { color: c.text } },
        tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${brl(ctx.raw, 0)}` } },
      },
      scales: {
        x: { ticks: { color: c.text }, grid: { display: false } },
        y: { ticks: { color: c.text, callback: (v) => `R$ ${(v / 1000).toFixed(0)}k` }, grid: { color: c.grid } },
      },
    },
  });
}

function runSimulator() {
  const aporte = Number(document.getElementById("simAporte").value);
  const cdi = Number(document.getElementById("simCdi").value) / 100;
  const ir = Number(document.getElementById("simIr").value) / 100;

  document.getElementById("simAporteVal").textContent = brl(aporte, 0);
  document.getElementById("simCdiVal").textContent = `${(cdi * 100).toFixed(2).replace(".", ",")}%`;
  document.getElementById("simIrVal").textContent = `${(ir * 100).toFixed(1).replace(".", ",")}%`;

  const saldo0 = DATA.meta?.livre_hoje || DATA.rf?.livre_hoje || 11980;
  const metaVal = DATA.meta?.valor || 100000;
  const taxaMesLiq = (Math.pow(1 + cdi, 1 / 12) - 1) * (1 - ir);

  let saldo = saldo0;
  let mesMeta = null;
  let saldoDez27 = 0;
  const mesesNomes = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

  // Simula 24 meses a partir de jan/2027
  for (let i = 1; i <= 24; i++) {
    saldo = saldo * (1 + taxaMesLiq) + aporte;
    const ano = 2027 + Math.floor((i - 1) / 12);
    const mes = (i - 1) % 12;
    if (!mesMeta && saldo >= metaVal) {
      mesMeta = `${mesesNomes[mes]}/${String(ano).slice(2)}`;
    }
    if (i === 12) saldoDez27 = saldo;
  }

  const folga = saldoDez27 - metaVal;
  document.getElementById("simResult").innerHTML = `
    <div class="sim-res-row"><span class="muted">Saldo livre hoje</span><strong>${brl(saldo0, 0)}</strong></div>
    <div class="sim-res-row"><span class="muted">Bate a meta de ${brl(metaVal, 0)} em</span><strong class="pos">${mesMeta || "Após 2028"}</strong></div>
    <div class="sim-res-row"><span class="muted">Saldo líquido em dez/27</span><strong>${brl(saldoDez27, 0)}</strong></div>
    <div class="sim-res-row"><span class="muted">Folga / Falta em dez/27</span><strong class="${clsNum(folga)}">${folga >= 0 ? "+" : ""}${brl(folga, 0)}</strong></div>
  `;
}

function renderRfTable() {
  let list = [...(DATA.rf?.titulos || [])];
  if (state.rfConta !== "todas") list = list.filter((t) => t.conta === state.rfConta);
  if (state.rfLiq === "livre") list = list.filter((t) => t.livre);
  if (state.rfLiq === "preso") list = list.filter((t) => !t.livre);

  document.getElementById("rfBody").innerHTML = list
    .map(
      (t) => `
      <tr>
        <td><strong>${t.conta}</strong></td>
        <td>${t.titulo}</td>
        <td>${t.taxa}</td>
        <td class="num"><strong>${brl(t.saldo)}</strong></td>
        <td>${fmtDateBR(t.venc)}</td>
        <td>${t.liquidez || "No vencimento"}</td>
        <td>${t.livre ? '<span class="badge badge-comprar">Livre p/ Meta</span>' : '<span class="badge badge-fora">Preso</span>'}</td>
      </tr>`
    )
    .join("");
}

// =============================================================================
// MODAL DETALHES DO ATIVO
// =============================================================================
window.openAssetModal = function (ticker) {
  const a = getUniqueAssets().find((x) => x.t === ticker);
  if (!a) return;

  document.getElementById("modalTicker").textContent = a.t;
  const sitEl = document.getElementById("modalSituacao");
  sitEl.textContent = a.sit_txt || "—";
  sitEl.className = badgeClass(a.situacao);
  document.getElementById("modalMeta").textContent = `${a.classe} · ${a.setor}${a.qtd > 0 ? ` · ${a.qtd} cotas em carteira` : " · Fora da carteira"}`;

  const ganho1Mes = a.rend_cota || 0;
  const metrics = [
    ["Preço Atual", brl(a.preco)],
    ["Preço-Teto", a.teto ? brl(a.teto) : "—"],
    ["DY 12m", pct(a.dy, 1)],
    ["Ganho / 1 cota", `+${brl(ganho1Mes)}/mês (${brl(ganho1Mes * 12)}/ano)`],
    ["Hoje", arrowPct(a.var_dia)],
    ["30 dias", arrowPct(a.var_1m)],
    ["12 meses", arrowPct(a.var_12m)],
    ["Sua Renda/mês", a.qtd > 0 ? brl(a.renda_mes) : "Fora da carteira"],
  ];

  document.getElementById("modalMetrics").innerHTML = metrics
    .map(([k, v]) => `<div class="modal-metric"><span>${k}</span><strong>${v}</strong></div>`)
    .join("");

  document.getElementById("modalRec").textContent = a.rec || "Nenhuma das casas acompanhadas.";
  document.getElementById("modalTexto").textContent = a.texto || "Sem análise adicional.";
  document.getElementById("assetModal").classList.remove("hidden");
};

// =============================================================================
// EVENTOS E INTERAÇÕES
// =============================================================================
function setupEvents() {
  // Navegação
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.tab;
      state.tab = tab;
      document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b === btn));
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${tab}`));
      const [title, sub] = TAB_META[tab];
      document.getElementById("pageTitle").textContent = title;
      document.getElementById("pageSubtitle").textContent = sub;
      document.getElementById("sidebar").classList.remove("open");
    });
  });

  // Mobile menu
  document.getElementById("btnMenu").addEventListener("click", () => {
    document.getElementById("sidebar").classList.toggle("open");
  });

  // Tema
  document.getElementById("btnTheme").addEventListener("click", () => {
    const html = document.documentElement;
    const next = html.getAttribute("data-theme") === "dark" ? "light" : "dark";
    html.setAttribute("data-theme", next);
    document.getElementById("btnTheme").textContent = next === "dark" ? "☀️" : "🌙";
    // Inicializa valores padrão do simulador RF + RV
  const allocCdi = document.getElementById("allocCdi");
  const allocDy = document.getElementById("allocDy");
  if (allocCdi && DATA.meta?.cdi) allocCdi.value = (DATA.meta.cdi * 100).toFixed(2);
  if (allocDy && DATA.resumo?.dy) allocDy.value = (DATA.resumo.dy * 100).toFixed(1);

  renderAll();
  });

  // Botão Atualizar Carteira (Python ou Recarregar no GitHub Pages)
  document.getElementById("btnAtualizar").addEventListener("click", async () => {
    const btn = document.getElementById("btnAtualizar");
    const txt = document.getElementById("btnAtualizarText");
    if (btn.dataset.mode === "reload") {
      btn.disabled = true;
      txt.textContent = "Verificando...";
      try {
        await loadData();
        showToast("Dados recarregados do GitHub Pages!");
      } finally {
        btn.disabled = false;
        txt.textContent = "Recarregar Dados";
      }
      return;
    }
    btn.disabled = true;
    txt.textContent = "Atualizando (Yahoo/Excel)...";
    document.getElementById("pythonLog").textContent = "Executando atualizar_carteira.py... aguarde cerca de 20-40 segundos.";
    try {
      const resp = await fetch("/api/atualizar", { method: "POST" });
      const res = await resp.json();
      document.getElementById("pythonLog").textContent = res.output || (res.ok ? "Concluído com sucesso!" : "Erro na execução.");
      if (res.ok) {
        await loadData();
        showToast("Carteira atualizada com sucesso!");
      } else {
        showToast("Erro ao rodar o script. Veja o log na aba Lançamentos.");
      }
    } catch (e) {
      showToast("Falha de conexão com o servidor local.");
    } finally {
      btn.disabled = false;
      txt.textContent = "Atualizar Carteira (Python)";
    }
  });

  // Segmented controls
  const bindSeg = (id, cb) => {
    document.querySelectorAll(`#${id} .seg-btn`).forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(`#${id} .seg-btn`).forEach((b) => b.classList.toggle("active", b === btn));
        cb(btn);
      });
    });
  };

  bindSeg("serieRange", (b) => { state.serieDays = Number(b.dataset.days); renderEvolucaoChart(); });
  bindSeg("moversPeriod", (b) => { state.moversPeriod = b.dataset.period; renderOverviewMovers(); });
  bindSeg("filterClass", (b) => { state.portfolioClass = b.dataset.val; renderPortfolio(); });
  bindSeg("radarOrigin", (b) => { state.radarOrigin = b.dataset.val; renderRecommendations(); });
  bindSeg("rfFilterConta", (b) => { state.rfConta = b.dataset.val; renderRfTable(); });
  bindSeg("rfFilterLiq", (b) => { state.rfLiq = b.dataset.val; renderRfTable(); });

  document.getElementById("searchPortfolio").addEventListener("input", (e) => {
    state.portfolioSearch = e.target.value;
    renderPortfolio();
  });
  document.getElementById("sortPortfolio").addEventListener("change", (e) => {
    state.portfolioSort = e.target.value;
    renderPortfolio();
  });
  document.getElementById("searchRadar").addEventListener("input", (e) => {
    state.radarSearch = e.target.value;
    renderRecommendations();
  });
  document.getElementById("radarSituacao").addEventListener("change", (e) => {
    state.radarSituacao = e.target.value;
    renderRecommendations();
  });
  document.getElementById("radarDirection").addEventListener("change", (e) => {
    state.radarDirection = e.target.value;
    renderRecommendations();
  });

  // Simulador sliders (Renda Fixa & Alocação RF+RV)
  ["simAporte", "simCdi", "simIr"].forEach((id) => {
    document.getElementById(id).addEventListener("input", runSimulator);
  });
  ["allocRf", "allocRv", "allocMeses", "allocCdi", "allocDy", "allocReinvest"].forEach((id) => {
    document.getElementById(id).addEventListener("input", runAllocSimulator);
    document.getElementById(id).addEventListener("change", runAllocSimulator);
  });

  // Modal fechar
  document.getElementById("btnCloseModal").addEventListener("click", () => {
    document.getElementById("assetModal").classList.add("hidden");
  });
  document.getElementById("assetModal").addEventListener("click", (e) => {
    if (e.target.id === "assetModal") e.target.classList.add("hidden");
  });

  // Modal Celular (QR Code)
  document.getElementById("btnMobile").addEventListener("click", async () => {
    try {
      const resp = await fetch("/api/network");
      const net = await resp.json();
      const url = net.url_celular || window.location.origin;
      document.getElementById("mobileUrlText").textContent = url;
      document.getElementById("mobileQrImg").src =
        `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(url)}`;
      document.getElementById("mobileModal").classList.remove("hidden");
    } catch {
      showToast("Não foi possível obter o endereço de rede.");
    }
  });
  document.getElementById("btnCloseMobileModal").addEventListener("click", () => {
    document.getElementById("mobileModal").classList.add("hidden");
  });
  document.getElementById("mobileModal").addEventListener("click", (e) => {
    if (e.target.id === "mobileModal") e.target.classList.add("hidden");
  });

  // Registra Service Worker (PWA)
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  // Lançamentos
  document.getElementById("txData").value = new Date().toISOString().slice(0, 10);
  bindSeg("txTypeTabs", (b) => {
    state.txType = b.dataset.type;
    document.querySelectorAll(".tx-group").forEach((g) => {
      g.classList.toggle("hidden", !g.dataset.for.split(" ").includes(state.txType));
    });
  });

  document.getElementById("txForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const tipo = state.txType;
    const payload = { tipo, data: document.getElementById("txData").value };

    if (tipo === "compra" || tipo === "venda") {
      payload.ticker = document.getElementById("txTicker").value.trim().toUpperCase();
      payload.qtd = Number(document.getElementById("txQtd").value);
      payload.preco = Number(document.getElementById("txPreco").value);
    } else if (tipo === "saldo") {
      const xp = document.getElementById("txXp").value;
      const nu = document.getElementById("txNubank").value;
      if (xp) payload.xp = Number(xp);
      if (nu) payload.nubank = Number(nu);
    } else if (tipo === "provento") {
      payload.ticker = document.getElementById("txProvTicker").value.trim().toUpperCase();
      payload.valor = Number(document.getElementById("txProvValor").value);
    } else if (tipo === "aporte_rf") {
      payload.conta = document.getElementById("txRfConta").value;
      payload.titulo = document.getElementById("txRfTitulo").value.trim();
      payload.valor = Number(document.getElementById("txRfValor").value);
      payload.liquidez = document.getElementById("txRfLiq").value.trim();
      payload.taxa = document.getElementById("txRfTaxa").value.trim();
    }

    const fb = document.getElementById("txFeedback");
    try {
      const resp = await fetch("/api/lancamento", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const res = await resp.json();
      fb.classList.remove("hidden", "ok", "err");
      if (res.ok) {
        fb.classList.add("ok");
        fb.textContent = `Lançamento salvo em ${res.arquivo}. Clique em "Atualizar Carteira (Python)" para aplicar na planilha!`;
        showToast("Lançamento salvo!");
      } else {
        fb.classList.add("err");
        fb.textContent = `Erro: ${res.erro}`;
      }
    } catch (err) {
      fb.classList.remove("hidden", "ok");
      fb.classList.add("err");
      fb.textContent = "Erro ao salvar lançamento.";
    }
  });
}

setupEvents();
loadData().catch((err) => {
  console.error(err);
  showToast("Erro ao carregar dados da carteira.");
});

// Verifica silenciosamente a cada 60s se o Python atualizou o app_dados.json
setInterval(async () => {
  if (IS_STATIC_HOST) return;
  try {
    const resp = await fetch("/api/dados", { cache: "no-store" });
    if (!resp.ok) return;
    const novo = await resp.json();
    if (DATA && novo.gerado_em && novo.gerado_em !== DATA.gerado_em) {
      DATA = novo;
      renderAll();
      document.getElementById("syncTime").textContent = DATA.gerado_em.replace("T", " às ");
      showToast("Carteira atualizada automaticamente!");
    }
  } catch {}
}, 60000);
