/* ==========================================================================
   Smart Warehouse v3.0.0 — Stock Operations Module (Production Only)
   Depends on: js/core.js
   Responsibilities: Barcode Camera Scanner, Material Selector & Cart,
                     Stock In + SLOC_1001 + Date History,
                     Stock Balance (FIFO/Aging) + Full-Page Adjust Out & History,
                     Admin Manual Add, Bulk Excel Import & Reverse Batch,
                     Stock Out 3-Step Blind Verification (Truck + Upload Date)
   ========================================================================== */

/* ==================== BARCODE CAMERA SCANNER ==================== */
function openScanner(target) {
  state.scannerTarget = target;
  const modal = $('scanner-modal');
  if (modal) modal.classList.remove('hidden');

  if (typeof Html5Qrcode === 'undefined') {
    showToast('ไม่พบไลบรารีกล้องสแกนบาร์โค้ด กรุณาตรวจสอบอินเทอร์เน็ต', 'error');
    return closeScanner();
  }

  try {
    state.scanner = new Html5Qrcode('qr-reader');
    state.scanner.start(
      { facingMode: 'environment' },
      { fps: 12, qrbox: { width: 250, height: 150 } },
      decodedText => {
        closeScanner();
        handleBarcodeScanned(decodedText);
      },
      () => {}
    ).catch(err => {
      showToast('เปิดกล้องไม่สำเร็จ: ' + (err?.message || err), 'error');
      closeScanner();
    });
  } catch (err) {
    showToast('เปิดกล้องไม่สำเร็จ', 'error');
    closeScanner();
  }
}

function closeScanner() {
  $('scanner-modal')?.classList.add('hidden');
  if (state.scanner) {
    const sc = state.scanner;
    state.scanner = null;
    try {
      sc.stop().then(() => sc.clear()).catch(() => {});
    } catch (e) {}
  }
}

function handleBarcodeScanned(code) {
  const clean = String(code || '').trim();
  const target = state.scannerTarget || 'in';
  const cleanUpper = clean.toUpperCase();

  const found = state.master.find(m =>
    String(m.barcode || '').trim() === clean ||
    String(m.material || '').trim().toUpperCase() === cleanUpper
  );

  if (found) {
    selectMaterial(target, found.material);
    showToast(`สแกนพบสินค้า: ${found.material}`, 'success');
  } else {
    const input = $(`${target}-search`);
    if (input) input.value = clean;
    renderMaterialSuggest(target);
    showToast(`ไม่พบบาร์โค้ด ${clean} ในฐานข้อมูล Master`, 'warn');
  }
}

/* ==================== SHARED MATERIAL SELECTOR & CART ==================== */
function renderMaterialSuggest(mode, showAll = false) {
  const input = $(`${mode}-search`);
  const box = $(`${mode}-suggest`);
  if (!input || !box) return;

  const countEl = document.getElementById(`${mode}-search-count`);
  const q = (input.value || '').trim().toLowerCase();

  if (!q) {
    box.classList.add('hidden');
    if (countEl) {
      countEl.textContent = '';
      countEl.classList.add('hidden');
    }
    return;
  }

  const terms = q.split(/\s+/).filter(Boolean);
  const allMatches = (state && Array.isArray(state.master) ? state.master : []).filter(m => {
    const hay = `${m.material || ''} ${m.barcode || ''} ${m.description || ''} ${m.dimension || ''}`.toLowerCase();
    return terms.every(t => hay.includes(t));
  });

  const limit = 15;
  const hits = showAll ? allMatches : allMatches.slice(0, limit);
  const remain = allMatches.length - hits.length;

  if (countEl) {
    countEl.textContent = remain > 0
      ? `พบ ${allMatches.length} รายการ (แสดง ${hits.length})`
      : `พบ ${allMatches.length} รายการ`;
    countEl.classList.remove('hidden');
  }

  if (!hits.length) {
    box.innerHTML = `<div class="p-3 text-xs text-slate-400 text-center">ไม่พบสินค้าที่ตรงกับ "${esc(q)}"</div>`;
  } else {
    let html = hits.map(m => `
      <button type="button" onclick="selectMaterial('${escJs(mode)}','${escJs(m.material)}')" class="w-full text-left px-3 py-2.5 hover:bg-slate-50 flex items-center justify-between gap-2">
        <div class="min-w-0">
          <p class="font-num font-extrabold text-xs text-slate-800">${esc(m.material)} <span class="text-slate-400 font-normal">• ${esc(m.barcode || '-')}</span></p>
          <p class="text-[11px] text-slate-600 truncate">${esc(m.description)}</p>
        </div>
        <span class="font-num text-[10px] font-bold text-sky-700 shrink-0">${fmtNum(m.eaPerPallet || 0)}/Pal</span>
      </button>`).join('');

    if (remain > 0) {
      html += `
        <button type="button" onclick="renderMaterialSuggest('${escJs(mode)}', true)"
          class="w-full py-2.5 text-center text-xs font-extrabold text-sky-700 bg-sky-50 hover:bg-sky-100 border-t border-sky-200 transition">
          <i class="fa-solid fa-chevron-down mr-1"></i>แสดงทั้งหมด (เหลืออีก ${remain} รายการ)
        </button>`;
    }

    box.innerHTML = html;
  }
  box.classList.remove('hidden');
}

function selectMaterial(mode, matCode) {
  const m = getMasterByMat(matCode);
  if (!m) return;

  $(`${mode}-suggest`)?.classList.add('hidden');
  if ($(`${mode}-search`)) $(`${mode}-search`).value = `${m.material} — ${m.description}`;

  if (mode === 'in') state.selectedIn = m;
  else state.selectedOut = m;

  $(`${mode}-selected-box`)?.classList.remove('hidden');
  if ($(`${mode}-sel-mat`)) $(`${mode}-sel-mat`).textContent = m.material;
  if ($(`${mode}-sel-rate`)) {
    $(`${mode}-sel-rate`).textContent = `1 Pal=${fmtNum(m.eaPerPallet)} | 1 Pk=${fmtNum(m.eaPerPack)} แผ่น`;
  }
  if ($(`${mode}-sel-desc`)) $(`${mode}-sel-desc`).textContent = m.description;
  if ($(`${mode}-sel-meta`)) {
    $(`${mode}-sel-meta`).textContent = `Barcode: ${m.barcode || '-'} • น้ำหนัก: ${m.weight || 0} kg/แผ่น`;
  }

  if (mode === 'out') populateOutLots(m);
  updateUnitPreview(mode);
}

function populateOutLots(m) {
  const sel = $('out-lot-select');
  if (!sel || !m) return;

  const matKey = String(m.material || '').trim().toUpperCase();
  const lots = state.lots
    .filter(l => String(l.material || '').trim().toUpperCase() === matKey && parseN(l.qtyBalance) > 0)
    .sort((a, b) => String(a.dateReceive || '').localeCompare(String(b.dateReceive || '')));

  if (lots.length) {
    sel.innerHTML = lots.map(l => {
      const age = diffDays(l.dateReceive);
      const ton = calcTons(l.material, l.qtyBalance);
      return `<option value="${esc(l.lotId)}">รับเข้า ${esc(fmtDateTH(l.dateReceive))} (${age} วัน) — คงเหลือ ${fmtTon(ton)} ตัน (${fmtNum(l.qtyBalance)} แผ่น)</option>`;
    }).join('') + `<option value="__NEG__">+ สร้างล็อตจ่ายติดลบ (กรณีไม่มีสต็อกพอ)</option>`;
  } else {
    sel.innerHTML = `<option value="__NEG__">ไม่มีสต็อกคงเหลือ — จ่ายแบบติดลบ (Negative Flag)</option>`;
  }
}

function updateUnitPreview(mode) {
  const m = mode === 'in' ? state.selectedIn : state.selectedOut;
  const pal = Math.max(0, parseN($(`${mode}-pal`)?.value));
  const pack = Math.max(0, parseN($(`${mode}-pack`)?.value));
  const ea = Math.max(0, parseN($(`${mode}-ea`)?.value));

  const totalEa = m
    ? Math.round((pal * parseN(m.eaPerPallet)) + (pack * parseN(m.eaPerPack)) + ea)
    : Math.round(ea);
  const ton = m ? (totalEa * parseN(m.weight)) / 1000 : 0;

  const previewEl = $(`${mode}-calc-preview`);
  if (previewEl) previewEl.textContent = `${fmtNum(totalEa)} แผ่น (${fmtTon(ton)} ตัน)`;
  return { pal, pack, ea, totalEa, ton };
}

function addToCart(mode) {
  const m = mode === 'in' ? state.selectedIn : state.selectedOut;
  if (!m) return showToast('กรุณาเลือกสินค้าก่อนเพิ่มรายการ', 'warn');

  const u = updateUnitPreview(mode);
  if (u.totalEa <= 0) return showToast('กรุณากรอกจำนวนสินค้ามากกว่า 0', 'warn');

  if (mode === 'in') {
    const dt = $('in-date')?.value || todayStr();
    state.cartIn.push({
      id: 'CI-' + Date.now() + Math.random().toString(16).slice(2, 5),
      material: m.material,
      barcode: m.barcode || '',
      description: m.description || '',
      pallet: u.pal,
      pack: u.pack,
      ea: u.ea,
      totalEa: u.totalEa,
      ton: u.ton,
      dateReceive: dt,
      note: ($('in-note')?.value || '').trim()
    });
  } else {
    const lotVal = $('out-lot-select')?.value || '';
    const lotObj = state.lots.find(l => l.lotId === lotVal);
    const dtIssue = $('out-date')?.value || todayStr();
    const dateRec = lotObj ? lotObj.dateReceive : dtIssue;
    const isNeg = !lotObj || (parseN(lotObj.qtyBalance) < u.totalEa);

    state.cartOut.push({
      id: 'CO-' + Date.now() + Math.random().toString(16).slice(2, 5),
      lotId: lotObj ? lotObj.lotId : ('LOT-NEG-' + Date.now()),
      material: m.material,
      barcode: m.barcode || '',
      description: m.description || '',
      pallet: u.pal,
      pack: u.pack,
      ea: u.ea,
      totalEa: u.totalEa,
      ton: u.ton,
      dateReceive: dateRec,
      dateIssue: dtIssue,
      agingDays: diffDays(dateRec, dtIssue),
      negativeFlag: isNeg ? 'YES' : 'NO',
      negativeLog: isNeg ? `คงเหลือ ${lotObj ? lotObj.qtyBalance : 0} จ่าย ${u.totalEa}` : '',
      note: ($('out-note')?.value || '').trim()
    });

    state.outBlind.lastResult = null;
    state.outBlind.revealedOverride = false;
  }

  if ($(`${mode}-pal`)) $(`${mode}-pal`).value = 0;
  if ($(`${mode}-pack`)) $(`${mode}-pack`).value = 0;
  if ($(`${mode}-ea`)) $(`${mode}-ea`).value = 0;
  updateUnitPreview(mode);
  renderCart(mode);
  showToast(
    mode === 'out'
      ? `เพิ่ม ${m.material} (${fmtNum(u.totalEa)} แผ่น) ขึ้นรถแล้ว`
      : `เพิ่ม ${m.material} (${fmtNum(u.totalEa)} แผ่น) ลงตะกร้าแล้ว`,
    'success'
  );
}

function removeCartItem(mode, id) {
  if (mode === 'in') {
    state.cartIn = state.cartIn.filter(x => x.id !== id);
  } else {
    state.cartOut = state.cartOut.filter(x => x.id !== id);
    state.outBlind.lastResult = null;
    state.outBlind.revealedOverride = false;
  }
  renderCart(mode);
}

function renderCart(mode) {
  const list = mode === 'in' ? state.cartIn : state.cartOut;
  const totEa = list.reduce((s, x) => s + parseN(x.totalEa), 0);
  const totTon = list.reduce((s, x) => s + parseN(x.ton), 0);

  if ($(`${mode}-cart-count`)) $(`${mode}-cart-count`).textContent = fmtNum(list.length);
  if ($(`${mode}-cart-total`)) $(`${mode}-cart-total`).textContent = `${fmtNum(totEa)} แผ่น • ${fmtTon(totTon)} ตัน`;

  const box = $(`${mode}-cart-list`);
  if (box) {
    if (!list.length) {
      box.innerHTML = `<div class="p-4 text-center text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">ยังไม่มีสินค้าในตะกร้า</div>`;
    } else {
      box.innerHTML = list.map((it, idx) => `
        <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap font-num">
              <span class="font-extrabold text-slate-800">${idx + 1}. ${esc(it.material)}</span>
              ${it.negativeFlag === 'YES' ? `<span class="text-[9px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-bold">ติดลบ</span>` : ''}
            </div>
            <p class="text-[11px] text-slate-600 truncate">${esc(it.description)}</p>
            <p class="font-num text-[10px] text-slate-500">
              ${fmtNum(it.pallet)} Pal • ${fmtNum(it.pack)} Pk • ${fmtNum(it.ea)} EA
              ${mode === 'out'
                ? `• รับเข้า ${esc(fmtDateTH(it.dateReceive))} (${it.agingDays} วัน)`
                : `• วันที่ ${esc(fmtDateTH(it.dateReceive))}`}
            </p>
          </div>
          <div class="text-right shrink-0 flex items-center gap-2">
            <div class="font-num">
              <p class="font-extrabold ${mode === 'in' ? 'text-emerald-700' : 'text-orange-700'}">${fmtNum(it.totalEa)} แผ่น</p>
              <p class="text-[10px] text-slate-500">${fmtTon(it.ton)} ตัน</p>
            </div>
            <button type="button" onclick="removeCartItem('${escJs(mode)}','${escJs(it.id)}')" class="w-7 h-7 rounded-lg bg-rose-100 text-rose-600 hover:bg-rose-200">
              <i class="fa-solid fa-trash-can text-[11px]"></i>
            </button>
          </div>
        </div>`).join('');
    }
  }

  if (mode === 'in') {
    if ($('in-submit-btn')) $('in-submit-btn').disabled = !list.length;
  } else {
    if ($('out-go-step2-btn')) $('out-go-step2-btn').disabled = !list.length;
    if ($('out-skip-ld-btn')) $('out-skip-ld-btn').disabled = !list.length;
  }
}

