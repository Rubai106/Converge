// CONVERGE — dark charcoal operations workspace (approved redesign, 2026-11-07).
// All money/percentages come from the API (deterministic engine). Nothing
// is hard-coded except labelled demo seed data (COURT blind scores) and
// static product copy. Switch mode comes from /api/status: REAL-SWITCH
// when the app is pointed at a live server, SIMULATED-STUB otherwise.
// Auth: every mutating POST carries the session token issued by
// POST /api/session (X-Converge-Session header); the server derives the
// actor from the session — the client never sends body.actor/actorKind.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// L10: a missing engine value renders as "—", never "$NaN" / "NaN%".
const money = (n) => { const v = Number(n); return Number.isFinite(v) ? '$' + v.toFixed(2) : '—'; };
// A signed delta: '+$0.48' for a cost, '-$0.06' for a saving. money()
// alone prints '$-0.06' for a negative, so prefixing '+' gave the double
// sign '+$-0.06' in the approval modal (2026-11-06). Zero reads '+$0.00'.
const signedMoney = (n) => { const v = Number(n); return Number.isFinite(v) ? ((v < 0 ? '-' : '+') + '$' + Math.abs(v).toFixed(2)) : '—'; };
// Same for a percent delta: '+50%' / '-5%' (never '+-5%').
const signedPct = (n) => { const v = Number(n); return Number.isFinite(v) ? ((v < 0 ? '' : '+') + v) : '—'; };
const pct = (n) => { const v = Number(n); return Number.isFinite(v) ? v.toFixed(2) + '%' : '—'; };
const fmtTime = (iso) => { try { return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); } catch { return '—'; } };
const fmtDateTime = (iso) => { try { return new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch { return '—'; } };
// Accent-insensitive matching (H2): "ragu" must match "ragù".
// NFD splits accented letters into base + combining mark; stripping the
// marks makes the comparison diacritic-blind in both directions.
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const matchesQuery = (text, q) => !q || norm(text).includes(q);

// ---------- session auth (P0, 2026-11-07) ----------
// The server requires a session token on every mutating POST
// (X-Converge-Session header, issued by POST /api/session, 24h
// expiry, actor Mara · Owner). The token lives in sessionStorage so a
// reload reuses it; the actor is derived server-side from the session,
// never from the request body. A 401 clears the cached token and
// retries once with a fresh session.
const SESSION_KEY = 'converge-session-token';
let sessionToken = null;
let sessionPromise = null;
try { sessionToken = sessionStorage.getItem(SESSION_KEY); } catch { /* storage unavailable — session is per-boot */ }
async function ensureSession() {
  if (sessionToken) return sessionToken;
  if (!sessionPromise) {
    sessionPromise = (async () => {
      const r = await fetch('/api/session', { method: 'POST' });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body.error || `Session request failed (${r.status})`);
      if (!body.token) throw new Error('Session request did not return a token.');
      sessionToken = body.token;
      try { sessionStorage.setItem(SESSION_KEY, sessionToken); } catch { /* ignore */ }
      if (body.actor?.name) { const chip = document.querySelector('.user-chip'); if (chip) chip.textContent = body.actor.name; }
      return sessionToken;
    })();
    // A failed session attempt must not poison later calls: clear the
    // shared promise so the next call retries from scratch.
    sessionPromise.catch(() => { sessionPromise = null; });
  }
  return sessionPromise;
}

async function api(path, opts = {}) {
  const method = (opts.method || 'GET').toUpperCase();
  const needsAuth = method !== 'GET' && path !== '/api/session';
  let headers = { ...(opts.headers || {}) };
  if (needsAuth) headers['X-Converge-Session'] = await ensureSession();
  let r = await fetch(path, { ...opts, headers });
  if (r.status === 401 && needsAuth) {
    // Token expired or rejected — drop it, get a fresh session, retry once.
    sessionToken = null;
    try { sessionStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
    headers = { ...(opts.headers || {}), 'X-Converge-Session': await ensureSession() };
    r = await fetch(path, { ...opts, headers });
  }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `Request failed (${r.status})`);
  return body;
}

// §31.3: Log out — revoke the current session server-side, then
// clear the cached token. Uses a raw fetch (not api()) so a stale
// token does not trigger api()'s 401-retry, which would issue and
// immediately revoke a fresh session. The next mutating call
// re-issues a fresh session automatically (the demo has no login
// screen); revocation ends THIS session.
async function logout() {
  const t = sessionToken;
  if (t) {
    try { await fetch('/api/session/revoke', { method: 'POST', headers: { 'X-Converge-Session': t } }); } catch { /* already invalid — still clear locally */ }
  }
  sessionToken = null;
  sessionPromise = null;
  try { sessionStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
  const chip = document.querySelector('.user-chip');
  if (chip) chip.textContent = 'Signed out';
}

// Valid next states — mirrors server/engine.js TRANSITIONS.
// Keep them in sync: WITHDRAWN/EXPIRED (P0) must appear here too,
// or the Move dropdown can never offer them. Pinned by a test.
const TRANSITIONS = {
  DRAFT: ['INTAKE', 'CANCELLED'], INTAKE: ['INVESTIGATING', 'BLOCKED', 'CANCELLED'],
  INVESTIGATING: ['DISCUSSION', 'BLOCKED', 'CANCELLED'], DISCUSSION: ['PROPOSAL', 'BLOCKED', 'CANCELLED'],
  PROPOSAL: ['AWAITING_APPROVAL', 'DISCUSSION', 'REJECTED', 'CANCELLED'],
  AWAITING_APPROVAL: ['APPROVED', 'REJECTED', 'DISCUSSION', 'WITHDRAWN', 'EXPIRED'],
  APPROVED: ['COMPLETED', 'BLOCKED'], COMPLETED: [],
  REJECTED: ['DISCUSSION', 'CANCELLED'], BLOCKED: ['INTAKE', 'INVESTIGATING', 'DISCUSSION', 'CANCELLED'], CANCELLED: [],
  WITHDRAWN: [], EXPIRED: [],
};
const STEPS = ['Draft', 'Intake', 'Investigating', 'Discussion', 'Proposal', 'Awaiting approval', 'Approved', 'Completed'];
// M9 (2026-11-07): INTAKE is its own step now — DRAFT and INTAKE used
// to share step 0, so an INTAKE case displayed "Draft" as current.
// Terminal states have NO entry on purpose: stepperInfo() resolves
// them from the audit trail (last real step) instead of defaulting
// to step 0.
const STEP_INDEX = { DRAFT: 0, INTAKE: 1, INVESTIGATING: 2, DISCUSSION: 3, PROPOSAL: 4, AWAITING_APPROVAL: 5, APPROVED: 6, COMPLETED: 7 };
const TERMINAL_NEG = ['REJECTED', 'BLOCKED', 'CANCELLED'];
// The step to highlight for a case, and whether the case is terminal.
// For a terminal case the highlighted step is the LAST REAL step the
// case was in before it went terminal (from the audit trail's
// state:A->B events) — never step 0 — and no step is marked current:
// the workflow stopped, so nothing is "current". Falls back to null
// (no highlight) when the audit trail carries no transition into the
// terminal state. Pure, so the static tests can exercise it directly.
function stepperInfo(c) {
  if (!TERMINAL_NEG.includes(c.state)) return { idx: STEP_INDEX[c.state] ?? 0, terminal: null };
  const events = (c.audit || []).filter((e) => /^state:(\w+)->(\w+)$/.test(e.event));
  for (let k = events.length - 1; k >= 0; k--) {
    const m = /^state:(\w+)->(\w+)$/.exec(events[k].event);
    if (m && TERMINAL_NEG.includes(m[2]) && STEP_INDEX[m[1]] !== undefined) return { idx: STEP_INDEX[m[1]], terminal: c.state };
  }
  return { idx: null, terminal: c.state };
}

// H8 (remediation 2026-11-06): APPROVED and REJECTED are never offered
// The Move dropdown is for plain state moves only — it never offers a
// state the UI cannot reach honestly. APPROVED/REJECTED go through the
// approval modal / reject confirmation, which restate the terms. And
// AWAITING_APPROVAL is entered ONLY by submitting a proposal — the
// "Submit for approval" action on the selected strategy (GAP-2) or the
// modal's re-route when the owner changes strategy at approve time —
// which attach the proposal (proposalId + terms): the dropdown sends no
// proposal, so offering it stranded the case in AWAITING_APPROVAL with
// no pending approval and no Approve/Reject buttons (GAP-1, 2026-11-06).
// The server gate (human-kind + pending-exists) is unchanged; this is
// the UX path. PROPOSAL is likewise never offered (2026-11-06): a
// proposal only exists when "Submit for approval" attaches a strategy
// and terms to it, so moving to PROPOSAL on its own just changed a
// label and left users choosing between it and Submit for approval.
// The forward path is the header's primary action / the Overview's
// Next step panel, which take the user to Negotiation. Pure, so the
// static tests can exercise it directly.
function moveOptions(state) {
  return (TRANSITIONS[state] || []).filter((t) => t !== 'APPROVED' && t !== 'REJECTED' && t !== 'AWAITING_APPROVAL' && t !== 'PROPOSAL');
}
// Plain-words label for a Move-dropdown option — direction-aware
// (M10, 2026-11-07): the old static labels said "Back to …" for
// FORWARD moves (DRAFT → INTAKE offered "Back to Intake"), and the
// Move dropdown was the only way to advance an early case. A forward
// move now says "Move to …"; a backward move keeps "Back to …".
// BLOCKED / CANCELLED / COMPLETED are housekeeping, not directions.
// Pure, so the static tests can exercise it directly.
const STATE_ORDER = ['DRAFT', 'INTAKE', 'INVESTIGATING', 'DISCUSSION', 'PROPOSAL', 'AWAITING_APPROVAL', 'APPROVED', 'COMPLETED'];
function moveLabel(to, from) {
  if (to === 'BLOCKED') return 'Mark as blocked';
  if (to === 'CANCELLED') return 'Cancel case';
  if (to === 'COMPLETED') return 'Mark as completed';
  const name = to.charAt(0) + to.slice(1).toLowerCase().replace(/_/g, ' ');
  const fromIdx = STATE_ORDER.indexOf(from);
  const toIdx = STATE_ORDER.indexOf(to);
  if (fromIdx >= 0 && toIdx >= 0 && toIdx > fromIdx) return `Move to ${name}`;
  return `Back to ${name}`;
}
// The next forward state for an early case (DRAFT/INTAKE/
// INVESTIGATING), or null once the case is past setup. The header's
// "Advance" button uses this — the Move dropdown used to be the only
// way to advance an early case, and its first option was labelled
// "Back". Pure.
function advanceTarget(c) {
  const idx = STATE_ORDER.indexOf(c.state);
  if (idx < 0 || idx > 2) return null;
  const next = STATE_ORDER[idx + 1];
  return (TRANSITIONS[c.state] || []).includes(next) ? next : null;
}

// HAGGLE strategy -> approval terms. Terms text is the exact wording
// the owner signs; the price/duration/unit come from the strategy data
// itself, which the server derives from the case input (H5) — never
// hardcoded. A $4.00/kg case signs "$4.00 / kg for 6 weeks", not
// "$0.19/fl oz". `s.unit` comes from the strategy payload; the case
// input unit is the fallback (they agree — the strategy unit is the
// case unit). A strategy with no duration (e.g. the 'trial'
// substitution) signs the price alone.
const PROPOSAL_TO_STRATEGY = { P1: 'freeze', P2: 'counter-019', P3: 'volume-021', P4: 'alternative-018', P5: 'gradual', P6: 'substitute' };
// GAP-2 (2026-11-06): proposal IDs are P-numbers, positional in the
// engine's strategy order (haggleStrategies: freeze, counter-019,
// volume-021, alternative-018, gradual, substitute). P1/P2 are the
// seeded proposals (HAG-014's approval is P2); P3–P6 extend the same
// convention so every strategy can be submitted for approval. The
// server validates a submitted proposalId positionally against the
// case's own strategies. STRATEGY_TO_PROPOSAL is the inverse, used by
// the Submit for approval action and the modal's re-route so both send
// the same canonical id — the modal used to send the strategy id,
// which broke the PROPOSAL_TO_STRATEGY lookup and the approved-impact
// panel (approvedStrategy returned null for it).
const STRATEGY_TO_PROPOSAL = Object.fromEntries(Object.entries(PROPOSAL_TO_STRATEGY).map(([pid, sid]) => [sid, pid]));
// Canonical proposalId for a strategy, or null for an unknown id.
// Pure, so the static tests can exercise it directly.
function proposalIdForStrategy(strategyId) { return STRATEGY_TO_PROPOSAL[strategyId] || null; }
// Exact terms text for a strategy (the wording the owner signs).
// Pure; computed from the strategy's own unitPrice/duration/unit and
// the case's unit — no hardcoded table.
function termsForStrategy(s, c) {
  const unit = s.unit || c?.input?.unit || 'fl oz';
  const price = money(s.unitPrice);
  if (s.duration) return { short: `${price} / ${unit} · ${s.duration}`, full: `${price} / ${unit} for ${s.duration}` };
  return { short: `${price} / ${unit}`, full: `${price} / ${unit}` };
}

// The strategy behind an approval (or a pending approval), from the
// already-computed deterministic engine data — never invented numbers.
// Returns null when the case carries no approval/pending record for a
// known strategy (e.g. a hand-entered proposalId).
function approvedStrategy(c) {
  const pid = c.approval?.proposalId;
  if (!pid) return null;
  return (c.strategies || []).find((s) => s.id === PROPOSAL_TO_STRATEGY[pid]) || null;
}
// The agreed price from an approval's terms text (e.g. "$0.19/fl oz
// for 6 weeks" -> 0.19). The terms are the historical record of what
// was actually agreed; the strategy's unitPrice is what the engine
// derives today and can differ (HAG-014: approved $0.19, engine
// derives $0.18). The timeline shows the AGREED price so its price
// column and its label never contradict each other. Display only —
// the engine never reads terms text.
function termsPrice(terms) {
  const m = /\$(\d+(?:\.\d+)?)/.exec(String(terms || ''));
  return m ? Number(m[1]) : null;
}
// One-line financial consequence of a strategy, from engine data:
// extra cost per serving + per month, food-cost %, and the mandate
// check against the owner's max approved price. Shared by the approval
// modal (H7) and the reject confirmation (H10) so both restate the
// same figures the impact panel shows.
function strategyImpactLine(c, s) {
  const a = c.analysis;
  const perServing = s.creamCostPerServing - a.oldCreamCostPerServing;
  const mandate = s.unitPrice <= c.input.maxApprovedPrice
    ? `within mandate max ${money(c.input.maxApprovedPrice)}`
    : `above mandate max ${money(c.input.maxApprovedPrice)}`;
  return `${signedMoney(perServing)} / serving · ${signedMoney(s.extraVsOldPerMonth)} / month · food cost ${pct(s.foodCostPct)} (target ${c.input.targetFoodCostPct}%) · ${mandate}`;
}

// COURT blind scores — FALLBACK only. The server now holds the ratings
// (GET /api/cases/CRT-007 returns ratings + tally; POST /api/court/rate
// persists new ones). This fallback is used only if the case carries no
// ratings at all — and it deliberately carries NO sample→version mapping
// and NO seed scores: the mapping is blind information the server
// withholds until every reader has submitted (hardening 2026-11-06), so
// it must not sit in the shipped bundle either. With no ratings the UI
// shows the blind empty state (codes only, tally hidden).
const COURT_DEMO = {
  samples: { S1: 'S1', S2: 'S2', S3: 'S3' },
  criteria: ['taste', 'texture', 'aroma', 'appearance', 'difficulty', 'overall'],
  readers: ['Reader A', 'Reader B', 'Reader C'],
  scores: {},
};
// ---------- state ----------
// A case is a QA copy when its id ends in -QA or its title says so
// (qa-seed.mjs clones). QA copies are the same negotiation/case run a
// second time for testing — headline metrics must not count them twice
// (remediation M4, 2026-11-06).
function isQaCopy(c) { return /-QA$/.test(c.id || '') || /QA copy/i.test(c.title || ''); }
function prettyState(s) { const t = String(s || '').replace(/_/g, ' ').toLowerCase(); return t ? t[0].toUpperCase() + t.slice(1) : '—'; }
function switchVersionText() {
  const v = statusData?.switchVersion;
  return v ? { console: v.console, core: v.core } : null;
}
let statusData = null;
let cases = [];
let details = {};
let view = 'overview';
let currentCaseId = null;
let currentTab = 'overview';
// NEW-1 (2026-11-06): a deep link to a case created after boot used to
// silently keep showing the previously selected case — applyRoute
// returned false when the client's details cache lacked the case, and
// the hashchange handler then did nothing. A case route now resolves
// on demand: while its detail is being fetched (or the fetch failed)
// routeState carries the pending/error state and render() shows a
// loading / error panel instead of stale content. routeSeq discards
// fetches superseded by a newer navigation (Back/forward races).
let routeState = null; // { id, tab, status: 'loading' | 'error', kind, message }
let routeSeq = 0;
let selectedStrategy = null;
let courtSample = 'S1';
let evidenceFilter = 'All';
let casesStatusFilter = 'All';
let activityCaseFilter = 'All';
let searchQuery = '';
let roomCaseId = null;
let claimLocal = {}; // caseId -> claimId -> {status, challenge:{text, evidence, by}}
// Drafts (§30): the agent runtime appends drafts to the server inbox;
// the app reads them per case. caseDrafts is a cache (newest first),
// refreshed when a case opens, when the Drafts tab opens, and after
// any draft action. selectedDraftId / shareConfirmId are per-case
// view state, reset when a different case opens.
let caseDrafts = {}; // caseId -> [draft]
let selectedDraftId = null;
let shareConfirmId = null;

// ---------- guided HAGGLE case creation ----------
// Step validators + payload builder are pure (no DOM, no fetch) so the
// static tests can extract and exercise them directly. They mirror the
// server's rules in server/server.js validateHaggleCreation: finite
// numbers, qtyPerServing/menuPrice/targetFoodCostPct > 0, the rest >= 0,
// targetPrice <= maxApprovedPrice, non-empty supplier/ingredient, unit
// from the supported set. targetFoodCostPct is collected in step 3:
// the server requires it (> 0) to compute the max sustainable price,
// and the preview/create calls 400 without it.
const WIZARD_UNITS = ['fl oz', 'oz', 'lb', 'kg', 'g', 'L', 'ml', 'each', 'serving'];
const WIZARD_STEPS = ['Supplier & ingredient', 'Prices & quantity', 'Menu & volume', 'Your mandate', 'Review & create'];
const WIZARD_FIELD_STEP = { supplier: 1, ingredient: 1, recipe: 1, oldPrice: 2, newPrice: 2, unit: 2, qtyPerServing: 2, menuPrice: 3, otherIngredientsCostPerServing: 3, monthlySales: 3, targetFoodCostPct: 3, targetPrice: 4, maxApprovedPrice: 4, evidenceSource: 5 };
let wizard = null;
let simpleCreate = null; // { workflow: 'COURT'|'CORRECTION', error, creating }
function newWizard() {
  return { step: 1, values: { supplier: '', ingredient: '', recipe: '', oldPrice: '', newPrice: '', unit: 'fl oz', qtyPerServing: '', menuPrice: '', otherIngredientsCostPerServing: '', monthlySales: '', targetFoodCostPct: '30', targetPrice: '', maxApprovedPrice: '', evidenceSource: '' }, errors: {}, preview: null, previewError: null, previewLoading: false, createError: null, creating: false, acknowledged: false };
}
// Plausibility warnings for the HAGGLE wizard (2026-11-06) — never
// errors, never changes the input. A warning means "check this"; the
// owner confirms with a checkbox on the review step, so a legitimate
// loss-making case can still be created. Pure, so the static tests can
// exercise it directly. `a` is the preview analysis (null before the
// preview loads — then only the quantity check applies).
const WIZARD_QTY_PLAUSIBLE_MAX = { 'fl oz': 32, oz: 32, lb: 2, kg: 1, g: 1000, L: 1, ml: 1000, each: 10, serving: 10 };
function haggleInputWarnings(v, a) {
  const warnings = [];
  const qty = Number(v.qtyPerServing);
  const max = WIZARD_QTY_PLAUSIBLE_MAX[v.unit];
  if (Number.isFinite(qty) && max !== undefined && qty > max) {
    warnings.push({ id: 'qty', text: `${v.qtyPerServing} ${v.unit} per serving is unusually large — check the unit and the quantity. A single serving rarely needs more than ${max} ${v.unit}.` });
  }
  if (a) {
    const menu = Number(v.menuPrice);
    if (Number.isFinite(menu) && a.newTotalCostPerServing > menu) {
      warnings.push({ id: 'menu', text: `Menu price ${money(menu)} is below the ingredient cost ${money(a.newTotalCostPerServing)} per serving — every serving loses money at these numbers.` });
    }
    if (a.newFoodCostPct > 100) {
      warnings.push({ id: 'foodcost', text: `Food cost is ${pct(a.newFoodCostPct)} — the dish costs more than its menu price.` });
    }
    if (a.maxSustainableUnitPrice <= 0) {
      warnings.push({ id: 'sustainable', text: `No ingredient price can meet the ${v.targetFoodCostPct}% food-cost target at this menu price — the target is unreachable with these numbers.` });
    }
  }
  return warnings;
}
// Warnings for the wizard currently on screen (review step only —
// the analysis-based warnings need the preview).
function wizardWarnings() {
  if (!wizard?.preview?.analysis) return [];
  return haggleInputWarnings(wizard.values, wizard.preview.analysis);
}
function validateWizardStep(step, v) {
  const errors = {};
  const num = (f, min, exclusiveMin, label) => {
    const raw = v[f];
    const n = Number(raw);
    if (raw === '' || raw === undefined || raw === null || !Number.isFinite(n)) errors[f] = `${label} must be a number.`;
    else if (exclusiveMin ? !(n > min) : !(n >= min)) errors[f] = `${label} must be ${exclusiveMin ? 'greater than' : 'at least'} ${min}.`;
  };
  if (step === 1) {
    if (!String(v.supplier || '').trim()) errors.supplier = 'Supplier must not be empty.';
    if (!String(v.ingredient || '').trim()) errors.ingredient = 'Ingredient must not be empty.';
  } else if (step === 2) {
    num('oldPrice', 0, false, 'Old price');
    num('newPrice', 0, false, 'New price');
    if (!WIZARD_UNITS.includes(v.unit)) errors.unit = `Unit must be one of: ${WIZARD_UNITS.join(', ')}.`;
    num('qtyPerServing', 0, true, 'Quantity per serving');
  } else if (step === 3) {
    num('menuPrice', 0, true, 'Menu price');
    num('otherIngredientsCostPerServing', 0, false, 'Other ingredient costs per serving');
    num('monthlySales', 0, false, 'Monthly volume');
    num('targetFoodCostPct', 0, true, 'Target food cost %');
  } else if (step === 4) {
    num('targetPrice', 0, false, 'Target price');
    num('maxApprovedPrice', 0, false, 'Max approved price');
    if (!errors.targetPrice && !errors.maxApprovedPrice && Number(v.targetPrice) > Number(v.maxApprovedPrice)) errors.targetPrice = 'Target price must be less than or equal to max approved price.';
  }
  return errors;
}
function wizardPayload(v) {
  return {
    supplier: String(v.supplier || '').trim(),
    ingredient: String(v.ingredient || '').trim(),
    recipe: String(v.recipe || '').trim(),
    oldPrice: Number(v.oldPrice), newPrice: Number(v.newPrice), unit: v.unit,
    qtyPerServing: Number(v.qtyPerServing),
    otherIngredientsCostPerServing: Number(v.otherIngredientsCostPerServing),
    menuPrice: Number(v.menuPrice), monthlySales: Number(v.monthlySales),
    targetFoodCostPct: Number(v.targetFoodCostPct),
    targetPrice: Number(v.targetPrice), maxApprovedPrice: Number(v.maxApprovedPrice),
    evidenceSource: String(v.evidenceSource || '').trim(),
  };
}

function counterparty(c) {
  if (c.workflow === 'HAGGLE') return c.input?.supplier || '—';
  if (c.workflow === 'COURT') return 'Family group';
  if (c.workflow === 'CORRECTION') return (c.participants || []).find((p) => p.role === 'guest')?.name || '—';
  return '—';
}
function isActive(c) { return !['COMPLETED', 'REJECTED', 'CANCELLED'].includes(c.state); }
function statePill(state) {
  const cls = { AWAITING_APPROVAL: 'pill-amber', APPROVED: 'pill-teal', COMPLETED: 'pill-blue', REJECTED: 'pill-red', BLOCKED: 'pill-red', CANCELLED: 'pill-grey' }[state] || 'pill-grey';
  return `<span class="pill ${cls}">${esc(state.replace(/_/g, ' '))}</span>`;
}
function courtScoresFor(c) {
  // Prefer the server-held ratings; fall back to the seed only when the
  // case carries none (e.g. a fresh store).
  if (c && (c.ratings || []).length) {
    const samples = {};
    for (const s of (c.samples || [])) {
      const v = (c.versions || []).find((x) => x.id === s.version);
      samples[s.code] = v ? v.author : s.code;
    }
    const scores = {};
    for (const r of c.ratings) {
      scores[r.sampleCode] = scores[r.sampleCode] || {};
      scores[r.sampleCode][r.reader] = r.scores;
    }
    return { samples, criteria: COURT_DEMO.criteria, readers: c.readers || COURT_DEMO.readers, scores };
  }
  return COURT_DEMO;
}
function getClaim(c, claim) {
  // Server status is authoritative (persisted + audited); the local map
  // only carries a challenge drafted in this session before reload.
  const local = (claimLocal[c.id] || {})[claim.id] || {};
  return { ...claim, challenge: local.challenge || claim.guestChallenge || null };
}
// Pure helpers (remediation H11/L8) — no DOM, no fetch, so the static
// tests can extract and exercise them directly.
// parseVersionIngredients: "salt: a pinch\nfat: lard" -> {salt:'a pinch', fat:'lard'}.
// Lines without a colon, or with an empty key/value, are skipped.
function parseVersionIngredients(text) {
  const out = {};
  for (const line of String(text || '').split(/\n/)) {
    const i = line.indexOf(':');
    if (i <= 0) continue;
    const k = line.slice(0, i).trim();
    const v = line.slice(i + 1).trim();
    if (k && v) out[k] = v;
  }
  return out;
}
// validateRatingScores: first offending dimension, or null when valid.
// Scores must be whole numbers 1-5 (L8); the server 400 stays the backstop.
const RATING_DIMS = ['taste', 'texture', 'aroma', 'appearance', 'difficulty', 'overall'];
function validateRatingScores(scores) {
  for (const d of RATING_DIMS) {
    const v = scores ? scores[d] : undefined;
    if (!Number.isInteger(v) || v < 1 || v > 5) return `${d} must be a whole number from 1 to 5.`;
  }
  return null;
}
async function reloadCase(c) { details[c.id] = await api(`/api/cases/${c.id}`); await loadDraftsFor(c.id); }
// Drafts (§30): fetch the case's drafts from the server inbox into the
// cache. Best-effort — a failed fetch leaves the previous cache (or an
// empty list) so a drafts outage never breaks the case view.
async function loadDraftsFor(caseId) {
  try {
    const res = await api(`/api/drafts?caseId=${encodeURIComponent(caseId)}`);
    caseDrafts[caseId] = res.drafts || [];
  } catch {
    caseDrafts[caseId] = caseDrafts[caseId] || [];
  }
}

// STALENESS fix (2026-11-06): a case changed server-side outside this
// tab (another tab, a direct API call, another user) used to stay stale
// until reload — the client fetched the detail once and cached it in
// `details`. On returning to the tab (visibilitychange -> visible) and
// on window focus, re-fetch the open case and re-render only if the
// server detail actually differs, so a focus event with no server change
// is a silent no-op. No interval polling. Skipped while a case route is
// loading, while the approval modal is open, or while the user is typing
// in a form, so a refresh never wipes in-progress input; a failed check
// leaves the cached view in place and retries on the next event.
let refreshingCase = false;
async function refreshOpenCase() {
  if (refreshingCase) return;
  const id = currentCaseId;
  if (!id || !details[id] || routeState) return;
  const modal = document.querySelector('#modal-backdrop');
  if (modal && !modal.hidden) return;
  const ae = document.activeElement;
  if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable)) return;
  refreshingCase = true;
  try {
    const fresh = await api(`/api/cases/${encodeURIComponent(id)}`);
    // Drafts (§30): a draft may have arrived since the case was opened
    // (the runtime appends independently) — refresh the inbox too, so
    // the Drafts tab count stays accurate.
    const freshDrafts = await api(`/api/drafts?caseId=${encodeURIComponent(id)}`).then((r) => r.drafts || []).catch(() => caseDrafts[id] || []);
    if (currentCaseId !== id || !details[id]) return;
    const draftsChanged = JSON.stringify(freshDrafts) !== JSON.stringify(caseDrafts[id] || []);
    if (draftsChanged) caseDrafts[id] = freshDrafts;
    if (JSON.stringify(fresh) !== JSON.stringify(details[id]) || draftsChanged) {
      details[id] = fresh;
      const row = cases.find((c) => c.id === id);
      if (row) row.state = fresh.state;
      render();
      if (roomCaseId === id) renderRoom();
    }
  } catch (e) {
    // Keep the cached view; the next focus/visibility event retries.
  } finally {
    refreshingCase = false;
  }
}

