/* Standalone LNP formulation calculator — a faithful JS port of the mRNA/pDNA
   calculator from the Streamlit app (lnp/pages/2_*.py). Same formulas, so the
   numbers match; no Python, so it loads instantly.

   The layout is organised for quick bench use: a small set of run parameters is
   always visible, the lipid-chemistry fields (set by the preset) are tucked into
   a collapsible section, and recording is explicit — Calculate previews a run,
   then Save adds it to the history / CSV. */
'use strict';

// Lipid compositions of FDA-approved LNPs (see the FDA Approved Formulations page).
const PRESETS = {
  'SM-102 (Moderna)': {
    components: 'SM-102 / DSPC / Cholesterol / DMG-PEG 2000',
    ion_mw: 710.182, helper_mw: 790.147, chol_mw: 386.654, peg_mw: 2509.2,
    ion_ratio: 50.0, helper_ratio: 10.0, chol_ratio: 38.5, peg_ratio: 1.5,
  },
  'D-Lin-MC3-DMA (Onpattro)': {
    components: 'D-Lin-MC3-DMA / DSPC / Cholesterol / DMG-PEG 2000',
    ion_mw: 642.1, helper_mw: 790.147, chol_mw: 386.654, peg_mw: 2509.2,
    ion_ratio: 50.0, helper_ratio: 10.0, chol_ratio: 38.5, peg_ratio: 1.5,
  },
  'ALC-0315 (Pfizer-BioNTech)': {
    components: 'ALC-0315 / DSPC / Cholesterol / ALC-0159',
    ion_mw: 766.0, helper_mw: 790.147, chol_mw: 386.654, peg_mw: 2332.0,
    ion_ratio: 46.3, helper_ratio: 9.4, chol_ratio: 42.7, peg_ratio: 1.6,
  },
};

// Extra-buffer factors for bulk preparation: ethanol phase x1.5, aqueous phase x1.2.
const BULK = {
  'Helper (μL)': 1.5, 'Cholesterol (μL)': 1.5, 'PEG (μL)': 1.5, 'Ethanol (μL)': 1.5,
  'Ethanol Master Mix (μL)': 1.5, 'Ion Lipid (μL)': 1.5, 'Ethanol Phase Total (μL)': 1.5,
  '250mM Citrate (μL)': 1.2, '100mM Citrate (μL)': 1.2, 'Water (μL)': 1.2,
  'Aqueous Master Mix (μL)': 1.2, 'Nucleic Acid (μL)': 1.2, 'Aqueous Phase Total (μL)': 1.2,
  'RNA (μg)': 1.2, 'DNA (μg)': 1.2,
};

function fmtRatio(v) {
  return Number.isInteger(v) ? `${v}:1` : `${v.toFixed(1)}:1`;
}

// N/P ratio: P (μmol) = nucleic-acid mass (μg) / 330; N (μmol) = ionizable-lipid μmol × amines.
function npRatio(naMassUg, ionLipidMoles, amines) {
  const phosphateUmol = (naMassUg * 1e-6) / 330.0 * 1e6;
  const amineUmol = ionLipidMoles * amines;
  return { np: phosphateUmol > 0 ? amineUmol / phosphateUmol : 0, amineUmol, phosphateUmol };
}

// Core formulation: returns the eight pipetting volumes plus the derived totals.
function makeFormulation(p) {
  const ionMoles = (p.scale * p.ionToNaRatio) / p.ionMw;
  const helperMoles = ionMoles * p.helperRatio / p.ionRatio;
  const cholMoles = ionMoles * p.cholRatio / p.ionRatio;
  const pegMoles = ionMoles * p.pegRatio / p.ionRatio;

  const ionMass = ionMoles * p.ionMw;
  const helperMass = helperMoles * p.helperMw;
  const cholMass = cholMoles * p.cholMw;
  const pegMass = pegMoles * p.pegMw;

  const finalVol = p.scale / 0.1;
  const ionVol = ionMass / p.ionConc;
  const helperVol = helperMass / p.helperConc;
  const cholVol = cholMass / p.cholConc;
  const pegVol = pegMass / p.pegConc;
  const ethanol = finalVol / (p.aqEthRatio + 1) - ionVol - helperVol - cholVol - pegVol;
  const ethanolPhase = ionVol + helperVol + cholVol + pegVol + ethanol;

  const aqueousPhase = finalVol * (p.aqEthRatio / (p.aqEthRatio + 1));
  const naVol = p.scale / p.stockConc;
  const citrateVol = 0.1 * aqueousPhase;
  const waterVol = aqueousPhase - naVol - citrateVol;

  return {
    ionVol, helperVol, cholVol, pegVol, ethanol, naVol, citrateVol, waterVol,
    ethanolPhase, aqueousPhase, ionMoles,
    ethanolMasterMix: helperVol + cholVol + pegVol + ethanol, // ion lipid added separately
    aqueousMasterMix: citrateVol + waterVol,
  };
}