// Close suggestion popovers when clicking outside
document.addEventListener('click', e => {
  ['in', 'out'].forEach(mode => {
    const inp = $(`${mode}-search`);
    const box = $(`${mode}-suggest`);
    if (box && !box.classList.contains('hidden')) {
      if (!box.contains(e.target) && e.target !== inp) {
        box.classList.add('hidden');
      }
    }
  });
});

/* ==================== STOCK IN: SUBMIT & DATE HISTORY ==================== */
async function submitStockInCart() {
  if (!state.cartIn.length) return;
  const ok = await showConfirm(
    `ยืนยันส่งรายการรับเข้าจำนวน ${state.cartIn.length} รายการ ไปพักไว้ที่ SLOC_1001 (รอตรวจยืนยันก่อนเข้าคลังจริง) ใช่หรือไม่?`,
    'ส่งเข้า SLOC_1001'
  );
  if (!ok) return;

  return withActionLock('submitStockIn', async () => {
    const batchRef = ($('in-batch-ref')?.value || '').trim() || `SLOC-${todayStr().replace(/-/g, '')}-${String(Date.now()).slice(-4)}`;
    const entries = state.cartIn.map((it, idx) => ({
      slocId: `SL-${Date.now()}-${idx + 1}`,
      batchRef,
      dateReceive: it.dateReceive,
      material: it.material,
      barcode: it.barcode,
      description: it.description,
      pallet: it.pallet,
      pack: it.pack,
      ea: it.ea,
      totalEa: it.totalEa,
      ton: it.ton,
      note: it.note
    }));

    setLoading(true, 'กำลังส่งรายการเข้า SLOC_1001...');
    try {
      const res = await apiPost({
        action: 'saveToSloc1001',
        auth: getAuthPayload(),
        batchRef,
        entries
      });
      if (res.status !== 'ok') throw new Error(res.message || 'ส่งเข้า SLOC_1001 ไม่สำเร็จ');

      applyServerPayload(res);
      if (Array.isArray(res.slocItems)) state.slocItems = res.slocItems;
      state.cartIn = [];
      if ($('in-batch-ref')) $('in-batch-ref').value = '';
      if ($('in-note')) $('in-note').value = '';
      renderCart('in');
      updateSyncHeader();
      refreshAllViews();
      updateSloc1001Badge();
      showToast(`ส่งเข้า SLOC_1001 สำเร็จ ${entries.length} รายการ (Ref: ${batchRef})`, 'success');
      setStockInTab('sloc');
    } catch (err) {
      showToast(err.message || 'ส่งเข้า SLOC_1001 ไม่สำเร็จ', 'error');
    } finally {
      setLoading(false);
    }
  });
}

function setStockInTab(tab) {
  state.stockInTab = tab;
  $('in-pane-entry')?.classList.toggle('hidden', tab !== 'entry');
  $('in-pane-sloc')?.classList.toggle('hidden', tab !== 'sloc');
  $('in-pane-history')?.classList.toggle('hidden', tab !== 'history');

  if ($('in-tab-entry')) {
    $('in-tab-entry').className = `py-2 px-1 rounded-lg truncate ${tab === 'entry' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`;
  }
  if ($('in-tab-sloc')) {
    $('in-tab-sloc').className = `py-2 px-1 rounded-lg flex items-center justify-center gap-1 truncate ${tab === 'sloc' ? 'bg-amber-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`;
  }
  if ($('in-tab-history')) {
    $('in-tab-history').className = `py-2 px-1 rounded-lg truncate ${tab === 'history' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`;
  }

  updateSloc1001Badge();
  if (tab === 'sloc') renderSloc1001();
  if (tab === 'history') renderStockInHistory();
}

function setInHistPreset(preset) {
  const td = todayStr();
  const d = new Date();
  if (preset === 'today') {
    $('in-hist-from').value = td;
    $('in-hist-to').value = td;
  } else if (preset === '7d') {
    d.setDate(d.getDate() - 6);
    $('in-hist-from').value = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    $('in-hist-to').value = td;
  } else if (preset === 'month') {
    $('in-hist-from').value = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-01`;
    $('in-hist-to').value = td;
  } else {
    $('in-hist-from').value = '';
    $('in-hist-to').value = '';
  }
  renderStockInHistory();
}

function getFilteredStockInHistory() {
  const from = $('in-hist-from')?.value || '';
  const to = $('in-hist-to')?.value || '';
  const terms = ($('in-hist-search')?.value || '').trim().toLowerCase().split(/\s+/).filter(Boolean);

  return state.transactions.filter(t => {
    if (String(t.type || '').toUpperCase() !== 'IN') return false;
    const dt = normalizeClientDate(t.dateReceive || String(t.timestamp || '').slice(0, 10));
    if (from && dt && dt < from) return false;
    if (to && dt && dt > to) return false;
    if (terms.length) {
      const hay = `${t.material || ''} ${t.barcode || ''} ${t.description || ''} ${t.batchRef || ''} ${t.note || ''} ${t.operator || ''} ${fmtDateTH(dt)}`.toLowerCase();
      if (!terms.every(x => hay.includes(x))) return false;
    }
    return true;
  });
}

function renderStockInHistory() {
  const rows = getFilteredStockInHistory();
  const totEa = rows.reduce((s, r) => s + parseN(r.totalEa), 0);
  const totTon = rows.reduce((s, r) => s + calcTons(r.material, r.totalEa), 0);

  if ($('in-hist-summary')) {
    $('in-hist-summary').innerHTML = `
      <span class="font-bold text-emerald-800">พบ ${fmtNum(rows.length)} รายการรับเข้า</span>
      <span class="font-extrabold text-emerald-700">+${fmtTon(totTon)} ตัน (${fmtNum(totEa)} แผ่น)</span>`;
  }

  const box = $('in-hist-list');
  if (!box) return;
  if (!rows.length) {
    box.innerHTML = `<div class="bg-white rounded-xl p-8 text-center text-xs text-slate-400 border border-slate-200">ไม่พบประวัติรับเข้าในช่วงวันที่ที่เลือก (กดปุ่มดาวน์โหลดคลาวด์เพื่อดึงข้อมูลย้อนหลังจาก Server)</div>`;
    return;
  }

  box.innerHTML = rows.slice(0, 200).map(tx => `
    <div class="bg-white rounded-xl p-3.5 border border-slate-200 shadow-xs space-y-1">
      <div class="flex items-center justify-between gap-2 font-num">
        <span class="text-[11px] font-extrabold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">IN • ${esc(tx.material)}</span>
        <span class="font-extrabold text-xs text-emerald-700">+${fmtTon(calcTons(tx.material, tx.totalEa))} ตัน (${fmtNum(tx.totalEa)} แผ่น)</span>
      </div>
      <p class="text-xs text-slate-700 font-medium">${esc(tx.description)}</p>
      <div class="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-500 font-num">
        <span><i class="fa-regular fa-calendar mr-1"></i>รับเข้า: <strong>${esc(tx.dateReceive ? fmtDateTH(tx.dateReceive) : fmtDateTimeTH(tx.timestamp))}</strong></span>
        <span>${fmtNum(tx.pallet)} Pal • ${fmtNum(tx.pack)} Pk • ${fmtNum(tx.ea)} เศษ</span>
        ${tx.batchRef ? `<span>Ref: ${esc(tx.batchRef)}</span>` : ''}
        <span>โดย: ${esc(tx.operator || '-')}</span>
      </div>
      ${tx.note ? `<p class="text-[11px] text-slate-400"><i class="fa-regular fa-note-sticky mr-1"></i>${esc(tx.note)}</p>` : ''}
    </div>`).join('');
}

async function queryStockInHistoryServer() {
  return withActionLock('queryInHist', async () => {
    setLoading(true, 'กำลังดึงประวัติรับเข้าย้อนหลังจาก Google Sheets...');
    try {
      const res = await apiPost({
        action: 'queryHistory',
        auth: getAuthPayload(),
        type: 'IN',
        dateFrom: $('in-hist-from')?.value || '',
        dateTo: $('in-hist-to')?.value || ''
      });
      if (res.status !== 'ok') throw new Error(res.message || 'ดึงข้อมูลไม่สำเร็จ');

      const byId = new Map();
      (res.transactions || []).forEach(t => byId.set(t.txId, t));
      state.transactions.forEach(t => { if (!byId.has(t.txId)) byId.set(t.txId, t); });
      state.transactions = [...byId.values()].sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));

      renderStockInHistory();
      showToast(`ดึงข้อมูลรับเข้าจาก Server สำเร็จ ${fmtNum((res.transactions || []).length)} รายการ`, 'success');
    } catch (err) {
      showToast(err.message || 'ดึงข้อมูลไม่สำเร็จ', 'error');
    } finally {
      setLoading(false);
    }
  });
}

function exportStockInHistoryExcel() {
  if (typeof XLSX === 'undefined') return showToast('ไม่พบไลบรารี Excel (SheetJS)', 'warn');
  const rows = getFilteredStockInHistory().map(t => ({
    'Tx_ID': t.txId || '',
    'วันที่-เวลาบันทึก': fmtDateTimeTH(t.timestamp),
    'วันที่รับเข้า': fmtDateTH(t.dateReceive),
    'Batch_Ref': t.batchRef || '',
    'Material': t.material || '',
    'Barcode': t.barcode || '',
    'รายละเอียดสินค้า': t.description || '',
    'Pallet': parseN(t.pallet),
    'Pack': parseN(t.pack),
    'เศษ(แผ่น)': parseN(t.ea),
    'รวม(แผ่น)': parseN(t.totalEa),
    'น้ำหนัก(ตัน)': Number(calcTons(t.material, t.totalEa).toFixed(3)),
    'Lot_ID': t.lotId || '',
    'ผู้ทำรายการ': t.operator || '',
    'หมายเหตุ': t.note || ''
  }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.length ? rows : [{ 'หมายเหตุ': 'ไม่มีข้อมูล' }]), 'Stock_In_History');
  XLSX.writeFile(wb, `Stock_In_History_${fmtDateTH(todayStr())}.xlsx`);
  showToast('ส่งออกประวัติรับเข้าเป็น Excel เรียบร้อย', 'success');
}

/* ==================== STOCK BALANCE (FIFO LOTS & AGING) ==================== */
function setBalFilter(f) {
  state.balFilter = f;
  ['all', 'age30', 'age60', 'neg'].forEach(k => {
    const el = $('bal-f-' + k);
    if (el) el.className = `px-3 py-1.5 rounded-lg shrink-0 ${k === f ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'}`;
  });
  renderBalance();
}