// ---------- data loading ----------
async function loadAll() {
  statusData = await api('/api/status');
  cases = await api('/api/cases');
  const ds = await Promise.all(cases.map((c) => api(`/api/cases/${c.id}`)));
  details = Object.fromEntries(ds.map((d) => [d.id, d]));
  renderSwitchStatus();
  $('#nav-case-count').textContent = String(cases.filter(isActive).length);
}
function renderSwitchStatus() {
  const mode = statusData?.switchMode || 'SIMULATED-STUB';
  const live = mode === 'REAL-SWITCH';
  const unreachable = mode === 'SWITCH-UNREACHABLE';
  // BUG-3 (QA 2026-11-06): the mode is health-derived on the server
  // now, so an unreachable server shows SWITCH-UNREACHABLE here instead
  // of a false LIVE. Nothing in this function may claim "live" unless
  // the health probe succeeded.
  const ver = switchVersionText();
  const verText = ver ? `Console ${ver.console} / core ${ver.core}` : 'Console — / core —';
  const text = `${mode} — ${verText}`;
  $('#sidebar-switch').textContent = 'Switch: ' + text;
  const pill = $('#switch-pill');
  pill.textContent = '● ' + mode;
  pill.title = live
    ? `Live Switch server (core ${ver?.core || '—'}) — rooms are real Mattermost channels via the Switch bridge.`
    : unreachable
    ? 'Switch is configured but the server did not answer the health probe. Rooms and messages are NOT live right now.'
    : 'Simulated stub — not a live Switch connection. No real Mattermost room yet.';
  const drawerLabel = $('#drawer-sim-label');
  if (drawerLabel) {
    drawerLabel.textContent = live
      ? 'LIVE — real Switch room (Mattermost channel via the Switch bridge). Messages here are real.'
      : unreachable
      ? 'UNREACHABLE — Switch server configured but not responding. Messages here will not be delivered.'
      : 'SIMULATED — stub server, not Switch. Messages here are demo transcript only.';
    drawerLabel.classList.toggle('live-label', live);
    drawerLabel.classList.toggle('warn-label', unreachable);
  }
  const footerNote = $('#footer-switch-note');
  if (footerNote) {
    footerNote.textContent = live
      ? `Switch integration is LIVE — real switch-core ${ver?.core || '—'} + Mattermost via the Switch bridge (see docs/switch-live-integration.md).`
      : unreachable
      ? 'Switch integration is configured but the server is currently unreachable — the pill above shows SWITCH-UNREACHABLE until the health probe succeeds.'
      : `Switch integration is a labelled simulation until a real Switch server (${verText}) is connected.`;
  }
  // H6: recovery controls appear only while unreachable.
  const recheck = $('#switch-recheck');
  if (recheck) recheck.hidden = !unreachable;
  const note = $('#switch-note');
  if (note) {
    note.hidden = !unreachable;
    if (unreachable) note.textContent = 'Switch is unreachable — local case data and decisions still work; rooms and messages are unavailable until the connection recovers.';
  }
}

// ---------- shell: hash routing (H5) ----------
// Deep links are hash routes: #/cases, #/workflows, #/case/HAG-014 and
// #/case/HAG-014?tab=audit. The hash is the single source of truth for
// the view, so refresh, bookmark and Back all preserve it; the server
// still serves the SPA shell at / and /app/* only (no server change —
// the /cases path 404 is the old non-hash URL, not a deep link).
// NEW-1 (2026-11-06): a case route whose detail is not in the client
// cache (case created after boot) is fetched on demand by
// resolveCaseRoute instead of being dropped — the hash is still the
// source of truth, the server is the source of the detail.
const VIEWS = ['overview', 'cases', 'workflows', 'evidence', 'decisions', 'activity', 'settings', 'create'];
const CASE_TABS = ['overview', 'analysis', 'negotiation', 'evidence', 'audit', 'drafts'];
function hashFor(v, caseId, tab) {
  if (caseId) return `#/case/${encodeURIComponent(caseId)}${tab && tab !== 'overview' ? `?tab=${tab}` : ''}`;
  return `#/${v}`;
}
function parseHash() {
  const raw = location.hash.replace(/^#/, '');
  const [path, query] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  const params = new URLSearchParams(query || '');
  if (parts[0] === 'case' && parts[1]) {
    const tab = params.get('tab');
    return { caseId: decodeURIComponent(parts[1]), tab: CASE_TABS.includes(tab) ? tab : 'overview' };
  }
  if (parts.length === 1 && VIEWS.includes(parts[0])) return { view: parts[0] };
  if (!parts.length) return { view: 'overview' };
  return null;
}
// Resolve a case route, fetching the detail from the server when the
// client cache misses (case created after boot, or a bookmark/refresh
// in a stale tab). Never silently shows the wrong case: while the
// fetch is in flight the view is a loading panel; a 404 becomes a
// "case not found" panel; any other failure becomes an error panel
// with a retry button. A superseded fetch (Back/forward during the
// request) is discarded via routeSeq.
async function resolveCaseRoute(id, tab) {
  const seq = ++routeSeq;
  // GAP-2 staleness: the selected strategy is per-case — reset it when
  // opening a different case so the Submit button always submits the
  // strategy this case shows selected (its own approval/pending/default),
  // never a leftover selection from the previous case.
  if (id !== currentCaseId) selectedStrategy = null;
  // Drafts (§30): the selected draft and the share confirmation are
  // per-case view state too — reset them on a case change.
  if (id !== currentCaseId) { selectedDraftId = null; shareConfirmId = null; }
  currentCaseId = id; currentTab = tab || 'overview';
  $$('.nav-item').forEach((b) => { b.classList.remove('is-active'); b.removeAttribute('aria-current'); });
  if (details[id]) {
    routeState = null;
    // Drafts (§30): the cached detail renders immediately — load the
    // inbox first so the Drafts tab count is accurate on open.
    await loadDraftsFor(id);
    render(); $('#view').focus({ preventScroll: true }); return true;
  }
  routeState = { id, tab: currentTab, status: 'loading' };
  render();
  $('#view').focus({ preventScroll: true });
  try {
    const d = await api(`/api/cases/${encodeURIComponent(id)}`);
    if (seq !== routeSeq) return true; // superseded by a newer navigation
    details[id] = d;
    // Drafts (§30): fetch the inbox for this case alongside the detail
    // so the Drafts tab (and its open-draft count) is accurate on open.
    await loadDraftsFor(id);
    if (!cases.some((c) => c.id === id)) {
      cases.push(d);
      $('#nav-case-count').textContent = String(cases.filter(isActive).length);
    }
    routeState = null;
    render();
    $('#view').focus({ preventScroll: true });
  } catch (e) {
    if (seq !== routeSeq) return true;
    const notFound = /not found/i.test(e.message || '');
    routeState = { id, tab: currentTab, status: 'error', kind: notFound ? 'not-found' : 'load', message: notFound ? '' : (e.message || 'Request failed') };
    render();
    $('#view').focus({ preventScroll: true });
  }
  return true;
}
function renderRouteState() {
  // Loading / error panel for a case route whose detail is not in the
  // client cache yet. Rendered instead of any case content, so stale
  // content is never presented as the requested case.
  setBreadcrumb('');
  const s = routeState;
  if (s.status === 'loading') {
    $('#view').innerHTML = `<section class="panel" role="status"><h1>Loading case…</h1><p>Fetching <span class="num">${esc(s.id)}</span>…</p></section>`;
    return;
  }
  if (s.kind === 'not-found') {
    $('#view').innerHTML = `<section class="panel"><h1>Case not found</h1><p>No case with ID <span class="num">${esc(s.id)}</span> exists. It may have been deleted, or the link may be wrong.</p><p><button class="btn" id="route-back">← All cases</button></p></section>`;
  } else {
    $('#view').innerHTML = `<section class="panel"><h1>Could not load case</h1><p>Fetching <span class="num">${esc(s.id)}</span> failed: ${esc(s.message)}.</p><p><button class="btn" id="route-retry">Retry</button> <button class="ghost-btn" id="route-back">← All cases</button></p></section>`;
    $('#route-retry').addEventListener('click', () => resolveCaseRoute(s.id, s.tab));
  }
  $('#route-back').addEventListener('click', () => setView('cases'));
}
async function applyRoute(route) {
  if (!route) return false;
  if (route.caseId) return resolveCaseRoute(route.caseId, route.tab || 'overview');
  routeState = null; view = route.view; currentCaseId = null; currentTab = 'overview';
  $$('.nav-item').forEach((b) => {
    const on = b.dataset.view === view;
    b.classList.toggle('is-active', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  render();
  $('#view').focus({ preventScroll: true });
  return true;
}
function setView(v) {
  const target = hashFor(v, null, null);
  if (location.hash === target) {
    // Already on this route (e.g. re-clicking the active nav item):
    // render directly instead of waiting for a hashchange that won't fire.
    view = v; currentCaseId = null; currentTab = 'overview';
    $$('.nav-item').forEach((b) => {
      const on = b.dataset.view === v;
      b.classList.toggle('is-active', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    render();
    $('#view').focus({ preventScroll: true });
    return;
  }
  // State is applied by the hashchange handler — do not pre-set view
  // here, or its "already on this route" guard would swallow the event.
  location.hash = target;
}
function openCase(id, tab = 'overview') {
  // NEW-1: never bail silently on a cache miss — navigating sets the
  // hash and resolveCaseRoute fetches the detail on demand.
  const target = hashFor(null, id, tab);
  if (location.hash === target) {
    resolveCaseRoute(id, tab);
    return;
  }
  location.hash = target; // hashchange -> applyRoute
}
function backToDashboard() { setView('overview'); }
function setBreadcrumb(html) {
  const el = $('#breadcrumb');
  el.innerHTML = html;
  el.hidden = !html; // M1: no breadcrumb at all when it would duplicate the H1
}
// Keep the hash in step with in-place tab changes (replaceState: no new
// history entry — the tab is part of the case view, not a new page).
function syncCaseHash() {
  if (!currentCaseId) return;
  history.replaceState(null, '', hashFor(null, currentCaseId, currentTab));
}
window.addEventListener('hashchange', () => {
  const route = parseHash();
  if (!route) return;
  // Ignore the event when the hash already matches current state
  // (e.g. a tab sync that only changed the query).
  if (route.caseId) {
    if (route.caseId === currentCaseId && (route.tab || 'overview') === currentTab) return;
  } else if (!currentCaseId && route.view === view) return;
  applyRoute(route);
});
// STALENESS fix (2026-11-06): refresh the open case when the user
// returns to the tab or the window regains focus — see refreshOpenCase
// above. No interval polling.
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshOpenCase(); });
window.addEventListener('focus', refreshOpenCase);

// ---------- Switch status + re-probe (H6) ----------
// When Switch is unreachable there is a "Recheck connection" button
// beside the pill and a line under the topbar stating what still works
// (local case data and decisions) vs what doesn't (rooms/messages).
// Recovery no longer silently requires a full reload.
async function recheckSwitch() {
  const btn = $('#switch-recheck');
  if (btn) { btn.disabled = true; btn.textContent = 'Checking…'; }
  try {
    statusData = await api('/api/status');
    renderSwitchStatus();
    render();
  } catch (e) {
    renderSwitchStatus();
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Recheck connection'; }
  }
}

function render() {
  if (currentCaseId && details[currentCaseId]) { renderCase(); return; }
  // NEW-1: a case route whose detail is loading or failed to load
  // shows its own panel — never the dashboard, never a stale case.
  if (currentCaseId && routeState && routeState.id === currentCaseId) { renderRouteState(); return; }
  if (currentCaseId) { currentCaseId = null; }
  ({ overview: renderDashboard, cases: renderCasesView, workflows: renderWorkflows,
     evidence: renderEvidenceView, decisions: renderDecisionsView, create: renderCreateWizard,
     activity: renderActivityView, settings: renderSettingsView }[view] || renderDashboard)();
}

// ---------- dashboard ----------
function kpiData() {
  // M4: QA copies are excluded from every headline metric — HAG-QA is
  // a test copy of the HAG-014 negotiation, so counting it would double
  // the extra cost ($76.80 -> $153.60) and inflate the case counts.
  const real = cases.filter((c) => !isQaCopy(c));
  const realDetails = Object.values(details).filter((d) => !isQaCopy(d));
  const active = real.filter(isActive).length;
  const awaiting = real.filter((c) => c.state === 'AWAITING_APPROVAL').length;
  const extraMonth = realDetails
    .filter((d) => d.workflow === 'HAGGLE' && d.analysis)
    .reduce((s, d) => s + d.analysis.monthlyExtraCost, 0);
  const weekAgo = Date.now() - 7 * 24 * 3600 * 1000;
  const decided = new Set();
  for (const d of realDetails) {
    if (d.approval?.approvedAt && new Date(d.approval.approvedAt).getTime() >= weekAgo) decided.add(d.id);
    for (const a of (d.audit || [])) {
      if (/->APPROVED$/.test(a.event) && new Date(a.at).getTime() >= weekAgo) decided.add(d.id);
    }
  }
  return { active, awaiting, extraMonth, decided: decided.size, qaExcluded: cases.length - real.length };
}
function filteredCases() {
  const q = norm(searchQuery.trim());
  if (!q) return cases;
  return cases.filter((c) => matchesQuery([c.id, c.title, c.workflow, counterparty(c), c.state].join(' '), q));
}
// The dashboard search filters every panel on the page (H2), not just
// the table: the attention list and the activity feed use the same
// normalised query, so the "Filtered by …" caption never contradicts
// a panel below it.
function filteredNeeds() {
  const q = norm(searchQuery.trim());
  return cases.filter((c) => (c.state === 'AWAITING_APPROVAL' || c.state === 'DISCUSSION')
    && matchesQuery([c.id, c.title, c.state].join(' '), q));
}
function filteredActivity() {
  const q = norm(searchQuery.trim());
  return activityFeed().filter((a) => matchesQuery(a.text, q));
}
function casesTableRows(list) {
  return list.map((c) => {
    const d = details[c.id] || c;
    const impact = d.workflow === 'HAGGLE' && d.analysis ? money(d.analysis.monthlyExtraCost) + '/mo' : '—';
    const owner = (d.participants || []).find((p) => p.role === 'owner' || p.role === 'host')?.name || '—';
    // UPDATED column dropped (M5): no created/seeded timestamp exists in
    // the data model, so the column showed "—" for every seeded row and
    // only filled after a transition. Inventing a time would fabricate
    // provenance; the audit trail on each case carries real timestamps.
    // L2: clickable rows expose their action to assistive tech.
    // §31.3 (axe): the row used to carry an aria-label override,
    // which failed WCAG 2.5.3 (label-content-name-mismatch) because
    // it did not contain all the row's visible text. The name now
    // comes from the row's own visible content (case id + title +
    // workflow + …), which is both complete and accurate.
    return `<tr class="clickable" data-open="${esc(c.id)}" tabindex="0" role="button">
      <td><span class="num">${esc(c.id)}</span><br><span class="muted small">${esc(c.title)}</span></td>
      <td>${esc(c.workflow)}</td><td>${esc(counterparty(c))}</td>
      <td class="num">${impact}</td><td>${statePill(c.state)}</td>
      <td class="col-owner">${esc(owner)}</td></tr>`;
  }).join('');
}
function bindCaseRows(root) {
  // Case links (data-case anchors rendered inside feed/decisions text)
  // open in place instead of reloading the page.
  $$('a[data-case]', root).forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openCase(a.dataset.case); }));
  $$('[data-open]', root).forEach((row) => {
    // Rows are keyboard-operable: the Enter/Space handler below only
    // fires when the row can receive focus (QA 2026-11-06 — Workflows
    // and Evidence rows were mouse-only).
    row.tabIndex = 0;
    row.addEventListener('click', () => openCase(row.dataset.open));
    row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openCase(row.dataset.open); } });
  });
}
function renderDashboard() {
  // M1: the breadcrumb duplicated the H1 ("Overview" twice). Top-level
  // views carry no breadcrumb; the case workspace keeps its "Cases / …"
  // parent crumb, which does not duplicate its H1.
  setBreadcrumb('');
  const k = kpiData();
  const needs = filteredNeeds();
  const awaiting = needs.filter((c) => c.state === 'AWAITING_APPROVAL');
  const discussing = needs.filter((c) => c.state === 'DISCUSSION');
  const activity = filteredActivity().slice(0, 6);
  const needsRows = (list, cls = '') => list.map((c) => {
    const d = details[c.id] || c;
    // M14: the discussion sub-text is per workflow — a HAGGLE case
    // has strategies to review, a CORRECTION case has claims.
    const discussSub = c.workflow === 'HAGGLE' ? 'Discussion open — review the strategies'
      : c.workflow === 'CORRECTION' ? 'Discussion open — review the claims'
      : 'Discussion open — review the versions and vote';
    const need = c.state === 'AWAITING_APPROVAL'
      ? `Approve ${esc(d.pendingApproval?.terms || 'pending terms')}`
      : discussSub;
    return `<div class="decision-row${cls ? ' ' + cls : ''}"><div><div class="dr-title"><span class="num">${esc(c.id)}</span> — ${esc(c.title)}</div>
      <div class="dr-sub">${need}</div></div>
      <button class="ghost-btn btn-sm" data-open="${esc(c.id)}">${c.state === 'AWAITING_APPROVAL' ? 'Review &amp; approve' : 'Open'}</button></div>`;
  }).join('');
  $('#view').innerHTML = `
    <h1 class="section-title">Overview</h1>
    <p class="section-sub">One shared decision engine across HAGGLE, COURT and CORRECTION. Humans approve; the engine proposes, calculates and investigates.</p>
    <p><button class="btn" id="new-case-btn">+ New supplier case</button> <button class="ghost-btn" id="new-court-btn">+ New recipe court</button> <button class="ghost-btn" id="new-correction-btn">+ New correction case</button></p>
    <div class="kpis" role="group" aria-label="Key figures">
      <div class="kpi"><small>Active cases</small><b>${k.active}</b><div class="kpi-note">${cases.length} total cases${k.qaExcluded ? ` · ${k.qaExcluded} QA ${k.qaExcluded === 1 ? 'copy' : 'copies'} excluded` : ''}</div></div>
      <div class="kpi${k.awaiting > 0 ? ' kpi-attention' : ''}"><small>Awaiting approval</small><b>${k.awaiting}</b><div class="kpi-note">human decision required</div></div>
      <div class="kpi"><small>Extra cost this month</small><b>${money(k.extraMonth)}</b><div class="kpi-note">HAGGLE cases, deterministic${k.qaExcluded ? ' · QA copies excluded' : ''}</div></div>
      <div class="kpi"><small>Decisions this week</small><b>${k.decided}</b><div class="kpi-note">approved in the last 7 days</div></div>
    </div>
    <section class="panel" aria-labelledby="needs-h">
      <h2 id="needs-h">Needs your attention</h2>
      ${needs.length ? `
        ${awaiting.length ? `<h3>Awaiting your approval</h3>${needsRows(awaiting, 'decision-attention')}` : ''}
        ${discussing.length ? `<h3>Open discussions</h3>${needsRows(discussing)}` : ''}`
        : `<p class="empty">${searchQuery ? `No attention items match “${esc(searchQuery)}”.` : 'Nothing needs a human decision right now.'}</p>`}
    </section>
    <section class="panel" aria-labelledby="cases-h">
      <h2 id="cases-h">All cases</h2>
      <div class="table-wrap"><table>
        <caption>${searchQuery ? `Filtered by “${esc(searchQuery)}” — cases, attention items and activity on this page.` : 'Click a row to open the case workspace.'}</caption>
        <thead><tr><th scope="col">Case</th><th scope="col">Workflow</th><th scope="col">Counterparty</th>
        <th scope="col" class="num">Impact</th><th scope="col">Stage</th><th scope="col" class="col-owner">Owner</th></tr></thead>
        <tbody>${casesTableRows(filteredCases()) || `<tr><td colspan="6" class="empty">No cases match “${esc(searchQuery)}”.</td></tr>`}</tbody>
      </table></div>
    </section>
    <section class="panel" aria-labelledby="act-h">
      <h2 id="act-h">Recent agent activity</h2>
      ${activity.length ? activity.map((a) => `<div class="activity-item">${activityItemHtml(a)}</div>`).join('') : `<p class="empty">${searchQuery ? `No activity matches “${esc(searchQuery)}”.` : 'No agent activity recorded yet in this demo session.'}</p>`}
      <p class="small muted mt-8">Derived from case records (proposals, approvals, audit events) — not a live feed.</p>
    </section>`;
  $('#new-case-btn').addEventListener('click', openWizard);
  $('#new-court-btn').addEventListener('click', () => openSimpleCreate('COURT'));
  $('#new-correction-btn').addEventListener('click', () => openSimpleCreate('CORRECTION'));
  bindCaseRows($('#view'));
}
function activityFeed() {
  const items = [];
  for (const d of Object.values(details)) {
    for (const a of (d.audit || [])) {
      // M6/M9: the feed used to render audit events verbatim —
      // "Facilitator Agent — room-message" with no message text, and
      // "Mara (owner) — state:AWAITING_APPROVAL->APPROVED" as raw enums.
      // Room-message events now carry the message excerpt (looked up in
      // the case's messages by event id); one with no displayable
      // content is omitted instead of rendered as an empty row.
      // Claim-status changes carry the claim and its new status.
      if (a.event === 'room-message') {
        const msg = (d.messages || []).find((m) => m.eventId === a.eventId || m.id === a.eventId || m.id === a.id);
        if (!msg || !String(msg.text || '').trim()) continue;
        const excerpt = msg.text.length > 160 ? msg.text.slice(0, 160) + '…' : msg.text;
        items.push({ at: a.at, caseId: d.id, text: `${a.actor} posted in ${d.switchRoom || 'the room'} on ${d.id}: “${excerpt}”` });
      } else if (/^state:/.test(a.event)) {
        const m = /^state:(\w+)->(\w+)$/.exec(a.event);
        items.push({ at: a.at, caseId: d.id, text: m ? `${a.actor} moved ${d.id} from ${prettyState(m[1])} to ${prettyState(m[2])}` : `${a.actor} — ${a.event}` });
      } else if (a.event === 'claim-status') {
        // §31.2: audit events record the stable claim id, but old
        // events carry the legacy positional id — resolve either.
        const claim = (d.claims || []).find((cl) => cl.id === a.claim || cl.legacyId === a.claim);
        const challenge = claim?.guestChallenge?.text ? ` — guest challenge: “${claim.guestChallenge.text}”` : '';
        items.push({ at: a.at, caseId: d.id, text: a.claim && a.status ? `${a.actor} changed claim ${a.claim} on ${d.id} to ${a.status}${challenge}` : `${a.actor} changed a claim's status on ${d.id}` });
      } else {
        items.push({ at: a.at, caseId: d.id, text: `${a.actor} — ${a.event}` });
      }
    }
    for (const p of (d.proposals || [])) items.push({ at: null, caseId: d.id, text: `${p.by} submitted ${p.kind === 'counter-offer' ? 'a counter-offer' : 'a proposal'} on ${d.id}: ${p.text}` });
    if (d.pendingApproval) items.push({ at: null, caseId: d.id, text: `${d.pendingApproval.requestedBy} requested approval on ${d.id}: ${d.pendingApproval.terms}` });
  }
  return items.sort((a, b) => {
    if (a.at && b.at) return new Date(b.at) - new Date(a.at);
    return a.at ? -1 : 1;
  });
}
// Render a feed item's text with its case id as a real link (M9).
function activityItemHtml(a, withTime = true) {
  const linked = a.caseId ? esc(a.text).replace(new RegExp(esc(a.caseId).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), `<a href="?case=${esc(a.caseId)}" data-case="${esc(a.caseId)}">${esc(a.caseId)}</a>`) : esc(a.text);
  return `${withTime && a.at ? `<span class="ai-time">${fmtTime(a.at)}</span>` : ''}${linked}`;
}