const num = (v) => (Number.isFinite(v) ? v : 0);
const f2 = (v) => num(v).toFixed(2);

// One panel (mRNA or pDNA). `kind` picks the labels/defaults that differ between them.
function buildPanel(kind) {
  const isMrna = kind === 'mrna';
  const panel = document.getElementById(`panel-${kind}`);
  const naShort = isMrna ? 'RNA' : 'DNA';
  const citrateKey = isMrna ? '100mM Citrate (μL)' : '250mM Citrate (μL)';
  const defaults = isMrna
    ? { scale: 3, stock: 1, np: 6, mass: 10, aq: 3 }
    : { scale: 5, stock: 1, np: 8, mass: 17, aq: 3 };
  const history = [];
  let pending = null; // the last calculated-but-not-yet-saved run

  const field = (label, id, value, step, help) => `
    <label class="field">
      <span class="field-label">${label}${help ? ` <abbr title="${help}">ⓘ</abbr>` : ''}</span>
      <input type="number" id="${kind}-${id}" value="${value}" step="${step}" min="0" inputmode="decimal">
    </label>`;

  panel.innerHTML = `
    <div class="note ${isMrna ? 'note-mrna' : 'note-pdna'}">
      ${isMrna
        ? 'This calculator is designed for messenger RNA (mRNA). For mRNA delivery, the citrate buffer stock is typically 100 mM, added at 1/10 of the aqueous phase (10 mM final).'
        : 'This calculator is designed for double-stranded plasmid DNA (dsDNA). For single-stranded DNA (ssDNA), adjust the calculations accordingly. For pDNA delivery, the citrate buffer concentration is typically 25 mM.'}
    </div>

    <div class="setup-row">
      <label class="field preset-field">
        <span class="field-label">Preset Formulation</span>
        <select id="${kind}-preset">${Object.keys(PRESETS).map((n) => `<option>${n}</option>`).join('')}</select>
        <span class="components" id="${kind}-components"></span>
      </label>
      <fieldset class="mode">
        <legend>Input method</legend>
        <label><input type="radio" name="${kind}-mode" value="np" checked> N/P Ratio</label>
        <label><input type="radio" name="${kind}-mode" value="mass"> Mass Ratio</label>
      </fieldset>
    </div>

    <h2>📋 ${naShort} Run Parameters</h2>
    <div class="grid quick">
      ${field(`${naShort} Scale (μg)`, 'scale', defaults.scale, 1, isMrna ? '' : 'Minimum DNA per LNP is typically ~3 μg')}
      ${field(`${naShort} Stock (μg/μL)`, 'stock', defaults.stock, 0.1, `Concentration of the ${naShort} stock solution`)}
      <label class="field" id="${kind}-np-field">
        <span class="field-label">N/P Ratio <abbr title="${isMrna ? 'N/P 6 ≈ Mass Ratio ~10:1 for SM-102' : 'N/P 8 ≈ Mass Ratio ~17:1 for SM-102'}">ⓘ</abbr></span>
        <input type="number" id="${kind}-np" value="${defaults.np}" step="0.5" min="0" inputmode="decimal">
      </label>
      <label class="field" id="${kind}-mass-field" hidden>
        <span class="field-label">Ionizable Lipid to ${naShort} Mass Ratio</span>
        <input type="number" id="${kind}-mass" value="${defaults.mass}" step="${isMrna ? 0.1 : 1}" min="0" inputmode="decimal">
      </label>
      ${field('Aqueous : Ethanol Ratio', 'aq', defaults.aq, 0.1, 'Common ratio is 3:1')}
      ${field('Bulk Preparation Times', 'bulk', 1, 1, 'Prepare extra volume for bulk LNP formulation')}
      ${field('Amines per Ionizable Lipid', 'amines', 1, 1, 'Ionizable tertiary amine groups per lipid molecule')}
    </div>

    <p class="mass-info" id="${kind}-massinfo"></p>

    <details class="advanced">
      <summary><span class="adv-caret">▸</span> ⚗️ Lipid chemistry <span class="adv-hint">— set by the preset; open to edit MW, stock concentration and molar %</span></summary>
      <div class="grid">
        ${field('Ionizable Lipid MW (μg/μmol)', 'ion_mw', '', 1, 'Set by the preset; edit for other lipids')}
        ${field('Helper Lipid MW (μg/μmol)', 'helper_mw', '', 1, 'DSPC MW = 790.147')}
        ${field('Cholesterol MW (μg/μmol)', 'chol_mw', '', 1, 'Cholesterol MW = 386.654')}
        ${field('PEG-Lipid MW (μg/μmol)', 'peg_mw', '', 1, 'DMG-PEG 2000 = 2509.2, ALC-0159 = 2332.0')}

        ${field('Ionizable Lipid Conc (μg/μL)', 'ion_conc', 10, 1, '')}
        ${field('Helper Lipid Conc (μg/μL)', 'helper_conc', 10, 1, '')}
        ${field('Cholesterol Conc (μg/μL)', 'chol_conc', 10, 1, '')}
        ${field('PEG-Lipid Conc (μg/μL)', 'peg_conc', 10, 1, '')}

        ${field('Ionizable Lipid Molar %', 'ion_ratio', '', 0.1, '')}
        ${field('Helper Lipid Molar %', 'helper_ratio', '', 0.1, '')}
        ${field('Cholesterol Molar %', 'chol_ratio', '', 0.1, '')}
        ${field('PEG-Lipid Molar %', 'peg_ratio', '', 0.1, '')}
      </div>
    </details>

    <div class="actions">
      <label class="field name-field">
        <span class="field-label">Formulation Name <span class="opt">(optional — auto-named if blank)</span></span>
        <input type="text" id="${kind}-name" placeholder="auto: ${naShort}-SM-102-1">
      </label>
      <button type="button" class="go" id="${kind}-calc">📊 Calculate &amp; save</button>
      <button type="button" class="go ghost" id="${kind}-copy" disabled>📋 Copy all</button>
    </div>
    <p class="autosave-hint">Every calculation is added to the history below automatically.</p>
    <p class="err" id="${kind}-err" hidden></p>

    <div id="${kind}-result"></div>

    <div id="${kind}-history-wrap" hidden>
      <hr>
      <h2>📋 ${naShort} Formulation History <span class="hist-count" id="${kind}-count"></span></h2>
      <div class="table-scroll"><table id="${kind}-history"></table></div>
      <p class="caption">Bulk columns appear when Bulk Preparation Times &gt; 1: volume × Bulk Times, plus extra buffer (ethanol phase ×1.5, aqueous phase and nucleic acid ×1.2).</p>
      <div class="history-actions">
        <button type="button" class="go ghost" id="${kind}-csv">📥 Download ${naShort} History (CSV)</button>
        <button type="button" class="go ghost danger" id="${kind}-clear">🗑️ Clear ${naShort} History</button>
      </div>
    </div>`;

  const $ = (id) => document.getElementById(`${kind}-${id}`);
  const val = (id) => parseFloat($(id).value);

  function applyPreset() {
    const p = PRESETS[$('preset').value];
    $('ion_mw').value = p.ion_mw;
    $('helper_mw').value = p.helper_mw;
    $('chol_mw').value = p.chol_mw;
    $('peg_mw').value = p.peg_mw;
    $('ion_ratio').value = p.ion_ratio;
    $('helper_ratio').value = p.helper_ratio;
    $('chol_ratio').value = p.chol_ratio;
    $('peg_ratio').value = p.peg_ratio;
    $('components').textContent = p.components;
  }
  applyPreset();
  $('preset').addEventListener('change', applyPreset);

  function mode() {
    return panel.querySelector(`input[name="${kind}-mode"]:checked`).value;
  }
  function syncMode() {
    const np = mode() === 'np';
    $('np-field').hidden = !np;
    $('mass-field').hidden = np;
    updateMassInfo();
  }
  panel.querySelectorAll(`input[name="${kind}-mode"]`).forEach((r) => r.addEventListener('change', syncMode));

  // The mass ratio derived from an N/P ratio: Mass Ratio = (N/P × MW) / (Amines × 330).
  function massRatio() {
    if (mode() === 'np') return (val('np') * val('ion_mw')) / (val('amines') * 330);
    return val('mass');
  }
  function updateMassInfo() {
    if (mode() === 'np') {
      $('massinfo').hidden = false;
      $('massinfo').textContent = `📊 Calculated Mass Ratio: ${massRatio().toFixed(2)}:1 (from N/P ratio ${val('np').toFixed(2)})`;
    } else {
      $('massinfo').hidden = true;
    }
  }
  ['np', 'ion_mw', 'amines'].forEach((id) => $(id).addEventListener('input', updateMassInfo));
  syncMode();

  // Compute a run from the current inputs; returns null (and shows the error) if invalid.
  function compute() {
    $('err').hidden = true;
    if (!(val('stock') > 0) || !(val('ion_mw') > 0) || !(val('ion_conc') > 0)) {
      $('err').hidden = false;
      $('err').textContent = 'All concentrations and MWs must be positive values!';
      return null;
    }
    const scale = val('scale');
    const amines = val('amines');
    const times = Math.max(1, Math.round(val('bulk')) || 1);
    const massR = massRatio();
    const v = makeFormulation({
      scale, stockConc: val('stock'), ionToNaRatio: massR, aqEthRatio: val('aq'),
      ionMw: val('ion_mw'), helperMw: val('helper_mw'), cholMw: val('chol_mw'), pegMw: val('peg_mw'),
      ionConc: val('ion_conc'), helperConc: val('helper_conc'), cholConc: val('chol_conc'), pegConc: val('peg_conc'),
      ionRatio: val('ion_ratio'), helperRatio: val('helper_ratio'), cholRatio: val('chol_ratio'), pegRatio: val('peg_ratio'),
    });
    const { np } = npRatio(scale, v.ionMoles, amines);
    const preset = $('preset').value;
    // Auto-name when the field is blank, so one click records a run with no typing.
    const typed = $('name').value.trim();
    const name = typed || `${naShort}-${preset.split(' (')[0]}-${history.length + 1}`;
    return { v, np, scale, amines, times, massR, name, preset };
  }

  function calculate() {
    const r = compute();
    if (!r) { $('copy').disabled = true; pending = null; return; }
    pending = r;
    renderResult(r);
    $('copy').disabled = false;
    // Auto-save to history; skip only an exact repeat of the previous run.
    const rec = recordOf(r);
    const last = history[history.length - 1];
    if (!last || JSON.stringify(last) !== JSON.stringify(rec)) {
      history.push(rec);
      renderHistory();
      flash($('calc'), '✓ Saved to history');
    } else {
      flash($('calc'), '✓ Calculated');
    }
  }

  function renderResult(r) {
    const { v, np, scale, times, massR } = r;
    const target = v.ethanolPhase + v.aqueousPhase;
    const bulk = times > 1;

    // One phase sub-table: component rows, a phase subtotal, and (in bulk mode)
    // the master mix and scaled phase total with its buffer factor.
    const phaseTable = (rows, subtotal, mmLabel, mmVal, factor) => {
      let h = '<div class="table-scroll"><table class="result"><tbody>';
      h += rows.map((row) => `<tr><td>${row[0]}</td><td>${f2(row[1])}</td></tr>`).join('');
      h += `<tr class="subtotal"><td>Phase total</td><td>${f2(subtotal)}</td></tr>`;
      if (bulk) {
        h += `<tr class="bulk"><td>${mmLabel} ×${times} (${factor}×)</td><td>${f2(mmVal * times * factor)}</td></tr>`;
        h += `<tr class="bulk total"><td>Phase total ×${times} (${factor}×)</td><td>${f2(subtotal * times * factor)}</td></tr>`;
      }
      return h + '</tbody></table></div>';
    };

    const ethRows = [
      ['Ionizable Lipid', v.ionVol], ['Helper Lipid', v.helperVol], ['Cholesterol', v.cholVol],
      ['PEG-Lipid', v.pegVol], ['Ethanol', v.ethanol],
    ];
    const aqRows = [[naShort, v.naVol], ['Citrate', v.citrateVol], ['Water', v.waterVol]];

    let html = '<div class="result-card">';
    html += `<div class="result-stats">
      <div class="stat"><span class="stat-k">N/P Ratio</span><span class="stat-v">${np.toFixed(3)}</span></div>
      <div class="stat"><span class="stat-k">Mass Ratio</span><span class="stat-v">${fmtRatio(massR)}</span></div>
      <div class="stat"><span class="stat-k">Target LNP Volume</span><span class="stat-v">${f2(target)} μL</span></div>
      ${bulk ? `<div class="stat"><span class="stat-k">Bulk Total ×${times}</span><span class="stat-v">${f2(v.ethanolPhase * times * 1.5 + v.aqueousPhase * times * 1.2)} μL</span></div>` : ''}
    </div>`;
    html += '<h3>Pipetting volumes</h3>';
    html += '<div class="phases">';
    html += `<div class="phase phase-eth">
      <div class="phase-head">🧪 Ethanol phase <span>${f2(v.ethanolPhase)} μL</span></div>
      ${phaseTable(ethRows, v.ethanolPhase, 'Master mix (helper + chol + PEG + EtOH)', v.ethanolMasterMix, 1.5)}
    </div>`;
    html += `<div class="phase phase-aq">
      <div class="phase-head">💧 Aqueous phase <span>${f2(v.aqueousPhase)} μL</span></div>
      ${phaseTable(aqRows, v.aqueousPhase, 'Master mix (citrate + water)', v.aqueousMasterMix, 1.2)}
    </div>`;
    html += '</div>';
    if (bulk) html += '<p class="caption">Ethanol-phase master mix excludes the ionizable lipid (added separately). Buffer factors: ethanol phase ×1.5, aqueous phase ×1.2.</p>';

    // Full parameter summary, so the whole run is on screen without the history table.
    const comp = $('components').textContent;
    const summary = [
      ['Name', r.name],
      ['Preset', r.preset],
      ['Components', comp],
      [`${naShort} scale`, `${f2(scale)} μg`],
      [`${naShort} stock`, `${val('stock')} μg/μL`],
      ['N/P ratio', np.toFixed(3)],
      ['Mass ratio', fmtRatio(massR)],
      ['Aqueous : Ethanol', `${val('aq')} : 1`],
      ['Bulk times', `×${times}`],
      ['Amines / lipid', `${val('amines')}`],
      ['Molar % · Ion/Helper/Chol/PEG', `${val('ion_ratio')} / ${val('helper_ratio')} / ${val('chol_ratio')} / ${val('peg_ratio')}`],
      ['MW · Ion/Helper/Chol/PEG', `${val('ion_mw')} / ${val('helper_mw')} / ${val('chol_mw')} / ${val('peg_mw')}`],
    ];
    html += '<h3>Formulation summary</h3><div class="summary-grid">';
    html += summary.map(([k, vv]) => `<div class="sum"><span class="sum-k">${k}</span><span class="sum-v">${vv}</span></div>`).join('');
    html += '</div>';
    html += '</div>';
    $('result').innerHTML = html;
  }

  // Build the history record keyed exactly as the Streamlit version so the CSV matches.
  function recordOf(r) {
    const { v, np, scale, times, massR } = r;
    const rec = { Name: r.name, Preset: r.preset };
    if (!isMrna) rec['Ion Lipid (MW)'] = f2(val('ion_mw'));
    Object.assign(rec, {
      'Helper (μL)': f2(v.helperVol), 'Cholesterol (μL)': f2(v.cholVol), 'PEG (μL)': f2(v.pegVol),
      'Ethanol (μL)': f2(v.ethanol), 'Ethanol Master Mix (μL)': f2(v.ethanolMasterMix),
      'Ion Lipid (μL)': f2(v.ionVol), 'Ethanol Phase Total (μL)': f2(v.ethanolPhase),
      [citrateKey]: f2(v.citrateVol), 'Water (μL)': f2(v.waterVol),
      'Aqueous Master Mix (μL)': f2(v.aqueousMasterMix), 'Nucleic Acid (μL)': f2(v.naVol),
      'Aqueous Phase Total (μL)': f2(v.aqueousPhase), 'Bulk Times': times,
      [`${naShort} (μg)`]: f2(scale), 'N/P Ratio': np.toFixed(3),
      [`Ion:${naShort} Ratio`]: fmtRatio(massR),
      'Ion%': `${val('ion_ratio').toFixed(1)}%`, 'Helper%': `${val('helper_ratio').toFixed(1)}%`,
      'Chol%': `${val('chol_ratio').toFixed(1)}%`, 'PEG%': `${val('peg_ratio').toFixed(2)}%`,
      [isMrna ? 'Target LNP Volume (μL)' : 'LNP total (μL)']: f2(v.ethanolPhase + v.aqueousPhase),
    });
    return rec;
  }

  // Copy a complete plain-text report of the current run for a lab notebook.
  function copyResult() {
    if (!pending) return;
    const { v, np, scale, times, massR, name, preset } = pending;
    const comp = $('components').textContent;
    const pad = (s) => String(s).padEnd(18);
    const L = [
      `LNP ${naShort} formulation — ${name}`,
      `Preset: ${preset} (${comp})`,
      `${naShort} scale ${f2(scale)} µg · stock ${val('stock')} µg/µL`,
      `N/P ${np.toFixed(3)} · Mass ratio ${fmtRatio(massR)} · Aqueous:Ethanol ${val('aq')}:1 · Amines/lipid ${val('amines')}`,
      `Molar % (Ion/Helper/Chol/PEG) ${val('ion_ratio')}/${val('helper_ratio')}/${val('chol_ratio')}/${val('peg_ratio')}`,
      `MW (Ion/Helper/Chol/PEG) ${val('ion_mw')}/${val('helper_mw')}/${val('chol_mw')}/${val('peg_mw')}`,
      '',
      'Ethanol phase (µL)',
      `  ${pad('Ionizable Lipid')}${f2(v.ionVol)}`,
      `  ${pad('Helper Lipid')}${f2(v.helperVol)}`,
      `  ${pad('Cholesterol')}${f2(v.cholVol)}`,
      `  ${pad('PEG-Lipid')}${f2(v.pegVol)}`,
      `  ${pad('Ethanol')}${f2(v.ethanol)}`,
      `  ${pad('Phase total')}${f2(v.ethanolPhase)}`,
      'Aqueous phase (µL)',
      `  ${pad(naShort)}${f2(v.naVol)}`,
      `  ${pad('Citrate')}${f2(v.citrateVol)}`,
      `  ${pad('Water')}${f2(v.waterVol)}`,
      `  ${pad('Phase total')}${f2(v.aqueousPhase)}`,
      `Target LNP volume ${f2(v.ethanolPhase + v.aqueousPhase)} µL`,
    ];
    if (times > 1) {
      L.push('', `Bulk ×${times}:`,
        `  Ethanol master mix ×${times} (1.5×): ${f2(v.ethanolMasterMix * times * 1.5)} µL (+ ion lipid ${f2(v.ionVol * times * 1.5)} µL separately)`,
        `  Ethanol phase total ×${times} (1.5×): ${f2(v.ethanolPhase * times * 1.5)} µL`,
        `  Aqueous master mix ×${times} (1.2×): ${f2(v.aqueousMasterMix * times * 1.2)} µL`,
        `  Aqueous phase total ×${times} (1.2×): ${f2(v.aqueousPhase * times * 1.2)} µL`);
    }
    const text = L.join('\n');
    const done = () => flash($('copy'), '✓ Copied');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
    } else {
      fallbackCopy(text, done);
    }
  }
  function fallbackCopy(text, done) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); done(); } catch (e) { /* ignore */ }
    document.body.removeChild(ta);
  }
  function flash(btn, msg) {
    const prev = btn.textContent;
    btn.textContent = msg;
    btn.classList.add('flash');
    setTimeout(() => { btn.textContent = prev; btn.classList.remove('flash'); }, 1400);
  }

  $('calc').addEventListener('click', calculate);
  $('copy').addEventListener('click', copyResult);
  // Enter anywhere in the panel's inputs recalculates for quick iteration.
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); calculate(); }
  });

  // History as a vertical table: parameters as rows, one column per formulation,
  // with an extra bulk column beside any run whose Bulk Times > 1.
  function verticalColumns() {
    const cols = [];
    history.forEach((rec, i) => {
      const label = `#${i + 1} ${rec.Name}`;
      const main = {};
      Object.keys(rec).forEach((k) => { if (k !== 'Name') main[k] = String(rec[k]); });
      cols.push([label, main]);
      const times = parseInt(rec['Bulk Times'], 10) || 1;
      if (times > 1) {
        const bulk = {};
        Object.keys(rec).forEach((k) => {
          if (k === 'Name') return;
          bulk[k] = (k in BULK) ? (parseFloat(rec[k]) * times * BULK[k]).toFixed(2) : '';
        });
        cols.push([`${label} · Bulk ×${times}`, bulk]);
      }
    });
    return cols;
  }
  function renderHistory() {
    const wrap = document.getElementById(`${kind}-history-wrap`);
    if (!history.length) { wrap.hidden = true; return; }
    wrap.hidden = false;
    $('count').textContent = history.length === 1 ? '1 run' : `${history.length} runs`;
    const cols = verticalColumns();
    const params = [];
    history.forEach((rec) => Object.keys(rec).forEach((k) => {
      if (k !== 'Name' && !params.includes(k)) params.push(k);
    }));
    let html = `<thead><tr><th>Parameter</th>${cols.map((c) => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>`;
    html += params.map((p) =>
      `<tr><th scope="row">${p}</th>${cols.map((c) => `<td>${c[1][p] ?? ''}</td>`).join('')}</tr>`
    ).join('');
    html += '</tbody>';
    document.getElementById(`${kind}-history`).innerHTML = html;
  }
  document.getElementById(`${kind}-clear`).addEventListener('click', () => {
    if (history.length && !confirm(`Clear all ${history.length} saved ${naShort} formulation(s)?`)) return;
    history.length = 0; renderHistory();
  });
  document.getElementById(`${kind}-csv`).addEventListener('click', () => {
    const cols = verticalColumns();
    const params = [];
    history.forEach((rec) => Object.keys(rec).forEach((k) => {
      if (k !== 'Name' && !params.includes(k)) params.push(k);
    }));
    const esc = (s) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    const lines = [['Parameter', ...cols.map((c) => c[0])].map(esc).join(',')];
    params.forEach((p) => lines.push([p, ...cols.map((c) => c[1][p] ?? '')].map(esc).join(',')));
    // utf-8-sig BOM so Excel shows μ correctly.
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${kind}_history.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  });
}

buildPanel('mrna');
buildPanel('pdna');

// Tab switching.
const tabs = { mrna: document.getElementById('tab-mrna'), pdna: document.getElementById('tab-pdna') };
function selectTab(kind) {
  for (const k of ['mrna', 'pdna']) {
    const on = k === kind;
    tabs[k].setAttribute('aria-selected', on ? 'true' : 'false');
    tabs[k].classList.toggle('on', on);
    document.getElementById(`panel-${k}`).hidden = !on;
  }
}
tabs.mrna.addEventListener('click', () => selectTab('mrna'));
tabs.pdna.addEventListener('click', () => selectTab('pdna'));