function renderBalance() {
  const terms = ($('bal-search')?.value || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const activeLots = state.lots.filter(l => parseN(l.qtyBalance) !== 0);

  const filteredLots = activeLots.filter(l => {
    const age = diffDays(l.dateReceive);
    if (state.balFilter === 'age30' && !(age > 30 && age <= 60)) return false;
    if (state.balFilter === 'age60' && !(age > 60)) return false;
    if (state.balFilter === 'neg' && !(parseN(l.qtyBalance) < 0)) return false;
    if (terms.length) {
      const hay = `${l.material || ''} ${l.barcode || ''} ${l.description || ''} ${l.lotId || ''} ${fmtDateTH(l.dateReceive)}`.toLowerCase();
      if (!terms.every(t => hay.includes(t))) return false;
    }
    return true;
  });

  const byMat = {};
  let sumTon = 0;
  let sumEa = 0;

  filteredLots.forEach(l => {
    const qty = parseN(l.qtyBalance);
    const ton = calcTons(l.material, qty);
    const age = diffDays(l.dateReceive);
    sumTon += ton;
    sumEa += qty;

    if (!byMat[l.material]) {
      byMat[l.material] = {
        material: l.material,
        barcode: l.barcode || '',
        description: l.description || '',
        totalEa: 0,
        totalTon: 0,
        maxAge: 0,
        lots: []
      };
    }
    byMat[l.material].totalEa += qty;
    byMat[l.material].totalTon += ton;
    byMat[l.material].maxAge = Math.max(byMat[l.material].maxAge, age);
    byMat[l.material].lots.push({ ...l, qtyBalance: qty, age, ton });
  });

  const groups = Object.values(byMat).sort((a, b) => b.totalTon - a.totalTon);
  if ($('bal-total-ton')) $('bal-total-ton').textContent = `${fmtTon(sumTon)} ตัน`;
  if ($('bal-total-ea')) $('bal-total-ea').textContent = `${fmtNum(sumEa)} แผ่น • ${fmtNum(groups.length)} SKU`;

  const box = $('bal-list');
  if (!box) return;
  if (!groups.length) {
    box.innerHTML = `<div class="bg-white rounded-xl p-8 text-center text-xs text-slate-400 border border-slate-200">ไม่พบสต็อกคงเหลือตามเงื่อนไข</div>`;
    return;
  }

  box.innerHTML = groups.map(g => {
    const ageCls = g.maxAge > 60
      ? 'bg-rose-100 text-rose-700'
      : g.maxAge > 30
        ? 'bg-amber-100 text-amber-700'
        : 'bg-emerald-100 text-emerald-700';

    const sortedLots = g.lots.sort((a, b) => String(a.dateReceive || '').localeCompare(String(b.dateReceive || '')));

    return `
      <div class="bg-white rounded-xl p-3.5 border border-slate-200 shadow-xs space-y-2">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap font-num">
              <span class="font-extrabold text-sm text-slate-800">${esc(g.material)}</span>
              <span class="text-[10px] font-bold px-2 py-0.5 rounded-full ${ageCls}">อายุสูงสุด ${g.maxAge} วัน</span>
            </div>
            <p class="text-xs text-slate-600 mt-0.5">${esc(g.description)}</p>
          </div>
          <div class="text-right font-num shrink-0">
            <p class="font-extrabold text-base ${g.totalTon < 0 ? 'text-rose-600' : 'text-blue-700'}">${fmtTon(g.totalTon)} ตัน</p>
            <p class="text-[11px] text-slate-500">${fmtNum(g.totalEa)} แผ่น (${g.lots.length} ล็อต)</p>
          </div>
        </div>
        <div class="space-y-1 pt-1.5 border-t border-slate-100">
          ${sortedLots.map(l => `
            <div class="flex items-center justify-between text-[11px] font-num bg-slate-50 rounded-lg px-2.5 py-1.5 gap-2">
              <span class="text-slate-600 truncate">ผลิต/รับเข้า <strong>${esc(fmtDateTH(l.dateReceive))}</strong> (${l.age} วัน)</span>
              <div class="flex items-center gap-2 shrink-0">
                <span class="font-bold ${l.qtyBalance < 0 ? 'text-rose-600' : 'text-slate-800'}">${fmtTon(l.ton)} ตัน (${fmtNum(l.qtyBalance)})</span>
                ${canAdjustStock() ? `<button type="button" onclick="openAdjustModal('${escJs(l.lotId)}')" class="px-2 py-0.5 rounded bg-rose-100 hover:bg-rose-200 text-rose-700 font-extrabold text-[10px]">เบิก</button>` : ''}
              </div>
            </div>`).join('')}
        </div>
      </div>`;
  }).join('');
}

/* ==================== STOCK OUT: BLIND VERIFICATION (3 STEPS) ==================== */
function resetOutBlindState() {
  state.outStep = 1;
  state.outBlind = {
    tripKey: '',
    selectedDeliveries: [],
    verifyAttempts: 0,
    lastResult: null,
    revealedOverride: false
  };
  setOutStep(1);
}

function setOutStep(step) {
  state.outStep = step;
  [1, 2, 3].forEach(n => {
    $('out-step-pane-' + n)?.classList.toggle('hidden', n !== step);
    const st = $('out-stepper-' + n);
    if (!st) return;
    const badge = st.querySelector('span');
    if (n === step) {
      st.className = 'flex items-center gap-1.5 text-orange-600';
      if (badge) badge.className = 'w-5 h-5 rounded-full bg-orange-600 text-white text-[10px] flex items-center justify-center font-num';
    } else if (n < step) {
      st.className = 'flex items-center gap-1.5 text-emerald-600';
      if (badge) badge.className = 'w-5 h-5 rounded-full bg-emerald-600 text-white text-[10px] flex items-center justify-center font-num';
    } else {
      st.className = 'flex items-center gap-1.5 text-slate-400';
      if (badge) badge.className = 'w-5 h-5 rounded-full bg-slate-200 text-slate-500 text-[10px] flex items-center justify-center font-num';
    }
  });
  if (step === 2) renderOutTripOptions();
}

function goOutStep2() {
  if (!state.cartOut.length) {
    return showToast('กรุณาคีย์สินค้าขึ้นรถลงตะกร้าอย่างน้อย 1 รายการก่อน', 'warn');
  }
  const skuSet = new Set(state.cartOut.map(x => x.material));
  const totEa = state.cartOut.reduce((s, x) => s + parseN(x.totalEa), 0);
  const totTon = state.cartOut.reduce((s, x) => s + parseN(x.ton), 0);
  if ($('out-step2-cart-summary')) {
    $('out-step2-cart-summary').textContent = `ตะกร้าของคุณ: ${skuSet.size} SKU (${state.cartOut.length} แถว) • รวม ${fmtNum(totEa)} แผ่น (${fmtTon(totTon)} ตัน)`;
  }
  setOutStep(2);
}

/** Displays pending trucks grouped by Truck ID + Upload Date (DD-MM-YYYY) */
function renderOutTripOptions() {
  const sel = $('out-trip-select');
  if (!sel) return;

  const trips = state.pendingTrips || [];
  const prevKey = state.outBlind.tripKey;

  sel.innerHTML = `<option value="">-- เลือกทะเบียนรถ (${fmtNum(trips.length)} คันรอเทียบ) --</option>` +
    trips.map(t => {
      const dateDisp = fmtDateTH(t.uploadDate || t.planDate);
      return `<option value="${esc(t.tripKey)}">🚛 ${esc(t.truckId)} • ${esc(dateDisp)} (${fmtNum(t.deliveryCount)} ใบส่ง)</option>`;
    }).join('');

  if (prevKey && trips.some(t => t.tripKey === prevKey)) {
    sel.value = prevKey;
    onSelectPendingTrip(true);
  } else {
    state.outBlind.tripKey = '';
    state.outBlind.selectedDeliveries = [];
    $('out-trip-deliveries-box')?.classList.add('hidden');
    if ($('out-verify-btn')) $('out-verify-btn').disabled = true;
  }
}

function onSelectPendingTrip(preserveSelection = false) {
  const tk = $('out-trip-select')?.value || '';
  state.outBlind.tripKey = tk;
  const trip = (state.pendingTrips || []).find(t => t.tripKey === tk);
  const box = $('out-trip-deliveries-box');

  if (!trip) {
    box?.classList.add('hidden');
    if ($('out-verify-btn')) $('out-verify-btn').disabled = true;
    return;
  }

  if (!preserveSelection || !state.outBlind.selectedDeliveries.length) {
    state.outBlind.selectedDeliveries = (trip.deliveries || []).map(d => d.delivery);
    state.outBlind.verifyAttempts = 0;
    state.outBlind.lastResult = null;
    state.outBlind.revealedOverride = false;
  }

  box?.classList.remove('hidden');
  const listEl = $('out-trip-deliveries-list');
  if (listEl) {
    listEl.innerHTML = (trip.deliveries || []).map(d => {
      const checked = state.outBlind.selectedDeliveries.includes(d.delivery);
      return `
        <label class="flex items-center justify-between gap-2 bg-white px-3 py-2 rounded-lg border border-slate-200 cursor-pointer">
          <span class="flex items-center gap-2 min-w-0">
            <input type="checkbox" ${checked ? 'checked' : ''} onchange="toggleDeliverySelection('${escJs(d.delivery)}', this.checked)" class="w-4 h-4 accent-sky-600 shrink-0" />
            <span class="truncate font-num"><strong>${esc(d.delivery)}</strong> • ${esc(d.shipToName || d.soldToName || '-')}</span>
          </span>
          <span class="text-[10px] text-slate-400 shrink-0" title="ปิดข้อมูลสินค้าและจำนวน"><i class="fa-solid fa-lock"></i></span>
        </label>`;
    }).join('');
  }
  if ($('out-verify-btn')) $('out-verify-btn').disabled = !state.outBlind.selectedDeliveries.length;
}

function toggleDeliverySelection(del, checked) {
  if (checked) {
    if (!state.outBlind.selectedDeliveries.includes(del)) {
      state.outBlind.selectedDeliveries.push(del);
    }
  } else {
    state.outBlind.selectedDeliveries = state.outBlind.selectedDeliveries.filter(x => x !== del);
  }
  if ($('out-verify-btn')) $('out-verify-btn').disabled = !state.outBlind.selectedDeliveries.length;
}

function toggleAllTripDeliveries() {
  const trip = (state.pendingTrips || []).find(t => t.tripKey === state.outBlind.tripKey);
  if (!trip) return;
  const allDels = (trip.deliveries || []).map(d => d.delivery);
  state.outBlind.selectedDeliveries =
    (state.outBlind.selectedDeliveries.length === allDels.length) ? [] : allDels;
  onSelectPendingTrip(true);
}

async function runBlindVerification(revealForOverride = false) {
  if (!state.cartOut.length || !state.outBlind.tripKey || !state.outBlind.selectedDeliveries.length) {
    return showToast('กรุณาเลือกทะเบียนรถและใบส่ง (Delivery) ก่อนตรวจเทียบ', 'warn');
  }

  return withActionLock('verifyLd', async () => {
    if (!revealForOverride) state.outBlind.verifyAttempts++;
    state.outBlind.revealedOverride = revealForOverride;

    const cartPayload = state.cartOut.map(x => ({
      material: x.material,
      description: x.description,
      totalEa: x.totalEa
    }));

    setLoading(true, revealForOverride
      ? 'กำลังดึงรายละเอียดส่วนต่างเพื่อบันทึก...'
      : 'กำลังตรวจเทียบเอกสาร LD แบบปิดเฉลย...');

    try {
      const res = await apiPost({
        action: 'verifyLdBlind',
        auth: getAuthPayload(),
        tripKey: state.outBlind.tripKey,
        deliveries: state.outBlind.selectedDeliveries,
        cartItems: cartPayload,
        revealForOverride
      });
      if (res.status !== 'ok' || !res.verification) {
        throw new Error(res.message || 'ตรวจสอบเทียบเอกสาร LD ไม่สำเร็จ');
      }
      state.outBlind.lastResult = res.verification;
      renderVerificationResult(res.verification);
      setOutStep(3);
    } catch (err) {
      if (!revealForOverride) state.outBlind.verifyAttempts = Math.max(0, state.outBlind.verifyAttempts - 1);
      showToast(err.message || 'ตรวจสอบไม่สำเร็จ', 'error');
    } finally {
      setLoading(false);
    }
  });
}

function renderVerificationResult(v) {
  const box = $('out-verify-result-box');
  if (!box) return;

  const dateDisp = fmtDateTH(v.uploadDate || v.planDate);

  if (v.matched) {
    const ov = v.overallSummary || {};
    box.innerHTML = `
      <div class="bg-emerald-600 text-white rounded-2xl p-5 text-center space-y-1.5 shadow-lg">
        <div class="w-12 h-12 mx-auto rounded-full bg-white/20 flex items-center justify-center text-2xl">
          <i class="fa-solid fa-circle-check"></i>
        </div>
        <h3 class="text-xl font-extrabold">ตรงกับเอกสาร LD 100%!</h3>
        <p class="text-xs text-emerald-100 font-num">
          รถ <strong>${esc(v.truckId)}</strong> • วันที่ ${esc(dateDisp)} • ครบ ${fmtNum(v.deliveryCount)} ใบส่ง (ตรวจครั้งที่ ${state.outBlind.verifyAttempts})
        </p>
      </div>

      <div class="bg-white rounded-xl p-4 border border-emerald-200 shadow-xs space-y-2.5">
        <div class="flex items-center justify-between text-xs font-extrabold text-slate-700">
          <span>สรุปผลเทียบทั้งคัน (Overall)</span>
          <span class="font-num text-emerald-700">${fmtNum(ov.totalActualQty)} / ${fmtNum(ov.totalPlanQty)} แผ่น (${fmtTon(ov.totalActualTons)} ตัน)</span>
        </div>
        <div class="space-y-1.5">
          ${(v.fullComparison || []).map(item => `
            <div class="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs font-num">
              <div class="min-w-0">
                <p class="font-extrabold text-emerald-900">${esc(item.material)}</p>
                <p class="text-[11px] text-slate-600 truncate">${esc(item.description)}</p>
              </div>
              <strong class="text-emerald-700 shrink-0">${fmtNum(item.actualQty)} / ${fmtNum(item.planQty)} ✓</strong>
            </div>`).join('')}
        </div>
        <p class="text-[11px] text-slate-500 pt-1">
          ร้านค้าปลายทาง (จาก LD): <strong>${esc((v.soldToNames || []).join(', ') || (v.shipToNames || []).join(', ') || '-')}</strong>
        </p>
      </div>

      <div class="flex gap-2">
        <button type="button" onclick="setOutStep(1)" class="px-4 py-3 rounded-xl bg-slate-200 text-slate-700 font-bold text-xs">← แก้ไข</button>
        <button type="button" onclick="submitVerifiedStockOut(false)" class="flex-1 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-sm shadow-lg flex items-center justify-center gap-2">
          <i class="fa-solid fa-check-double text-emerald-400"></i>ยืนยันตัดสต็อก & ปิดงานรถ ${esc(v.truckId)}
        </button>
      </div>`;
    return;
  }

  const totalIssues = (v.qtyMismatchItems?.length || 0) + (v.extraItems?.length || 0) + (v.missingCount || 0);
  let html = `
    <div class="bg-rose-600 text-white rounded-2xl p-4 space-y-1 shadow-lg">
      <div class="flex items-center justify-between text-[11px] font-bold">
        <span class="px-2.5 py-0.5 rounded-full bg-black/25 font-num">ตรวจครั้งที่ ${state.outBlind.verifyAttempts} • พบความคลาดเคลื่อน!</span>
        <span class="font-num">🚛 ${esc(v.truckId)} • ${esc(dateDisp)}</span>
      </div>
      <h3 class="text-lg font-extrabold"><i class="fa-solid fa-triangle-exclamation mr-1.5"></i>พบจุดไม่ตรงกับเอกสาร LD (${fmtNum(totalIssues)} ประเด็น)</h3>
      <p class="text-xs text-rose-100">กรุณาเดินไปตรวจนับของจริงบนรถใหม่อีกครั้ง แล้วแก้ไขตะกร้าเพื่อกดตรวจซ้ำ</p>
    </div>

    <div class="bg-white rounded-xl p-4 border border-rose-200 shadow-xs space-y-2.5">
      <p class="text-xs font-extrabold text-rose-700"><i class="fa-solid fa-eye-slash mr-1.5"></i>รายการแจ้งเตือน (ปิดเฉลยตัวเลข LD — เพื่อให้นับของจริง):</p>`;

  if (v.matchedItems?.length) {
    html += v.matchedItems.map(it => `
      <div class="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs">
        <div class="min-w-0">
          <strong class="font-num text-emerald-900">✓ ${esc(it.material)}</strong>
          <span class="text-slate-600">${esc(it.description)}</span>
          <p class="text-[11px] text-emerald-700 font-num">คุณคีย์ ${fmtNum(it.actualQty)} แผ่น — ตรง 100%</p>
        </div>
        <span class="px-2 py-0.5 rounded bg-emerald-600 text-white font-bold text-[10px] shrink-0">ผ่าน</span>
      </div>`).join('');
  }

  if (v.qtyMismatchItems?.length) {
    html += v.qtyMismatchItems.map(it => `
      <div class="p-3 rounded-lg bg-amber-50 border border-amber-300 space-y-0.5 text-xs">
        <div class="flex items-center justify-between">
          <strong class="font-num text-amber-900">⚠️ ${esc(it.material)}</strong>
          <span class="px-2 py-0.5 rounded bg-amber-500 text-white font-bold text-[10px]">จำนวนไม่ตรง</span>
        </div>
        <p class="text-slate-700">${esc(it.description)}</p>
        <p class="text-[11px] text-amber-800 font-num">คุณคีย์ <strong>${fmtNum(it.actualQty)} แผ่น</strong> — จำนวนไม่ตรงกับเอกสาร LD กรุณานับของจริงบนรถใหม่!</p>
      </div>`).join('');
  }

  if (v.extraItems?.length) {
    html += v.extraItems.map(it => `
      <div class="p-3 rounded-lg bg-rose-50 border border-rose-300 space-y-0.5 text-xs">
        <div class="flex items-center justify-between">
          <strong class="font-num text-rose-900">❌ ${esc(it.material)}</strong>
          <span class="px-2 py-0.5 rounded bg-rose-600 text-white font-bold text-[10px]">นอกใบ LD</span>
        </div>
        <p class="text-slate-700">${esc(it.description)}</p>
        <p class="text-[11px] text-rose-700 font-num">คุณคีย์ <strong>${fmtNum(it.actualQty)} แผ่น</strong> — สินค้าตัวนี้ <strong>ไม่มีอยู่ในใบ LD</strong> ของรถคันนี้!</p>
      </div>`).join('');
  }

  if (v.missingCount > 0) {
    html += `
      <div class="p-3 rounded-lg bg-rose-100/70 border border-rose-300 text-xs text-rose-900 font-bold">
        <i class="fa-solid fa-box-open mr-1.5"></i>ยังมีสินค้าในใบ LD อีก <span class="font-num underline">${fmtNum(v.missingCount)} รายการ</span> ที่ยังไม่ได้คีย์ขึ้นรถ กรุณาตรวจสอบของบนรถอีกครั้ง!
      </div>`;
  }

  html += `
      <button type="button" onclick="setOutStep(1)" class="w-full py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-sm shadow flex items-center justify-center gap-2">
        <i class="fa-solid fa-rotate-left text-amber-400"></i>กลับไปนับของจริง & แก้ไขตะกร้าแล้วตรวจใหม่
      </button>
    </div>`;

  if (!state.outBlind.revealedOverride) {
    html += `
      <div class="bg-white rounded-xl p-4 border border-slate-200 shadow-xs space-y-2">
        <p class="text-xs font-extrabold text-slate-700">กรณีเดินไปนับของจริงซ้ำแล้ว ยืนยันว่าส่งไม่ครบ / มีส่วนต่างตามจริง:</p>
        <button type="button" onclick="runBlindVerification(true)" class="w-full py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-300 text-rose-700 font-extrabold text-xs">
          ยืนยันว่านับของจริงแล้ว — เปิดดูสรุปส่วนต่าง & บันทึกพร้อมเหตุผล
        </button>
      </div>`;
  } else {
    const ov = v.overallSummary || {};
    html += `
      <div class="bg-white rounded-xl p-4 border-2 border-rose-400 shadow-sm space-y-3">
        <div class="flex items-center justify-between text-xs font-extrabold text-rose-800">
          <span><i class="fa-solid fa-scale-unbalanced mr-1"></i>สรุปส่วนต่างเพื่อปิดงาน (${esc(v.suggestedStatus)})</span>
          <span class="font-num">${fmtNum(ov.totalActualQty)} / ${fmtNum(ov.totalPlanQty)} แผ่น</span>
        </div>
        <div class="space-y-1.5 text-xs font-num">
          ${(v.fullComparison || []).map(it => `
            <div class="p-2 rounded-lg border flex justify-between gap-2 ${it.diffQty === 0 ? 'bg-emerald-50 border-emerald-200' : 'bg-rose-50 border-rose-200'}">
              <div class="min-w-0">
                <strong class="text-slate-800">${esc(it.material)}</strong>
                <span class="text-slate-500 text-[11px]">${esc(it.description)}</span>
              </div>
              <div class="text-right shrink-0">
                <span>แผน ${fmtNum(it.planQty)} / จริง ${fmtNum(it.actualQty)}</span>
                <strong class="ml-1 ${it.diffQty === 0 ? 'text-emerald-700' : 'text-rose-700'}">(${it.diffQty > 0 ? '+' : ''}${fmtNum(it.diffQty)})</strong>
              </div>
            </div>`).join('')}
        </div>
        <div>
          <label class="block text-xs font-extrabold text-rose-700 mb-1">บังคับระบุเหตุผลส่วนต่าง / ส่งไม่ครบ *</label>
          <input id="out-variance-reason" type="text" placeholder="เช่น สินค้าแตกชำรุด 40 แผ่น รอส่งตาม / ลูกค้าลดยอดหน้างาน"
            class="w-full px-3 py-2.5 rounded-xl bg-rose-50/50 border border-rose-300 text-xs font-bold" />
        </div>
        <button type="button" onclick="submitVerifiedStockOut(true)" class="w-full py-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-sm shadow-lg">
          ยืนยันตัดสต็อก & ปิดใบ LD แบบ ${esc(v.suggestedStatus)}
        </button>
      </div>`;
  }

  box.innerHTML = html;
}

async function submitVerifiedStockOut(isOverride) {
  const v = state.outBlind.lastResult;
  if (!v) return;

  let varianceReason = '';
  if (isOverride) {
    varianceReason = ($('out-variance-reason')?.value || '').trim();
    if (!varianceReason) {
      return showToast('กรุณาระบุเหตุผลส่วนต่างก่อนยืนยันบันทึก', 'warn');
    }
  }

  const ok = await showConfirm(
    `ยืนยันตัดสต็อก ${state.cartOut.length} รายการ และปิดงานรถ ${v.truckId} (${isOverride ? v.suggestedStatus : 'COMPLETED'}) ใช่หรือไม่?`,
    'ยืนยันตัดสต็อก & ปิดงานรถ'
  );
  if (!ok) return;

  const customerName = ($('out-customer')?.value || '').trim()
    || (v.soldToNames || []).join(', ')
    || (v.shipToNames || []).join(', ');

  await executeBatchStockOut({
    customer: customerName,
    unverifiedReason: '',
    ldVerification: {
      verified: true,
      tripKey: v.tripKey,
      truckId: v.truckId,
      deliveries: v.selectedDeliveries,
      verifyAttempts: Math.max(1, state.outBlind.verifyAttempts),
      varianceReason
    }
  });
}

function openUnverifiedOutModal() {
  if (!state.cartOut.length) return showToast('กรุณาเพิ่มสินค้าขึ้นรถก่อน', 'warn');
  if ($('unv-customer')) $('unv-customer').value = $('out-customer')?.value || '';
  if ($('unv-reason')) $('unv-reason').value = '';
  $('unverified-modal')?.classList.remove('hidden');
}

function closeUnverifiedOutModal() {
  $('unverified-modal')?.classList.add('hidden');
}

async function confirmUnverifiedStockOut() {
  const reason = ($('unv-reason')?.value || '').trim();
  if (!reason) return showToast('กรุณาระบุเหตุผลที่ไม่เทียบ LD', 'warn');
  const cust = ($('unv-customer')?.value || '').trim();
  closeUnverifiedOutModal();

  await executeBatchStockOut({
    customer: cust,
    unverifiedReason: reason,
    ldVerification: { verified: false }
  });
}

async function executeBatchStockOut(opts) {
  return withActionLock('submitStockOut', async () => {
    const batchRef = ($('out-batch-ref')?.value || '').trim() || `DO-${todayStr().replace(/-/g, '')}-${String(Date.now()).slice(-4)}`;
    const ts = nowIso();
    const entries = state.cartOut.map((it, idx) => ({
      txId: `OUT-${Date.now()}-${idx + 1}`,
      timestamp: ts,
      lotId: it.lotId,
      material: it.material,
      barcode: it.barcode,
      description: it.description,
      pallet: it.pallet,
      pack: it.pack,
      ea: it.ea,
      totalEa: it.totalEa,
      dateReceive: it.dateReceive,
      dateIssue: it.dateIssue,
      agingDays: it.agingDays,
      note: it.note,
      negativeFlag: it.negativeFlag,
      negativeLog: it.negativeLog,
      customer: opts.customer || '',
      batchRef
    }));

    setLoading(true, 'กำลังบันทึกตัดสต็อกและอัปเดตเอกสาร LD...');
    try {
      const res = await apiPost({
        action: 'batchStockOut',
        auth: getAuthPayload(),
        batchRef,
        customer: opts.customer || '',
        unverifiedReason: opts.unverifiedReason || '',
        ldVerification: opts.ldVerification,
        entries
      });
      if (res.status !== 'ok') throw new Error(res.message || 'บันทึกตัดสต็อกไม่สำเร็จ');

      applyServerPayload(res);
      if (Array.isArray(res.lots)) {
        state.lots = res.lots;
      } else if (typeof syncFromServer === 'function') {
        await syncFromServer(false);
      }
      if (Array.isArray(res.transactions)) state.transactions = res.transactions;
      if (Array.isArray(res.ldPlans)) state.ldPlans = res.ldPlans;
      if (Array.isArray(res.pendingTrips)) state.pendingTrips = res.pendingTrips;
      state.cartOut = [];
      if ($('out-batch-ref')) $('out-batch-ref').value = '';
      if ($('out-customer')) $('out-customer').value = '';
      if ($('out-note')) $('out-note').value = '';
      resetOutBlindState();
      updateSyncHeader();
      refreshAllViews();
      if (typeof renderBalance === 'function') renderBalance();
      if (typeof renderDashboard === 'function') renderDashboard();
      showToast(`บันทึกตัดสต็อกสำเร็จ (${entries.length} รายการ • Ref: ${batchRef})`, 'success');
    } catch (err) {
      showToast(err.message || 'บันทึกตัดสต็อกไม่สำเร็จ', 'error');
    } finally {
      setLoading(false);
    }
  });
}

/* ==================== SMART NUMBER INPUT (CLEAR 0 ON FOCUS) ==================== */
(function setupSmartNumberInputs() {
  document.addEventListener('focusin', e => {
    const el = e.target;
    if (!el || el.tagName !== 'INPUT' || el.type !== 'number') return;
    if (!el.placeholder) el.placeholder = '0';
    if (String(el.value).trim() === '0') {
      el.value = '';
    } else if (el.value !== '') {
      setTimeout(() => { try { el.select(); } catch (err) {} }, 0);
    }
  });

  document.addEventListener('input', e => {
    const el = e.target;
    if (!el || el.tagName !== 'INPUT' || el.type !== 'number') return;
    if (/^0\d+/.test(el.value)) {
      el.value = el.value.replace(/^0+(?=\d)/, '');
    }
  });

  document.addEventListener('focusout', e => {
    const el = e.target;
    if (!el || el.tagName !== 'INPUT' || el.type !== 'number') return;
    if (String(el.value).trim() === '') {
      el.value = '0';
      if (/^in-(pal|pack|ea)$/.test(el.id) && typeof updateUnitPreview === 'function') {
        updateUnitPreview('in');
      } else if (/^out-(pal|pack|ea)$/.test(el.id) && typeof updateUnitPreview === 'function') {
        updateUnitPreview('out');
      } else if (/^adj-(pal|pack|ea)$/.test(el.id) && typeof updateAdjustPreview === 'function') {
        updateAdjustPreview();
      } else if (/^bal-add-(pal|pack|ea)$/.test(el.id) && typeof updateBalAddPreview === 'function') {
        updateBalAddPreview();
      } else if (/^sloc-edit-(pal|pack|ea)$/.test(el.id) && typeof updateSlocEditPreview === 'function') {
        updateSlocEditPreview();
      }
    }
  });
})();

/* ==================== CLEAR MATERIAL SEARCH INPUT ==================== */
function clearSearchInput(mode) {
  const isOut = mode === 'out';
  const input = document.getElementById(isOut ? 'out-search' : 'in-search');
  if (!input) return;

  input.value = '';
  input.dispatchEvent(new Event('input', { bubbles: true }));

  const countEl = document.getElementById(isOut ? 'out-search-count' : 'in-search-count');
  if (countEl) {
    countEl.textContent = '';
    countEl.classList.add('hidden');
  }

  const infoCard = document.getElementById(isOut ? 'out-selected-box' : 'in-selected-box');
  if (infoCard) infoCard.classList.add('hidden');

  const suggestBox = document.getElementById(isOut ? 'out-suggest' : 'in-suggest');
  if (suggestBox) suggestBox.classList.add('hidden');

  if (typeof state !== 'undefined') {
    if (isOut) state.selectedOut = null;
    else state.selectedIn = null;
  }

  input.focus();
}

/* ==================== SLOC_1001 STAGING MODULE ==================== */
if (typeof state !== 'undefined') {
  if (!Array.isArray(state.slocSelectedIds)) state.slocSelectedIds = [];
  if (!state.slocExpandedMats || typeof state.slocExpandedMats !== 'object') state.slocExpandedMats = {};
}

function getSlocItemsList() {
  return (typeof state !== 'undefined' && Array.isArray(state.slocItems)) ? state.slocItems : [];
}

function updateSloc1001Badge() {
  const badge = $('in-sloc-badge');
  if (!badge) return;
  const pendingCount = getSlocItemsList().filter(x => String(x.status || '').toUpperCase() === 'PENDING').length;
  if (pendingCount > 0) {
    badge.textContent = fmtNum(pendingCount);
    badge.classList.remove('hidden');
  } else {
    badge.textContent = '0';
    badge.classList.add('hidden');
  }
}

function ensureSlocStatusDefaultPending() {
  const sel = $('sloc-status-filter');
  if (!sel) return;
  if (sel.dataset.initialized !== '1') {
    sel.value = 'PENDING';
    sel.dataset.initialized = '1';
  }
}

function getFilteredSloc1001() {
  ensureSlocStatusDefaultPending();
  const stFilter = ($('sloc-status-filter')?.value || 'PENDING').toUpperCase();
  const terms = ($('sloc-search')?.value || '').trim().toLowerCase().split(/\s+/).filter(Boolean);

  return getSlocItemsList().filter(it => {
    const st = String(it.status || 'PENDING').toUpperCase();
    if (stFilter !== 'ALL' && st !== stFilter) return false;
    if (terms.length) {
      const hay = `${it.material || ''} ${it.barcode || ''} ${it.description || ''} ${it.batchRef || ''} ${it.note || ''} ${it.createdBy || ''} ${fmtDateTH(it.dateReceive)}`.toLowerCase();
      if (!terms.every(t => hay.includes(t))) return false;
    }
    return true;
  });
}

function groupSlocByMaterial(rows) {
  const map = new Map();
  rows.forEach(it => {
    const matKey = String(it.material || it.barcode || 'UNKNOWN').trim().toUpperCase();
    const ton = parseN(it.weightTon || calcTons(it.material, it.totalEa));
    const st = String(it.status || 'PENDING').toUpperCase();

    if (!map.has(matKey)) {
      map.set(matKey, {
        matKey,
        material: it.material || matKey,
        barcode: it.barcode || '',
        description: it.description || '',
        pallet: 0,
        pack: 0,
        ea: 0,
        totalEa: 0,
        weightTon: 0,
        pendingIds: [],
        statuses: new Set(),
        refs: new Set(),
        dates: new Set(),
        notes: new Set(),
        items: []
      });
    }

    const g = map.get(matKey);
    g.pallet += parseN(it.pallet);
    g.pack += parseN(it.pack);
    g.ea += parseN(it.ea);
    g.totalEa += parseN(it.totalEa);
    g.weightTon += ton;
    g.statuses.add(st);
    if (it.batchRef) g.refs.add(it.batchRef);
    if (it.dateReceive) g.dates.add(it.dateReceive);
    if (it.note) g.notes.add(it.note);
    if (st === 'PENDING') g.pendingIds.push(it.slocId);
    g.items.push({ ...it, status: st, weightTon: ton });
  });

  return [...map.values()].sort((a, b) => a.material.localeCompare(b.material));
}

function toggleSlocGroupExpand(matKey) {
  if (!state.slocExpandedMats || typeof state.slocExpandedMats !== 'object') {
    state.slocExpandedMats = {};
  }
  state.slocExpandedMats[matKey] = !state.slocExpandedMats[matKey];
  renderSloc1001();
}

function setAllSlocGroupsExpand(expanded) {
  const groups = groupSlocByMaterial(getFilteredSloc1001());
  const next = {};
  groups.forEach(g => { next[g.matKey] = expanded; });
  state.slocExpandedMats = next;
  renderSloc1001();
}

function renderSloc1001() {
  ensureSlocStatusDefaultPending();
  updateSloc1001Badge();

  const rows = getFilteredSloc1001();
  const pendingRows = rows.filter(x => String(x.status || '').toUpperCase() === 'PENDING');

  const pendingIdSet = new Set(pendingRows.map(x => x.slocId));
  state.slocSelectedIds = (state.slocSelectedIds || []).filter(id => pendingIdSet.has(id));

  const sumPal = rows.reduce((s, r) => s + parseN(r.pallet), 0);
  const sumPack = rows.reduce((s, r) => s + parseN(r.pack), 0);
  const sumEa = rows.reduce((s, r) => s + parseN(r.totalEa), 0);
  const sumTon = rows.reduce((s, r) => s + parseN(r.weightTon || calcTons(r.material, r.totalEa)), 0);

  if ($('sloc-sum-pal')) $('sloc-sum-pal').textContent = fmtNum(sumPal);
  if ($('sloc-sum-pack')) $('sloc-sum-pack').textContent = fmtNum(sumPack);
  if ($('sloc-sum-ea')) $('sloc-sum-ea').textContent = fmtNum(sumEa);
  if ($('sloc-sum-ton')) $('sloc-sum-ton').textContent = fmtTon(sumTon);

  updateSlocSelectUI(pendingRows);

  const box = $('sloc-list');
  if (!box) return;
  if (!rows.length) {
    box.innerHTML = `<div class="bg-white rounded-xl p-8 text-center text-xs text-slate-400 border border-slate-200">ไม่มีรายการใน SLOC_1001 ตามเงื่อนไขที่เลือก</div>`;
    return;
  }

  const groups = groupSlocByMaterial(rows);
  const selectedSet = new Set(state.slocSelectedIds || []);

  box.innerHTML = groups.map(g => {
    const isExpanded = !!state.slocExpandedMats?.[g.matKey];
    const hasPending = g.pendingIds.length > 0;
    const selectedInGroup = g.pendingIds.filter(id => selectedSet.has(id)).length;
    const allGroupSelected = hasPending && selectedInGroup === g.pendingIds.length;
    const partialGroupSelected = hasPending && selectedInGroup > 0 && !allGroupSelected;

    const statusList = [...g.statuses];
    const primaryStatus = statusList.length === 1 ? statusList[0] : 'MIXED';
    const badgeCls = primaryStatus === 'PENDING'
      ? 'bg-amber-100 text-amber-800 border-amber-200'
      : primaryStatus === 'CONFIRMED'
        ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
        : primaryStatus === 'CANCELLED'
          ? 'bg-rose-100 text-rose-700 border-rose-200'
          : 'bg-slate-100 text-slate-700 border-slate-200';

    const hasDiffMeta = g.refs.size > 1 || g.dates.size > 1 || g.notes.size > 1;

    return `
      <div class="bg-white rounded-xl border ${hasPending ? 'border-amber-200' : 'border-slate-200'} shadow-xs overflow-hidden">
        <div class="p-3.5 space-y-2">
          <div class="flex items-start justify-between gap-2">
            <div class="flex items-start gap-2.5 min-w-0">
              ${hasPending
                ? `<input type="checkbox" ${allGroupSelected ? 'checked' : ''} data-partial="${partialGroupSelected ? '1' : '0'}"
                    onchange="toggleSlocGroupSelect('${escJs(g.matKey)}', this.checked)"
                    title="เลือกทุกรายการ PENDING ของ Material นี้"
                    class="w-4 h-4 mt-0.5 accent-emerald-600 shrink-0 cursor-pointer" />`
                : `<span class="w-4 h-4 mt-0.5 flex items-center justify-center text-slate-400 shrink-0"><i class="fa-solid ${primaryStatus === 'CONFIRMED' ? 'fa-circle-check text-emerald-500' : 'fa-ban text-rose-400'}"></i></span>`
              }
              <button type="button" onclick="toggleSlocGroupExpand('${escJs(g.matKey)}')" class="text-left min-w-0 flex-1 group">
                <div class="flex items-center gap-1.5 flex-wrap font-num">
                  <span class="font-extrabold text-sm text-slate-800 group-hover:text-sky-700">${esc(g.material)}</span>
                  <span class="text-[10px] font-bold px-2 py-0.5 rounded-full border ${badgeCls}">${esc(primaryStatus)}</span>
                  <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200">
                    ${fmtNum(g.items.length)} รายการย่อย
                  </span>
                  ${hasDiffMeta ? `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200">หลาย Ref/วัน/หมายเหตุ</span>` : ''}
                </div>
                <p class="text-xs text-slate-600 font-medium mt-0.5">${esc(g.description)}</p>
                <p class="font-num text-[11px] text-slate-500 mt-0.5">
                  รวม: <strong>${fmtNum(g.pallet)}</strong> Pal • <strong>${fmtNum(g.pack)}</strong> Pk • <strong>${fmtNum(g.ea)}</strong> เศษ
                  ${g.refs.size === 1 ? `• Ref: ${esc([...g.refs][0])}` : ''}
                </p>
              </button>
            </div>

            <div class="text-right font-num shrink-0 flex flex-col items-end gap-1">
              <div>
                <p class="font-extrabold text-sm text-emerald-700">${fmtTon(g.weightTon)} ตัน</p>
                <p class="text-[11px] text-slate-500">${fmtNum(g.totalEa)} แผ่น</p>
              </div>
              <button type="button" onclick="toggleSlocGroupExpand('${escJs(g.matKey)}')"
                class="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-extrabold flex items-center gap-1">
                <span>${isExpanded ? 'ซ่อน' : 'รายละเอียด'}</span>
                <i class="fa-solid ${isExpanded ? 'fa-chevron-up' : 'fa-chevron-down'}"></i>
              </button>
            </div>
          </div>
        </div>

        ${isExpanded ? `
        <div class="bg-slate-50/90 border-t border-slate-200 px-3.5 py-2.5 space-y-2">
          ${g.items.map((it, idx) => {
            const isPending = it.status === 'PENDING';
            const isChecked = selectedSet.has(it.slocId);
            const subBadge = isPending
              ? 'bg-amber-100 text-amber-800'
              : it.status === 'CONFIRMED'
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-rose-100 text-rose-700';

            return `
              <div class="bg-white rounded-lg p-2.5 border border-slate-200 space-y-1.5">
                <div class="flex items-start justify-between gap-2">
                  <div class="flex items-start gap-2 min-w-0">
                    ${isPending
                      ? `<input type="checkbox" ${isChecked ? 'checked' : ''} onchange="toggleSlocSelect('${escJs(it.slocId)}', this.checked)" class="w-4 h-4 mt-0.5 accent-emerald-600 shrink-0 cursor-pointer" />`
                      : ''
                    }
                    <div class="min-w-0 font-num text-[11px]">
                      <div class="flex items-center gap-1.5 flex-wrap">
                        <span class="font-extrabold text-slate-700">#${idx + 1}</span>
                        <span class="text-[10px] font-bold px-1.5 py-0.5 rounded ${subBadge}">${esc(it.status)}</span>
                        ${it.batchRef ? `<span class="text-slate-500">Ref: <strong>${esc(it.batchRef)}</strong></span>` : ''}
                        <span class="text-slate-500">รับเข้า: <strong>${esc(fmtDateTH(it.dateReceive))}</strong></span>
                      </div>
                      <p class="text-slate-600 mt-0.5">
                        ${fmtNum(it.pallet)} Pal • ${fmtNum(it.pack)} Pk • ${fmtNum(it.ea)} เศษ
                        - โดย: ${esc(it.createdBy || '-')}
                      </p>
                      ${it.note ? `<p class="text-[10px] text-slate-400 font-sans"><i class="fa-regular fa-note-sticky mr-1"></i>${esc(it.note)}</p>` : ''}
                    </div>
                  </div>
                  <div class="text-right font-num shrink-0">
                    <p class="font-extrabold text-xs text-emerald-700">${fmtTon(it.weightTon)} ตัน</p>
                    <p class="text-[10px] text-slate-500">${fmtNum(it.totalEa)} แผ่น</p>
                  </div>
                </div>
                ${isPending ? `
                <div class="flex items-center justify-end gap-1.5 pt-1 border-t border-slate-100">
                  <button type="button" onclick="openSlocEditModal('${escJs(it.slocId)}')" class="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 font-bold text-[10px]">
                    <i class="fa-solid fa-pen-to-square mr-1"></i>แก้ไข
                  </button>
                  <button type="button" onclick="deleteSloc1001Item('${escJs(it.slocId)}')" class="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold text-[10px]">
                    <i class="fa-solid fa-trash-can mr-1"></i>ลบ
                  </button>
                </div>` : ''}
              </div>`;
          }).join('')}
        </div>` : ''}
      </div>`;
  }).join('');

  box.querySelectorAll('input[type="checkbox"][data-partial]').forEach(cb => {
    cb.indeterminate = cb.dataset.partial === '1';
  });
}

function updateSlocSelectUI(pendingRows) {
  const count = (state.slocSelectedIds || []).length;
  if ($('sloc-selected-count')) $('sloc-selected-count').textContent = fmtNum(count);
  if ($('sloc-confirm-btn')) $('sloc-confirm-btn').disabled = count === 0;
  const selAll = $('sloc-select-all');
  if (selAll) {
    selAll.checked = pendingRows.length > 0 && count === pendingRows.length;
    selAll.indeterminate = count > 0 && count < pendingRows.length;
  }
}

function toggleSlocGroupSelect(matKey, checked) {
  const groups = groupSlocByMaterial(getFilteredSloc1001());
  const grp = groups.find(g => g.matKey === matKey);
  if (!grp) return;

  const set = new Set(state.slocSelectedIds || []);
  grp.pendingIds.forEach(id => {
    if (checked) set.add(id);
    else set.delete(id);
  });
  state.slocSelectedIds = [...set];
  renderSloc1001();
}

function toggleSlocSelect(slocId, checked) {
  if (!Array.isArray(state.slocSelectedIds)) state.slocSelectedIds = [];
  if (checked) {
    if (!state.slocSelectedIds.includes(slocId)) state.slocSelectedIds.push(slocId);
  } else {
    state.slocSelectedIds = state.slocSelectedIds.filter(id => id !== slocId);
  }
  const pendingRows = getFilteredSloc1001().filter(x => String(x.status || '').toUpperCase() === 'PENDING');
  updateSlocSelectUI(pendingRows);
  renderSloc1001();
}

function toggleSelectAllSloc(checked) {
  const pendingRows = getFilteredSloc1001().filter(x => String(x.status || '').toUpperCase() === 'PENDING');
  state.slocSelectedIds = checked ? pendingRows.map(x => x.slocId) : [];
  renderSloc1001();
}

function openSlocEditModal(slocId) {
  const it = getSlocItemsList().find(x => x.slocId === slocId);
  if (!it) return;
  if ($('sloc-edit-id')) $('sloc-edit-id').value = it.slocId;
  if ($('sloc-edit-mat')) $('sloc-edit-mat').textContent = `${it.material} (${it.batchRef || '-'})`;
  if ($('sloc-edit-desc')) $('sloc-edit-desc').textContent = it.description || '';
  if ($('sloc-edit-date')) $('sloc-edit-date').value = it.dateReceive || todayStr();
  if ($('sloc-edit-pal')) $('sloc-edit-pal').value = parseN(it.pallet);
  if ($('sloc-edit-pack')) $('sloc-edit-pack').value = parseN(it.pack);
  if ($('sloc-edit-ea')) $('sloc-edit-ea').value = parseN(it.ea);
  if ($('sloc-edit-note')) $('sloc-edit-note').value = it.note || '';
  updateSlocEditPreview();
  $('sloc-edit-modal')?.classList.remove('hidden');
}

function closeSlocEditModal() {
  $('sloc-edit-modal')?.classList.add('hidden');
}

function updateSlocEditPreview() {
  const slocId = $('sloc-edit-id')?.value || '';
  const it = getSlocItemsList().find(x => x.slocId === slocId);
  const m = it ? getMasterByMat(it.material) : null;
  const pal = Math.max(0, parseN($('sloc-edit-pal')?.value));
  const pack = Math.max(0, parseN($('sloc-edit-pack')?.value));
  const ea = Math.max(0, parseN($('sloc-edit-ea')?.value));
  const totalEa = m
    ? Math.round((pal * parseN(m.eaPerPallet)) + (pack * parseN(m.eaPerPack)) + ea)
    : Math.round(ea);
  const ton = m ? (totalEa * parseN(m.weight)) / 1000 : 0;
  if ($('sloc-edit-preview')) {
    $('sloc-edit-preview').textContent = `${fmtNum(totalEa)} แผ่น (${fmtTon(ton)} ตัน)`;
  }
}

async function saveSlocEdit(e) {
  e.preventDefault();
  const slocId = $('sloc-edit-id')?.value || '';
  if (!slocId) return;

  return withActionLock('updateSloc', async () => {
    setLoading(true, 'กำลังบันทึกการแก้ไขใน SLOC_1001...');
    try {
      const res = await apiPost({
        action: 'updateSloc1001Item',
        auth: getAuthPayload(),
        slocId,
        dateReceive: $('sloc-edit-date')?.value || todayStr(),
        pallet: Math.max(0, parseN($('sloc-edit-pal')?.value)),
        pack: Math.max(0, parseN($('sloc-edit-pack')?.value)),
        ea: Math.max(0, parseN($('sloc-edit-ea')?.value)),
        note: ($('sloc-edit-note')?.value || '').trim()
      });
      if (res.status !== 'ok') throw new Error(res.message || 'แก้ไขรายการไม่สำเร็จ');

      applyServerPayload(res);
      if (Array.isArray(res.slocItems)) state.slocItems = res.slocItems;
      closeSlocEditModal();
      renderSloc1001();
      showToast('แก้ไขรายการใน SLOC_1001 เรียบร้อย', 'success');
    } catch (err) {
      showToast(err.message || 'แก้ไขรายการไม่สำเร็จ', 'error');
    } finally {
      setLoading(false);
    }
  });
}

async function deleteSloc1001Item(slocId) {
  const ok = await showConfirm('ยืนยันยกเลิก/ลบรายการนี้ใน SLOC_1001 ใช่หรือไม่?', 'ลบรายการ SLOC_1001');
  if (!ok) return;

  return withActionLock('deleteSloc', async () => {
    setLoading(true, 'กำลังยกเลิกรายการใน SLOC_1001...');
    try {
      const res = await apiPost({
        action: 'deleteSloc1001Item',
        auth: getAuthPayload(),
        slocId
      });
      if (res.status !== 'ok') throw new Error(res.message || 'ยกเลิกรายการไม่สำเร็จ');

      applyServerPayload(res);
      if (Array.isArray(res.slocItems)) state.slocItems = res.slocItems;
      state.slocSelectedIds = (state.slocSelectedIds || []).filter(id => id !== slocId);
      renderSloc1001();
      showToast('ยกเลิกรายการใน SLOC_1001 แล้ว', 'success');
    } catch (err) {
      showToast(err.message || 'ยกเลิกรายการไม่สำเร็จ', 'error');
    } finally {
      setLoading(false);
    }
  });
}

async function confirmSelectedSloc1001() {
  const ids = (state.slocSelectedIds || []).slice();
  if (!ids.length) return showToast('กรุณาติ๊กเลือกรายการที่ต้องการ Confirm เข้าคลัง', 'warn');

  const ok = await showConfirm(
    `ยืนยันนำรายการจาก SLOC_1001 จำนวน ${ids.length} รายการ เข้าสู่ Stock Balance จริงใช่หรือไม่?`,
    'Confirm เข้าคลังจริง'
  );
  if (!ok) return;

  return withActionLock('confirmSloc', async () => {
    setLoading(true, 'กำลัง Confirm รายการเข้า Stock Balance...');
    try {
      const res = await apiPost({
        action: 'confirmSloc1001ToStock',
        auth: getAuthPayload(),
        slocIds: ids
      });
      if (res.status !== 'ok') throw new Error(res.message || 'Confirm เข้าคลังไม่สำเร็จ');

      applyServerPayload(res);
      if (Array.isArray(res.slocItems)) state.slocItems = res.slocItems;
      if (Array.isArray(res.lots)) state.lots = res.lots;
      if (Array.isArray(res.transactions)) state.transactions = res.transactions;
      state.slocSelectedIds = [];
      updateSyncHeader();
      refreshAllViews();
      renderSloc1001();
      if (typeof renderBalance === 'function') renderBalance();
      if (typeof renderDashboard === 'function') renderDashboard();
      showToast(`Confirm เข้าคลังสำเร็จ ${res.confirmedCount || ids.length} รายการ`, 'success');
    } catch (err) {
      showToast(err.message || 'Confirm เข้าคลังไม่สำเร็จ', 'error');
    } finally {
      setLoading(false);
    }
  });
}

/* ==================== BALANCE STOCK ADJUST / ISSUE OUT (FULL PAGE) ==================== */

function canAdjustStock() {
  const role = String(state?.session?.role || state?.user?.role || '').toUpperCase();
  return role === 'ADMIN' || role === 'STOCK_IN';
}

function isAdminUser() {
  return String(state?.session?.role || state?.user?.role || '').toUpperCase() === 'ADMIN';
}

function setBalTab(tab) {
  if (tab === 'add' && !isAdminUser()) {
    tab = 'lots';
  }
  $('bal-pane-lots')?.classList.toggle('hidden', tab !== 'lots');
  $('bal-pane-add')?.classList.toggle('hidden', tab !== 'add');
  $('bal-pane-adjust')?.classList.toggle('hidden', tab !== 'adjust');
  $('bal-pane-history')?.classList.toggle('hidden', tab !== 'history');

  if ($('bal-tab-lots')) {
    $('bal-tab-lots').className = `py-2 px-1 rounded-lg truncate ${tab === 'lots' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`;
  }
  if ($('bal-tab-add')) {
    $('bal-tab-add').className = `admin-only py-2 px-1 rounded-lg truncate ${tab === 'add' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`;
  }
  if ($('bal-tab-adjust')) {
    $('bal-tab-adjust').className = `py-2 px-1 rounded-lg truncate ${tab === 'adjust' ? 'bg-rose-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`;
  }
  if ($('bal-tab-history')) {
    $('bal-tab-history').className = `py-2 px-1 rounded-lg truncate ${tab === 'history' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'}`;
  }
  if ($('bal-open-adjust-btn')) {
    $('bal-open-adjust-btn').classList.toggle('hidden', !canAdjustStock() || tab === 'adjust');
  }
  if (tab === 'add') {
    if ($('bal-add-date') && !$('bal-add-date').value) $('bal-add-date').value = todayStr();
    renderReverseBatchOptions();
  }
  if (tab === 'adjust') {
    renderAdjustReasonsSelect();
    onSelectAdjustLot();
  }
  if (tab === 'history') renderAdjustHistory();
}

function getAdjustReasonsList() {
  if (Array.isArray(state?.adjustReasons) && state.adjustReasons.length) {
    return state.adjustReasons;
  }
  return [
    { reasonId: 'RSN-1', text: 'การตัด Scrap รายวัน' },
    { reasonId: 'RSN-2', text: 'การตัด CN' },
    { reasonId: 'RSN-3', text: 'การส่งคืนสินค้ากลับ Finishing' },
    { reasonId: 'RSN-4', text: 'การเบิกสินค้าเพื่อทดลอง' },
    { reasonId: 'RSN-5', text: 'การเบิกสินค้าเพื่อทำไม้ตัวอย่าง' },
    { reasonId: 'RSN-6', text: 'การเบิกสินค้าเพื่อติดตั้งบูธ' }
  ];
}

function renderAdjustReasonsSelect() {
  const sel = $('adj-reason');
  if (!sel) return;
  const prev = sel.value;
  const list = getAdjustReasonsList();
  sel.innerHTML = `<option value="">-- เลือกเหตุผลการเบิก / ตัดสต็อก --</option>` +
    list.map(r => `<option value="${esc(r.text)}">${esc(r.text)}</option>`).join('');
  if (prev && list.some(r => r.text === prev)) sel.value = prev;
}

function renderAdjustReasonsAdmin() {
  const box = $('adjust-reasons-list');
  if (!box) return;
  const list = getAdjustReasonsList();
  if (!list.length) {
    box.innerHTML = `<p class="text-slate-400 text-center py-2">ยังไม่มีหัวข้อเหตุผล</p>`;
    return;
  }
  box.innerHTML = list.map(r => `
    <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200">
      <span class="font-bold text-slate-700">${esc(r.text)}</span>
      <button type="button" onclick="deleteAdjustReasonItem('${escJs(r.reasonId)}')" class="w-7 h-7 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-600">
        <i class="fa-solid fa-trash-can text-[11px]"></i>
      </button>
    </div>`).join('');
}

async function addAdjustReasonItem() {
  const inp = $('new-adjust-reason-input');
  const txt = (inp?.value || '').trim();
  if (!txt) return showToast('กรุณาพิมพ์หัวข้อเหตุผลใหม่', 'warn');

  return withActionLock('addAdjReason', async () => {
    setLoading(true, 'กำลังเพิ่มหัวข้อเหตุผล...');
    try {
      const res = await apiPost({ action: 'addAdjustReason', auth: getAuthPayload(), text: txt });
      if (res.status !== 'ok') throw new Error(res.message || 'เพิ่มเหตุผลไม่สำเร็จ');
      applyServerPayload(res);
      if (Array.isArray(res.adjustReasons)) state.adjustReasons = res.adjustReasons;
      if (inp) inp.value = '';
      renderAdjustReasonsAdmin();
      renderAdjustReasonsSelect();
      showToast('เพิ่มหัวข้อเหตุผลเรียบร้อย', 'success');
    } catch (err) {
      showToast(err.message || 'เพิ่มเหตุผลไม่สำเร็จ', 'error');
    } finally {
      setLoading(false);
    }
  });
}

async function deleteAdjustReasonItem(reasonId) {
  const ok = await showConfirm('ยืนยันลบหัวข้อเหตุผลนี้ใช่หรือไม่?', 'ลบหัวข้อเหตุผล');
  if (!ok) return;

  return withActionLock('delAdjReason', async () => {
    setLoading(true, 'กำลังลบหัวข้อเหตุผล...');
    try {
      const res = await apiPost({ action: 'deleteAdjustReason', auth: getAuthPayload(), reasonId });
      if (res.status !== 'ok') throw new Error(res.message || 'ลบเหตุผลไม่สำเร็จ');
      applyServerPayload(res);
      if (Array.isArray(res.adjustReasons)) state.adjustReasons = res.adjustReasons;
      renderAdjustReasonsAdmin();
      renderAdjustReasonsSelect();
      showToast('ลบหัวข้อเหตุผลแล้ว', 'success');
    } catch (err) {
      showToast(err.message || 'ลบเหตุผลไม่สำเร็จ', 'error');
    } finally {
      setLoading(false);
    }
  });
}

function openAdjustModal(presetLotId = '') {
  if (!canAdjustStock()) return showToast('สิทธิ์ของคุณไม่สามารถเบิก/ตัดสต็อกได้', 'error');
  if ($('adj-date-issue')) $('adj-date-issue').value = todayStr();
  if ($('adj-filter-date')) $('adj-filter-date').value = '';
  if ($('adj-mat-search')) $('adj-mat-search').value = '';
  if ($('adj-pal')) $('adj-pal').value = 0;
  if ($('adj-pack')) $('adj-pack').value = 0;
  if ($('adj-ea')) $('adj-ea').value = 0;
  if ($('adj-note-detail')) $('adj-note-detail').value = '';
  renderAdjustReasonsSelect();
  populateAdjustLots(presetLotId);
  onSelectAdjustLot();
  setBalTab('adjust');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function closeAdjustModal() {
  setBalTab('lots');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function populateAdjustLots(presetLotId = '') {
  const sel = $('adj-lot-select');
  if (!sel) return;
  const fDate = ($('adj-filter-date')?.value || '').trim();
  const q = ($('adj-mat-search')?.value || '').trim().toLowerCase();

  let lots = (state.lots || []).slice();
  if (fDate) {
    lots = lots.filter(l => normalizeClientDate(l.dateReceive) === fDate);
  }
  if (q) {
    const terms = q.split(/\s+/).filter(Boolean);
    lots = lots.filter(l => {
      const hay = `${l.material || ''} ${l.barcode || ''} ${l.description || ''} ${l.lotId || ''}`.toLowerCase();
      return terms.every(t => hay.includes(t));
    });
  }
  lots.sort((a, b) => String(a.dateReceive || '').localeCompare(String(b.dateReceive || '')));

  if (!lots.length) {
    sel.innerHTML = `<option value="">-- ไม่พบล็อตสินค้าที่ตรงกับเงื่อนไข --</option>`;
  } else {
    sel.innerHTML = lots.map(l => {
      const ton = calcTons(l.material, l.qtyBalance);
      return `<option value="${esc(l.lotId)}">${esc(l.material)} • ผลิต ${esc(fmtDateTH(l.dateReceive))} • เหลือ ${fmtNum(l.qtyBalance)} แผ่น (${fmtTon(ton)} ตัน)</option>`;
    }).join('');
  }
  if (presetLotId && lots.some(l => l.lotId === presetLotId)) {
    sel.value = presetLotId;
  }
  onSelectAdjustLot();
}

function onSelectAdjustLot() {
  const lotId = $('adj-lot-select')?.value || '';
  const lot = (state.lots || []).find(l => l.lotId === lotId);
  const infoBox = $('adj-lot-info');
  if (!lot) {
    infoBox?.classList.add('hidden');
    updateAdjustPreview();
    return;
  }
  infoBox?.classList.remove('hidden');
  if ($('adj-info-mat')) $('adj-info-mat').textContent = lot.material;
  if ($('adj-info-bal')) $('adj-info-bal').textContent = `คงเหลือ ${fmtNum(lot.qtyBalance)} แผ่น (${fmtTon(calcTons(lot.material, lot.qtyBalance))} ตัน)`;
  if ($('adj-info-desc')) $('adj-info-desc').textContent = lot.description || '';
  if ($('adj-info-date')) $('adj-info-date').textContent = `วันที่ผลิต/รับเข้า: ${fmtDateTH(lot.dateReceive)} • Lot: ${lot.lotId}`;
  updateAdjustPreview();
}

function updateAdjustPreview() {
  const lotId = $('adj-lot-select')?.value || '';
  const lot = (state.lots || []).find(l => l.lotId === lotId);
  const m = lot ? getMasterByMat(lot.material) : null;
  const pal = Math.max(0, parseN($('adj-pal')?.value));
  const pack = Math.max(0, parseN($('adj-pack')?.value));
  const ea = Math.max(0, parseN($('adj-ea')?.value));

  const totalEa = m
    ? Math.round((pal * parseN(m.eaPerPallet)) + (pack * parseN(m.eaPerPack)) + ea)
    : Math.round(ea);
  const ton = m ? (totalEa * parseN(m.weight)) / 1000 : 0;

  if ($('adj-preview')) $('adj-preview').textContent = `${fmtNum(totalEa)} แผ่น (${fmtTon(ton)} ตัน)`;
  const isNeg = lot ? (totalEa > parseN(lot.qtyBalance)) : false;
  $('adj-neg-warning')?.classList.toggle('hidden', !isNeg);
  $('adj-detail-req')?.classList.toggle('hidden', !isNeg);
  return { lot, m, pal, pack, ea, totalEa, ton, isNeg };
}

async function submitAdjustStockOut(e) {
  e.preventDefault();
  const u = updateAdjustPreview();
  if (!u.lot) return showToast('กรุณาเลือกล็อตสินค้าก่อน', 'warn');
  if (u.totalEa <= 0) return showToast('กรุณากรอกจำนวนเบิกมากกว่า 0', 'warn');

  const reason = ($('adj-reason')?.value || '').trim();
  const noteDetail = ($('adj-note-detail')?.value || '').trim();
  const dateIssue = $('adj-date-issue')?.value || todayStr();

  if (!reason) return showToast('กรุณาเลือกเหตุผลในการเบิก/ตัดสต็อก', 'warn');
  if (u.isNeg && !noteDetail) {
    return showToast('ยอดเกินคงเหลือ (ตัดติดลบ) กรุณากรอกรายละเอียดเหตุผลเพิ่มเติม', 'warn');
  }

  const msg = u.isNeg
    ? `⚠️ แจ้งเตือนสต็อกติดลบ! คงเหลือ ${fmtNum(u.lot.qtyBalance)} แต่เบิก ${fmtNum(u.totalEa)} แผ่น\nเหตุผล: ${reason}\nยืนยันดำเนินการต่อหรือไม่?`
    : `ยืนยันเบิก/ตัดสต็อก ${u.lot.material} จำนวน ${fmtNum(u.totalEa)} แผ่น (${fmtTon(u.ton)} ตัน)\nเหตุผล: ${reason} ใช่หรือไม่?`;

  const ok = await showConfirm(msg, u.isNeg ? 'ยืนยันตัดสต็อก (ติดลบ)' : 'ยืนยันเบิก/ตัดสต็อก');
  if (!ok) return;

  return withActionLock('adjustStockOut', async () => {
    setLoading(true, 'กำลังบันทึกการเบิก/ตัดสต็อก...');
    try {
      const res = await apiPost({
        action: 'adjustStockOut',
        auth: getAuthPayload(),
        lotId: u.lot.lotId,
        material: u.lot.material,
        barcode: u.lot.barcode || '',
        description: u.lot.description || '',
        dateReceive: u.lot.dateReceive,
        dateIssue,
        agingDays: diffDays(u.lot.dateReceive, dateIssue),
        pallet: u.pal,
        pack: u.pack,
        ea: u.ea,
        totalEa: u.totalEa,
        reason,
        noteDetail
      });
      if (res.status !== 'ok') throw new Error(res.message || 'บันทึกการเบิกไม่สำเร็จ');

      applyServerPayload(res);
      if (Array.isArray(res.lots)) state.lots = res.lots;
      if (Array.isArray(res.transactions)) state.transactions = res.transactions;
      closeAdjustModal();
      renderBalance();
      renderAdjustHistory();
      if (typeof renderDashboard === 'function') renderDashboard();
      showToast(`เบิก/ตัดสต็อกสำเร็จ (${u.lot.material} -${fmtNum(u.totalEa)} แผ่น)`, 'success');
    } catch (err) {
      showToast(err.message || 'บันทึกการเบิกไม่สำเร็จ', 'error');
    } finally {
      setLoading(false);
    }
  });
}

function getFilteredAdjustHistory() {
  const from = $('adj-hist-from')?.value || '';
  const to = $('adj-hist-to')?.value || '';
  const terms = ($('adj-hist-search')?.value || '').trim().toLowerCase().split(/\s+/).filter(Boolean);

  return (state.transactions || []).filter(t => {
    if (String(t.type || '').toUpperCase() !== 'ADJUST_OUT') return false;
    const dt = normalizeClientDate(t.dateIssue || String(t.timestamp || '').slice(0, 10));
    if (from && dt && dt < from) return false;
    if (to && dt && dt > to) return false;
    if (terms.length) {
      const hay = `${t.material || ''} ${t.description || ''} ${t.customer || ''} ${t.note || ''} ${t.operator || ''} ${fmtDateTH(dt)}`.toLowerCase();
      if (!terms.every(x => hay.includes(x))) return false;
    }
    return true;
  });
}

function renderAdjustHistory() {
  const rows = getFilteredAdjustHistory();
  const totEa = rows.reduce((s, r) => s + parseN(r.totalEa), 0);
  const totTon = rows.reduce((s, r) => s + calcTons(r.material, r.totalEa), 0);

  if ($('adj-hist-summary')) {
    $('adj-hist-summary').innerHTML = `
      <span class="font-bold text-rose-800">พบ ${fmtNum(rows.length)} รายการเบิก/ตัด</span>
      <span class="font-extrabold text-rose-700">-${fmtTon(totTon)} ตัน (${fmtNum(totEa)} แผ่น)</span>`;
  }

  const box = $('adj-hist-list');
  if (!box) return;
  if (!rows.length) {
    box.innerHTML = `<div class="bg-white rounded-xl p-8 text-center text-xs text-slate-400 border border-slate-200">ไม่พบประวัติการเบิก/ตัดสต็อกในช่วงวันที่ที่เลือก</div>`;
    return;
  }

  box.innerHTML = rows.slice(0, 200).map(tx => `
    <div class="bg-white rounded-xl p-3.5 border border-slate-200 shadow-xs space-y-1">
      <div class="flex items-center justify-between gap-2 font-num">
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="text-[11px] font-extrabold px-2 py-0.5 rounded bg-rose-100 text-rose-800">เบิก • ${esc(tx.material)}</span>
          ${tx.negativeFlag === 'YES' ? `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-600 text-white">ติดลบ</span>` : ''}
        </div>
        <span class="font-extrabold text-xs text-rose-700">-${fmtTon(calcTons(tx.material, tx.totalEa))} ตัน (${fmtNum(tx.totalEa)} แผ่น)</span>
      </div>
      <p class="text-xs text-slate-700 font-medium">${esc(tx.description)}</p>
      <p class="text-xs font-bold text-amber-800"><i class="fa-solid fa-tag mr-1"></i>${esc(tx.customer || tx.note || '-')}</p>
      <div class="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-500 font-num">
        <span>เบิกวันที่: <strong>${esc(fmtDateTH(tx.dateIssue))}</strong></span>
        <span>วันผลิต: <strong>${esc(fmtDateTH(tx.dateReceive))}</strong></span>
        <span>${fmtNum(tx.pallet)} Pal • ${fmtNum(tx.pack)} Pk • ${fmtNum(tx.ea)} เศษ</span>
        <span>โดย: ${esc(tx.operator || '-')}</span>
      </div>
      ${tx.ldVarianceReason ? `<p class="text-[11px] text-slate-500"><i class="fa-regular fa-note-sticky mr-1"></i>${esc(tx.ldVarianceReason)}</p>` : ''}
    </div>`).join('');
}

function exportAdjustHistoryExcel() {
  if (typeof XLSX === 'undefined') return showToast('ไม่พบไลบรารี Excel (SheetJS)', 'warn');
  const rows = getFilteredAdjustHistory().map(t => ({
    'Tx_ID': t.txId || '',
    'วันที่เบิกออก': fmtDateTH(t.dateIssue),
    'วันที่ผลิต/รับเข้า': fmtDateTH(t.dateReceive),
    'Material': t.material || '',
    'รายละเอียดสินค้า': t.description || '',
    'Pallet': parseN(t.pallet),
    'Pack': parseN(t.pack),
    'เศษ(แผ่น)': parseN(t.ea),
    'รวม(แผ่น)': parseN(t.totalEa),
    'น้ำหนัก(ตัน)': Number(calcTons(t.material, t.totalEa).toFixed(3)),
    'เหตุผล': t.customer || '',
    'รายละเอียดเพิ่มเติม': t.ldVarianceReason || t.note || '',
    'ตัดติดลบ': t.negativeFlag || 'NO',
    'ผู้ทำรายการ': t.operator || ''
  }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.length ? rows : [{ 'หมายเหตุ': 'ไม่มีข้อมูล' }]), 'Adjust_Out_History');
  XLSX.writeFile(wb, `Stock_Adjust_History_${fmtDateTH(todayStr())}.xlsx`);
  showToast('ส่งออกประวัติเบิก/ตัดสต็อกเป็น Excel เรียบร้อย', 'success');
}

/* ==================== ADMIN BALANCE: MANUAL ADD, EXCEL TEMPLATE & REVERSE BATCH ==================== */
let _balAddSelectedMat = null;
let _balExcelParsedRows = [];

function renderBalAddMatSuggest() {
  const q = ($('bal-add-mat-search')?.value || '').trim().toLowerCase();
  const box = $('bal-add-mat-suggest');
  if (!box) return;
  if (!q) { box.classList.add('hidden'); return; }
  const terms = q.split(/\s+/).filter(Boolean);
  const hits = (state.master || []).filter(m =>
    terms.every(t => `${m.material || ''} ${m.barcode || ''} ${m.description || ''}`.toLowerCase().includes(t))
  ).slice(0, 15);
  if (!hits.length) {
    box.innerHTML = `<div class="p-2.5 text-center text-slate-400">ไม่พบสินค้า</div>`;
  } else {
    box.innerHTML = hits.map(m => `
      <button type="button" onclick="selectBalAddMat('${escJs(m.material)}')" class="w-full text-left px-3 py-2 hover:bg-slate-50 text-xs">
        <span class="font-num font-extrabold text-slate-800">${esc(m.material)}</span> — ${esc(m.description)}
      </button>`).join('');
  }
  box.classList.remove('hidden');
}

function selectBalAddMat(matCode) {
  const m = getMasterByMat(matCode);
  if (!m) return;
  _balAddSelectedMat = m;
  $('bal-add-mat-suggest')?.classList.add('hidden');
  if ($('bal-add-mat-search')) $('bal-add-mat-search').value = `${m.material} — ${m.description}`;
  $('bal-add-sel-box')?.classList.remove('hidden');
  if ($('bal-add-sel-mat')) $('bal-add-sel-mat').textContent = `${m.material} (1 Pal=${fmtNum(m.eaPerPallet)} | 1 Pk=${fmtNum(m.eaPerPack)})`;
  if ($('bal-add-sel-desc')) $('bal-add-sel-desc').textContent = m.description || '';
  updateBalAddPreview();
}

function updateBalAddPreview() {
  const m = _balAddSelectedMat;
  const pal = Math.max(0, parseN($('bal-add-pal')?.value));
  const pack = Math.max(0, parseN($('bal-add-pack')?.value));
  const ea = Math.max(0, parseN($('bal-add-ea')?.value));
  const totalEa = m ? Math.round((pal * parseN(m.eaPerPallet)) + (pack * parseN(m.eaPerPack)) + ea) : 0;
  const ton = m ? (totalEa * parseN(m.weight)) / 1000 : 0;
  if ($('bal-add-preview')) $('bal-add-preview').textContent = `${fmtNum(totalEa)} แผ่น (${fmtTon(ton)} ตัน)`;
  return { pal, pack, ea, totalEa, ton };
}

async function submitManualAddStock(e) {
  e.preventDefault();
  if (!isAdminUser()) return showToast('อนุญาตเฉพาะ ADMIN เท่านั้น', 'error');
  if (!_balAddSelectedMat) return showToast('กรุณาเลือก Material ก่อน', 'warn');
  const u = updateBalAddPreview();
  if (u.totalEa <= 0) return showToast('กรุณากรอกจำนวนมากกว่า 0', 'warn');
  const dateReceive = $('bal-add-date')?.value || todayStr();

  const ok = await showConfirm(`ยืนยันเพิ่ม ${_balAddSelectedMat.material} จำนวน ${fmtNum(u.totalEa)} แผ่น (${fmtTon(u.ton)} ตัน) เข้า Stock_Lots โดยตรง?`, 'เพิ่มสต็อก Manual');
  if (!ok) return;

  return withActionLock('manualAddStock', async () => {
    setLoading(true, 'กำลังบันทึกเพิ่มสต็อก...');
    try {
      const res = await apiPost({
        action: 'manualAddStockBalance',
        auth: getAuthPayload(),
        material: _balAddSelectedMat.material,
        barcode: _balAddSelectedMat.barcode || '',
        description: _balAddSelectedMat.description || '',
        dateReceive,
        pallet: u.pal,
        pack: u.pack,
        ea: u.ea,
        totalEa: u.totalEa,
        note: ($('bal-add-note')?.value || '').trim()
      });
      if (res.status !== 'ok') throw new Error(res.message || 'บันทึกไม่สำเร็จ');
      applyServerPayload(res);
      if ($('bal-add-pal')) $('bal-add-pal').value = 0;
      if ($('bal-add-pack')) $('bal-add-pack').value = 0;
      if ($('bal-add-ea')) $('bal-add-ea').value = 0;
      if ($('bal-add-note')) $('bal-add-note').value = '';
      updateBalAddPreview();
      renderBalance();
      showToast('เพิ่มสต็อกเข้า Balance เรียบร้อยแล้ว', 'success');
    } catch (err) {
      showToast(err.message || 'บันทึกไม่สำเร็จ', 'error');
    } finally {
      setLoading(false);
    }
  });
}

async function downloadBalImportTemplate() {
  if (typeof ExcelJS === 'undefined') {
    return showToast('ไม่พบไลบรารี ExcelJS กรุณารีเฟรชหน้าเว็บ (Ctrl + F5)', 'error');
  }

  setLoading(true, 'กำลังสร้างไฟล์ Excel Template (พร้อมล็อกสูตร)...');
  try {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Smart Warehouse';
    wb.created = new Date();

    // ==================== SHEET 1: Template_Import ====================
    const ws1 = wb.addWorksheet('Template_Import', {
      views: [{ state: 'frozen', ySplit: 1 }]
    });

    // กำหนดหัวตาราง 7 คอลัมน์ + ความกว้าง
   ws1.columns = [
      { header: 'Material', key: 'mat', width: 18 },
      { header: 'Description (Auto - ไม่ต้องกรอก)', key: 'desc', width: 46 },
      { header: 'Pallet', key: 'pal', width: 12 },
      { header: 'Pack', key: 'pack', width: 12 },
      { header: 'Ea', key: 'ea', width: 12 },
      { header: 'Total (Auto - ไม่ต้องกรอก)', key: 'total', width: 28 },
      { header: 'วันผลิต (DD-MM-YYYY)', key: 'date', width: 24 }
    ];

    // แต่งสีหัวตาราง (แถวที่ 1)
    const headerRow = ws1.getRow(1);
    headerRow.height = 40;
    headerRow.eachCell((cell, colNumber) => {
      const isAutoCol = (colNumber === 2 || colNumber === 6);
      cell.font = { name: 'Sarabun', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: isAutoCol ? 'FF475569' : 'FF0F172A' } // สีเทาเข้มสำหรับช่อง Auto / สีกรมเข้มสำหรับช่องที่ต้องกรอก
      };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'medium', color: { argb: 'FF334155' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } }
      };
    });

    // เตรียมแถวกรอกข้อมูล 100 แถว (แถว 2 ถึง 101)
    const grayFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } }; // สีเทาอ่อน
    const whiteFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
    const thinBorder = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } }
    };

    for (let r = 2; r <= 101; r++) {
      const row = ws1.getRow(r);
      row.height = 22;

      // ใส่สูตร Auto ในคอลัมน์ B (Description) และ F (Total)
      row.getCell(2).value = {
        formula: `IF(A${r}="","",IFERROR(VLOOKUP(A${r},Master_Ref!$A:$F,3,FALSE),"ไม่พบรหัสนี้ใน Master!"))`
      };
      row.getCell(6).value = {
        formula: `IF(A${r}="","",IFERROR((N(C${r})*VLOOKUP(A${r},Master_Ref!$A:$F,4,FALSE))+(N(D${r})*VLOOKUP(A${r},Master_Ref!$A:$F,5,FALSE))+N(E${r}),0))`
      };

      for (let c = 1; c <= 7; c++) {
        const cell = row.getCell(c);
        const isAutoCol = (c === 2 || c === 6);

        cell.fill = isAutoCol ? grayFill : whiteFill;
        cell.border = thinBorder;
        cell.font = {
          name: 'Sarabun',
          size: 11,
          color: { argb: isAutoCol ? 'FF334155' : 'FF0F172A' }
        };
        cell.alignment = {
          vertical: 'middle',
          horizontal: (c === 2) ? 'left' : (c === 1 || c === 7 ? 'center' : 'right')
        };

        // ปลดล็อกเฉพาะช่องที่ต้องกรอก (A, C, D, E, G) — ล็อกช่อง Auto (B, F)
        cell.protection = { locked: isAutoCol };

        // Format ตัวเลข/ข้อความ
        if (c === 1) cell.numFmt = '@'; // Text กันเลขศูนย์นำหน้าหาย
        if (c === 3 || c === 4 || c === 5 || c === 6) cell.numFmt = '#,##0';
        if (c === 7) cell.numFmt = 'dd-mm-yyyy';
      }
    }

    // ล็อกชีต Template_Import (ไม่ใส่รหัสผ่าน เพื่อให้ Admin ปลดล็อกแก้ทีหลังได้ง่ายถ้าจำเป็น)
   await ws1.protect('', {
      selectLockedCells: true,
      selectUnlockedCells: true,
      formatCells: false,
      formatColumns: true,
      formatRows: true,
      insertRows: true,
      deleteRows: true,
      sort: true,
      autoFilter: true
    });

    // ==================== SHEET 2: Master_Ref ====================
    const ws2 = wb.addWorksheet('Master_Ref', {
      views: [{ state: 'frozen', ySplit: 1 }]
    });

    ws2.columns = [
      { header: 'Material', key: 'material', width: 16 },
      { header: 'Barcode', key: 'barcode', width: 18 },
      { header: 'Description', key: 'description', width: 42 },
      { header: 'Ea./Pallet', key: 'eaPerPallet', width: 12 },
      { header: 'Ea./Pack', key: 'eaPerPack', width: 12 },
      { header: 'Weight(kg.)', key: 'weight', width: 12 }
    ];

    const h2 = ws2.getRow(1);
    h2.height = 26;
    h2.eachCell(cell => {
      cell.font = { name: 'Sarabun', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0369A1' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    });

    (state.master || []).forEach(m => {
      ws2.addRow({
        material: String(m.material || ''),
        barcode: String(m.barcode || ''),
        description: String(m.description || ''),
        eaPerPallet: parseN(m.eaPerPallet),
        eaPerPack: parseN(m.eaPerPack),
        weight: parseN(m.weight)
      });
    });

    // ล็อกชีตฐานข้อมูลอ้างอิง Master_Ref กันเผลอลบ
    await ws2.protect('', {
      selectLockedCells: true,
      selectUnlockedCells: true
    });

    // สร้างไฟล์แล้วสั่งดาวน์โหลด
    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Stock_Balance_Import_Template_${fmtDateTH(todayStr())}.xlsx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showToast('ดาวน์โหลด Template Excel (เทสีเทา + ล็อกสูตร Auto) เรียบร้อย', 'success');
  } catch (err) {
    showToast('สร้างไฟล์ Template ไม่สำเร็จ: ' + (err.message || err), 'error');
  } finally {
    setLoading(false);
  }
}

function handleBalExcelSelect(e) {
  const file = e.target.files?.[0];
  if (!file || typeof XLSX === 'undefined') return;
  const reader = new FileReader();
  reader.onload = ev => {
    try {
      const wb = XLSX.read(ev.target.result, { type: 'array' });
      const ws = wb.Sheets['Template_Import'] || wb.Sheets[wb.SheetNames[0]];
      const raw = XLSX.utils.sheet_to_json(ws, { defval: '' });
      _balExcelParsedRows = [];

      raw.forEach((row, idx) => {
        const mat = String(row['Material'] || row['material'] || '').trim();
        if (!mat) return;
        const m = getMasterByMat(mat);
        const pal = Math.max(0, parseN(row['Pallet']));
        const pack = Math.max(0, parseN(row['Pack']));
        const ea = Math.max(0, parseN(row['Ea']));
        const dateRaw = row['วันผลิต (DD-MM-YYYY)'] || row['วันผลิต'] || row['Date_MFG'] || '';
        const dateIso = normalizeClientDate(dateRaw);
        const totalEa = m ? Math.round((pal * parseN(m.eaPerPallet)) + (pack * parseN(m.eaPerPack)) + ea) : 0;
        const ton = m ? (totalEa * parseN(m.weight)) / 1000 : 0;
        const err = !m ? 'ไม่พบรหัสใน Master' : !dateIso ? 'วันผลิตไม่ถูกต้อง' : totalEa <= 0 ? 'จำนวนเป็น 0' : '';

        _balExcelParsedRows.push({
          rowNum: idx + 2,
          material: mat,
          barcode: m?.barcode || '',
          description: m?.description || '',
          pallet: pal,
          pack: pack,
          ea: ea,
          totalEa,
          ton,
          dateReceive: dateIso,
          error: err
        });
      });

      const valid = _balExcelParsedRows.filter(r => !r.error);
      const invalid = _balExcelParsedRows.filter(r => r.error);
      const totTon = valid.reduce((s, r) => s + r.ton, 0);

      $('bal-excel-preview-box')?.classList.remove('hidden');
      if ($('bal-excel-summary')) {
        $('bal-excel-summary').innerHTML = `พร้อมนำเข้า <strong>${fmtNum(valid.length)}</strong> รายการ (${fmtTon(totTon)} ตัน) ${invalid.length ? `• <span class="text-rose-600 font-bold">ผิดพลาด ${fmtNum(invalid.length)} แถว (จะถูกข้าม)</span>` : ''}`;
      }
      if ($('bal-excel-preview-list')) {
        $('bal-excel-preview-list').innerHTML = _balExcelParsedRows.map(r => `
          <div class="p-2 rounded-lg border flex justify-between gap-2 ${r.error ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-slate-50 border-slate-200'}">
            <span class="truncate">แถว ${r.rowNum}: <strong>${esc(r.material)}</strong> ${esc(r.description || '')} • ${esc(fmtDateTH(r.dateReceive))}</span>
            <span class="shrink-0 font-bold">${r.error ? esc(r.error) : `${fmtNum(r.totalEa)} แผ่น`}</span>
          </div>`).join('');
      }
      if ($('bal-excel-confirm-btn')) $('bal-excel-confirm-btn').disabled = !valid.length;
    } catch (err) {
      showToast('อ่านไฟล์ Excel ไม่สำเร็จ: ' + err.message, 'error');
    }
  };
  reader.readAsArrayBuffer(file);
}

async function submitBalExcelImport() {
  if (!isAdminUser()) return showToast('อนุญาตเฉพาะ ADMIN เท่านั้น', 'error');
  const valid = _balExcelParsedRows.filter(r => !r.error);
  if (!valid.length) return showToast('ไม่มีรายการที่ถูกต้องสำหรับนำเข้า', 'warn');

  const ok = await showConfirm(`ยืนยันนำเข้าสต็อกจาก Excel จำนวน ${valid.length} รายการ เข้า Stock_Lots โดยตรง?`, 'ยืนยัน Bulk Import');
  if (!ok) return;

  return withActionLock('bulkImportExcel', async () => {
    setLoading(true, 'กำลังนำเข้าสต็อกจาก Excel...');
    try {
      const res = await apiPost({
        action: 'bulkImportStockBalance',
        auth: getAuthPayload(),
        entries: valid
      });
      if (res.status !== 'ok') throw new Error(res.message || 'นำเข้าไม่สำเร็จ');
      applyServerPayload(res);
      _balExcelParsedRows = [];
      if ($('bal-excel-file')) $('bal-excel-file').value = '';
      $('bal-excel-preview-box')?.classList.add('hidden');
      renderBalance();
      renderReverseBatchOptions();
      showToast(`นำเข้าสำเร็จ ${res.importedCount} รายการ (${res.batchRef})`, 'success');
    } catch (err) {
      showToast(err.message || 'นำเข้าไม่สำเร็จ', 'error');
    } finally {
      setLoading(false);
    }
  });
}

function renderReverseBatchOptions() {
  const sel = $('bal-reverse-batch-select');
  if (!sel) return;
  const reversedSet = new Set(
    (state.transactions || [])
      .filter(t => String(t.type || '').toUpperCase() === 'REVERSE')
      .map(t => String(t.batchRef || '').trim())
  );
  const batchMap = new Map();
  (state.transactions || []).forEach(t => {
    if (String(t.type || '').toUpperCase() !== 'IN') return;
    const ref = String(t.batchRef || '').trim();
    if (!ref || ref.indexOf('Excel upload_') !== 0 || reversedSet.has(ref)) return;
    if (!batchMap.has(ref)) batchMap.set(ref, { ref, count: 0, ea: 0 });
    const b = batchMap.get(ref);
    b.count++;
    b.ea += parseN(t.totalEa);
  });
  const list = [...batchMap.values()].reverse();
  if (!list.length) {
    sel.innerHTML = `<option value="">-- ไม่มีรอบนำเข้า Excel ที่สามารถ Reverse ได้ --</option>`;
  } else {
    sel.innerHTML = list.map(b => `<option value="${esc(b.ref)}">${esc(b.ref)} (${fmtNum(b.count)} รายการ • ${fmtNum(b.ea)} แผ่น)</option>`).join('');
  }
}

async function submitReverseImportBatch() {
  if (!isAdminUser()) return showToast('อนุญาตเฉพาะ ADMIN เท่านั้น', 'error');
  const batchRef = ($('bal-reverse-batch-select')?.value || '').trim();
  if (!batchRef) return showToast('กรุณาเลือกรอบนำเข้าที่ต้องการ Reverse', 'warn');

  const ok = await showConfirm(`ยืนยัน Reverse รอบ "${batchRef}" เพื่อหักคืนยอดทั้งหมดกลับออกจาก Stock_Lots ใช่หรือไม่?`, 'ยืนยัน Reverse Batch');
  if (!ok) return;

  return withActionLock('reverseBatch', async () => {
    setLoading(true, 'กำลัง Reverse ข้อมูล...');
    try {
      const res = await apiPost({
        action: 'reverseImportBatch',
        auth: getAuthPayload(),
        batchRef
      });
      if (res.status !== 'ok') throw new Error(res.message || 'Reverse ไม่สำเร็จ');
      applyServerPayload(res);
      renderBalance();
      renderReverseBatchOptions();
      showToast(`Reverse รอบ ${batchRef} สำเร็จ (${res.reversedCount} รายการ)`, 'success');
    } catch (err) {
      showToast(err.message || 'Reverse ไม่สำเร็จ', 'error');
    } finally {
      setLoading(false);
    }
  });
}