// ---------- secondary views ----------
function renderCasesView() {
  setBreadcrumb('');
  // M2: this page used to duplicate the dashboard table exactly. It
  // now has its own value — status filter chips over the same list.
  const chips = [['All', 'All'], ['AWAITING_APPROVAL', 'Awaiting approval'], ['DISCUSSION', 'Discussion'], ['COMPLETED', 'Completed']];
  const list = filteredCases().filter((c) => casesStatusFilter === 'All' || c.state === casesStatusFilter);
  $('#view').innerHTML = `
    <h1 class="section-title">Active Cases</h1>
    <p class="section-sub">${cases.filter(isActive).length} active of ${cases.length} total. Click a row to open the case workspace.</p>
    <p><button class="btn" id="new-case-btn">+ New supplier case</button> <button class="ghost-btn" id="new-court-btn">+ New recipe court</button> <button class="ghost-btn" id="new-correction-btn">+ New correction case</button></p>
    <div class="filter-row" role="group" aria-label="Filter cases by stage">
      ${chips.map(([v, label]) => `<button class="ghost-btn btn-sm ${casesStatusFilter === v ? 'is-active' : ''}" data-cases-filter="${v}" aria-pressed="${casesStatusFilter === v}">${label}</button>`).join('')}
    </div>
    <section class="panel"><div class="table-wrap"><table>
      <caption>${list.length} case${list.length === 1 ? '' : 's'}${casesStatusFilter === 'All' ? '' : ` — stage ${prettyState(casesStatusFilter)}`}${searchQuery ? ` · filtered by “${esc(searchQuery)}”` : ''}.</caption>
      <thead><tr><th scope="col">Case</th><th scope="col">Workflow</th><th scope="col">Counterparty</th>
      <th scope="col" class="num">Impact</th><th scope="col">Stage</th><th scope="col" class="col-owner">Owner</th></tr></thead>
      <tbody>${casesTableRows(list) || `<tr><td colspan="6" class="empty">No cases match.</td></tr>`}</tbody>
    </table></div></section>`;
  $('#new-case-btn').addEventListener('click', openWizard);
  $('#new-court-btn').addEventListener('click', () => openSimpleCreate('COURT'));
  $('#new-correction-btn').addEventListener('click', () => openSimpleCreate('CORRECTION'));
  $$('[data-cases-filter]', $('#view')).forEach((b) => b.addEventListener('click', () => { casesStatusFilter = b.dataset.casesFilter; renderCasesView(); }));
  bindCaseRows($('#view'));
}
function renderWorkflows() {
  setBreadcrumb('');
  // M7: "configurable" is dropped — no configuration exists. Each demo
  // case is now a link to its case, and the demo case's current stage
  // is highlighted inside its chain.
  const stagesOf = (chain) => chain.split(' → ').map((s) => s.trim());
  const rows = [
    ['HAGGLE', 'Margin-aware supplier negotiation', 'Draft → Intake → Investigating → Discussion → Proposal → Awaiting approval → Approved → Completed', 'HAG-014', 'Negotiation · Financial analysis'],
    ['COURT', 'Blind recipe testing and adjudication', 'Intake → Investigating → Discussion → Proposal → Approved', 'CRT-007', 'Facilitation'],
    ['CORRECTION', 'Evidence-backed factual correction', 'Intake → Investigating → Discussion → Proposal → Approved', 'COR-003', 'Verification'],
  ];
  $('#view').innerHTML = `
    <h1 class="section-title">Workflows</h1>
    <p class="section-sub">Three workflows on one shared decision engine. Same states, same approval gate, same audit trail.</p>
    <section class="panel"><div class="table-wrap"><table>
      <caption>Workflow templates and their demo cases. The highlighted stage is where the demo case sits now.</caption>
      <thead><tr><th scope="col">Workflow</th><th scope="col">Purpose</th><th scope="col">Stages</th><th scope="col">Demo case</th><th scope="col">Roles</th></tr></thead>
      <tbody>${rows.map((r) => {
        const demo = cases.find((c) => c.id === r[3]) || details[r[3]];
        const current = demo ? prettyState(demo.state) : null;
        const chain = stagesOf(r[2]).map((s) => s === current ? `<strong class="stage-current" aria-current="true">${esc(s)}</strong>` : esc(s)).join(' → ');
        // AXE-1 (2026-11-06): this row carries an inner demo-case link,
        // so it must NOT also carry role="button" — a link inside a
        // button-role row is a nested-interactive axe violation. The row
        // stays clickable (bindCaseRows: click + Enter/Space) and the
        // link is the accessible control; other clickable rows without
        // inner links keep role="button" (L2).
        return `<tr class="clickable" data-open="${r[3]}"><td><strong>${r[0]}</strong></td><td>${r[1]}</td><td>${chain}</td><td class="num"><a href="?case=${r[3]}" data-case="${r[3]}">${r[3]}</a></td><td>${r[4]}</td></tr>`;
      }).join('')}</tbody>
    </table></div></section>`;
  bindCaseRows($('#view'));
}
function allEvidence() {
  const out = [];
  for (const d of Object.values(details)) for (const e of (d.evidence || [])) out.push({ ...e, caseId: d.id, caseTitle: d.title });
  return out;
}
function renderEvidenceView() {
  setBreadcrumb('');
  const items = allEvidence().filter((e) => evidenceFilter === 'All' || e.status === evidenceFilter);
  const filters = ['All', 'Verified', 'Unverified', 'Disputed'];
  $('#view').innerHTML = `
    <h1 class="section-title">Evidence</h1>
    <p class="section-sub">Every claim cites numbered evidence with provenance. No evidence without a source.</p>
    <div class="filter-row" role="group" aria-label="Filter evidence by status">
      ${filters.map((f) => `<button class="ghost-btn btn-sm ${evidenceFilter === f ? 'is-active' : ''}" data-filter="${f}" aria-pressed="${evidenceFilter === f}">${f}</button>`).join('')}
    </div>
    <section class="panel"><div class="table-wrap"><table>
      <caption>${items.length} item${items.length === 1 ? '' : 's'}${evidenceFilter === 'All' ? '' : ` — status ${evidenceFilter}`}.</caption>
      <thead><tr><th scope="col">ID</th><th scope="col">Type</th><th scope="col">Source</th><th scope="col">Case</th><th scope="col">Status</th><th scope="col">Note</th></tr></thead>
      <tbody>${items.map((e) => `<tr class="clickable" data-open="${e.caseId}" role="button"><td><span class="tag-ev">[${esc(e.caseId)} · ${esc(e.id)}]</span></td><td>${esc(e.type)}</td><td>${esc(e.source)}</td><td class="num">${esc(e.caseId)}<br><span class="muted small">${esc(e.caseTitle)}</span></td><td>${esc(e.status)}</td><td class="muted">${esc(e.note || '')}</td></tr>`).join('') || `<tr><td colspan="6" class="empty">No evidence with status ${esc(evidenceFilter)}.</td></tr>`}</tbody>
    </table></div></section>`;
  $$('[data-filter]', $('#view')).forEach((b) => b.addEventListener('click', () => { evidenceFilter = b.dataset.filter; renderEvidenceView(); }));
  bindCaseRows($('#view'));
}
function renderDecisionsView() {
  setBreadcrumb('');
  const pending = cases.filter((c) => (details[c.id] || c).pendingApproval);
  const decided = cases.filter((c) => (details[c.id] || c).approval);
  $('#view').innerHTML = `
    <h1 class="section-title">Decisions</h1>
    <p class="section-sub">Approvals are human-only and recorded as a signed sentence in the audit trail.</p>
    <section class="panel" aria-labelledby="pend-h"><h2 id="pend-h">Awaiting approval</h2>
      ${pending.length ? pending.map((c) => { const d = details[c.id]; return `<div class="decision-row"><div><div class="dr-title"><span class="num">${esc(c.id)}</span> — ${esc(c.title)}</div><div class="dr-sub">${esc(d.pendingApproval.terms)} · requested by ${esc(d.pendingApproval.requestedBy)}</div></div><button class="ghost-btn btn-sm" data-open="${esc(c.id)}">Review &amp; approve</button></div>`; }).join('') : '<p class="empty">No pending approvals.</p><p class="small muted">Approvals are requested from a case workspace — open a case in Awaiting approval.</p>'}
    </section>
    <section class="panel" aria-labelledby="dec-h"><h2 id="dec-h">Decided</h2>
      ${decided.length ? decided.map((c) => { const d = details[c.id]; const a = d.approval; return `<div class="decision-sentence">“I approve ${esc(a.terms)}.” — ${esc(a.approvedBy)}, ${fmtDateTime(a.approvedAt)} · case <a href="?case=${esc(c.id)}" data-case="${esc(c.id)}"><span class="num">${esc(c.id)}</span></a></div>`; }).join('') : '<p class="empty">No decisions recorded yet. Approve HAG-014 to see the signed sentence here.</p>'}
    </section>`;
  bindCaseRows($('#view'));
}
function renderActivityView() {
  setBreadcrumb('');
  const items = activityFeed().filter((a) => activityCaseFilter === 'All' || a.caseId === activityCaseFilter);
  $('#view').innerHTML = `
    <h1 class="section-title">Activity</h1>
    <p class="section-sub">Audit trail across all cases. Every state change, proposal and room message is logged.</p>
    <div class="filter-row" role="group" aria-label="Filter activity by case">
      <button class="ghost-btn btn-sm ${activityCaseFilter === 'All' ? 'is-active' : ''}" data-activity-filter="All" aria-pressed="${activityCaseFilter === 'All'}">All cases</button>
      ${cases.map((c) => `<button class="ghost-btn btn-sm ${activityCaseFilter === c.id ? 'is-active' : ''}" data-activity-filter="${esc(c.id)}" aria-pressed="${activityCaseFilter === c.id}">${esc(c.id)}</button>`).join('')}
    </div>
    <section class="panel"><h2>All activity</h2>
      ${items.length ? `<ol class="audit-list">${items.map((a) => `<li>${a.at ? `<span class="au-time">${fmtDateTime(a.at)}</span>` : '<span class="au-time">date not recorded</span>'}${activityItemHtml(a, false)}</li>`).join('')}</ol>` : '<p class="empty">No activity recorded yet.</p>'}
    </section>`;
  $$('[data-activity-filter]', $('#view')).forEach((b) => b.addEventListener('click', () => { activityCaseFilter = b.dataset.activityFilter; renderActivityView(); }));
  bindCaseRows($('#view'));
}
function renderSettingsView() {
  setBreadcrumb('');
  // M11: this was labelled "Settings" but is a status readout with no
  // controls — renamed to Environment. Health is plain words (the raw
  // error stays in a title attribute); Switch versions come from
  // /api/status, not hardcoded client text. L1: the demo identity is
  // labelled here as fixed, with no sign-in.
  const ver = switchVersionText();
  const sh = statusData?.switchHealth;
  const health = !sh ? { text: '—', title: '' }
    : sh.ok === false ? { text: 'Server did not answer the health check', title: sh.error || 'health probe failed' }
    : sh.status !== undefined ? { text: String(sh.status), title: sh.note || '' }
    : sh.note ? { text: sh.note, title: '' } : { text: '—', title: '' };
  $('#view').innerHTML = `
    <h1 class="section-title">Environment</h1>
    <p class="section-sub">Environment and integration status for this workspace.</p>
    <section class="panel"><h2>Integration status</h2>
      <dl class="kv">
        <dt>Switch mode</dt><dd>${esc(statusData?.switchMode || '—')}</dd>
        <dt>Switch Console / core</dt><dd>${ver ? `${esc(ver.console)} / ${esc(ver.core)}` : '—'}</dd>
        <dt>Switch health</dt><dd${health.title ? ` title="${esc(health.title)}"` : ''}>${esc(health.text)}</dd>
        <dt>Cases in workspace</dt><dd>${cases.length}</dd>
        <dt>Demo data</dt><dd>Fictional — labelled throughout</dd>
        <dt>Identity</dt><dd>Session identity — Mara (owner). The server issues a session on load and the actor comes from that session. This is a demo limitation, not production authorization.</dd>
      </dl>
      <p class="small muted mt-10">Point this app at a real Switch server by setting SWITCH_BASE_URL and a real agent key; the stub is used only while SWITCH_BASE_URL is unset. Keyboard: ⌘K / Ctrl+K focuses search.</p>
    </section>`;
}

