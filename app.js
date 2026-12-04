const STORAGE_KEY = "cherries_cross_cfg_v1";

const DEFAULT_CONFIG = {
  sheetId: "1MW7SFsZGAgnYsxCoLXFiBTXZn4HsKeu5pVm790cZTKc",
  gid: "548591432",
  appsScriptUrl:
    "https://script.google.com/macros/s/AKfycbzFChVPHHBk959fSmpqRVUlmoNHynlkb91LxTRDuhVt2gGmGIr0HDPynJlItChJAyE/exec",
  inviterCol: "",
  countryCol: "",
  refreshIntervalMs: 60000,
};

const INVITER_HINTS = [
  "invited by",
  "inviter",
  "referred by",
  "referral",
  "author",
  "data collector",
  "team leader",
];

const COUNTRY_HINTS = [
  "country",
  "nation",
  "nationality",
  "residence",
];

// Fallback preview matching the reference design (excluding Other & Unspecified)
const SAMPLE_DATA = {
  total: 1128,
  inviters: [
    ["Dr Fatma Abdelfattah", 157],
    ["Dr. Gelan Mahmoud", 141],
    ["Dr.Khalid Zaabi", 141],
    ["Dr.Ali Ibrahim", 135],
    ["Dr.Amal Al balushi", 78],
    ["Dr Marwa Khallaf", 72],
    ["Dr.Abas Nariman", 64],
    ["Dr. Ahmed Abdulhalim Edris", 59],
    ["Dr Islam Elnemr", 58],
    ["Dr.Anas Ibn Auf", 51],
    ["Dr.Rasha Abdelhafeez", 42],
    ["Dr. Mohammad Enjreini", 32],
    ["Dr.Haleema (Bouamoucha Halima)", 31],
    ["Dr.Yasser zebari", 20],
    ["Dr.Yassine El Adraoui", 11],
    ["Dr. Mustafa Mohammad Ayyad", 9],
    ["Dr Sadki Walid", 7],
    ["Dr Ahmed Dorgham", 5],
    ["Dr. Marwa Mahfouz", 5],
    ["Dr. Ola Ezzat Eltohamy", 3],
    ["Dr. Abdulrahman Alofi", 1],
  ],
  countries: [
    ["Egypt", 290],
    ["Syria", 224],
    ["Oman", 211],
    ["Saudi Arabia", 156],
    ["Sudan", 89],
    ["Iraq", 84],
    ["Algeria", 33],
    ["Morocco", 16],
  ],
};

let config = loadConfig();
let refreshTimer = null;

function loadConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    const merged = { ...DEFAULT_CONFIG, ...saved };
    if (!merged.appsScriptUrl) {
      merged.appsScriptUrl = DEFAULT_CONFIG.appsScriptUrl;
    }
    if (merged.gid === "714905846" || merged.gid === "593518055") {
      merged.gid = DEFAULT_CONFIG.gid;
    }
    return merged;
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

function saveConfig(next) {
  config = { ...DEFAULT_CONFIG, ...next };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
}

function formatNumber(n) {
  return Number(n || 0).toLocaleString("en-US");
}

