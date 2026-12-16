/* ==========================================================================
   Smart Warehouse v3.0.0 — Stock Operations Module (Production Only)
   Depends on: js/core.js
   Responsibilities: Barcode Camera Scanner, Material Selector & Cart,
                     Stock In + Date History, Stock Balance (FIFO/Aging),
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
function renderMaterialSuggest(mode) {
  const input = $(`${mode}-search`);
  const box = $(`${mode}-suggest`);
  if (!input || !box) return;

  const q = (input.value || '').trim().toLowerCase();
  if (!q) {
    box.classList.add('hidden');
    return;
  }

  const terms = q.split(/\s+/).filter(Boolean);
  const hits = state.master.filter(m => {
    const hay = `${m.material || ''} ${m.barcode || ''} ${m.description || ''} ${m.dimension || ''}`.toLowerCase();
    return terms.every(t => hay.includes(t));
  }).slice(0, 15);

  if (!hits.length) {
    box.innerHTML = `<div class="p-3 text-xs text-slate-400 text-center">ไม่พบสินค้าที่ตรงกับ "${esc(q)}"</div>`;
  } else {
    box.innerHTML = hits.map(m => `
      <button type="button" onclick="selectMaterial('${escJs(mode)}','${escJs(m.material)}')" class="w-full text-left px-3 py-2.5 hover:bg-slate-50 flex items-center justify-between gap-2">
        <div class="min-w-0">
          <p class="font-num font-extrabold text-xs text-slate-800">${esc(m.material)} <span class="text-slate-400 font-normal">• ${esc(m.barcode || '-')}</span></p>
          <p class="text-[11px] text-slate-600 truncate">${esc(m.description)}</p>
        </div>
        <span class="font-num text-[10px] font-bold text-sky-700 shrink-0">${fmtNum(m.eaPerPallet || 0)}/Pal</span>
      </button>`).join('');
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
  if (!m) return showToast('กรุณาเลือกสินค้าก่อนเพิ่มลงตะกร้า', 'warn');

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

    // Reset previous blind result whenever cart changes
    state.outBlind.lastResult = null;
    state.outBlind.revealedOverride = false;
  }

  if ($(`${mode}-pal`)) $(`${mode}-pal`).value = 0;
  if ($(`${mode}-pack`)) $(`${mode}-pack`).value = 0;
  if ($(`${mode}-ea`)) $(`${mode}-ea`).value = 0;
  updateUnitPreview(mode);
  renderCart(mode);
  showToast(`เพิ่ม ${m.material} (${fmtNum(u.totalEa)} แผ่น) ลงตะกร้าแล้ว`, 'success');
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
                ? `• รับเข้า ${esc(fmtDateTH(it.dateReceive))} (${it.agingDays} วัน)` : `• วันที่ ${esc(fmtDateTH(it.dateReceive))}`}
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
    if ($('in-submit-btn'))$('in-submit-btn').disabled = !list.length;
  } else {
    if ($('out-go-step2-btn'))$('out-go-step2-btn').disabled = !list.length;
    if ($('out-skip-ld-btn'))$('out-skip-ld-btn').disabled = !list.length;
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
    `ยืนยันบันทึกรับสินค้าเข้าคลังจำนวน ${state.cartIn.length} รายการ ลง Google Sheets ใช่หรือไม่?`,
    'ยืนยันรับสินค้าเข้าคลัง'
  );
  if (!ok) return;

  return withActionLock('submitStockIn', async () => {
    const batchRef = ($('in-batch-ref')?.value || '').trim() || `GR-${todayStr().replace(/-/g, '')}-${String(Date.now()).slice(-4)}`;
    const ts = nowIso();
    const entries = state.cartIn.map((it, idx) => ({
      txId: `IN-${Date.now()}-${idx + 1}`,
      timestamp: ts,
      lotId: `LOT-${String(it.dateReceive || todayStr()).replace(/-/g, '')}-${String(Date.now()).slice(-4)}-${idx + 1}`,
      material: it.material,
      barcode: it.barcode,
      description: it.description,
      pallet: it.pallet,
      pack: it.pack,
      ea: it.ea,
      totalEa: it.totalEa,
      dateReceive: it.dateReceive,
      note: it.note,
      batchRef
    }));

    setLoading(true, 'กำลังบันทึกรับสินค้าเข้า Google Sheets...');
    try {
      const res = await apiPost({
        action: 'batchStockIn',
        auth: getAuthPayload(),
        batchRef,
        entries
      });
      if (res.status !== 'ok') throw new Error(res.message || 'บันทึกรับเข้าไม่สำเร็จ');
      applyServerPayload(res);
      state.cartIn = [];
      if ($('in-batch-ref'))$('in-batch-ref').value = '';
      if ($('in-note'))$('in-note').value = '';
      updateSyncHeader();
      refreshAllViews();
      showToast(`บันทึกรับเข้าสำเร็จ ${entries.length} รายการ (Ref: ${batchRef})`, 'success');
    } catch (err) {
      showToast(err.message || 'บันทึกรับเข้าไม่สำเร็จ', 'error');
    } finally {
      setLoading(false);
    }
  });
}

function setStockInTab(tab) {
  state.stockInTab = tab;
  $('in-pane-entry')?.classList.toggle('hidden', tab !== 'entry');$('in-pane-history')?.classList.toggle('hidden', tab !== 'history');

  if ($('in-tab-entry')) {$('in-tab-entry').className = `py-2 rounded-lg ${tab === 'entry' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`;
  }
  if ($('in-tab-history')) {$('in-tab-history').className = `py-2 rounded-lg ${tab === 'history' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`;
  }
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
    $('in-hist-from').value = '';$('in-hist-to').value = '';
  }
  renderStockInHistory();
}

function getFilteredStockInHistory() {
  const from = $('in-hist-from')?.value || '';
  const to = $('in-hist-to')?.value || '';
  const terms = ($('in-hist-search')?.value || '').trim().toLowerCase().split(/\s+/).filter(Boolean);

  return state.transactions.filter(t => {
    if (String(t.type || '').toUpperCase() !== 'IN') return false;
    const dt = normalizeClientDate(t.date