// ---------- guided HAGGLE case creation wizard ----------
function openWizard() {
  simpleCreate = null;
  wizard = newWizard();
  setView('create');
}
function cancelWizard() { wizard = null; simpleCreate = null; setView('overview'); }
// COURT / CORRECTION creation — one honest form each, posting to the
// same POST /api/cases the HAGGLE wizard uses (workflow field picks
// the validator). Nothing is seeded or faked: readers, versions,
// transcript and evidence are exactly what the user typed, and filed
// evidence starts Unverified on the server.
function openSimpleCreate(workflow) {
  wizard = null;
  simpleCreate = { workflow, error: null, creating: false };
  setView('create');
}
function parseIngredients(text) {
  const out = {};
  for (const line of String(text || '').split('\n')) {
    const m = line.match(/^\s*([^:]+):\s*(.+)$/);
    if (m) out[m[1].trim()] = m[2].trim();
  }
  return out;
}
function renderSimpleCreate() {
  const court = simpleCreate.workflow === 'COURT';
  setBreadcrumb('');
  const fields = court ? `
      <label class="field-full">Case title <input type="text" id="sc-title" required placeholder="e.g. Grandma's biryani — which version is canonical?" autocomplete="off"></label>
      <label class="field-full">Blind readers — comma-separated names <input type="text" id="sc-readers" required placeholder="e.g. Reader A, Reader B, Reader C" autocomplete="off"></label>
      <label>Version 1 author <input type="text" id="sc-author1" required placeholder="e.g. Amma" autocomplete="off"></label>
      <label>Version 2 author <input type="text" id="sc-author2" required placeholder="e.g. Khala" autocomplete="off"></label>
      <label class="field-full">Version 1 ingredients — one per line, “name: amount” <textarea id="sc-ingredients1" rows="3" required placeholder="salt: a pinch&#10;fat: ghee"></textarea></label>
      <label class="field-full">Version 2 ingredients — one per line, “name: amount” <textarea id="sc-ingredients2" rows="3" required placeholder="salt: 1 tsp&#10;fat: mustard oil"></textarea></label>
      <p class="small muted field-full">Versions become coded samples (S1, S2). The mapping stays blind until every reader has rated every sample. More versions can be added in the case before the first rating.</p>`
    : `
      <label class="field-full">Case title <input type="text" id="sc-title" required placeholder="e.g. Episode 4 — interview correction review" autocomplete="off"></label>
      <label>Guest name <input type="text" id="sc-guest" required placeholder="e.g. Dr Rahman" autocomplete="off"></label>
      <label>Host name (optional) <input type="text" id="sc-host" placeholder="Host" autocomplete="off"></label>
      <label class="field-full">Transcript — the guest's words, preserved verbatim <textarea id="sc-transcript" rows="5" required placeholder="Paste the transcript sentences to review…"></textarea></label>
      <label>Evidence source (optional) <input type="text" id="sc-evidence-source" placeholder="e.g. Lab page URL or paper title" autocomplete="off"></label>
      <label>Evidence note (optional) <input type="text" id="sc-evidence-note" placeholder="What the source says" autocomplete="off"></label>
      <p class="small muted field-full">Claims are extracted by rule (numbers, years, titles, verifiable verbs) — this is not independent fact-checking. Evidence you file starts Unverified; a human verifies it in the Evidence tab.</p>`;
  $('#view').innerHTML = `
    <h1 class="section-title">New ${court ? 'recipe court' : 'correction'} case</h1>
    <p class="section-sub">${court ? 'COURT — compare competing recipe versions through coded blind ratings; a human adopts the canonical version.' : 'CORRECTION — organise transcript claims against supplied evidence; a human decides each claim.'} Nothing is saved until you press “Create case”.</p>
    <section class="panel" aria-labelledby="sc-h">
      <h2 id="sc-h">${court ? 'COURT' : 'CORRECTION'} case details</h2>
      <form class="rating-form" id="simple-create-form" novalidate>
        ${fields}
        ${simpleCreate.error ? `<p class="inline-error field-full" role="alert">${esc(simpleCreate.error)}</p>` : ''}
        <p class="field-full"><button class="btn" type="submit" id="sc-create" ${simpleCreate.creating ? 'disabled' : ''}>Create case</button>
        <button class="ghost-btn" type="button" id="sc-cancel">Cancel</button></p>
      </form>
    </section>`;
  $('#sc-cancel').addEventListener('click', cancelWizard);
  $('#simple-create-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const val = (id) => ($('#' + id)?.value || '').trim();
    let payload;
    if (court) {
      payload = {
        workflow: 'COURT', title: val('sc-title'), readers: val('sc-readers'),
        versions: [
          { author: val('sc-author1'), ingredients: parseIngredients(val('sc-ingredients1')) },
          { author: val('sc-author2'), ingredients: parseIngredients(val('sc-ingredients2')) },
        ],
      };
    } else {
      payload = { workflow: 'CORRECTION', title: val('sc-title'), guestName: val('sc-guest'), hostName: val('sc-host'), transcript: val('sc-transcript') };
      if (val('sc-evidence-source')) payload.evidence = [{ source: val('sc-evidence-source'), note: val('sc-evidence-note') }];
    }
    const sc = simpleCreate;
    sc.creating = true; sc.error = null;
    try {
      const created = await api('/api/cases', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (simpleCreate !== sc) return;
      cases.push(created);
      // No details[] cache entry: the create response is the blind/
      // summary view, so openCase fetches the full detail (conflicts,
      // claims) from the server instead of rendering a partial case.
      $('#nav-case-count').textContent = String(cases.filter(isActive).length);
      simpleCreate = null;
      openCase(created.id);
    } catch (err) {
      if (simpleCreate !== sc) return;
      sc.creating = false; sc.error = err.message;
      renderSimpleCreate();
    }
  });
}
function wizardFieldError(field) {
  const msg = wizard.errors[field];
  return msg ? `<span class="inline-error" role="alert">${esc(msg)}</span>` : '';
}
function wizardStepFields() {
  const v = wizard.values;
  const num = (id, label, val, extra = '') => `<label>${esc(label)} <input type="number" step="any" min="0" id="wz-${id}" value="${esc(val)}" ${extra}>${wizardFieldError(id)}</label>`;
  if (wizard.step === 1) return `
    <label>Supplier <input type="text" id="wz-supplier" value="${esc(v.supplier)}" placeholder="e.g. DairyCo" autocomplete="off">${wizardFieldError('supplier')}</label>
    <label>Ingredient <input type="text" id="wz-ingredient" value="${esc(v.ingredient)}" placeholder="e.g. heavy cream" autocomplete="off">${wizardFieldError('ingredient')}</label>
    <label>Recipe (optional) <input type="text" id="wz-recipe" value="${esc(v.recipe)}" placeholder="e.g. Alfredo" autocomplete="off">${wizardFieldError('recipe')}</label>`;
  if (wizard.step === 2) return `
    <p class="small muted">Price is per the unit you pick below — and the quantity is that same unit in one serving. If your supplier quotes per kg, pick kg; the quantity is then kg per serving.</p>
    ${num('oldPrice', 'Old price ($)', v.oldPrice)}
    ${num('newPrice', 'New price ($)', v.newPrice)}
    <label>Unit <select id="wz-unit">${WIZARD_UNITS.map((u) => `<option value="${esc(u)}" ${v.unit === u ? 'selected' : ''}>${esc(u)}</option>`).join('')}</select>${wizardFieldError('unit')}</label>
    ${num('qtyPerServing', 'Quantity per serving', v.qtyPerServing)}
    <p class="small muted">Example: 6 fl oz, 0.15 kg or 150 g of cream in one serving — not 5 kg. If the quantity looks large, check the unit first.</p>`;
  if (wizard.step === 3) return `
    ${num('menuPrice', 'Menu price ($)', v.menuPrice)}
    ${num('otherIngredientsCostPerServing', 'Other ingredient costs per serving ($)', v.otherIngredientsCostPerServing)}
    ${num('monthlySales', 'Monthly volume (servings)', v.monthlySales, 'step="1"')}
    ${num('targetFoodCostPct', 'Target food cost (%)', v.targetFoodCostPct)}`;
  if (wizard.step === 4) return `
    ${num('targetPrice', 'Target price ($)', v.targetPrice)}
    ${num('maxApprovedPrice', 'Max approved price ($)', v.maxApprovedPrice)}
    <p class="small muted">Walk away above <strong>${v.maxApprovedPrice !== '' && Number.isFinite(Number(v.maxApprovedPrice)) ? money(Number(v.maxApprovedPrice)) : '—'}</strong> — the owner will not pay more than the max approved price.</p>`;
  return wizardReviewStep();
}
function wizardReviewStep() {
  const v = wizard.values;
  const a = wizard.preview?.analysis;
  const strategies = wizard.preview?.strategies || [];
  let body = '';
  if (wizard.previewLoading) {
    body = '<p>Calculating the preview — food cost, margin and strategies…</p>';
  } else if (wizard.previewError) {
    // The server names the offending field; point the user at its step.
    const field = Object.keys(WIZARD_FIELD_STEP).find((f) => new RegExp(`\\b${f}\\b`).test(wizard.previewError));
    const step = field ? WIZARD_FIELD_STEP[field] : null;
    body = `<p class="inline-error" role="alert">${esc(wizard.previewError)}</p>
      ${step ? `<p><button class="ghost-btn btn-sm" type="button" id="wz-fix-step">Go to step ${step} to fix it</button></p>` : ''}`;
  } else if (a) {
    body = `
    <h3>Calculation — deterministic, no LLM maths</h3>
    <dl class="kv">
      <dt>Cream / serving</dt><dd>${money(a.oldCreamCostPerServing)} → ${money(a.newCreamCostPerServing)}</dd>
      <dt>Extra cost</dt><dd>${signedMoney(a.costDiffPerServing)} / serving · ${money(a.monthlyExtraCost)} / month · ${money(a.annualExtraCost)} / year</dd>
      <dt>Food cost</dt><dd>${pct(a.oldFoodCostPct)} → ${pct(a.newFoodCostPct)} (target ${esc(String(v.targetFoodCostPct))}%)</dd>
      <dt>Gross margin</dt><dd>${pct(a.oldGrossMarginPct)} → ${pct(a.newGrossMarginPct)}</dd>
      <dt>Max sustainable price</dt><dd>${money(a.maxSustainableUnitPrice)} / ${esc(v.unit)}</dd>
    </dl>
    <h3>Assumptions</h3>
    <p class="small">${esc(v.qtyPerServing)} ${esc(v.unit)} per serving · other ingredients ${money(Number(v.otherIngredientsCostPerServing))} · menu ${money(Number(v.menuPrice))} · ${esc(v.monthlySales)} servings/month · target ${esc(v.targetPrice)} / max ${money(Number(v.maxApprovedPrice))} — walk away above ${money(Number(v.maxApprovedPrice))}</p>
    <h3>Strategies</h3>
    <div class="table-wrap"><table>
      <caption>Strategies priced by the deterministic engine.</caption>
      <thead><tr><th scope="col">Option</th><th scope="col" class="num">Price</th><th scope="col" class="num">Food cost</th><th scope="col" class="num">Monthly impact</th></tr></thead>
      <tbody>${strategies.map((s) => `<tr><td><strong>${esc(s.name)}</strong><br><span class="muted small">${esc(s.detail || '')}</span></td><td class="num">${money(s.unitPrice)}</td><td class="num">${pct(s.foodCostPct)}</td><td class="num">${s.extraVsOldPerMonth >= 0 ? '+' : ''}${money(s.extraVsOldPerMonth)}</td></tr>`).join('')}</tbody>
    </table></div>`;
    // Plausibility warnings (2026-11-06): shown, never silently fixed.
    // The owner ticks the checkbox to confirm; a legitimate loss-making
    // case can still be created.
    const warnings = haggleInputWarnings(v, a);
    if (warnings.length) {
      body += `
    <div class="warn-box" role="alert">
      <h3>Check these numbers before creating</h3>
      <p class="small">These look unusual — they might be right, but please check them. Nothing is changed for you.</p>
      <ul class="warn-list">${warnings.map((w) => `<li>${esc(w.text)}</li>`).join('')}</ul>
      <label class="warn-ack"><input type="checkbox" id="wz-ack" ${wizard.acknowledged ? 'checked' : ''}> I've checked the numbers — these are correct.</label>
    </div>`;
    }
  }
  return `${body}
    <label>Evidence source (optional) <input type="text" id="wz-evidenceSource" value="${esc(v.evidenceSource)}" placeholder="Where the price information came from — e.g. DairyCo invoice" autocomplete="off">${wizardFieldError('evidenceSource')}</label>`;
}
function renderCreateWizard() {
  if (simpleCreate) { renderSimpleCreate(); return; }
  if (!wizard) wizard = newWizard();
  setBreadcrumb('<a href="#/cases">Cases</a><span class="crumb-sep">/</span>New supplier case');
  const stepper = WIZARD_STEPS.map((s, i) => {
    const n = i + 1;
    const cls = n < wizard.step ? 'done' : (n === wizard.step ? 'current' : '');
    const cur = n === wizard.step ? ' aria-current="step"' : '';
    // L19: a completed step is a button — clicking it goes back to
    // that step (same as Back, but direct). Future steps stay plain.
    const inner = n < wizard.step
      ? `<button type="button" class="wz-step-btn" data-wz-step="${n}" aria-label="Go back to step ${n}: ${esc(s)}">${n}. ${esc(s)}</button>`
      : `${n}. ${esc(s)}`;
    return `<li class="${cls}"${cur}>${inner}</li>`;
  }).join('');
  const isLast = wizard.step === 5;
  $('#view').innerHTML = `
    <h1 class="section-title">New supplier case</h1>
    <p class="section-sub">Guided HAGGLE case — the numbers are checked by the deterministic engine before anything is created. Nothing is saved until you press “Create case”.</p>
    <ol class="stepper" aria-label="Creation steps">${stepper}</ol>
    <section class="panel" aria-labelledby="wz-h">
      <h2 id="wz-h">Step ${wizard.step} of 5 — ${esc(WIZARD_STEPS[wizard.step - 1])}</h2>
      <form class="rating-form" id="wizard-form" novalidate>
        ${wizardStepFields()}
        ${wizard.createError ? `<p class="inline-error" role="alert">${esc(wizard.createError)}</p>` : ''}
        <div class="btn-row">
          ${wizard.step > 1 ? '<button class="ghost-btn" type="button" id="wz-back">← Back</button>' : ''}
          ${isLast
            ? `<button class="btn" type="submit" id="wz-create" ${wizard.creating || wizard.previewLoading || !wizard.preview || (wizardWarnings().length > 0 && !wizard.acknowledged) ? 'disabled' : ''}>Create case</button>`
            : '<button class="btn" type="submit" id="wz-next">Continue →</button>'}
          <button class="ghost-btn" type="button" id="wz-cancel">Cancel</button>
        </div>
      </form>
    </section>`;
  $('#wz-cancel').addEventListener('click', cancelWizard);
  // L19: completed stepper steps are clickable — go back to that step.
  $$('.wz-step-btn', $('#view')).forEach((b) => b.addEventListener('click', () => {
    wizard.errors = {}; wizard.createError = null;
    wizard.step = Number(b.dataset.wzStep) || 1;
    renderCreateWizard();
  }));
  const back = $('#wz-back');
  if (back) back.addEventListener('click', () => { wizard.errors = {}; wizard.createError = null; wizard.step -= 1; renderCreateWizard(); });
  // Warning acknowledgement (review step): ticking the box enables
  // Create without a full re-render, so focus and scroll stay put.
  const ack = $('#wz-ack');
  if (ack) ack.addEventListener('change', () => {
    wizard.acknowledged = ack.checked;
    const create = $('#wz-create');
    if (create) create.disabled = wizard.creating || wizard.previewLoading || !wizard.preview || (wizardWarnings().length > 0 && !wizard.acknowledged);
  });
  const fix = $('#wz-fix-step');
  if (fix) fix.addEventListener('click', () => {
    const field = Object.keys(WIZARD_FIELD_STEP).find((f) => new RegExp(`\\b${f}\\b`).test(wizard.previewError || ''));
    if (field) { wizard.previewError = null; wizard.preview = null; wizard.step = WIZARD_FIELD_STEP[field]; renderCreateWizard(); }
  });
  $('#wizard-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    readWizardStep();
    if (wizard.step < 5) {
      wizard.errors = validateWizardStep(wizard.step, wizard.values);
      if (Object.keys(wizard.errors).length) {
        renderCreateWizard();
        const first = Object.keys(wizard.errors)[0];
        const el = $(`#wz-${first}`);
        if (el) el.focus();
        return;
      }
      wizard.errors = {};
      wizard.step += 1;
      renderCreateWizard();
      if (wizard.step === 5) loadWizardPreview();
      return;
    }
    // Step 5: create the case.
    if (wizardWarnings().length > 0 && !wizard.acknowledged) {
      wizard.createError = 'Please check the warnings above and tick “I’ve checked the numbers” before creating.';
      renderCreateWizard();
      return;
    }
    const w = wizard;
    wizard.creating = true; wizard.createError = null; renderCreateWizard();
    try {
      const created = await api('/api/cases', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(wizardPayload(w.values)) });
      if (wizard !== w) return; // user cancelled while the request was in flight
      cases.push(created);
      details[created.id] = created;
      $('#nav-case-count').textContent = String(cases.filter(isActive).length);
      wizard = null;
      openCase(created.id);
    } catch (err) {
      if (wizard !== w) return;
      wizard.creating = false;
      wizard.createError = err.message;
      renderCreateWizard();
    }
  });
}
function readWizardStep() {
  const ids = { 1: ['supplier', 'ingredient', 'recipe'], 2: ['oldPrice', 'newPrice', 'unit', 'qtyPerServing'], 3: ['menuPrice', 'otherIngredientsCostPerServing', 'monthlySales', 'targetFoodCostPct'], 4: ['targetPrice', 'maxApprovedPrice'], 5: ['evidenceSource'] }[wizard.step] || [];
  for (const id of ids) {
    const el = $(`#wz-${id}`);
    if (el) wizard.values[id] = el.value;
  }
}
async function loadWizardPreview() {
  const w = wizard;
  w.previewLoading = true; w.preview = null; w.previewError = null; w.acknowledged = false; renderCreateWizard();
  try {
    w.preview = await api('/api/cases/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(wizardPayload(w.values)) });
  } catch (err) {
    w.previewError = err.message;
  } finally {
    if (wizard !== w) return; // user cancelled or left while the preview was loading
    w.previewLoading = false;
    // Keep anything typed into the evidence-source box while loading.
    const ev = $('#wz-evidenceSource');
    if (ev) w.values.evidenceSource = ev.value;
    if (view === 'create') renderCreateWizard();
  }
}

// ---------- case workspace ----------
// The case header's one primary action — every workflow. Reuses the
// Overview's Next step so the header and the Overview never disagree
// about what to do next.
function casePrimaryAction(c) {
  const ns = caseNextStep(c);
  return ns.button ? { label: ns.button, tab: ns.tab } : null;
}
function renderCase() {
  const c = details[currentCaseId];
  const a = c.analysis;
  setBreadcrumb(`<a href="#/cases">Cases</a><span class="crumb-sep">/</span>${esc(c.id)} — ${esc(c.title)}`);
  // M9: the stepper never marks a terminal case "Draft" — stepperInfo
  // resolves the last real step from the audit trail, and no step is
  // marked current for a terminal case. The state chip beside the
  // stepper names the terminal state in plain words.
  const si = stepperInfo(c);
  const stepper = STEPS.map((s, i) => {
    const cls = si.terminal && i === si.idx ? 'done' : (!si.terminal && i < si.idx ? 'done' : (!si.terminal && i === si.idx ? 'current' : ''));
    const cur = !si.terminal && i === si.idx ? ' aria-current="step"' : '';
    return `<li class="${cls}"${cur}>${s}</li>`;
  }).join('');
  const terminalChip = si.terminal
    ? `<p class="stepper-state">${statePill(c.state)}<span>Case ${si.terminal.toLowerCase()} — the workflow stopped${si.idx !== null ? ` at ${STEPS[si.idx]}` : ''}.</span></p>`
    : '';
  // Drafts (§30): the tab carries the count of open drafts (GENERATED
  // or UNDER_REVIEW) so a waiting draft is visible without opening it.
  const openDrafts = (caseDrafts[currentCaseId] || []).filter((d) => d.status === 'GENERATED' || d.status === 'UNDER_REVIEW').length;
  const tabs = [['overview', 'Overview'], ['analysis', 'Analysis'], ['negotiation', 'Negotiation'], ['evidence', 'Evidence'], ['audit', 'Audit'], ['drafts', `Drafts${openDrafts ? ` (${openDrafts})` : ''}`]];
  const primary = casePrimaryAction(c);
  // M10: an early case gets a visible Advance button — the Move
  // dropdown used to be the only way forward, and its first option
  // was labelled "Back".
  const advance = advanceTarget(c);
  $('#view').innerHTML = `
    <div class="case-head">
      <div>
        <h1><span class="num">${esc(c.id)}</span> — ${esc(c.title)}</h1>
        <p class="case-meta">${esc(c.workflow)} · Room ${esc(c.switchRoom)} · ${statePill(c.state)}${c.demo ? ' · Demo data' : ''}</p>
      </div>
      <div class="move-to">
        ${advance ? `<button class="btn" type="button" id="advance-btn">Advance to ${esc(prettyState(advance))} →</button>` : ''}
        ${primary ? `<button class="btn" type="button" data-goto-tab="${esc(primary.tab)}">${esc(primary.label)}</button>` : ''}
        <label class="visually-hidden" for="move-select">Move case to</label>
        <select id="move-select">${moveOptions(c.state).map((t) => `<option value="${t}">${esc(moveLabel(t, c.state))}</option>`).join('') || '<option value="">No moves available</option>'}</select>
        <button class="ghost-btn" id="move-btn" ${moveOptions(c.state).length ? '' : 'disabled'}>Move</button>
        <a class="ghost-btn" href="/api/cases/${esc(c.id)}/export" download>Export JSON</a>
        <button class="ghost-btn" id="back-btn">← All cases</button>
      </div>
    </div>
    <p class="inline-error" id="case-error" role="alert" hidden></p>
    ${terminalChip}
    <ol class="stepper" aria-label="Workflow stage">${stepper}</ol>
    <div class="tabs" role="tablist" aria-label="Case sections">
      ${tabs.map(([id, label]) => `<button class="tab ${currentTab === id ? 'is-active' : ''}" role="tab" id="tab-${id}" aria-selected="${currentTab === id}" aria-controls="case-main" data-tab="${id}">${label}</button>`).join('')}
    </div>
    <div class="case-grid">
      <div class="col-stack">${summaryPanel(c)}</div>
      <div class="col-stack" id="case-main" role="tabpanel" aria-labelledby="tab-${currentTab}">${tabContent(c)}</div>
      <div class="rail"><div class="col-stack">${railPanels(c)}</div></div>
    </div>`;
  $('#back-btn').addEventListener('click', backToDashboard);
  $('#move-btn').addEventListener('click', async () => {
    const to = $('#move-select').value; if (!to) return;
    try { await transition(c.id, to); } catch (e) { showCaseError(e.message); }
  });
  // M10: the Advance button moves an early case one step forward.
  const advBtn = $('#advance-btn');
  if (advBtn && advance) advBtn.addEventListener('click', async () => {
    try { await transition(c.id, advance); } catch (e) { showCaseError(e.message); }
  });
  // M16: on a phone the stepper scrolls horizontally — bring the
  // current step into view so it is never stranded off-screen.
  const curStep = $('.stepper [aria-current="step"]', $('#view'));
  if (curStep) curStep.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  // CSP: the bullet chart widths are dynamic, so they are set from JS
  // via the CSSOM (allowed under style-src 'self') instead of inline
  // style="" attributes (blocked). Data attributes carry the values.
  $$('.bullet-bar[data-w]', $('#view')).forEach((el) => { el.style.width = el.dataset.w + '%'; });
  $$('.bullet-target[data-l], .bullet-old[data-l]', $('#view')).forEach((el) => { el.style.left = el.dataset.l + '%'; });
  // M12: a citation click lands here — the Evidence tab was re-rendered
  // above, so the row exists now. Scroll to it and flash it.
  if (pendingEvidenceHighlight) {
    const row = document.getElementById(`ev-${pendingEvidenceHighlight}`);
    pendingEvidenceHighlight = null;
    if (row) { row.scrollIntoView({ block: 'nearest' }); row.classList.add('flash'); }
  }
  $$('.tab', $('#view')).forEach((t) => t.addEventListener('click', async () => {
    currentTab = t.dataset.tab;
    // Drafts (§30): re-fetch on open — a draft may have arrived since
    // the case was opened (the runtime appends independently).
    if (currentTab === 'drafts') await loadDraftsFor(currentCaseId);
    renderCase(); syncCaseHash();
  }));
  // In-page shortcuts (header primary action, Overview Next step,
  // Key figures "Analysis" link): switch to the named tab.
  $$('[data-goto-tab]', $('#view')).forEach((b) => b.addEventListener('click', () => { currentTab = b.dataset.gotoTab; renderCase(); syncCaseHash(); }));
  // Arrow-key navigation across tabs (QA 2026-11-06): the tabs had
  // role=tab/aria-selected but no keyboard pattern.
  $$('.tab', $('#view')).forEach((t) => t.addEventListener('keydown', (e) => {
    const ids = tabs.map(([id]) => id);
    const i = ids.indexOf(t.dataset.tab);
    let next = null;
    if (e.key === 'ArrowRight') next = ids[(i + 1) % ids.length];
    else if (e.key === 'ArrowLeft') next = ids[(i - 1 + ids.length) % ids.length];
    else if (e.key === 'Home') next = ids[0];
    else if (e.key === 'End') next = ids[ids.length - 1];
    if (next) { e.preventDefault(); currentTab = next; renderCase(); syncCaseHash(); const el = $(`#tab-${next}`); if (el) { el.focus(); el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } }
  }));
  bindCaseEvents(c);
}
function showCaseError(msg) {
  const el = $('#case-error'); el.textContent = msg; el.hidden = false;
}
async function transition(caseId, to, extra = {}) {
  await api(`/api/cases/${caseId}/transition`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ to, ...extra }) });
  details[caseId] = await api(`/api/cases/${caseId}`);
  cases = await api('/api/cases');
  render();
}
// GAP-2 (2026-11-06): submit a strategy for approval — the ONLY UI
// path into AWAITING_APPROVAL (the Move dropdown cannot send a
// proposal, GAP-1). DISCUSSION -> PROPOSAL -> AWAITING_APPROVAL with
// the canonical proposalId + the exact terms for the selected strategy,
// all from the deterministic engine data — never invented. allowReplace
// (the approval modal's re-route only) steps back from AWAITING first
// when the owner changes strategy at approve time; the Submit button
// refuses when a proposal is already pending (the server 400s a
// duplicate as the backstop). Re-fetches the case detail + list
// afterwards so the UI never shows a stale workflow state after the
// action. Throws a clear error on an unknown strategy, a duplicate, or
// a failed step — the case is left unchanged on a client-side refusal,
// and a server failure mid-sequence leaves it in a retryable state
// (PROPOSAL still offers Submit; the error is shown, not swallowed).
async function submitProposal(c, s, allowReplace = false) {
  const proposalId = proposalIdForStrategy(s.id);
  if (!proposalId) throw new Error(`Unknown strategy ${s.id} — cannot submit a proposal for it.`);
  const terms = termsForStrategy(s, c);
  const cur = await api(`/api/cases/${c.id}`);
  if (cur.pendingApproval || cur.state === 'AWAITING_APPROVAL') {
    if (!allowReplace) throw new Error('A proposal is already pending for this case — approve or reject it before submitting another.');
    await api(`/api/cases/${c.id}/transition`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: 'DISCUSSION' }) });
  }
  const cur2 = await api(`/api/cases/${c.id}`);
  if (cur2.state === 'DISCUSSION') await api(`/api/cases/${c.id}/transition`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: 'PROPOSAL' }) });
  await api(`/api/cases/${c.id}/transition`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: 'AWAITING_APPROVAL', proposalId, terms: terms.full }) });
  details[c.id] = await api(`/api/cases/${c.id}`);
  cases = await api('/api/cases');
  render();
}
function summaryPanel(c) {
  if (c.workflow === 'HAGGLE') return haggleSummary(c);
  if (c.workflow === 'COURT') return courtSummary(c);
  return correctionSummary(c);
}
// ---------- HAGGLE hero figures, bullet chart, recommendation ----------
// The hero figures are the APPROVED strategy's impact once an approval
// exists (H9), else the supplier proposal's unmitigated "if accepted"
// figures. Shared by the Overview key figures and the Analysis chart so
// both panels always agree. Pure, so the static tests can exercise it.
function haggleHeroFigures(c) {
  const a = c.analysis, i = c.input;
  const ap = c.approval ? approvedStrategy(c) : null;
  const perServing = ap ? ap.creamCostPerServing - a.oldCreamCostPerServing : a.costDiffPerServing;
  const monthly = ap ? ap.extraVsOldPerMonth : a.monthlyExtraCost;
  const foodPct = ap ? ap.foodCostPct : a.newFoodCostPct;
  const note = ap
    ? `Approved terms: ${esc(c.approval.terms)} — impact of the approved price, not the supplier's ${money(i.newPrice)} proposal (which would be ${signedMoney(a.monthlyExtraCost)}/mo, ${pct(a.newFoodCostPct)} food cost).`
    : (c.approval
      ? `If the ${money(i.newPrice)} rise were accepted — no priced strategy is recorded for this approval.`
      : `If the ${money(i.newPrice)} rise were accepted.`);
  return { perServing, monthly, foodPct, note, approved: !!ap };
}
// Bullet chart scale: the visual scale runs 0–40%. A food-cost value
// beyond it is clamped to the track and flagged, never drawn outside it
// — a 600% food cost used to render a 1500%-wide bar across the whole
// page (HAG-015, Windows 2026-11-06). The exact percentage is always
// shown in text and in the accessible label; only the drawing is bounded.
// Pure, so the static tests can exercise it directly.
const BULLET_SCALE_MAX = 40;
function bulletPositions(heroPct, oldPct, targetPct) {
  const clamp = (v) => Math.min(100, Math.max(0, (v / BULLET_SCALE_MAX) * 100));
  return {
    bar: clamp(heroPct),
    old: clamp(oldPct),
    target: clamp(targetPct),
    heroOffScale: heroPct > BULLET_SCALE_MAX,
    oldOffScale: oldPct > BULLET_SCALE_MAX,
    targetOffScale: targetPct > BULLET_SCALE_MAX,
  };
}
// The recommended next step for a HAGGLE case in DISCUSSION/PROPOSAL:
// the first strategy (engine order) that stays within the owner's max
// approved price AND at or under the food-cost target. Falls back to
// the first within-mandate strategy; null when none meets the mandate.
// Pure; the recommendation note comes from the strategy itself.
function recommendedStrategy(c) {
  const inMandate = (c.strategies || []).filter((s) => s.unitPrice <= c.input.maxApprovedPrice);
  return inMandate.find((s) => s.foodCostPct <= c.input.targetFoodCostPct) || inMandate[0] || null;
}
// Plain-words next step for a COURT case — the stage explained without
// internal state-machine terms, plus the one action to take. Pure; the
// button wiring lives in renderCase/bindCaseEvents.
function courtNextStep(c) {
  if (c.state === 'REJECTED' || c.state === 'BLOCKED') {
    return { stage: `This case is ${c.state === 'REJECTED' ? 'rejected' : 'blocked'} — nothing is pending.`, action: `Move it back to Discussion to start again.`, button: null, tab: null };
  }
  if (c.canonicalVersion) {
    const author = (c.versions.find((v) => v.id === c.canonicalVersion) || {}).author || c.canonicalVersion;
    return { stage: `Canonical version adopted — the decision is recorded.`, action: `Canonical: <strong>${esc(author)}</strong> — adopted by ${esc(c.canonicalAdoption?.adoptedBy || '')}. The other versions stay on the record as footnotes.`, button: 'View the decision', tab: 'audit' };
  }
  const ts = courtTallyState(c);
  const leader = courtLeader(c);
  if (ts.complete && leader) {
    return { stage: `The tally is complete — every reader has rated every sample.`, action: `Leading by blind mean: <strong>${esc(leader.author)} — ${leader.overall.toFixed(2)} / 5</strong>. Next: adopt the canonical version in Negotiation.`, button: 'Adopt the canonical version', tab: 'negotiation' };
  }
  return { stage: `Ratings are still coming in.`, action: `<strong>${ts.submitted} of ${ts.expected} ratings in.</strong> The tally, the version mapping and the leader stay hidden until every reader has rated every sample. Next: rate the remaining samples in Analysis.`, button: 'Rate the samples →', tab: 'analysis' };
}
// Plain-words next step for a CORRECTION case. Pure.
function correctionNextStep(c) {
  if (c.state === 'REJECTED' || c.state === 'BLOCKED') {
    return { stage: `This case is ${c.state === 'REJECTED' ? 'rejected' : 'blocked'} — nothing is pending.`, action: `Move it back to Discussion to start again.`, button: null, tab: null };
  }
  const claims = (c.claims || []).map((cl) => getClaim(c, cl));
  const unresolved = claims.filter((cl) => cl.status === 'Unresolved').length;
  if (!claims.length) {
    return { stage: `No factual claims were found in the transcript.`, action: `Opinions are separated out and never treated as facts.`, button: null, tab: null };
  }
  if (unresolved === 0) {
    const corrected = claims.filter((cl) => cl.status === 'Corrected').length;
    return { stage: `Every claim is resolved.`, action: `<strong>${corrected} of ${claims.length} claims corrected.</strong> Next: review the errata draft in Negotiation before publishing.`, button: 'Review the errata →', tab: 'negotiation' };
  }
  return { stage: `${unresolved} of ${claims.length} claims are still unresolved.`, action: `The guest corrects factual claims with evidence in the Switch room; the host approves the errata before publication. Next: review the claims in Negotiation and challenge or confirm each one.`, button: 'Review the claims →', tab: 'negotiation' };
}
// The Next step for any case, by workflow — the header's primary action
// and the Overview's Next step panel both use this, so they never
// disagree about what to do next.
function caseNextStep(c) {
  if (c.workflow === 'COURT') return courtNextStep(c);
  if (c.workflow === 'CORRECTION') return correctionNextStep(c);
  return haggleNextStep(c);
}
// Plain-words next step for a HAGGLE case — the stage explained without
// internal state-machine terms, plus the one action to take. Pure; the
// button wiring lives in renderCase/bindCaseEvents.
function haggleNextStep(c) {
  const rec = recommendedStrategy(c);
  // The strategy name and its recommendation note only — NOT the
  // approval terms, which are computed from the case's own unit and
  // the strategy's price/duration (termsForStrategy) and shown where
  // the user submits, in Negotiation.
  const recLine = rec
    ? `Suggested first move: <strong>${esc(rec.name)}</strong> (${esc(rec.recommendation || '')})`
    : `No priced strategy meets the owner's mandate — review them in Negotiation before deciding.`;
  if (c.state === 'DISCUSSION' || c.state === 'PROPOSAL') {
    return { stage: `You're in Discussion — the numbers are checked and ${(c.strategies || []).length} strategies are priced.`, action: `${recLine} Next: pick a strategy in Negotiation and submit it for the owner's approval.`, button: 'Review strategies →', tab: 'negotiation' };
  }
  if (c.state === 'AWAITING_APPROVAL') {
    return { stage: `A proposal is waiting for the owner's decision.`, action: `Pending: <strong>${esc(c.pendingApproval?.terms || '')}</strong> — requested by ${esc(c.pendingApproval?.requestedBy || '')}.`, button: 'Review approval', tab: 'negotiation' };
  }
  if (c.state === 'APPROVED') {
    return { stage: `Approved — the owner signed the terms.`, action: `Approved: <strong>${esc(c.approval?.terms || '')}</strong>.`, button: 'View the decision', tab: 'audit' };
  }
  if (c.state === 'COMPLETED') {
    return { stage: `Completed — the decision is recorded.`, action: `Approved: <strong>${esc(c.approval?.terms || '')}</strong>.`, button: 'View the decision', tab: 'audit' };
  }
  if (c.state === 'REJECTED' || c.state === 'BLOCKED') {
    return { stage: `This case is ${c.state === 'REJECTED' ? 'rejected' : 'blocked'} — nothing is pending.`, action: `Move it back to Discussion to start a new proposal.`, button: null, tab: null };
  }
  return { stage: `This case is still being set up.`, action: `Use the Advance button above to move it forward step by step — DRAFT → Intake → Investigating → Discussion.`, button: null, tab: null };
}
function haggleSummary(c) {
  const h = haggleHeroFigures(c);
  return `<section class="panel" aria-labelledby="key-h">
    <h2 id="key-h">Key figures</h2>
    <p class="small muted mb-10">${h.note}</p>
    <dl class="kv key-figures">
      <dt>Extra cost / serving</dt><dd>${signedMoney(h.perServing)}</dd>
      <dt>Extra cost / month</dt><dd>${money(h.monthly)}</dd>
      <dt>Food cost</dt><dd>${pct(h.foodPct)}</dd>
    </dl>
    <p class="small muted mt-10">Full figures, the food-cost chart and the owner mandate live in <button class="link-btn" type="button" data-goto-tab="analysis">Analysis</button>.</p>
  </section>`;
}
// Blind-test completeness: the tally, the sample→version mapping and
// the leader stay hidden until every reader has rated every sample.
// QA 2026-11-06: with 4 of 9 ratings in, the UI already named the
// leader and labelled every sample with its version — the blind was
// never actually blind. The server already withholds its tally until
// complete; the client must do the same.
function courtTallyState(c) {
  const expected = (c.readers || []).length * (c.samples || []).length;
  const submitted = (c.ratings || []).length;
  return { expected, submitted, complete: expected > 0 && submitted >= expected };
}
function courtSummary(c) {
  const conflicts = (c.conflicts || []).filter((x) => x.conflict).length;
  const cs = courtScoresFor(c);
  const ts = courtTallyState(c);
  const tally = courtMeans(c);
  const leader = Object.entries(tally).sort((a, b) => b[1].overall - a[1].overall)[0];
  const leaderRow = ts.complete
    ? `<dt>Leading</dt><dd>${esc(cs.samples[leader[0]])} — ${leader[1].overall.toFixed(2)} / 5</dd>`
    : `<dt>Tally</dt><dd>Hidden — ${ts.submitted} of ${ts.expected} ratings in</dd>`;
  const canonicalRow = c.canonicalVersion
    ? `<dt>Canonical version</dt><dd>${esc((c.versions.find((v) => v.id === c.canonicalVersion) || {}).author || c.canonicalVersion)} — adopted by ${esc(c.canonicalAdoption?.adoptedBy || '')}</dd>`
    : '';
  return `<section class="panel" aria-labelledby="court-sum-h">
    <h2 id="court-sum-h">Recipe court — summary</h2>
    <p class="small mb-10">Facilitator view — you can see all versions; tasters see codes only.</p>
    <dl class="kv">
      <dt>Versions</dt><dd>${c.versions.length}</dd>
      <dt>Conflicts</dt><dd>${conflicts} of ${c.conflicts.length}</dd>
      <dt>Blind readers</dt><dd>${cs.readers.length}</dd>
      ${leaderRow}
      ${canonicalRow}
    </dl>
    <p class="small muted mt-10">Coded samples, independent ratings (1–5). Scores are shown as submitted; the tally, the version mapping and the leader stay hidden until every reader has submitted. The dissenting version is preserved, never deleted.</p>
    <h3>Versions</h3>
    <p class="small">${c.versions.map((v) => esc(v.author)).join('<br>')}</p>
  </section>`;
}
function correctionSummary(c) {
  const claims = (c.claims || []).map((cl) => getClaim(c, cl));
  const counts = {};
  for (const cl of claims) counts[cl.status] = (counts[cl.status] || 0) + 1;
  return `<section class="panel" aria-labelledby="corr-sum-h">
    <h2 id="corr-sum-h">Episode correction — summary</h2>
    <dl class="kv">
      <dt>Factual claims found</dt><dd>${claims.length}</dd>
      ${Object.entries(counts).map(([s, n]) => `<dt>${esc(s)}</dt><dd>${n}</dd>`).join('')}
      <dt>Evidence items</dt><dd>${(c.evidence || []).length}</dd>
    </dl>
    <p class="small muted mt-10">Rule-based claim extraction only — sentences with a number, year, title or verifiable verb. Opinions are separated out, not claims. The original transcript is preserved.</p>
  </section>`;
}
function courtMeans(c) {
  const cs = courtScoresFor(c);
  const out = {};
  for (const [code, readers] of Object.entries(cs.scores)) {
    const means = {};
    for (const crit of cs.criteria) {
      // Average only the scores actually submitted for this sample:
      // a partially-rated sample has no entry for readers who have not
      // rated yet, and they must not drag the mean toward 0 or NaN
      // (P0 C2, QA 2026-11-06).
      const vals = Object.values(readers).map((r) => r[crit]).filter((v) => typeof v === 'number');
      means[crit] = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    }
    out[code] = means;
  }
  return out;
}
function tabContent(c) {
  if (currentTab === 'overview') return overviewTab(c);
  if (currentTab === 'analysis') return analysisTab(c);
  if (currentTab === 'negotiation') return negotiationTab(c);
  if (currentTab === 'evidence') return evidenceTab(c);
  if (currentTab === 'audit') return auditTab(c);
  if (currentTab === 'drafts') return draftsTab(c);
  return '';
}
function overviewTab(c) {
  const parts = [];
  if (c.workflow === 'HAGGLE') {
    const a = c.analysis;
    const evList = (c.evidence || []).map((e) => `${evTag(e.id)} ${esc(e.type)}`).join(' and ') || '—';
    parts.push(`<section class="panel"><h2>What happened</h2>
      <p>${esc(c.input.supplier)} raised ${esc(c.input.ingredient)} from ${money(c.input.oldPrice)} to ${money(c.input.newPrice)} per ${esc(c.input.unit)} — ${a.pctChange}% — adding ${money(a.costDiffPerServing)} per ${esc(c.input.recipe)} serving, ${money(a.monthlyExtraCost)} a month at ${c.input.monthlySales} servings.</p>
      <p class="small muted mt-8">CONVERGE calculated ${c.strategies.length} strategies against the owner mandate; the deterministic engine verified the maths against evidence ${evList}. ${c.pendingApproval ? `A counter-offer is awaiting your approval: <strong>${esc(c.pendingApproval.terms)}</strong>.` : (c.approval ? `Approved: <strong>${esc(c.approval.terms)}</strong> — ${esc(c.approval.approvedBy)}.` : '')}</p></section>`);
  }
  if (c.workflow === 'COURT') {
    const dish = c.title.split(' — ')[0];
    parts.push(`<section class="panel"><h2>What happened</h2>
      <p>${c.versions.length} versions of ${esc(dish)} disagree on ${c.conflicts.filter((x) => x.conflict).length} variables. A blind test-cook with coded samples settles which version becomes canonical — the dissent stays on the record.</p></section>`);
  }
  if (c.workflow === 'CORRECTION') {
    const claims = (c.claims || []).map((cl) => getClaim(c, cl));
    parts.push(`<section class="panel"><h2>What happened</h2>
      <p>The deterministic engine extracted ${claims.length} factual claims from the episode transcript by rule — numbers, years, titles, verifiable verbs. The guest corrects factual claims with evidence in the Switch room; the host approves the errata before publication.</p></section>`);
  }
  // Next step (2026-11-06): the stage in plain words and the one action
  // to take — the Overview's job is orientation, not figures. Shared by
  // all three workflows so the header and the Overview never disagree.
  const ns = caseNextStep(c);
  parts.push(`<section class="panel next-step-panel" aria-labelledby="ns-h"><h2 id="ns-h">Next step</h2>
    <p>${esc(ns.stage)}</p>
    <p class="small mt-6">${ns.action}</p>
    ${ns.button ? `<p class="mt-10"><button class="btn" type="button" data-goto-tab="${esc(ns.tab)}">${esc(ns.button)}</button></p>` : ''}
  </section>`);
  // Participants live in the right rail (railPanels) — the overview tab
  // used to render them a second time (QA 2026-11-06).
  return parts.join('');
}
// M12 (2026-11-07): an evidence citation is a button, not a span.
// Clicking it switches to the Evidence tab and highlights the row
// (id `ev-E1`). The pending id is applied after renderCase re-renders
// the tab content — see the delegated handler in bindCaseEvents.
let pendingEvidenceHighlight = null;
function evTag(id) { return `<button class="tag-ev tag-ev-link" type="button" data-evidence="${esc(id)}">[${esc(id)}]</button>`; }