function formatHeroDate(date = new Date()) {
  const day = date.getDate();
  const month = date.toLocaleString("en-US", { month: "long" }).toUpperCase();
  const year = date.getFullYear();
  return `${day} ${month} ${year}`;
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function setStatus(kind, text, updatedText = "") {
  const badge = document.getElementById("statusBadge");
  const statusText = document.getElementById("statusText");
  const lastUpdated = document.getElementById("lastUpdated");

  badge.className = `status-badge status-${kind}`;
  statusText.textContent = text;
  lastUpdated.textContent = updatedText;
}

function findColumnIndex(headers, explicitName, hints) {
  const normalized = headers.map((h) => String(h || "").trim().toLowerCase());
  if (explicitName && explicitName.trim()) {
    const target = explicitName.trim().toLowerCase();
    const exact = normalized.indexOf(target);
    if (exact !== -1) return exact;
    const partial = normalized.findIndex((h) => h.includes(target));
    if (partial !== -1) return partial;
  }
  for (const hint of hints) {
    const idx = normalized.findIndex((h) => h === hint || h.includes(hint));
    if (idx !== -1) return idx;
  }
  return -1;
}

function isExcludedLabel(value) {
  const s = String(value || "").trim().toLowerCase();
  if (!s) return true;
  if (s === "unspecified" || s === "(unspecified)" || s === "n/a" || s === "none") {
    return true;
  }
  if (s === "other" || s.startsWith("other:") || s.startsWith("other ")) {
    return true;
  }
  return false;
}

function aggregateResponses(headers, rows) {
  const inviterIdx = findColumnIndex(headers, config.inviterCol, INVITER_HINTS);
  const countryIdx = findColumnIndex(headers, config.countryCol, COUNTRY_HINTS);

  if (inviterIdx === -1 && countryIdx === -1) {
    throw new Error(
      `Could not find Inviter or Country columns in headers: [${headers.join(", ")}]. Open Settings to specify column names.`
    );
  }

  const inviterCounts = new Map();
  const countryCounts = new Map();
  let total = 0;

  for (const row of rows) {
    const hasAnyValue = row.some((cell) => String(cell ?? "").trim() !== "");
    if (!hasAnyValue) continue;

    total += 1;

    if (inviterIdx !== -1) {
      const rawInviter = String(row[inviterIdx] ?? "").trim();
      if (!isExcludedLabel(rawInviter)) {
        inviterCounts.set(rawInviter, (inviterCounts.get(rawInviter) || 0) + 1);
      }
    }

    if (countryIdx !== -1) {
      const rawCountry = String(row[countryIdx] ?? "").trim();
      if (!isExcludedLabel(rawCountry)) {
        countryCounts.set(rawCountry, (countryCounts.get(rawCountry) || 0) + 1);
      }
    }
  }

  const sortEntries = (entries) =>
    entries.sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return a[0].localeCompare(b[0]);
    });

  return {
    total,
    inviters: sortEntries([...inviterCounts.entries()]),
    countries: sortEntries([...countryCounts.entries()]),
  };
}

function parseGvizPayload(text) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1) {
    throw new Error("Invalid Google Sheets response (sheet may be private).");
  }
  const json = JSON.parse(text.slice(start, end + 1));
  if (json.status === "error") {
    throw new Error(json.errors?.[0]?.detailed_message || "Google Sheets query error.");
  }

  const cols = (json.table?.cols || []).map((c) => c.label || c.id || "");
  const rows = (json.table?.rows || []).map((r) =>
    (r.c || []).map((cell) => (cell ? cell.f ?? cell.v ?? "" : ""))
  );

  // If GViz didn't populate col labels, use first row as headers
  const hasLabels = cols.some((c) => String(c).trim() !== "");
  if (!hasLabels && rows.length > 0) {
    return { headers: rows[0], rows: rows.slice(1) };
  }
  return { headers: cols, rows };
}