function analysisTab(c) {
  if (c.workflow === 'HAGGLE') {
    const a = c.analysis, i = c.input;
    // H9: the table below is the supplier proposal's unmitigated shock;
    // when an approval exists, say so up front with the approved figures
    // so this panel cannot be read as the current outcome.
    const ap = c.approval ? approvedStrategy(c) : null;
    const approvedBanner = ap
      ? `<p class="small mb-10"><strong>Approved impact: ${signedMoney(ap.extraVsOldPerMonth)} / month · food cost ${pct(ap.foodCostPct)}</strong> (${esc(c.approval.terms)}). The table below is the supplier's ${money(i.newPrice)} proposal if it had been accepted in full.</p>`
      : '';
    // Financial impact chart — moved here from the Overview (2026-11-06):
    // the Overview keeps three key figures; the chart and the full
    // figures live here. The bar is bounded by bulletPositions, so an
    // extreme food cost (600%) fills the track and is flagged, never
    // drawn outside it.
    const h = haggleHeroFigures(c);
    const bp = bulletPositions(h.foodPct, a.oldFoodCostPct, i.targetFoodCostPct);
    const chart = `<div class="hero"><span class="hero-neg">${signedMoney(h.perServing)}</span> <small>/ serving · ${money(h.monthly)} / month</small></div>
      <p class="small muted my-6">${h.note}</p>
      <p class="small muted my-6">Cream ${money(i.oldPrice)} → ${money(i.newPrice)} / ${esc(i.unit)} (${a.pctChange === null ? '—' : '+' + a.pctChange + '%'}) · ${i.qtyPerServing} ${esc(i.unit)} / ${esc(i.recipe)} · menu ${money(i.menuPrice)}</p>
      <div class="bullet-wrap">
        <div class="bullet" role="img" aria-label="Food cost rises from ${pct(a.oldFoodCostPct)} to ${pct(h.foodPct)}; target is ${i.targetFoodCostPct} percent">
          <span class="bullet-bar" data-w="${bp.bar.toFixed(1)}"></span>
          <span class="bullet-target" data-l="${bp.target.toFixed(1)}" title="Target ${i.targetFoodCostPct}%"></span>
          <span class="bullet-old" data-l="${bp.old.toFixed(1)}" title="Before ${pct(a.oldFoodCostPct)}"></span>
        </div>
        <div class="bullet-scale" aria-hidden="true"><span>0%</span><span>20%</span><span>${bp.heroOffScale ? '40%+' : '40%'}</span></div>
        <p class="small bullet-legend" aria-hidden="true"><span><span class="legend-old">—</span> Before ${pct(a.oldFoodCostPct)}</span><span><span class="legend-target">|</span> Target ${i.targetFoodCostPct}%</span></p>
        ${bp.heroOffScale ? `<p class="small bullet-offscale">${pct(h.foodPct)} is beyond this chart's 0–40% scale — the bar stops at the edge. The figure above is exact.</p>` : ''}
      </div>
      <p class="small">Food cost ${pct(a.oldFoodCostPct)} → <strong>${pct(h.foodPct)}</strong> · target ${i.targetFoodCostPct}% · ${money(h.monthly * 12)}/yr</p>
      <h3>Owner mandate</h3>
      <div class="mandate-box"><div class="mandate-title">Mandate — owner</div>
        Target <b>${money(i.targetPrice)}</b> · Max <b>${money(i.maxApprovedPrice)}</b> · Walk away &gt; <b>${money(i.maxApprovedPrice)}</b></div>`;
    return `<section class="panel" aria-labelledby="an-h"><h2 id="an-h">Analysis — deterministic, no LLM maths</h2>
      ${approvedBanner}
      ${chart}
      <div class="table-wrap"><table>
        <caption>All figures from the shared decision engine; units travel with every number.</caption>
        <thead><tr><th scope="col">Measure</th><th scope="col" class="num">Before</th><th scope="col" class="num">Now</th></tr></thead>
        <tbody>
          <tr><td>Cream / serving</td><td class="num">${money(a.oldCreamCostPerServing)}</td><td class="num">${money(a.newCreamCostPerServing)}</td></tr>
          <tr><td>Food cost / serving</td><td class="num">${money(a.oldTotalCostPerServing)}</td><td class="num">${money(a.newTotalCostPerServing)}</td></tr>
          <tr><td>Food cost %</td><td class="num">${pct(a.oldFoodCostPct)}</td><td class="num">${pct(a.newFoodCostPct)}</td></tr>
          <tr><td>Gross margin</td><td class="num">${pct(a.oldGrossMarginPct)}</td><td class="num">${pct(a.newGrossMarginPct)}</td></tr>
          <tr><td>Extra cost</td><td class="num">—</td><td class="num">${money(a.monthlyExtraCost)} / mo · ${money(a.annualExtraCost)} / yr</td></tr>
          <tr><td>Max sustainable price (at ${i.targetFoodCostPct}% target)</td><td class="num" colspan="2">${money(a.maxSustainableUnitPrice)} / ${esc(i.unit)}</td></tr>
        </tbody></table></div>
      <p class="small muted mt-10">Assumptions: ${i.qtyPerServing} ${esc(i.unit)} per serving · other ingredients ${money(i.otherIngredientsCostPerServing)} · menu ${money(i.menuPrice)} · ${i.monthlySales} servings/month. Evidence: ${(c.evidence || []).map((e) => `${evTag(e.id)} ${esc(e.type)}`).join(', ') || 'none filed'}. Gross ≠ net: rent, labour and overhead are not in this model. Monthly = servings × per-serving difference; annual = monthly × 12.</p>
    </section>`;
  }
  if (c.workflow === 'COURT') return courtMatrix(c) + courtHeat(c) + courtVersionForm(c);
  const claims = (c.claims || []).map((cl) => getClaim(c, cl));
  // The original transcript, sentence by sentence, with the
  // factual/opinion classification shown — QA 2026-11-06: the text
  // itself was never displayed, so the separation could not be seen.
  // Sentences are matched to claims by TEXT (§31.2: claim ids are
  // stable content-derived ids, not positional C{n} — a reorder must
  // never rebind a sentence to a different claim).
  const sentences = String(c.transcript || '').split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  const transcriptRows = sentences.map((s, i) => {
    const isOpinion = /^(i think|i feel|in my opinion|i believe)/i.test(s);
    const claim = claims.find((cl) => cl.text === s);
    const tag = isOpinion
      ? '<span class="pill pill-grey">opinion — separated, not a claim</span>'
      : claim ? `<span class="pill pill-teal">factual claim ${esc(claim.id)}</span>`
      : '<span class="pill pill-grey">not a claim</span>';
    return `<li>${esc(s)} ${tag}</li>`;
  }).join('');
  const transcriptPanel = `<section class="panel" aria-labelledby="transcript-h"><h2 id="transcript-h">Original transcript — preserved</h2>
    <p class="small muted mb-8">The guest's words are kept verbatim. Factual assertions become claims below; opinions are separated out and never treated as facts.</p>
    <ol class="transcript-list">${transcriptRows}</ol></section>`;
  return transcriptPanel + claimsTable(c, claims, false);
}
// Leading sample by blind overall mean, or null while the tally is hidden.
function courtLeader(c) {
  const ts = courtTallyState(c);
  if (!ts.complete) return null;
  const cs = courtScoresFor(c);
  const means = courtMeans(c);
  const [code, m] = Object.entries(means).sort((a, b) => b[1].overall - a[1].overall)[0];
  return { code, author: cs.samples[code], overall: m.overall, means };
}
// The tally block, shared by the Analysis heat table and the Negotiation
// vote/adoption section (M13: one source, no duplicated content).
// Names the leader and every losing version with its mean, records
// dissent, and — once adopted — names the canonical version (H12, L3).
function courtTallyBlock(c) {
  const cs = courtScoresFor(c);
  const ts = courtTallyState(c);
  if (!ts.complete) {
    return `<h3>Canonical recipe — tally</h3>
    <p class="small"><strong>Tally hidden — ${ts.submitted} of ${ts.expected} ratings submitted.</strong> The version mapping and the leader stay hidden until every reader has rated every sample; the tally appears here then.</p>`;
  }
  const leader = courtLeader(c);
  const meansLine = Object.entries(leader.means).map(([code, m]) => `${esc(cs.samples[code])} ${m.overall.toFixed(2)}`).join(' · ');
  const losing = Object.entries(leader.means)
    .filter(([code]) => code !== leader.code)
    .map(([code, m]) => `${esc(cs.samples[code])} ${m.overall.toFixed(2)}`).join(' · ');
  const canonical = c.canonicalVersion
    ? `<p class="small mt-6"><strong>Canonical version: ${esc((c.versions.find((v) => v.id === c.canonicalVersion) || {}).author || c.canonicalVersion)}</strong> — adopted by ${esc(c.canonicalAdoption?.adoptedBy || '')}, ${fmtDateTime(c.canonicalAdoption?.adoptedAt)}. The other versions stay on the record as footnotes to the canonical recipe — never deleted.</p>`
    : '';
  return `<h3>Canonical recipe — tally</h3>
    <p class="small">Leading by blind mean (overall): <strong>${esc(leader.author)} — ${leader.overall.toFixed(2)} / 5</strong>.
    ${meansLine}.</p>
    <p class="small muted mt-6">Dissent preserved: ${losing} — the other versions stay on the record as footnotes to the canonical recipe — never deleted.</p>${canonical}`;
}
function courtMatrix(c) {
  return `<section class="panel" aria-labelledby="mx-h"><h2 id="mx-h">Comparison matrix — versions of one dish</h2>
    <div class="table-wrap"><table>
      <caption>Differing cells are marked Δ; agreeing cells are plain. ${c.conflicts.filter((x) => x.conflict).length} of ${c.conflicts.length} variables conflict.</caption>
      <thead><tr><th scope="col">Variable</th>${c.versions.map((v) => `<th scope="col">${esc(v.author)}</th>`).join('')}<th scope="col">Δ</th></tr></thead>
      <tbody>${c.conflicts.map((cf) => {
        // L6: the Δ column used to repeat the full "a pinch vs 1 tbsp
        // vs none" list — duplicating what the Δ-marked cells already
        // show and cramping the column at 390px. Now it is just Δ / —.
        const delta = cf.conflict ? 'Δ' : '—';
        return `<tr><td><strong>${esc(cf.variable)}</strong></td>${cf.values.map((v) => `<td class="${cf.conflict ? 'conflict-cell' : ''}">${esc(v.value)}${cf.conflict ? ' <span class="delta-tag">Δ</span>' : ''}</td>`).join('')}<td class="muted small delta-col">${esc(delta)}</td></tr>`;
      }).join('')}</tbody></table></div>
    <p class="small muted mt-8">Evidence: ${(() => { const e0 = (c.evidence || [])[0]; return e0 ? `${evTag(e0.id)} ${esc(e0.type)}${e0.source ? ` — ${esc(e0.source)}` : ''}${e0.note ? ` — ${esc(e0.note)}` : ''}` : 'none filed'; })()}</p>
  </section>`;
}
function courtHeat(c) {
  const sample = courtSample;
  const cs = courtScoresFor(c);
  const ts = courtTallyState(c);
  // A case with no ratings at all (server fallback) has no scores for
  // any sample — render the blind empty state instead of crashing on
  // the missing means. The rating form below still accepts the first
  // rating, so the case can start from zero. A sample with SOME ratings
  // (partial: some readers rated, others not) also renders: a missing
  // reader score is '—', and range/mean use only the scores present
  // (P0 C2, QA 2026-11-06 — the old code indexed
  // cs.scores[sample][r][crit] unconditionally and threw).
  const hasScores = Boolean(cs.scores[sample] && Object.keys(cs.scores[sample]).length);
  const means = hasScores ? courtMeans(c)[sample] : null;
  const rows = hasScores ? cs.criteria.map((crit) => {
    const vals = cs.readers.map((r) => cs.scores[sample]?.[r]?.[crit]);
    const present = vals.filter((v) => typeof v === 'number');
    const range = present.length ? Math.max(...present) - Math.min(...present) : 0;
    const heat = (v) => typeof v !== 'number' ? '' : v >= 4.5 ? 'heat-5' : v >= 4 ? 'heat-4' : v >= 3.5 ? 'heat-3' : v >= 3 ? 'heat-2' : 'heat-1';
    return `<tr class="${range >= 2 ? 'disagree' : ''}"><th scope="row">${esc(crit)}${range >= 2 ? ' <span class="disagree-tag">DISAGREE</span>' : ''}</th>
      ${vals.map((v) => `<td class="num ${heat(v)}">${typeof v === 'number' ? v : '—'}</td>`).join('')}
      <td class="num">${ts.complete && means && typeof means[crit] === 'number' ? means[crit].toFixed(2) : '—'}</td><td class="num">${range}</td></tr>`;
  }).join('') : `<tr><td colspan="${cs.readers.length + 3}">No ratings submitted yet for this sample — be the first to rate it below.</td></tr>`;
  // The tally block is inlined here (rather than calling courtTallyBlock)
  // because tests/p0-fixes.test.js extracts courtHeat standalone with
  // only esc/courtScoresFor/courtTallyState/courtMeans in scope. The
  // Negotiation tab uses the shared courtTallyBlock below; keep the two
  // renderings identical in wording.
  const leader = Object.entries(courtMeans(c)).sort((a, b) => b[1].overall - a[1].overall)[0];
  // The sample→version mapping is blind information: show codes only
  // until the tally is complete (QA 2026-11-06).
  const sampleLabel = (code) => ts.complete ? `${code} — ${esc(cs.samples[code])}` : code;
  const tallyBlock = ts.complete
    ? `<h3>Canonical recipe — tally</h3>
    <p class="small">Leading by blind mean (overall): <strong>${esc(cs.samples[leader[0]])} — ${leader[1].overall.toFixed(2)} / 5</strong>.
    ${Object.entries(courtMeans(c)).map(([code, m]) => `${esc(cs.samples[code])} ${m.overall.toFixed(2)}`).join(' · ')}.</p>
    <p class="small muted mt-6">Dissent preserved: ${Object.entries(courtMeans(c)).filter(([code]) => code !== leader[0]).map(([code, m]) => `${esc(cs.samples[code])} ${m.overall.toFixed(2)}`).join(' · ')} — the other versions stay on the record as footnotes to the canonical recipe — never deleted.</p>${c.canonicalVersion ? `<p class="small mt-6"><strong>Canonical version: ${esc((c.versions.find((v) => v.id === c.canonicalVersion) || {}).author || c.canonicalVersion)}</strong> — adopted by ${esc(c.canonicalAdoption?.adoptedBy || '')}. The other versions stay on the record as footnotes to the canonical recipe — never deleted.</p>` : ''}`
    : `<h3>Canonical recipe — tally</h3>
    <p class="small"><strong>Tally hidden — ${ts.submitted} of ${ts.expected} ratings submitted.</strong> The version mapping and the leader stay hidden until every reader has rated every sample; the tally appears here then.</p>`;
  return `<section class="panel" aria-labelledby="blind-h"><h2 id="blind-h">Blind scores — heat table (1–5)</h2>
    <p class="small muted mb-10">Blind scores held by the server — ${(c.ratings || []).length} ratings from ${cs.readers.length} readers on record. Rows where readers differ by ≥2 are highlighted. The version mapping is revealed in the tally, after all readers submitted.</p>
    <div class="sample-switch" role="group" aria-label="Choose a coded sample">
      ${Object.entries(cs.samples).map(([code, name]) => `<button class="ghost-btn btn-sm ${courtSample === code ? 'is-active' : ''}" data-sample="${code}" aria-pressed="${courtSample === code}">${sampleLabel(code)}</button>`).join('')}
    </div>
    <div class="table-wrap"><table>
      <caption>Coded sample ${sample}${ts.complete ? ` (${esc(cs.samples[sample])})` : ''} — scores by reader.</caption>
      <thead><tr><th scope="col">Criterion</th>${cs.readers.map((r) => `<th scope="col" class="num">${esc(r)}</th>`).join('')}<th scope="col" class="num">Mean</th><th scope="col" class="num">Range</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    ${tallyBlock}
    <h3>Submit a blind rating</h3>
    <form class="rating-form" id="rating-form">
      <label>Reader <select id="rating-reader" required>${(c.readers || []).map((r) => `<option value="${esc(r)}">${esc(r)}</option>`).join('')}</select></label>
      <label>Sample <select id="rating-sample" required>${(c.samples || []).map((s) => `<option value="${esc(s.code)}">${esc(s.code)}</option>`).join('')}</select></label>
      ${cs.criteria.map((crit) => `<label>${esc(crit)} <input type="number" min="1" max="5" step="1" required data-crit="${esc(crit)}" aria-label="${esc(crit)} score 1 to 5"></label>`).join('')}
      <p class="inline-error" id="rating-error" role="alert" hidden></p>
      <button class="btn btn-sm" type="submit">Submit rating</button>
    </form>
    <p class="small muted" id="rating-note">Ratings are server-held and cannot be changed once submitted — a duplicate is rejected (409). Samples are codes only, so the rating stays blind.</p>
  </section>`;
}
// H11 — version submission. A version may be added only while the case
// has zero ratings; once ratings have begun the form explains why it
// is closed (adding a sample mid-test would change the tally's
// expected count). The server enforces the same rule.
function courtVersionForm(c) {
  const ts = courtTallyState(c);
  if (ts.submitted > 0) {
    return `<section class="panel" aria-labelledby="ver-h"><h2 id="ver-h">Submit a version</h2>
      <p class="small">Versions cannot be added once ratings have begun — ${ts.submitted} of ${ts.expected} ratings are already in. Adding a sample mid-test would change the tally's expected count, so new versions must be submitted before the first rating.</p>
    </section>`;
  }
  return `<section class="panel" aria-labelledby="ver-h"><h2 id="ver-h">Submit a version</h2>
    <p class="small muted mb-10">Add your version of the dish before any ratings are submitted. It becomes the next coded sample (${'S' + (c.samples.length + 1)}) — the mapping stays blind until the tally is complete, and every version stays on the record.</p>
    <form class="rating-form" id="version-form">
      <label>Author <input type="text" id="version-author" required placeholder="e.g. Zia" autocomplete="off"></label>
      <label class="field-full">Ingredients — one per line, “name: amount” <textarea id="version-ingredients" rows="3" required placeholder="salt: a pinch&#10;fat: lard&#10;simmer: 3 hours"></textarea></label>
      <label class="field-full">Steps — one per line (optional) <textarea id="version-steps" rows="3" placeholder="Brown the meat&#10;Simmer 3 hours"></textarea></label>
      <button class="btn btn-sm" type="submit">Submit version</button>
    </form>
    <p class="small muted" id="version-note"></p>
  </section>`;
}
function claimsTable(c, claims, interactive) {
  return `<section class="panel" aria-labelledby="cl-h"><h2 id="cl-h">Claims from the transcript</h2>
    <p class="small muted mb-10">Claim statuses are persisted by the server and recorded in the audit trail. Only a human (host/guest) may change a status — the engine extracts claims; humans decide.</p>
    <div class="table-wrap"><table class="claims-table">
      <caption>${claims.length} factual claims extracted by rule, not by LLM.</caption>
      <thead><tr><th scope="col">Claim</th><th scope="col">Kind</th><th scope="col">Status</th><th scope="col">Evidence</th>${interactive ? '<th scope="col">Actions</th>' : ''}</tr></thead>
      <tbody>${claims.map((cl) => {
        // L5: evidence references come from the server (detail endpoint),
        // matched against the case's evidence notes — no client map.
        const ev = (cl.evidence || []).map((e) => evTag(e)).join(' ') || '—';
        const statusCls = { Verified: 'pill-teal', Corrected: 'pill-teal', Clarified: 'pill-grey', Disputed: 'pill-amber', Unresolved: 'pill-grey' }[cl.status] || 'pill-grey';
        let row = `<tr data-claim="${esc(cl.id)}"><td><span class="num">${esc(cl.id)}</span> ${esc(cl.text)}${cl.challenge ? `<div class="challenge-note">Guest challenge (${esc(cl.challenge.by)}): “${esc(cl.challenge.text)}”${cl.challenge.evidence ? ` · cites ${evTag(cl.challenge.evidence)}` : ''}</div>` : ''}</td>
          <td>${esc(cl.kind)}</td><td><span class="pill ${statusCls}">${esc(cl.status)}</span></td><td>${ev}</td>`;
        if (interactive) {
          row += `<td>
            ${cl.status === 'Unresolved' ? `<button class="ghost-btn btn-sm" data-verify="${esc(cl.id)}">Host: mark verified</button> ` : ''}
            ${cl.status !== 'Clarified' ? `<button class="ghost-btn btn-sm" data-clarify="${esc(cl.id)}">Host: mark clarified</button> ` : ''}
            ${cl.status !== 'Corrected' ? `<button class="ghost-btn btn-sm" data-challenge="${esc(cl.id)}">Guest: challenge</button> ` : ''}
            ${cl.status === 'Disputed' ? `<button class="btn btn-sm" data-approve-claim="${esc(cl.id)}">Host: approve correction</button>` : ''}
          </td>`;
        }
        return row + '</tr>';
      }).join('')}</tbody></table></div>
  </section>`;
}
function negotiationTab(c) {
  if (c.workflow === 'HAGGLE') return haggleNegotiation(c);
  // M13: Negotiation holds the vote/adoption content only — the matrix,
  // heat table and rating form live in Analysis and are not duplicated here.
  if (c.workflow === 'COURT') {
    const ts = courtTallyState(c);
    const leader = courtLeader(c);
    let decision;
    if (c.canonicalVersion) {
      const author = (c.versions.find((v) => v.id === c.canonicalVersion) || {}).author || c.canonicalVersion;
      decision = `<div class="approve-stamp"><span class="stamp-word">Canonical ✓</span><br>
        “${esc(author)} is the canonical version.” — <b>${esc(c.canonicalAdoption?.adoptedBy || '')}</b>, ${fmtDateTime(c.canonicalAdoption?.adoptedAt)}</div>
        <p class="small muted mt-8">The losing versions stay on the record as footnotes — never deleted.</p>`;
    } else if (ts.complete && leader) {
      decision = `<p class="small">The tally is complete. Adopting records the decision in the audit trail, like a HAGGLE approval — the losing versions stay on the record as footnotes.</p>
        <p><button class="btn" id="adopt-btn">Adopt as canonical — ${esc(leader.author)} (${leader.overall.toFixed(2)} / 5)</button></p>
        <p class="small muted">Human-only: only a human may adopt a version.</p>`;
    } else {
      decision = `<p class="empty">Adoption unlocks when the tally is complete — ${ts.submitted} of ${ts.expected} ratings in. Rate the remaining samples in the Analysis tab.</p>`;
    }
    return `<section class="panel" aria-labelledby="vote-h"><h2 id="vote-h">Family vote — adopt the canonical version</h2>
      ${courtTallyBlock(c)}
      <div class="mt-10">${decision}</div>
      <p class="small muted" id="adopt-note"></p>
    </section>
    <section class="panel"><h2>Family vote</h2><p>The family votes in the Switch room ${esc(c.switchRoom)} — the tally above is the blind result; the vote is the decision. <button class="ghost-btn btn-sm" data-room-btn>Open room transcript</button></p></section>`;
  }
  const claims = (c.claims || []).map((cl) => getClaim(c, cl));
  const corrected = claims.filter((cl) => cl.status === 'Corrected');
  return claimsTable(c, claims, true) + `<section class="panel" aria-labelledby="err-h"><h2 id="err-h">Errata draft — pre-publish checklist</h2>
    ${corrected.length ? `<ol class="audit-list">${corrected.map((cl) => `<li><span class="num">${esc(cl.id)}</span> — ${esc(cl.text)}<br><span class="muted">Correction: ${esc(cl.challenge ? cl.challenge.text : 'approved by host')}</span></li>`).join('')}</ol><p class="small mt-8">Publish only after every Corrected claim is in the errata and every Disputed claim is resolved.</p>` : '<p class="empty">No corrections approved yet. Challenge a claim above, then the host approves it into this errata draft.</p>'}
    <p class="mt-10"><button class="ghost-btn btn-sm" data-room-btn>Open room transcript ${esc(c.switchRoom)}</button></p>
  </section>`;
}
// The Negotiation terms timeline, derived from the case — never
// invented (H7, 2026-11-07). The supplier name comes from the case
// input, the prices from the engine data, and the counter-offer row
// exists ONLY when a proposal is actually pending or approved for
// that strategy, with its real recorded terms. A case with nothing
// pending shows the supplier proposal + "awaiting owner decision"
// only — never a $0.19 counter-offer that never happened, never
// "DairyCo" for another supplier. Pure, so the static tests can
// exercise it directly.
function haggleTimeline(c) {
  const a = c.analysis, i = c.input;
  const supplier = i.supplier || 'Supplier';
  const rows = [
    { price: money(i.oldPrice), label: 'Old price — baseline', who: `${supplier} rate card` },
    { price: money(i.newPrice), label: a.pctChange === null ? 'Supplier proposal' : `Supplier proposal (${signedPct(a.pctChange)}%)`, who: `${supplier} rep` },
  ];
  const rec = c.pendingApproval || c.approval;
  const strat = rec ? (c.strategies || []).find((s) => PROPOSAL_TO_STRATEGY[rec.proposalId] === s.id) : null;
  if (rec && strat) {
    // The price column shows the AGREED price from the terms, not the
    // engine's current derivation, so it matches the label.
    rows.push({ price: money(termsPrice(rec.terms) ?? strat.unitPrice), label: `Counter-offer — ${rec.terms}`, who: `${supplier} rep · ${rec.proposalId}` });
  }
  const approved = c.approval ? approvedStrategy(c) : null;
  rows.push({
    price: approved ? money(termsPrice(c.approval.terms) ?? approved.unitPrice) : '?',
    label: c.approval ? `Approved — ${c.approval.terms}` : 'Approval — pending owner decision',
    who: c.approval ? c.approval.approvedBy : 'Owner',
  });
  return rows;
}
function haggleNegotiation(c) {
  const a = c.analysis, i = c.input;
  if (!selectedStrategy) {
    selectedStrategy = (c.approval && PROPOSAL_TO_STRATEGY[c.approval.proposalId])
      || (c.pendingApproval && PROPOSAL_TO_STRATEGY[c.pendingApproval.proposalId]) || 'counter-019';
  }
  const sel = (c.strategies || []).find((s) => s.id === selectedStrategy) || c.strategies[0];
  const timeline = haggleTimeline(c);
  return `<section class="panel" aria-labelledby="terms-h"><h2 id="terms-h">Negotiation — proposals &amp; terms</h2>
    <h3>Terms timeline</h3>
    <ol class="timeline">${timeline.map((t) => `<li><span class="tl-price">${esc(t.price)} / ${esc(c.input.unit)}</span><span>${esc(t.label)}</span><span class="tl-who">${esc(t.who)}</span></li>`).join('')}</ol>
    <h3>Proposals — select a row to recompute impact</h3>
    <div class="table-wrap"><table>
      <caption>Strategies priced by the deterministic engine. Selecting a row updates the impact panel and the approval button.</caption>
      <thead><tr><th scope="col">Option</th><th scope="col" class="num">Price</th><th scope="col" class="num">Food cost</th><th scope="col" class="num">Monthly impact</th><th scope="col">Status</th></tr></thead>
      <tbody>${(c.strategies || []).map((s) => {
        // Status is derived from the case state, not hardcoded per
        // strategy: after approval the chosen row must read Approved,
        // not "Awaiting" (QA 2026-11-06).
        const approvedHere = c.approval && PROPOSAL_TO_STRATEGY[c.approval.proposalId] === s.id;
        const awaitingHere = c.pendingApproval && PROPOSAL_TO_STRATEGY[c.pendingApproval.proposalId] === s.id;
        const statusPill = approvedHere ? '<span class="pill pill-teal">Approved</span>'
          : awaitingHere ? '<span class="pill pill-amber">Awaiting</span>'
          : '<span class="pill pill-grey">Proposed</span>';
        return `<tr class="clickable ${s.id === selectedStrategy ? 'sel' : ''}" data-strategy="${esc(s.id)}" tabindex="0" role="button" aria-label="Select strategy ${esc(s.name)}">
        <td><strong>${esc(s.name)}</strong><br><span class="muted small">${esc(s.detail)}</span>${s.unverified ? '<br><span class="pill pill-amber">Unverified quote</span>' : ''}${s.risk ? `<br><span class="small text-red">${esc(s.risk)}</span>` : ''}</td>
        <td class="num">${money(s.unitPrice)}</td><td class="num">${pct(s.foodCostPct)}</td>
        <td class="num">${s.extraVsOldPerMonth >= 0 ? '+' : ''}${money(s.extraVsOldPerMonth)}</td>
        <td>${statusPill}</td></tr>`; }).join('')}</tbody></table></div>
    <div id="impact-panel">${impactPanel(c, sel)}</div>
  </section>`;
}
function impactPanel(c, s) {
  const a = c.analysis;
  const terms = termsForStrategy(s, c);
  const inside = s.foodCostPct <= c.input.targetFoodCostPct;
  return `<h3>Impact — ${esc(s.name)}</h3>
    <dl class="kv">
      <dt>Cream / serving</dt><dd>${money(s.creamCostPerServing)}</dd>
      <dt>Total food cost / serving</dt><dd>${money(s.totalCostPerServing)}</dd>
      <dt>Food cost %</dt><dd>${pct(s.foodCostPct)} ${inside ? '(inside 30% target)' : '(above 30% target)'}</dd>
      <dt>Extra vs old price</dt><dd>${s.extraVsOldPerMonth >= 0 ? '+' : ''}${money(s.extraVsOldPerMonth)} / month</dd>
      <dt>Saving vs ${money(c.input.newPrice)}</dt><dd>${money(s.savingVsNewPerMonth)} / month</dd>
    </dl>
    <p class="small mt-8">Recommendation: ${esc(s.recommendation || '')}</p>
    <div class="approve-bar mt-12">
      ${approvalControls(c, s, terms)}
    </div>`;
}
function approvalControls(c, s, terms) {
  if (c.approval) {
    // M18: a visible next step after approval — completion needs no
    // further approval (unchanged behaviour), it just records the
    // agreement as complete. Only offered while APPROVED, not once
    // the case is already COMPLETED.
    const completeBtn = c.state === 'APPROVED'
      ? `<button class="btn mt-10" id="complete-btn">Mark completed — record agreement</button>
      <p class="small muted">Completion needs no further approval; this records the agreed terms as complete.</p>` : '';
    return `<div class="approve-stamp"><span class="stamp-word">Approved ✓</span><br>
      “I approve ${esc(c.approval.terms)}.” — <b>${esc(c.approval.approvedBy)}</b>, ${fmtDateTime(c.approval.approvedAt)}</div>${completeBtn}`;
  }
  // M19: Approve/Reject exist ONLY while a pending approval exists.
  // In DISCUSSION/PROPOSAL (or any other state with nothing pending)
  // the buttons used to silently re-route the case through the state
  // machine with hardcoded terms — now the empty state points at the
  // next step instead.
  if (c.pendingApproval) {
    return `<button class="btn" id="approve-btn">Approve ${esc(terms.short)}</button>
      <button class="ghost-btn" id="reject-btn">Reject pending terms</button>
      <p class="small muted">Two-step: approve opens a confirmation restating the exact terms and their financial impact; reject asks for confirmation too. Only a human (Mara, owner) may approve.</p>`;
  }
  // GAP-2 (2026-11-06): the Submit for approval action — the only UI
  // path that creates a pending proposal. Shown while the case is
  // DISCUSSION or PROPOSAL with nothing pending and nothing approved.
  // The exact terms for the selected strategy are shown above the
  // button so the owner reviews them before submitting; the button
  // label is exactly "Submit for approval" and the click is explicit
  // (no auto-submit). A second submission while one is pending is
  // impossible here (Approve/Reject render instead) and the server
  // 400s a duplicate as the backstop.
  if (c.state === 'DISCUSSION' || c.state === 'PROPOSAL') {
    return `<p class="small">Proposed terms for <strong>${esc(s.name)}</strong>: ${esc(terms.full)}</p>
      <button class="btn" id="submit-btn">Submit for approval</button>
      <p class="small muted">Submitting creates a pending proposal for these exact terms. Only a human (Mara, owner) may approve or reject it.</p>
      <p class="inline-error" id="submit-error" role="alert" hidden></p>`;
  }
  const guidance = (c.state === 'REJECTED' || c.state === 'BLOCKED')
    ? 'Move the case back to DISCUSSION to submit a proposal.'
    : 'This case cannot accept a new proposal.';
  return `<p class="empty">No pending approval — case is ${esc(c.state)}. ${guidance}</p>`;
}
function evidenceTab(c) {
  const items = c.evidence || [];
  return `<section class="panel" aria-labelledby="ev-h"><h2 id="ev-h">Evidence — numbered bibliography</h2>
    <div class="table-wrap"><table>
      <caption>Every item has a source and a status; citations link claims to evidence.</caption>
      <thead><tr><th scope="col">ID</th><th scope="col">Type</th><th scope="col">Source</th><th scope="col">Status</th><th scope="col">Note</th></tr></thead>
      <tbody>${items.map((e) => `<tr id="ev-${esc(e.id)}"><td><span class="tag-ev">[${esc(e.id)}]</span></td><td>${esc(e.type)}</td><td>${esc(e.source)}</td><td>${esc(e.status)}${e.status !== 'Verified' ? ` <button class="ghost-btn btn-sm" type="button" data-evidence-verify="${esc(e.id)}">Verify</button>` : ''}</td><td class="muted">${esc(e.note || '')}</td></tr>`).join('') || `<tr><td colspan="5" class="empty">No evidence filed for this case.</td></tr>`}</tbody></table></div>
    <p class="small muted mt-8">Clicking a citation <span class="tag-ev">[E1]</span> in Analysis or Negotiation highlights the evidence it rests on.</p>
    <h3>File evidence</h3>
    <form class="rating-form" id="evidence-form">
      <label>Type <select id="evidence-type"><option value="source">source</option><option value="invoice">invoice</option><option value="recipe">recipe</option><option value="photo">photo</option><option value="document">document</option><option value="link">link</option><option value="note">note</option></select></label>
      <label>Source <input type="text" id="evidence-source" required placeholder="e.g. DairyCo invoice, lab page, paper title" autocomplete="off"></label>
      <label class="field-full">Note (optional) <input type="text" id="evidence-note" placeholder="What this evidence shows" autocomplete="off"></label>
      <p class="inline-error" id="evidence-error" role="alert" hidden></p>
      <button class="btn btn-sm" type="submit">File evidence</button>
    </form>
    <p class="small muted mt-8">Filed evidence starts <strong>Unverified</strong> — filing is not verification. A human verifies it with the Verify button; both acts are recorded in the audit trail.</p>
  </section>`;
}
function auditTab(c) {
  const events = c.audit || [];
  return `<section class="panel" aria-labelledby="au-h"><h2 id="au-h">Audit trail</h2>
    ${c.approval ? `<div class="decision-sentence">“I approve ${esc(c.approval.terms)}.” — ${esc(c.approval.approvedBy)}, ${fmtDateTime(c.approval.approvedAt)} · case <span class="num">${esc(c.id)}</span></div>` : '<p class="empty">No decision recorded yet — the signed sentence appears here once a human approves.</p>'}
    ${c.rejectedTerms ? `<div class="decision-sentence">“Rejected: ${esc(c.rejectedTerms.terms)}.” — ${esc(c.rejectedTerms.rejectedBy)}, ${fmtDateTime(c.rejectedTerms.rejectedAt)} · case <span class="num">${esc(c.id)}</span></div>` : ''}
    ${events.length ? `<ol class="audit-list">${events.map((e) => `<li><span class="au-time">${fmtDateTime(e.at)}</span><strong>${esc(e.actor)}</strong> (${esc(e.kind)}) — ${esc(e.event)}${e.rejectedTerms ? ` — rejected terms: ${esc(e.rejectedTerms)}` : ''}</li>`).join('')}</ol>` : '<p class="empty">No audit events yet in this session. State changes, proposals and room messages are logged here.</p>'}
  </section>`;
}
// ---------- Agent drafts (§30) ----------
// The facilitator's drafts, for human review. A draft is never approved
// and never published by the agent: a human reads it here and explicitly
// chooses to share it in the Mattermost room — and sharing is not
// approval. Mock drafts (mock provider) are labelled as test output,
// never as a live model response.
function draftStatusPill(status) {
  const cls = { GENERATED: 'pill-amber', UNDER_REVIEW: 'pill-amber', SHARED: 'pill-teal', REJECTED: 'pill-red', ARCHIVED: 'pill-grey' }[status] || 'pill-grey';
  return `<span class="pill ${cls}">${esc(String(status).replace(/_/g, ' '))}</span>`;
}
function draftFindingsHtml(d) {
  const f = d.findings || {};
  if (f.analysis) {
    const a = f.analysis;
    const rows = (f.strategies || []).map((s) => `<tr><td>${esc(s.id)}</td><td>${esc(s.name || '')}</td><td class="num">${money(s.unitPrice)}</td><td class="num">${pct(s.foodCostPct)}</td><td class="num">${money(s.extraVsOldPerMonth)} / mo</td></tr>`).join('');
    return `<h3>Engine-computed findings — deterministic, not model-computed</h3>
      <p class="small">Food cost ${pct(a.oldFoodCostPct)} → <strong>${pct(a.newFoodCostPct)}</strong> · extra ${money(a.monthlyExtraCost)} / mo (${money(a.annualExtraCost)} / yr) · max sustainable price ${money(a.maxSustainableUnitPrice)} · price change ${a.pctChange === null ? '—' : `+${a.pctChange}%`}.</p>
      ${rows ? `<div class="table-wrap"><table><caption>Strategies from the deterministic engine.</caption><thead><tr><th scope="col">ID</th><th scope="col">Strategy</th><th scope="col" class="num">Price</th><th scope="col" class="num">Food cost</th><th scope="col" class="num">Extra / mo</th></tr></thead><tbody>${rows}</tbody></table></div>` : ''}
      <p class="small muted mt-8">${esc(f.source || '')}</p>`;
  }
  const ids = f.evidenceIds || [];
  return `<h3>Evidence examined</h3>
    <p class="small">${ids.length ? ids.map((id) => `<span class="tag-ev">[${esc(id)}]</span>`).join(' ') : 'No evidence ids recorded for this draft.'}</p>
    <p class="small muted mt-8">${esc(f.source || '')}</p>`;
}
function draftsTab(c) {
  const drafts = caseDrafts[c.id] || [];
  const selected = drafts.find((d) => d.id === selectedDraftId) || drafts[0] || null;
  const intro = `<section class="panel" aria-labelledby="dr-h"><h2 id="dr-h">Agent drafts — human review</h2>
    <p class="small">When the facilitator answers a message in the Switch room, its draft lands here — never posted, never approved by the agent. A human reads it, checks it against the engine figures and the evidence, and explicitly chooses to share it in Mattermost. <strong>Sharing a draft is not approval</strong> — the owner must separately approve any agreement.</p>
    <p class="small muted mt-8">Drafts are labelled by their source. A mock draft is test output from the mock provider, never a live model response.</p></section>`;
  if (!drafts.length) {
    return intro + `<section class="panel"><p class="empty">No drafts yet for this case. When the facilitator answers a message in the Switch room, the draft appears here for human review.</p></section>`;
  }
  const list = `<section class="panel" aria-labelledby="dr-list-h"><h2 id="dr-list-h">Drafts (${drafts.length})</h2>
    <div class="draft-list">${drafts.map((d) => `<button type="button" class="draft-item${selected && d.id === selected.id ? ' is-selected' : ''}" data-draft-select="${esc(d.id)}">
      <span class="draft-item-top">${draftStatusPill(d.status)} <span class="num small">${esc(d.id.slice(0, 8))}</span> <span class="muted small">${esc(d.role)} · ${fmtDateTime(d.createdAt || d.at)}</span></span>
      <span class="draft-item-req">${esc(d.request || '')}</span>
      ${d.mock ? '<span class="pill pill-amber">MOCK</span>' : ''}
    </button>`).join('')}</div></section>`;
  if (!selected) return intro + list;
  const d = selected;
  const superseded = d.supersedes ? drafts.find((x) => x.id === d.supersedes) : null;
  const canAct = d.status === 'GENERATED' || d.status === 'UNDER_REVIEW';
  const confirm = shareConfirmId === d.id;
  return intro + list + `<section class="panel" aria-labelledby="dr-detail-h"><h2 id="dr-detail-h">Draft <span class="num">${esc(d.id.slice(0, 8))}</span> ${draftStatusPill(d.status)}</h2>
    <p class="small muted">${esc(d.role)} · ${esc(d.provider || '')}/${esc(d.model || '')} · confidence ${esc(d.confidence)} · ${fmtDateTime(d.createdAt || d.at)}${d.from ? ` · in reply to ${esc(d.from)}` : ''}</p>
    ${d.mock ? '<p class="sim-label mt-10">MOCK — test output, NOT a live model response. This draft was produced by the mock provider, not by any model.</p>' : ''}
    ${superseded ? `<p class="small mt-8">Replaces draft <span class="num">${esc(superseded.id.slice(0, 8))}</span> (${draftStatusPill(superseded.status)}). The earlier draft is preserved in the list above — it was never overwritten.</p>` : ''}
    <h3>Original human request</h3>
    <p class="draft-text">${esc(d.request || '')}</p>
    <h3>What the facilitator investigated</h3>
    <p class="small">Tools used: ${(d.toolsUsed || []).map((t) => `<span class="tag-ev">${esc(t)}</span>`).join(' ') || 'none recorded'}</p>
    ${draftFindingsHtml(d)}
    <h3>Recommendation — model-generated draft (interpretation, needs human review)</h3>
    <p class="draft-text">${esc(d.draft || '')}</p>
    <h3>Risks and uncertainties</h3>
    ${(d.caveats || []).length ? `<ul class="caveat-list">${d.caveats.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="small muted">No caveats recorded.</p>'}
    <p class="small mt-10"><strong>Human review required.</strong> ${d.status === 'SHARED' ? 'This draft was shared — sharing is not approval, and no agreement has been approved by sharing it.' : 'This draft is not approved and has not been shared. Nothing here takes effect until a human acts.'}</p>
    ${d.shareResult ? `<p class="small mt-8">Shared in <span class="num">${esc(d.shareResult.room || '')}</span> by ${esc(d.sharedBy || '')}, ${fmtDateTime(d.sharedAt)}${d.shareResult.eventId ? ` · event <span class="num">${esc(d.shareResult.eventId)}</span>` : ''}${d.shareResult.simulated ? ' · <strong>SIMULATED — stub room, not real Mattermost.</strong>' : ' · delivered to the live Mattermost room.'}</p>` : ''}
    ${d.shareError ? `<p class="small mt-8 text-red">Sharing failed at ${fmtDateTime(d.shareError.at)}: ${esc(d.shareError.message)}</p>` : ''}
    ${d.revisionRequested ? `<p class="small mt-8">Revision requested by ${esc(d.revisionRequested.by)}, ${fmtDateTime(d.revisionRequested.at)}${d.revisionRequested.note ? `: “${esc(d.revisionRequested.note)}”` : ''}. Ask the facilitator in the room for the revision — it arrives here as a new draft.</p>` : ''}
    <p class="inline-error" id="draft-note" role="alert" hidden></p>
    <div class="btn-row mt-10">
      ${d.status === 'GENERATED' ? '<button class="btn btn-sm" type="button" data-draft-action="review">Start review</button>' : ''}
      ${canAct && !confirm ? '<button class="btn btn-sm" type="button" data-draft-action="share">Share in Mattermost</button>' : ''}
      ${canAct ? '<button class="ghost-btn btn-sm" type="button" data-draft-action="reject">Reject</button>' : ''}
      ${d.status !== 'ARCHIVED' ? '<button class="ghost-btn btn-sm" type="button" data-draft-action="archive">Archive</button>' : ''}
    </div>
    ${confirm ? `<div class="warn-box" role="alert"><h3>Share this draft in ${esc(c.switchRoom)}?</h3>
      <p class="small">The draft will be posted to the room as a draft, labelled as one. <strong>Sharing is NOT approval</strong> — the owner must separately approve any agreement. The facilitator cannot share on its own; this is your decision.</p>
      <div class="btn-row mt-10"><button class="btn btn-sm" type="button" data-draft-action="share-confirm">Confirm share</button> <button class="ghost-btn btn-sm" type="button" data-draft-action="share-cancel">Cancel</button></div></div>` : ''}
    ${canAct ? `<form class="revision-form mt-12" id="revision-form">
      <label for="revision-note">Request a revision (recorded on this draft; the facilitator produces a new draft when you ask in the room)</label>
      <textarea id="revision-note" rows="2" placeholder="What should the facilitator change?"></textarea>
      <p class="mt-8"><button class="ghost-btn btn-sm" type="submit">Request revision</button></p>
      <p class="inline-error" id="revision-error" role="alert" hidden></p></form>` : ''}
  </section>`;
}
function railPanels(c) {
  const participants = `<section class="panel" aria-labelledby="part-h"><h2 id="part-h">Participants</h2>
    <p class="small">${(c.participants || []).map((p) => `${esc(p.name)} — ${esc(p.role)}${p.kind === 'agent' ? ` · <span class="agent-tag">${esc((p.role || 'role').toUpperCase())}</span>` : ''}`).join('<br>')}</p></section>`;
  // Approvals panel (2026-11-06): shown only when there is something to
  // show — a pending proposal, a signed approval, or a rejection. An
  // empty "No pending approval" panel in the rail was noise on every
  // case that had not reached approval yet.
  const approvals = (c.pendingApproval || c.approval || c.rejectedTerms) ? `<section class="panel" aria-labelledby="appr-h"><h2 id="appr-h">Approvals</h2>
    ${c.pendingApproval ? `<p class="small">Pending: <strong>${esc(c.pendingApproval.terms)}</strong><br><span class="muted">requested by ${esc(c.pendingApproval.requestedBy)}</span></p>` : ''}
    ${c.approval ? `<div class="approve-stamp mt-8"><span class="stamp-word">Approved ✓</span><br>“I approve ${esc(c.approval.terms)}.” — <b>${esc(c.approval.approvedBy)}</b></div>` : ''}
    ${c.rejectedTerms ? `<p class="small mt-8">Rejected: <strong>${esc(c.rejectedTerms.terms)}</strong><br><span class="muted">rejected by ${esc(c.rejectedTerms.rejectedBy)}, ${fmtDateTime(c.rejectedTerms.rejectedAt)}</span></p>` : ''}
  </section>` : '';
  const room = `<section class="panel" aria-labelledby="room-h"><h2 id="room-h">Switch room</h2>
    <p class="small"><span class="num">${esc(c.switchRoom)}</span> · ${(c.participants || []).length} members</p>
    <p class="small muted my-6-10">${statusData?.switchMode === 'REAL-SWITCH' ? 'Live Switch room — a real Mattermost channel via the Switch bridge. Messages here are real.' : 'SIMULATED — stub server, not Switch. Transcript opens in a drawer.'}</p>
    <button class="ghost-btn btn-sm" data-room-btn>Open room transcript</button>
  </section>`;
  const ev = `<section class="panel" aria-labelledby="evsum-h"><h2 id="evsum-h">Evidence</h2>
    <p class="evidence-ref">${(c.evidence || []).map((e) => `<span class="tag-ev">[${esc(e.id)}]</span> ${esc(e.type)} — ${esc(e.status)}`).join('<br>') || 'None filed.'}</p>
  </section>`;
  return participants + approvals + room + ev;
}

// ---------- case events ----------
function bindCaseEvents(c) {
  // M12: a citation button ([E1]) switches to the Evidence tab and
  // highlights the matching row — applied at the end of renderCase.
  $$('[data-evidence]', $('#view')).forEach((b) => b.addEventListener('click', () => {
    pendingEvidenceHighlight = b.dataset.evidence;
    currentTab = 'evidence';
    renderCase();
    syncCaseHash();
  }));
  // N1 (QA 2026-11-06 re-run): this binding used to match
  // [data-strategy] anywhere — including #approve-btn, which carried
  // data-strategy too. Enter/Space on the button was swallowed by the
  // row handler (pick() re-rendered first), so keyboard users could
  // never open the approval modal. Scope it to the strategy rows only.
  $$('tr[data-strategy]', $('#view')).forEach((row) => {
    const pick = () => { selectedStrategy = row.dataset.strategy; renderCase(); const el = $(`tr[data-strategy="${selectedStrategy}"]`); if (el) { el.classList.add('flash'); el.focus(); } };
    row.addEventListener('click', pick);
    row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
  });
  $$('[data-sample]', $('#view')).forEach((b) => b.addEventListener('click', () => { courtSample = b.dataset.sample; renderCase(); }));
  const rf = $('#rating-form');
  // L8: inline validation — an out-of-range or non-integer score names
  // its dimension as you type, instead of failing only after submit.
  // The server-side 400 stays the backstop.
  if (rf) {
    const showRatingError = (msg) => {
      const el = $('#rating-error');
      if (el) { el.textContent = msg || ''; el.hidden = !msg; }
    };
    $$('#rating-form input[data-crit]').forEach((inp) => inp.addEventListener('input', () => {
      const v = inp.value === '' ? undefined : Number(inp.value);
      const err = (inp.value !== '' && (!Number.isInteger(v) || v < 1 || v > 5))
        ? `${inp.dataset.crit} must be a whole number from 1 to 5.` : null;
      inp.setAttribute('aria-invalid', err ? 'true' : 'false');
      showRatingError(err);
    }));
  }
  if (rf) rf.addEventListener('submit', async (e) => {
    e.preventDefault();
    const note = $('#rating-note');
    const scores = {};
    $$('#rating-form input[data-crit]').forEach((inp) => { scores[inp.dataset.crit] = inp.value === '' ? undefined : Number(inp.value); });
    const inlineErr = validateRatingScores(scores);
    if (inlineErr) {
      const el = $('#rating-error');
      if (el) { el.textContent = inlineErr; el.hidden = false; }
      const bad = $$('#rating-form input[data-crit]').find((inp) => { const v = scores[inp.dataset.crit]; return !Number.isInteger(v) || v < 1 || v > 5; });
      if (bad) bad.focus();
      return;
    }
    try {
      const res = await api('/api/court/rate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ caseId: c.id, reader: $('#rating-reader').value, sampleCode: $('#rating-sample').value, scores }) });
      // The confirmation must be set AFTER the re-render: renderCase()
      // rebuilds the view (including #rating-note), so a note set before
      // it is wiped within milliseconds and the user never sees it.
      const msg = res.tally ? 'Rating saved — the tally is complete and is shown above.' : `Rating saved — ${res.submitted} of ${res.expected} ratings in. The tally stays hidden until all are submitted.`;
      await reloadCase(c); renderCase();
      const fresh = $('#rating-note');
      if (fresh) fresh.textContent = msg;
    } catch (err) { note.textContent = `Could not save the rating: ${err.message}`; }
  });
  // H11 — version submission (Analysis tab).
  const vf = $('#version-form');
  if (vf) vf.addEventListener('submit', async (e) => {
    e.preventDefault();
    const note = $('#version-note');
    const author = $('#version-author').value.trim();
    const ingredients = parseVersionIngredients($('#version-ingredients').value);
    const steps = $('#version-steps').value.split(/\n/).map((s) => s.trim()).filter(Boolean);
    if (!author) { note.textContent = 'Author must not be empty.'; return; }
    if (!Object.keys(ingredients).length) { note.textContent = 'Ingredients must list at least one “name: amount” line.'; return; }
    try {
      const res = await api('/api/court/version', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ caseId: c.id, author, ingredients, steps: steps.length ? steps : undefined }) });
      const msg = `Version submitted — ${author} is now coded sample ${res.sampleCode}. The mapping stays blind until the tally is complete.`;
      await reloadCase(c); renderCase();
      const fresh = $('#version-note');
      if (fresh) fresh.textContent = msg;
    } catch (err) { note.textContent = `Could not submit the version: ${err.message}`; }
  });
  // H12 — adopt as canonical (Negotiation tab, tally-complete only).
  const adoptBtn = $('#adopt-btn');
  if (adoptBtn) adoptBtn.addEventListener('click', async () => {
    try {
      await api('/api/court/adopt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ caseId: c.id }) });
      await reloadCase(c); renderCase();
      const fresh = $('#adopt-note');
      if (fresh) fresh.textContent = 'Canonical version adopted — recorded in the audit trail. The losing versions stay on the record as footnotes.';
    } catch (err) {
      const el = $('#adopt-note');
      if (el) el.textContent = `Could not adopt: ${err.message}`;
    }
  });
  const ab = $('#approve-btn');
  if (ab) ab.addEventListener('click', () => openApproveModal(c));
  const rb = $('#reject-btn');
  // H10: reject is two-step like approve — a confirmation restating the
  // terms being rejected, never a one-click state change.
  if (rb) rb.addEventListener('click', () => openRejectModal(c));
  // GAP-2: Submit for approval — the only UI path that creates a
  // pending proposal. Disabled immediately on click so a double-click
  // cannot fire twice (the server 400s a duplicate as the backstop);
  // a failure shows the error and re-enables it, leaving the case
  // unchanged. On success submitProposal re-fetches + re-renders and
  // the Approve/Reject buttons replace this one.
  const sb = $('#submit-btn');
  if (sb) sb.addEventListener('click', async () => {
    sb.disabled = true;
    const err = $('#submit-error');
    try {
      const sel = (c.strategies || []).find((x) => x.id === selectedStrategy) || c.strategies[0];
      await submitProposal(c, sel);
    } catch (e) {
      if (err) { err.textContent = e.message; err.hidden = false; }
      sb.disabled = false;
    }
  });
  const cb = $('#complete-btn');
  // M18: completion needs no human gate (unchanged behaviour) — this
  // is the visible "Mark completed" action after approval.
  if (cb) cb.addEventListener('click', async () => {
    try { await transition(c.id, 'COMPLETED'); } catch (e) { showCaseError(e.message); }
  });
  $$('[data-room-btn]', $('#view')).forEach((b) => b.addEventListener('click', () => openRoom(c.id)));
  const evForm = $('#evidence-form');
  if (evForm) evForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('#evidence-error');
    try {
      await api(`/api/cases/${c.id}/evidence`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: $('#evidence-type').value, source: $('#evidence-source').value, note: $('#evidence-note').value }) });
      await reloadCase(c); renderCase();
    } catch (err) { if (errEl) { errEl.textContent = err.message; errEl.hidden = false; } }
  });
  $$('[data-evidence-verify]', $('#view')).forEach((b) => b.addEventListener('click', async () => {
    try {
      await api(`/api/cases/${c.id}/evidence/${b.dataset.evidenceVerify}/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      await reloadCase(c); renderCase();
    } catch (e) { showCaseError(e.message); }
  }));
  $$('[data-verify]', $('#view')).forEach((b) => b.addEventListener('click', async () => {
    try {
      await api('/api/correction/claim', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ caseId: c.id, id: b.dataset.verify, status: 'Verified' }) });
      await reloadCase(c); renderCase();
    } catch (e) { showCaseError(e.message); }
  }));
  $$('[data-clarify]', $('#view')).forEach((b) => b.addEventListener('click', async () => {
    try {
      await api('/api/correction/claim', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ caseId: c.id, id: b.dataset.clarify, status: 'Clarified' }) });
      await reloadCase(c); renderCase();
    } catch (e) { showCaseError(e.message); }
  }));
  $$('[data-approve-claim]', $('#view')).forEach((b) => b.addEventListener('click', async () => {
    try {
      await api('/api/correction/claim', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ caseId: c.id, id: b.dataset.approveClaim, status: 'Corrected' }) });
      await reloadCase(c); renderCase();
    } catch (e) { showCaseError(e.message); }
  }));
  $$('[data-challenge]', $('#view')).forEach((b) => b.addEventListener('click', () => showChallengeForm(c, b.dataset.challenge)));
  // ---------- Agent drafts (§30) ----------
  // Selecting a draft re-renders the detail panel. Actions call the
  // draft endpoints (session-authenticated by api()); after a success
  // the inbox is re-fetched and the tab re-renders, so the new status
  // and the share result are what the server recorded — never an
  // optimistic local guess. A failed action shows the error in
  // #draft-note without re-rendering, so the draft stays in view.
  const draftForAction = () => (caseDrafts[c.id] || []).find((x) => x.id === selectedDraftId) || (caseDrafts[c.id] || [])[0] || null;
  $$('[data-draft-select]', $('#view')).forEach((b) => b.addEventListener('click', () => {
    selectedDraftId = b.dataset.draftSelect;
    shareConfirmId = null;
    renderCase();
  }));
  $$('[data-draft-action]', $('#view')).forEach((b) => b.addEventListener('click', async () => {
    const d = draftForAction();
    if (!d) return;
    const action = b.dataset.draftAction;
    const fail = (e) => { const el = $('#draft-note'); if (el) { el.textContent = e.message; el.hidden = false; } };
    if (action === 'share') { shareConfirmId = d.id; renderCase(); return; }
    if (action === 'share-cancel') { shareConfirmId = null; renderCase(); return; }
    if (action === 'share-confirm') {
      try {
        await api(`/api/drafts/${d.id}/share`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ caseId: c.id }) });
        shareConfirmId = null;
        await loadDraftsFor(c.id); renderCase();
      } catch (e) {
        // The server records a failed share on the draft (shareError),
        // so re-fetch first — the detail then shows the failure — and
        // put the error in the fresh note as well.
        await loadDraftsFor(c.id); renderCase();
        fail(e);
      }
      return;
    }
    try {
      const act = action === 'review' ? 'review' : action === 'reject' ? 'reject' : 'archive';
      await api(`/api/drafts/${d.id}/${act}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
      await loadDraftsFor(c.id); renderCase();
    } catch (e) { fail(e); }
  }));
  const revisionForm = $('#revision-form');
  if (revisionForm) revisionForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = draftForAction();
    if (!d) return;
    const noteInput = $('#revision-note');
    const errEl = $('#revision-error');
    try {
      await api(`/api/drafts/${d.id}/request-revision`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note: noteInput ? noteInput.value : '' }) });
      await loadDraftsFor(c.id); renderCase();
      const fresh = $('#draft-note');
      if (fresh) { fresh.textContent = 'Revision requested — recorded on this draft. Ask the facilitator in the room for the revision; it arrives here as a new draft.'; fresh.hidden = false; }
    } catch (err) {
      if (errEl) { errEl.textContent = err.message; errEl.hidden = false; }
    }
  });
}
function setClaimLocal(caseId, claimId, status, challenge) {
  claimLocal[caseId] = claimLocal[caseId] || {};
  claimLocal[caseId][claimId] = { ...(claimLocal[caseId][claimId] || {}), status };
  if (challenge) claimLocal[caseId][claimId].challenge = challenge;
}
function showChallengeForm(c, claimId) {
  // L7: the form opens in a row directly below the challenged claim,
  // not below the whole table (below the fold on long tables).
  $$('.challenge-row', $('#view')).forEach((r) => r.remove());
  const row = $(`tr[data-claim="${claimId}"]`, $('#view'));
  const claim = (c.claims || []).find((cl) => cl.id === claimId);
  // M15: each evidence option names what the evidence says, not just its code.
  const evOptions = (c.evidence || []).map((e) => `<option value="${esc(e.id)}">[${esc(e.id)}] ${esc(e.type)}${e.note ? ` — ${esc(e.note)}` : ''}</option>`).join('');
  const formHtml = `<form class="challenge-form" id="challenge-form">
    <label class="visually-hidden" for="challenge-text">Correction for ${esc(claimId)}</label>
    <input id="challenge-text" placeholder="Correction for ${esc(claimId)} — e.g. “Survey was co-led with Dr Chen”" required>
    <select id="challenge-ev" aria-label="Evidence to cite">${evOptions}<option value="">No evidence</option></select>
    <button class="btn btn-sm" type="submit">Submit challenge as guest</button>
    <button class="ghost-btn btn-sm" type="button" id="challenge-cancel">Cancel</button>
  </form><p class="small muted">The guest challenges with evidence; the host approves. The original transcript is preserved.</p>`;
  if (row) {
    row.insertAdjacentHTML('afterend', `<tr class="challenge-row"><td colspan="5">${formHtml}</td></tr>`);
  } else {
    return; // No matching row — nothing to attach the form to.
  }
  $('#challenge-cancel').addEventListener('click', () => { $$('.challenge-row', $('#view')).forEach((r) => r.remove()); const s = $('#challenge-slot'); if (s) s.innerHTML = ''; });
  $('#challenge-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = $('#challenge-text').value.trim();
    const ev = $('#challenge-ev').value;
    try {
      await api('/api/correction/claim', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ caseId: c.id, id: claimId, text: claim?.text || '', status: 'Disputed', challenge: { text, evidence: ev || null } }) });
      await reloadCase(c); renderCase();
    } catch (err) { showCaseError(err.message); }
  });
  $('#challenge-text').focus();
}

// ---------- focus management (QA 2026-11-06) ----------
// Dialogs return focus to the element that opened them and keep Tab
// inside while open; without this, keyboard users lose their place
// (the drawer used to return focus to <body> on close).
let lastFocusBeforeDialog = null;
function focusables(container) {
  return [...container.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
    .filter((el) => !el.disabled && el.offsetParent !== null);
}
function trapTab(container, e) {
  if (e.key !== 'Tab') return;
  const els = focusables(container);
  if (!els.length) return;
  const first = els[0], last = els[els.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}
function rememberFocus() { lastFocusBeforeDialog = document.activeElement; }
function restoreFocus() {
  if (lastFocusBeforeDialog && document.contains(lastFocusBeforeDialog)) lastFocusBeforeDialog.focus();
  lastFocusBeforeDialog = null;
}

// ---------- approval modal ----------
function closeModal() {
  $('#modal-backdrop').hidden = true;
  restoreFocus();
}
function openApproveModal(c) {
  rememberFocus();
  const s = (c.strategies || []).find((x) => x.id === selectedStrategy) || c.strategies[0];
  const terms = termsForStrategy(s, c);
  $('#modal-title').textContent = 'Confirm approval';
  $('#modal-terms').textContent = `I approve ${terms.full}. — Mara (owner), case ${c.id}`;
  // H7: the financial consequences and the recommendation, from the
  // already-computed strategy data — the owner signs with them in view.
  $('#modal-impact').textContent = `Impact: ${strategyImpactLine(c, s)}`;
  $('#modal-recommendation').textContent = `Recommendation: ${s.recommendation || '—'}`;
  $('#modal-confirm').textContent = 'Approve these terms';
  $('#modal-note').textContent = 'This records a human approval in the audit trail. Agents propose; only a human may approve.';
  $('#modal-error').hidden = true;
  $('#modal-backdrop').hidden = false;
  $('#modal-confirm').focus();
  $('#modal-confirm').onclick = async () => {
    const btn = $('#modal-confirm');
    btn.disabled = true;
    try {
      const pending = c.pendingApproval;
      // Same proposal as the pending one (e.g. P2 = counter-019) → approve it directly.
      const sameProposal = pending && PROPOSAL_TO_STRATEGY[pending.proposalId] === s.id;
      if (!sameProposal) {
        // Re-route the pending approval through the state machine so the
        // recorded approval carries exactly these terms (GAP-2: shared
        // submitProposal helper with the canonical P-number proposalId).
        await submitProposal(c, s, true);
      }
      await api(`/api/cases/${c.id}/transition`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: 'APPROVED' }) });
      closeModal();
      details[c.id] = await api(`/api/cases/${c.id}`);
      cases = await api('/api/cases');
      currentTab = 'audit';
      render();
    } catch (e) {
      const err = $('#modal-error'); err.textContent = e.message; err.hidden = false;
    } finally { btn.disabled = false; }
  };
}
// H10 (remediation 2026-11-06): reject mirrors the approve pattern —
// a two-step confirmation restating the terms being rejected, in the
// same dialog. The rejected terms are recorded by the engine
// (rejectedTerms) and surfaced in the Approvals panel + audit (M20).
function openRejectModal(c) {
  rememberFocus();
  const s = (c.strategies || []).find((x) => x.id === selectedStrategy) || c.strategies[0];
  const terms = c.pendingApproval?.terms
    || termsForStrategy(s, c).full || 'pending terms';
  $('#modal-title').textContent = 'Confirm rejection';
  $('#modal-terms').textContent = `I reject ${terms}. — Mara (owner), case ${c.id}`;
  $('#modal-impact').textContent = `Impact if rejected: ${strategyImpactLine(c, s)} — the supplier's ${money(c.input.newPrice)} proposal stays unresolved; the case moves to REJECTED and the rejected terms are recorded in the audit trail.`;
  $('#modal-recommendation').textContent = `Recommendation: ${s.recommendation || '—'}`;
  $('#modal-confirm').textContent = 'Reject these terms';
  $('#modal-note').textContent = 'This records a human rejection in the audit trail. The rejected terms stay on the record.';
  $('#modal-error').hidden = true;
  $('#modal-backdrop').hidden = false;
  $('#modal-confirm').focus();
  $('#modal-confirm').onclick = async () => {
    const btn = $('#modal-confirm');
    btn.disabled = true;
    try {
      await transition(c.id, 'REJECTED');
      closeModal();
    } catch (e) {
      const err = $('#modal-error'); err.textContent = e.message; err.hidden = false;
    } finally { btn.disabled = false; }
  };
}
$('#modal-cancel').addEventListener('click', closeModal);
$('#modal-backdrop').addEventListener('click', (e) => { if (e.target === $('#modal-backdrop')) closeModal(); });
$('#modal-backdrop').addEventListener('keydown', (e) => trapTab($('#modal-backdrop'), e));