async function fetchLiveData() {
  if (config.appsScriptUrl && config.appsScriptUrl.trim()) {
    const url = new URL(config.appsScriptUrl.trim());
    url.searchParams.set("gid", config.gid);
    if (config.inviterCol.trim()) url.searchParams.set("inviterCol", config.inviterCol.trim());
    if (config.countryCol.trim()) url.searchParams.set("countryCol", config.countryCol.trim());
    url.searchParams.set("_t", String(Date.now()));
    const res = await fetch(url.toString(), { cache: "no-store" });
    if (!res.ok) throw new Error(`Apps Script HTTP ${res.status}`);
    const payload = await res.json();

    if (payload.mode === "aggregated") {
      return {
        total: Number(payload.total || 0),
        inviters: (payload.inviters || []).filter(([label]) => !isExcludedLabel(label)),
        countries: (payload.countries || []).filter(([label]) => !isExcludedLabel(label)),
      };
    }

    if (Array.isArray(payload.headers) && Array.isArray(payload.rows)) {
      return aggregateResponses(payload.headers, payload.rows);
    }
    throw new Error("Apps Script JSON format is unrecognized.");
  }

  const gvizUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
    config.sheetId
  )}/gviz/tq?tqx=out:json&gid=${encodeURIComponent(config.gid)}&_t=${Date.now()}`;

  const res = await fetch(gvizUrl, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`Google Sheets returned HTTP ${res.status}.`);
  }
  const text = await res.text();
  const { headers, rows } = parseGvizPayload(text);
  return aggregateResponses(headers, rows);
}

function renderTableRows(tbodyEl, entries) {
  const filtered = entries.filter(([label]) => !isExcludedLabel(label));
  if (!filtered.length) {
    tbodyEl.innerHTML = `<tr><td colspan="2" class="empty-row">No responses yet</td></tr>`;
    return 0;
  }

  let sum = 0;
  tbodyEl.innerHTML = filtered
    .map(([label, count]) => {
      sum += count;
      return `<tr>
        <td class="label-col">${escapeHtml(label)}</td>
        <td class="num-col">${formatNumber(count)}</td>
      </tr>`;
    })
    .join("");
  return sum;
}

function renderDashboard(data, mode, detailNote = "") {
  document.getElementById("heroDate").textContent = formatHeroDate(new Date());
  document.getElementById("totalResponses").textContent = formatNumber(data.total);

  const inviterSum = renderTableRows(document.getElementById("inviterBody"), data.inviters);
  const countrySum = renderTableRows(document.getElementById("countryBody"), data.countries);

  document.getElementById("inviterTotal").textContent = formatNumber(inviterSum);
  document.getElementById("countryTotal").textContent = formatNumber(countrySum);

  const infoEl = document.getElementById("infoMessage");
  if (detailNote) {
    infoEl.textContent = detailNote;
  } else if (countrySum !== data.total) {
    const diff = Math.abs(data.total - countrySum);
    infoEl.textContent = `Country breakdown sums to ${formatNumber(
      countrySum
    )}; ${formatNumber(diff)} response difference from the overall completed total (${formatNumber(
      data.total
    )}).`;
  } else {
    infoEl.textContent = `Live read-only summary synced from Google Sheets — ${formatNumber(
      data.total
    )} completed responses across ${data.countries.length} countries and ${
      data.inviters.length
    } inviters.`;
  }

  const nowStr = new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

  if (mode === "live") {
    setStatus("live", "Live Google Sheet", `Last updated ${nowStr}`);
  } else {
    setStatus("sample", "Sample Preview (Connect Sheet)", `Checked ${nowStr}`);
  }
}

async function refreshDashboard() {
  try {
    const aggregated = await fetchLiveData();
    renderDashboard(aggregated, "live");
  } catch (err) {
    console.warn("Using sample preview:", err);
    renderDashboard(
      SAMPLE_DATA,
      "sample",
      `Preview mode (${err.message}). Add your Read-Only Apps Script URL in Settings to connect your private sheet.`
    );
  }
}

function scheduleAutoRefresh() {
  if (refreshTimer) {
    clearInterval(refreshTimer);
    refreshTimer = null;
  }
  const enabled = document.getElementById("autoRefreshCheck").checked;
  if (enabled) {
    refreshTimer = setInterval(refreshDashboard, config.refreshIntervalMs);
  }
}

function initSettingsModal() {
  const dialog = document.getElementById("settingsDialog");
  const form = document.getElementById("settingsForm");

  document.getElementById("settingsBtn").addEventListener("click", () => {
    document.getElementById("cfgSheetId").value = config.sheetId;
    document.getElementById("cfgGid").value = config.gid;
    document.getElementById("cfgAppsScriptUrl").value = config.appsScriptUrl;
    document.getElementById("cfgInviterCol").value = config.inviterCol;
    document.getElementById("cfgCountryCol").value = config.countryCol;
    dialog.showModal();
  });

  document.getElementById("cancelSettingsBtn").addEventListener("click", () => {
    dialog.close();
  });

  document.getElementById("resetSettingsBtn").addEventListener("click", () => {
    saveConfig(DEFAULT_CONFIG);
    dialog.close();
    refreshDashboard();
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    saveConfig({
      sheetId: document.getElementById("cfgSheetId").value.trim(),
      gid: document.getElementById("cfgGid").value.trim(),
      appsScriptUrl: document.getElementById("cfgAppsScriptUrl").value.trim(),
      inviterCol: document.getElementById("cfgInviterCol").value.trim(),
      countryCol: document.getElementById("cfgCountryCol").value.trim(),
    });
    dialog.close();
    refreshDashboard();
  });
}

document.addEventListener("DOMContentLoaded", () => {
  document.getElementById("refreshBtn").addEventListener("click", refreshDashboard);
  document.getElementById("autoRefreshCheck").addEventListener("change", scheduleAutoRefresh);
  initSettingsModal();
  refreshDashboard();
  scheduleAutoRefresh();
});