// ---------- room drawer ----------
function openRoom(caseId) {
  rememberFocus();
  roomCaseId = caseId;
  renderRoom();
  $('#room-drawer').hidden = false;
  $('#drawer-backdrop').hidden = false;
  // L14: while the drawer (a modal dialog) is open, the app behind it
  // is inert — keyboard and pointer users cannot reach it.
  document.querySelector('.app').inert = true;
  document.querySelector('.bottomnav').inert = true;
  $('#room-text').focus();
}
function closeRoom() {
  if ($('#room-drawer').hidden) return;
  $('#room-drawer').hidden = true;
  $('#drawer-backdrop').hidden = true;
  document.querySelector('.app').inert = false;
  document.querySelector('.bottomnav').inert = false;
  roomCaseId = null;
  restoreFocus();
}
$('#room-drawer').addEventListener('keydown', (e) => trapTab($('#room-drawer'), e));
// M21 (2026-11-06): the drawer shows the room's message timeline —
// live Switch messages in real mode (GET /api/switch/messages), the
// app-stored transcript in stub mode. The mandate box that used to sit
// here duplicated the rail; it is gone. The empty state renders only
// when the room truly has no messages.
async function renderRoom() {
  const caseId = roomCaseId;
  const c = details[caseId]; if (!c) return;
  $('#drawer-title').textContent = `Room ${c.switchRoom}`;
  $('#drawer-sub').textContent = `${c.id} — ${c.title} · ${(c.participants || []).map((p) => p.name).join(', ')}`;
  let msgs = c.messages || [];
  let notice = '';
  try {
    const r = await api(`/api/switch/messages?caseId=${encodeURIComponent(c.id)}`);
    if (roomCaseId !== caseId) return; // drawer moved on while loading
    msgs = r.messages || [];
    if (r.error) notice = `<p class="inline-error">${esc(r.error)} Showing stored messages.</p>`;
  } catch (e) {
    if (roomCaseId !== caseId) return;
    notice = `<p class="inline-error">Could not load the room timeline (${esc(e.message)}). Showing stored messages.</p>`;
  }
  $('#room-log').innerHTML = notice + (msgs.length
    ? msgs.map((msg) => `<div class="room-msg"><div class="rm-head"><b>${esc(msg.author)}</b> · ${msg.at ? fmtTime(msg.at) : '—'} ${/agent/i.test(msg.author) ? '<span class="agent-tag">AGENT</span>' : ''}${msg.localOnly ? ' <span class="muted small">(stored locally — not in the live room)</span>' : ''}</div>${esc(msg.text)}</div>`).join('')
    : '<p class="empty">No messages yet in this room. Post below — ' + (statusData?.switchMode === 'REAL-SWITCH' ? 'it goes to the live Switch room (real Mattermost channel) and is logged in the audit trail.' : statusData?.switchMode === 'SWITCH-UNREACHABLE' ? 'the Switch server is currently unreachable, so the message will not be delivered. Check the server and retry.' : 'it goes to the SIMULATED stub transcript and is logged in the audit trail.') + '</p>');
}
$('#drawer-close').addEventListener('click', closeRoom);
$('#drawer-backdrop').addEventListener('click', closeRoom);
$('#room-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const c = details[roomCaseId]; if (!c) return;
  const text = $('#room-text').value.trim(); if (!text) return;
  try {
    await api('/api/switch/post', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ caseId: c.id, room: c.switchRoom, author: 'Mara (owner)', text }) });
    $('#room-text').value = '';
    details[c.id] = await api(`/api/cases/${c.id}`);
    // GAP-2 staleness: the post adds a message + audit event to the
    // case, so re-render the case view behind the drawer — otherwise
    // the audit tab still shows the pre-post state when the drawer
    // closes, until the next tab switch or reload. The drawer itself
    // is outside #view, so this render does not disturb it or its focus.
    render();
    renderRoom();
  } catch (err) { $('#room-log').insertAdjacentHTML('beforeend', `<p class="inline-error">${esc(err.message)}</p>`); }
});

// ---------- nav / search / boot ----------
$$('.nav-item').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
$('#switch-recheck').addEventListener('click', recheckSwitch);
$('#search').addEventListener('input', (e) => {
  searchQuery = e.target.value;
  if (currentCaseId || (view !== 'overview' && view !== 'cases')) setView('cases');
  else render();
});
$('#search').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { const first = filteredCases()[0]; if (first) openCase(first.id); }
});
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#search').focus(); }
  if (e.key === 'Escape') { closeRoom(); if (!$('#modal-backdrop').hidden) closeModal(); }
});

(async function boot() {
  const logoutBtn = document.getElementById('logout-btn');
  if (logoutBtn) logoutBtn.addEventListener('click', logout);
  try {
    // A session token is required before any mutating call — establish
    // it first, and fail loudly (not silently) if the server will not
    // issue one. loadAll() only reads, so a failed session still shows
    // the error instead of a half-working app.
    await ensureSession();
    await loadAll();
    // Hash route first; the legacy ?case=…&tab=… URL still works and is
    // rewritten to its hash form.
    const params = new URLSearchParams(location.search);
    const deep = params.get('case');
    if (deep) {
      // NEW-1: openCase resolves on demand — a ?case= link to a case
      // created after boot no longer falls through to the dashboard.
      const tab = params.get('tab');
      openCase(deep, CASE_TABS.includes(tab) ? tab : 'overview');
    } else if (!(await applyRoute(parseHash()))) {
      render();
    }
  } catch (e) {
    $('#view').innerHTML = `<section class="panel"><h2>Could not load CONVERGE</h2><p>${esc(e.message)}</p><p class="small muted">Is the server running? <span class="num">npm start</span> (port 3100).</p></section>`;
  }
})();
