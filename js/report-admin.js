/* ==========================================================================
   Smart Warehouse v3.0.0 — Report, Executive Dashboard & Admin Module
   Depends on: js/core.js, js/logistic.js (getLdUploadDate, getLdStatusMeta)
   Paired with: Code.gs v4.1 (Google Apps Script)
   Responsibilities: Executive Dashboard, 6-Tab Report & 6-Sheet Excel Export,
                     Material Master CRUD/Import/Export, User Management (5 Roles),
                     Annual Backup, Safe Purge & Offline Archive Search
   ========================================================================== */

/* ==================== 1. EXECUTIVE DASHBOARD ==================== */
function renderDashboard() {
  const activeLots = state.lots.filter(l => parseN(l.qtyBalance) !== 0);
  const totalTon = activeLots.reduce((s, l) => s + calcTons(l.material, l.qtyBalance), 0);
  const totalEa = activeLots.reduce((s, l) => s + parseN(l.qtyBalance), 0);
  const skuSet = new Set(activeLots.map(l => l.material));

  const outTxs = state.transactions.filter(t => String(t.type || '').toUpperCase() === 'OUT');
  const verifiedOut = outTxs.filter(t => t.ldVerified && String(t.ldVerified).toUpperCase() !== 'NO');
  const ldRate = outTxs.length ? (verifiedOut.length / outTxs.length) * 100 : 0;

  // Group LD plans by Truck + Upload Date for trip-level KPIs
  const tripMap = {};
  (state.ldPlans || []).forEach(ld => {
    const upDate = typeof getLdUploadDate === 'function'
      ? getLdUploadDate(ld)
      : normalizeClientDate(ld.uploadDate || String(ld.uploadedAt || '').slice(0, 10) || ld.planDate);
    const tk = `${ld.truckId || 'NO-TRUCK'}|${upDate}`;
    if (!tripMap[tk]) {
      tripMap[tk] = { statuses: new Set(), pendingCount: 0, attempts: 0 };
    }
    const st = String(ld.status || 'PENDING').toUpperCase();
    tripMap[tk].statuses.add(st);
    if (st === 'PENDING') tripMap[tk].pendingCount++;
    tripMap[tk].attempts = Math.max(tripMap[tk].attempts, parseN(ld.verifyAttempts));
  });

  const tripList = Object.values(tripMap).map(t => {
    let st = 'PENDING';
    if (t.pendingCount === 0) {
      if (t.statuses.has('VARIANCE')) st = 'VARIANCE';
      else if (t.statuses.has('PARTIAL')) st = 'PARTIAL';
      else st = 'COMPLETED';
    }
    return { status: st, attempts: t.attempts };
  });

  const pendingTrips = tripList.filter(t => t.status === 'PENDING').length;
  const closedTrips = tripList.filter(t => t.status !== 'PENDING');
  const completedTrips = tripList.filter(t => t.status === 'COMPLETED').length;
  const partialTrips = tripList.filter(t => t.status === 'PARTIAL').length;
  const varianceTrips = tripList.filter(t => t.status === 'VARIANCE').length;
  const firstPassTrips = closedTrips.filter(t => t.status === 'COMPLETED' && t.attempts <= 1).length;
  const firstPassRate = closedTrips.length ? (firstPassTrips / closedTrips.length) * 100 : 0;

  // Update KPI Cards
  if ($('dash-kpi-ton')) $('dash-kpi-ton').textContent = fmtTon(totalTon);
  if ($('dash-kpi-sku')) $('dash-kpi-sku').textContent = `${fmtNum(skuSet.size)} SKU • ${fmtNum(totalEa)} แผ่น`;
  if ($('dash-kpi-ld-rate')) $('dash-kpi-ld-rate').textContent = `${ldRate.toFixed(1)}%`;
  if ($('dash-kpi-ld-sub')) $('dash-kpi-ld-sub').textContent = `${fmtNum(verifiedOut.length)} / ${fmtNum(outTxs.length)} รายการจ่าย`;
  if ($('dash-kpi-firstpass')) $('dash-kpi-firstpass').textContent = `${firstPassRate.toFixed(1)}%`;
  if ($('dash-kpi-firstpass-sub')) $('dash-kpi-firstpass-sub').textContent = `${fmtNum(firstPassTrips)} / ${fmtNum(closedTrips.length)} คันผ่านรอบแรก`;
  if ($('dash-kpi-pending')) $('dash-kpi-pending').textContent = `${fmtNum(pendingTrips)} คัน`;
  if ($('dash-kpi-closed-sub')) $('dash-kpi-closed-sub').textContent = `ปิดงานแล้ว ${fmtNum(closedTrips.length)} คัน`;

  // Bar Chart 1: LD Trip Status Breakdown
  const ldTotal = Math.max(1, tripList.length);
  const ldBars = [
    { label: 'ตรง 100% (COMPLETED)', count: completedTrips, color: 'bg-emerald-500' },
    { label: 'รอเทียบ (PENDING)', count: pendingTrips, color: 'bg-amber-500' },
    { label: 'ส่งไม่ครบ (PARTIAL)', count: partialTrips, color: 'bg-orange-500' },
    { label: 'มีส่วนต่าง (VARIANCE)', count: varianceTrips, color: 'bg-rose-500' }
  ];
  if ($('dash-ld-bars')) {
    $('dash-ld-bars').innerHTML = ldBars.map(b => {
      const pct = Math.round((b.count / ldTotal) * 100);
      return `
        <div class="space-y-1">
          <div class="flex justify-between font-num">
            <span class="text-slate-600 font-bold">${esc(b.label)}</span>
            <span class="font-extrabold text-slate-800">${fmtNum(b.count)} คัน (${pct}%)</span>
          </div>
          <div class="h-2 rounded-full bg-slate-100 overflow-hidden">
            <div class="h-full ${b.color} rounded-full" style="width:${pct}%"></div>
          </div>
        </div>`;
    }).join('');
  }

  // Bar Chart 2: Stock Aging Breakdown (Tons)
  let age0_30 = 0, age31_60 = 0, age60p = 0;
  activeLots.forEach(l => {
    const ton = Math.max(0, calcTons(l.material, l.qtyBalance));
    const age = diffDays(l.dateReceive);
    if (age <= 30) age0_30 += ton;
    else if (age <= 60) age31_60 += ton;
    else age60p += ton;
  });
  const ageTotal = Math.max(0.001, age0_30 + age31_60 + age60p);
  const ageBars = [
    { label: '0–30 วัน (ปกติ)', ton: age0_30, color: 'bg-emerald-500' },
    { label: '31–60 วัน (เฝ้าระวัง)', ton: age31_60, color: 'bg-amber-500' },
    { label: 'มากกว่า 60 วัน (ค้างนาน)', ton: age60p, color: 'bg-rose-500' }
  ];
  if ($('dash-aging-bars')) {
    $('dash-aging-bars').innerHTML = ageBars.map(b => {
      const pct = Math.round((b.ton / ageTotal) * 100);
      return `
        <div class="space-y-1">
          <div class="flex justify-between font-num">
            <span class="text-slate-600 font-bold">${esc(b.label)}</span>
            <span class="font-extrabold text-slate-800">${fmtTon(b.ton)} ตัน (${pct}%)</span>
          </div>
          <div class="h-2 rounded-full bg-slate-100 overflow-hidden">
            <div class="h-full ${b.color} rounded-full" style="width:${pct}%"></div>
          </div>
        </div>`;
    }).join('');
  }

  // Top 5 Materials by Remaining Tons
  const byMat = {};
  activeLots.forEach(l => {
    const ton = calcTons(l.material, l.qtyBalance);
    if (!byMat[l.material]) byMat[l.material] = { material: l.material, description: l.description || '', ton: 0, ea: 0 };
    byMat[l.material].ton += ton;
    byMat[l.material].ea += parseN(l.qtyBalance);
  });
  const top5 = Object.values(byMat).sort((a, b) => b.ton - a.ton).slice(0, 5);
  if ($('dash-top-mats')) {
    if (!top5.length) {
      $('dash-top-mats').innerHTML = `<p class="text-slate-400 text-center py-3">ยังไม่มีสต็อกคงเหลือ</p>`;
    } else {
      $('dash-top-mats').innerHTML = top5.map((m, idx) => `
        <div class="flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-50 border border-slate-100 font-num">
          <div class="min-w-0">
            <span class="font-extrabold text-slate-800">${idx + 1}. ${esc(m.material)}</span>
            <p class="text-[11px] text-slate-500 truncate font-sans">${esc(m.description)}</p>
          </div>
          <div class="text-right shrink-0">
            <p class="font-extrabold text-blue-700">${fmtTon(m.ton)} ตัน</p>
            <p class="text-[10px] text-slate-400">${fmtNum(m.ea)} แผ่น</p>
          </div>
        </div>`).join('');
    }
  }

  // Audit Watchlist: Unverified Stock Out or Variance/Partial
  const auditItems = outTxs.filter(t => {
    const v = String(t.ldVerified || 'NO').toUpperCase();
    return v === 'NO' || v === 'PARTIAL' || v === 'VARIANCE';
  }).slice(0, 8);

  if ($('dash-audit-list')) {
    if (!auditItems.length) {
      $('dash-audit-list').innerHTML = `<p class="text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-center font-bold">ยอดเยี่ยม! ไม่พบรายการจ่ายออกที่ไม่เทียบ LD หรือมีส่วนต่าง</p>`;
    } else {
      $('dash-audit-list').innerHTML = auditItems.map(t => {
        const v = String(t.ldVerified || 'NO').toUpperCase();
        const badgeCls = v === 'NO' ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800';
        return `
          <div class="p-2.5 rounded-lg bg-rose-50/40 border border-rose-200 space-y-0.5 font-num">
            <div class="flex items-center justify-between gap-2">
              <span class="font-extrabold text-slate-800">${esc(t.material)} • ${esc(fmtDateTH(t.dateIssue || t.timestamp))}</span>
              <span class="px-2 py-0.5 rounded text-[10px] font-bold ${badgeCls}">${v === 'NO' ? 'ไม่เทียบ LD' : esc(v)}</span>
            </div>
            <p class="text-[11px] text-slate-600 font-sans">
              ${fmtNum(t.totalEa)} แผ่น (${fmtTon(calcTons(t.material, t.totalEa))} ตัน) • โดย ${esc(t.operator || '-')}
              ${t.ldTruckId ? ` • รถ ${esc(t.ldTruckId)}` : ''}
            </p>
            ${t.ldVarianceReason ? `<p class="text-[11px] text-rose-700 font-sans"><strong>เหตุผล:</strong> ${esc(t.ldVarianceReason)}</p>` : ''}
          </div>`;
      }).join('');
    }
  }
}

/* ==================== 2. REPORT & ANALYTICS (6 TABS) ==================== */
function setReportTab(tab) {
  state.reportTab = tab;
  ['tx', 'ld', 'material', 'customer', 'aging', 'daily'].forEach(k => {
    const el = $('rep-tab-' + k);
    if (!el) return;
    el.className = k === tab
      ? 'px-3.5 py-2 rounded-lg text-xs font-bold shrink-0 bg-slate-900 text-white'
      : 'px-3.5 py-2 rounded-lg text-xs font-bold shrink-0 bg-white border border-slate-200 text-slate-600';
  });
  renderReport();
}

function getFilteredReportTxs() {
  const from = $('rep-date-from')?.value || '';
  const to = $('rep-date-to')?.value || '';
  const typeF = $('rep-type')?.value || 'ALL';
  const matQ = ($('rep-mat-search')?.value || '').trim().toLowerCase();
  const custQ = ($('rep-cust-search')?.value || '').trim().toLowerCase();
  const genTerms = ($('rep-search')?.value || '').trim().toLowerCase().split(/\s+/).filter(Boolean);

  return state.transactions.filter(t => {
    const tp = String(t.type || '').toUpperCase();
    if (typeF === 'IN' && tp !== 'IN') return false;
    if (typeF === 'OUT' && tp !== 'OUT') return false;
    if (typeF === 'NEG' && String(t.negativeFlag || '').toUpperCase() !== 'YES') return false;

    const dt = normalizeClientDate(
      tp === 'OUT'
        ? (t.dateIssue || String(t.timestamp || '').slice(0, 10))
        : (t.dateReceive || String(t.timestamp || '').slice(0, 10))
    );
    if (from && dt && dt < from) return false;
    if (to && dt && dt > to) return false;

    if (matQ && !`${t.material || ''} ${t.barcode || ''} ${t.description || ''}`.toLowerCase().includes(matQ)) {
      return false;
    }
    if (custQ && !`${t.customer || ''}`.toLowerCase().includes(custQ)) {
      return false;
    }
    if (genTerms.length) {
      const hay = [
        t.txId, t.batchRef, t.lotId, t.material, t.description,
        t.customer, t.operator, t.note, t.ldTruckId, t.ldDeliveries,
        t.ldVerified, t.ldVarianceReason, fmtDateTH(dt)
      ].join(' ').toLowerCase();
      if (!genTerms.every(x => hay.includes(x))) return false;
    }
    return true;
  });
}

function renderReport() {
  const txs = getFilteredReportTxs();
  const inTon = txs.filter(t => t.type === 'IN').reduce((s, t) => s + calcTons(t.material, t.totalEa), 0);
  const outTon = txs.filter(t => t.type === 'OUT').reduce((s, t) => s + calcTons(t.material, t.totalEa), 0);

  if ($('rep-kpi-bar')) {
    $('rep-kpi-bar').innerHTML = `
      <div class="bg-slate-50 rounded-lg p-2 border border-slate-200">
        <p class="text-[10px] text-slate-500 font-bold">รายการที่พบ</p>
        <p class="font-extrabold text-slate-800">${fmtNum(txs.length)}</p>
      </div>
      <div class="bg-emerald-50 rounded-lg p-2 border border-emerald-200">
        <p class="text-[10px] text-emerald-700 font-bold">รับเข้ารวม</p>
        <p class="font-extrabold text-emerald-700">+${fmtTon(inTon)} ตัน</p>
      </div>
      <div class="bg-orange-50 rounded-lg p-2 border border-orange-200">
        <p class="text-[10px] text-orange-700 font-bold">จ่ายออกรวม</p>
        <p class="font-extrabold text-orange-700">-${fmtTon(outTon)} ตัน</p>
      </div>`;
  }

  const box = $('rep-content');
  if (!box) return;

  if (state.reportTab === 'tx') return renderReportTabTx(box, txs);
  if (state.reportTab === 'ld') return renderReportTabLd(box, txs);
  if (state.reportTab === 'material') return renderReportTabMaterial(box, txs);
  if (state.reportTab === 'customer') return renderReportTabCustomer(box, txs);
  if (state.reportTab === 'aging') return renderReportTabAging(box);
  if (state.reportTab === 'daily') return renderReportTabDaily(box, txs);
}

function renderReportTabTx(box, txs) {
  if (!txs.length) {
    box.innerHTML = `<div class="bg-white rounded-xl p-8 text-center text-xs text-slate-400 border border-slate-200">ไม่พบประวัติรับ-จ่ายตามเงื่อนไขที่กรอง</div>`;
    return;
  }
  box.innerHTML = txs.slice(0, 150).map(t => {
    const isIn = t.type === 'IN';
    const dt = isIn ? (t.dateReceive || t.timestamp) : (t.dateIssue || t.timestamp);
    const ton = calcTons(t.material, t.totalEa);
    const ldBadge = !isIn && t.ldVerified
      ? `<span class="px-1.5 py-0.5 rounded text-[9px] font-bold ${t.ldVerified === 'YES' ? 'bg-emerald-100 text-emerald-700' : t.ldVerified === 'NO' ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-700'}">LD: ${esc(t.ldVerified)}</span>`
      : '';
    return `
      <div class="bg-white rounded-xl p-3 border border-slate-200 shadow-xs space-y-1 text-xs">
        <div class="flex items-center justify-between gap-2 font-num">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="px-2 py-0.5 rounded font-extrabold text-[10px] ${isIn ? 'bg-emerald-100 text-emerald-800' : 'bg-orange-100 text-orange-800'}">${esc(t.type)}</span>
            <span class="font-extrabold text-slate-800">${esc(t.material)}</span>
            ${ldBadge}
            ${t.negativeFlag === 'YES' ? `<span class="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[9px] font-bold">ติดลบ</span>` : ''}
          </div>
          <span class="font-extrabold ${isIn ? 'text-emerald-700' : 'text-orange-700'}">${isIn ? '+' : '-'}${fmtTon(ton)} ตัน (${fmtNum(t.totalEa)})</span>
        </div>
        <p class="text-[11px] text-slate-600">${esc(t.description)}</p>
        <div class="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-slate-500 font-num">
          <span>วันที่: <strong>${esc(fmtDateTH(dt))}</strong></span>
          ${t.customer ? `<span>ปลายทาง: ${esc(t.customer)}</span>` : ''}
          ${t.ldTruckId ? `<span>รถ: ${esc(t.ldTruckId)}</span>` : ''}
          ${t.batchRef ? `<span>Ref: ${esc(t.batchRef)}</span>` : ''}
          <span>โดย: ${esc(t.operator || '-')}</span>
        </div>
      </div>`;
  }).join('') + (txs.length > 150 ? `<p class="text-center text-[11px] text-slate-400">แสดง 150 รายการแรก (กด Export Excel เพื่อดูครบทั้งหมด ${fmtNum(txs.length)} รายการ)</p>` : '');
}

function renderReportTabLd(box, txs) {
  const outTxs = txs.filter(t => t.type === 'OUT');
  if (!outTxs.length) {
    box.innerHTML = `<div class="bg-white rounded-xl p-8 text-center text-xs text-slate-400 border border-slate-200">ไม่พบประวัติการจ่ายออก / ตรวจเทียบ LD ตามเงื่อนไข</div>`;
    return;
  }
  box.innerHTML = outTxs.slice(0, 150).map(t => {
    const st = String(t.ldVerified || 'NO').toUpperCase();
    const cls = st === 'YES' ? 'bg-emerald-100 text-emerald-800' : st === 'NO' ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800';
    return `
      <div class="bg-white rounded-xl p-3 border border-slate-200 shadow-xs space-y-1 text-xs font-num">
        <div class="flex items-center justify-between gap-2">
          <span class="font-extrabold text-slate-800">${esc(t.ldTruckId || 'ไม่ระบุทะเบียนรถ')} • ${esc(fmtDateTH(t.dateIssue || t.timestamp))}</span>
          <span class="px-2 py-0.5 rounded text-[10px] font-extrabold ${cls}">${st === 'YES' ? 'ตรง 100%' : st === 'NO' ? 'ไม่เทียบ LD' : esc(st)}</span>
        </div>
        <p class="text-[11px] text-slate-700 font-sans"><strong>${esc(t.material)}</strong> — ${esc(t.description)} (${fmtNum(t.totalEa)} แผ่น / ${fmtTon(calcTons(t.material, t.totalEa))} ตัน)</p>
        <div class="flex flex-wrap gap-x-3 text-[10px] text-slate-500">
          ${t.ldDeliveries ? `<span>Delivery: ${esc(t.ldDeliveries)}</span>` : ''}
          <span>ตรวจ: ${fmtNum(t.ldVerifyAttempts || 0)} รอบ</span>
          <span>โดย: ${esc(t.operator || '-')}</span>
        </div>
        ${t.ldVarianceReason ? `<p class="text-[11px] text-rose-700 font-sans"><strong>เหตุผล:</strong> ${esc(t.ldVarianceReason)}</p>` : ''}
      </div>`;
  }).join('');
}

function renderReportTabMaterial(box, txs) {
  const map = {};
  txs.forEach(t => {
    if (!map[t.material]) map[t.material] = { material: t.material, description: t.description || '', inEa: 0, outEa: 0, inTon: 0, outTon: 0 };
    const ton = calcTons(t.material, t.totalEa);
    if (t.type === 'IN') { map[t.material].inEa += parseN(t.totalEa); map[t.material].inTon += ton; }
    else { map[t.material].outEa += parseN(t.totalEa); map[t.material].outTon += ton; }
  });
  const rows = Object.values(map).sort((a, b) => (b.inTon + b.outTon) - (a.inTon + a.outTon));
  if (!rows.length) {
    box.innerHTML = `<div class="bg-white rounded-xl p-8 text-center text-xs text-slate-400 border border-slate-200">ไม่มีข้อมูลสรุปรายสินค้า</div>`;
    return;
  }
  box.innerHTML = rows.map(r => `
    <div class="bg-white rounded-xl p-3 border border-slate-200 shadow-xs flex items-center justify-between gap-2 text-xs font-num">
      <div class="min-w-0">
        <p class="font-extrabold text-slate-800">${esc(r.material)}</p>
        <p class="text-[11px] text-slate-500 truncate font-sans">${esc(r.description)}</p>
      </div>
      <div class="text-right shrink-0">
        <p class="text-emerald-700 font-bold">เข้า +${fmtTon(r.inTon)} ตัน (${fmtNum(r.inEa)})</p>
        <p class="text-orange-700 font-bold">ออก -${fmtTon(r.outTon)} ตัน (${fmtNum(r.outEa)})</p>
      </div>
    </div>`).join('');
}

function renderReportTabCustomer(box, txs) {
  const map = {};
  txs.filter(t => t.type === 'OUT').forEach(t => {
    const c = (t.customer || '').trim() || 'ไม่ระบุปลายทาง';
    if (!map[c]) map[c] = { customer: c, count: 0, ea: 0, ton: 0 };
    map[c].count++;
    map[c].ea += parseN(t.totalEa);
    map[c].ton += calcTons(t.material, t.totalEa);
  });
  const rows = Object.values(map).sort((a, b) => b.ton - a.ton);
  if (!rows.length) {
    box.innerHTML = `<div class="bg-white rounded-xl p-8 text-center text-xs text-slate-400 border border-slate-200">ไม่มีข้อมูลจ่ายออกตามปลายทาง</div>`;
    return;
  }
  box.innerHTML = rows.map(r => `
    <div class="bg-white rounded-xl p-3 border border-slate-200 shadow-xs flex items-center justify-between gap-2 text-xs font-num">
      <div class="min-w-0">
        <p class="font-extrabold text-slate-800 font-sans truncate">${esc(r.customer)}</p>
        <p class="text-[11px] text-slate-500">${fmtNum(r.count)} รายการจ่ายออก</p>
      </div>
      <div class="text-right shrink-0">
        <p class="font-extrabold text-orange-700">${fmtTon(r.ton)} ตัน</p>
        <p class="text-[11px] text-slate-500">${fmtNum(r.ea)} แผ่น</p>
      </div>
    </div>`).join('');
}

function renderReportTabAging(box) {
  const lots = state.lots
    .filter(l => parseN(l.qtyBalance) !== 0)
    .map(l => ({ ...l, age: diffDays(l.dateReceive), ton: calcTons(l.material, l.qtyBalance) }))
    .sort((a, b) => b.age - a.age);

  if (!lots.length) {
    box.innerHTML = `<div class="bg-white rounded-xl p-8 text-center text-xs text-slate-400 border border-slate-200">ไม่มีสต็อกคงเหลือ</div>`;
    return;
  }
  box.innerHTML = lots.slice(0, 150).map(l => {
    const cls = l.age > 60 ? 'bg-rose-100 text-rose-700' : l.age > 30 ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700';
    return `
      <div class="bg-white rounded-xl p-3 border border-slate-200 shadow-xs flex items-center justify-between gap-2 text-xs font-num">
        <div class="min-w-0">
          <div class="flex items-center gap-1.5">
            <span class="font-extrabold text-slate-800">${esc(l.material)}</span>
            <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${cls}">${l.age} วัน</span>
          </div>
          <p class="text-[11px] text-slate-500 truncate font-sans">${esc(l.description)}</p>
          <p class="text-[10px] text-slate-400">รับเข้า: ${esc(fmtDateTH(l.dateReceive))} • ${esc(l.lotId)}</p>
        </div>
        <div class="text-right shrink-0">
          <p class="font-extrabold text-blue-700">${fmtTon(l.ton)} ตัน</p>
          <p class="text-[11px] text-slate-500">${fmtNum(l.qtyBalance)} แผ่น</p>
        </div>
      </div>`;
  }).join('');
}

function renderReportTabDaily(box, txs) {
  const map = {};
  txs.forEach(t => {
    const dt = normalizeClientDate(t.type === 'OUT' ? (t.dateIssue || t.timestamp) : (t.dateReceive || t.timestamp));
    if (!dt) return;
    if (!map[dt]) map[dt] = { date: dt, inTon: 0, outTon: 0, inCnt: 0, outCnt: 0 };
    const ton = calcTons(t.material, t.totalEa);
    if (t.type === 'IN') { map[dt].inTon += ton; map[dt].inCnt++; }
    else { map[dt].outTon += ton; map[dt].outCnt++; }
  });
  const rows = Object.values(map).sort((a, b) => b.date.localeCompare(a.date));
  if (!rows.length) {
    box.innerHTML = `<div class="bg-white rounded-xl p-8 text-center text-xs text-slate-400 border border-slate-200">ไม่มีข้อมูลสรุปรายวัน</div>`;
    return;
  }
  box.innerHTML = rows.map(r => `
    <div class="bg-white rounded-xl p-3 border border-slate-200 shadow-xs flex items-center justify-between gap-2 text-xs font-num">
      <span class="font-extrabold text-slate-800"><i class="fa-regular fa-calendar text-sky-600 mr-1.5"></i>${esc(fmtDateTH(r.date))}</span>
      <div class="text-right">
        <span class="text-emerald-700 font-bold mr-2">เข้า +${fmtTon(r.inTon)} ตัน (${r.inCnt})</span>
        <span class="text-orange-700 font-bold">ออก -${fmtTon(r.outTon)} ตัน (${r.outCnt})</span>
      </div>
    </div>`).join('');
}

async function queryReportFromServer() {
  return withActionLock('queryReport', async () => {
    setLoading(true, 'กำลังดึงประวัติย้อนหลังจาก Google Sheets...');
    try {
      const res = await apiPost({
        action: 'queryHistory',
        auth: getAuthPayload(),
        type: $('rep-type')?.value === 'IN' ? 'IN' : $('rep-type')?.value === 'OUT' ? 'OUT' : 'ALL',
        dateFrom: $('rep-date-from')?.value || '',
        dateTo: $('rep-date-to')?.value || ''
      });
      if (res.status !== 'ok') throw new Error(res.message || 'ดึงข้อมูลไม่สำเร็จ');

      const byId = new Map();
      (res.transactions || []).forEach(t => byId.set(t.txId, t));
      state.transactions.forEach(t => { if (!byId.has(t.txId)) byId.set(t.txId, t); });
      state.transactions = [...byId.values()].sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));

      renderReport();
      showToast(`ดึงประวัติย้อนหลังจาก Server สำเร็จ ${fmtNum((res.transactions || []).length)} รายการ`, 'success');
    } catch (err) {
      showToast(err.message || 'ดึงข้อมูลไม่สำเร็จ', 'error');
    } finally {
      setLoading(false);
    }
  });
}

function exportReportExcel(scope = 'current') {
  if (typeof XLSX === 'undefined') return showToast('ไม่พบไลบรารี Excel (SheetJS)', 'warn');
  const txs = getFilteredReportTxs();
  const wb = XLSX.utils.book_new();
  const addSheet = (rows, name) => {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.length ? rows : [{ 'หมายเหตุ': 'ไม่มีข้อมูล' }]), name);
  };

  const makeTxRows = () => txs.map(t => ({
    'Tx_ID': t.txId, 'วันที่-เวลา': fmtDateTimeTH(t.timestamp), 'ประเภท': t.type,
    'Material': t.material, 'Barcode': t.barcode, 'รายละเอียด': t.description,
    'Pallet': parseN(t.pallet), 'Pack': parseN(t.pack), 'เศษ': parseN(t.ea),
    'รวม(แผ่น)': parseN(t.totalEa), 'น้ำหนัก(ตัน)': Number(calcTons(t.material, t.totalEa).toFixed(3)),
    'วันที่รับเข้า': fmtDateTH(t.dateReceive), 'วันที่จ่ายออก': fmtDateTH(t.dateIssue),
    'อายุ(วัน)': parseN(t.agingDays), 'ปลายทาง': t.customer || '', 'Batch_Ref': t.batchRef || '',
    'LD_Verified': t.ldVerified || '', 'ทะเบียนรถ': t.ldTruckId || '', 'LD_Deliveries': t.ldDeliveries || '',
    'รอบตรวจ': parseN(t.ldVerifyAttempts), 'เหตุผลส่วนต่าง': t.ldVarianceReason || '', 'ผู้ทำรายการ': t.operator || ''
  }));

  const makeLdRows = () => txs.filter(t => t.type === 'OUT').map(t => ({
    'วันที่จ่ายออก': fmtDateTH(t.dateIssue || t.timestamp), 'ทะเบียนรถ': t.ldTruckId || '-',
    'สถานะเทียบ LD': t.ldVerified || 'NO', 'Delivery': t.ldDeliveries || '-',
    'Material': t.material, 'รายละเอียด': t.description, 'จำนวน(แผ่น)': parseN(t.totalEa),
    'น้ำหนัก(ตัน)': Number(calcTons(t.material, t.totalEa).toFixed(3)),
    'รอบตรวจ': parseN(t.ldVerifyAttempts), 'เหตุผลส่วนต่าง/ไม่เทียบ': t.ldVarianceReason || '',
    'ปลายทาง': t.customer || '', 'Batch_Ref': t.batchRef || '', 'ผู้ทำรายการ': t.operator || ''
  }));

  const makeMatRows = () => {
    const m = {};
    txs.forEach(t => {
      if (!m[t.material]) m[t.material] = { Material: t.material, 'รายละเอียด': t.description, 'รับเข้า(แผ่น)': 0, 'รับเข้า(ตัน)': 0, 'จ่ายออก(แผ่น)': 0, 'จ่ายออก(ตัน)': 0 };
      const ton = calcTons(t.material, t.totalEa);
      if (t.type === 'IN') { m[t.material]['รับเข้า(แผ่น)'] += parseN(t.totalEa); m[t.material]['รับเข้า(ตัน)'] += ton; }
      else { m[t.material]['จ่ายออก(แผ่น)'] += parseN(t.totalEa); m[t.material]['จ่ายออก(ตัน)'] += ton; }
    });
    return Object.values(m).map(x => ({ ...x, 'รับเข้า(ตัน)': Number(x['รับเข้า(ตัน)'].toFixed(3)), 'จ่ายออก(ตัน)': Number(x['จ่ายออก(ตัน)'].toFixed(3)) }));
  };

  const makeCustRows = () => {
    const m = {};
    txs.filter(t => t.type === 'OUT').forEach(t => {
      const c = (t.customer || '').trim() || 'ไม่ระบุปลายทาง';
      if (!m[c]) m[c] = { 'ปลายทาง/ร้านค้า': c, 'จำนวนรายการ': 0, 'รวม(แผ่น)': 0, 'รวม(ตัน)': 0 };
      m[c]['จำนวนรายการ']++; m[c]['รวม(แผ่น)'] += parseN(t.totalEa); m[c]['รวม(ตัน)'] += calcTons(t.material, t.totalEa);
    });
    return Object.values(m).map(x => ({ ...x, 'รวม(ตัน)': Number(x['รวม(ตัน)'].toFixed(3)) }));
  };

  const makeAgingRows = () => state.lots.filter(l => parseN(l.qtyBalance) !== 0).map(l => ({
    'Lot_ID': l.lotId, 'Material': l.material, 'รายละเอียด': l.description,
    'วันที่รับเข้า': fmtDateTH(l.dateReceive), 'อายุ(วัน)': diffDays(l.dateReceive),
    'คงเหลือ(แผ่น)': parseN(l.qtyBalance), 'คงเหลือ(ตัน)': Number(calcTons(l.material, l.qtyBalance).toFixed(3))
  }));

  const makeDailyRows = () => {
    const m = {};
    txs.forEach(t => {
      const dt = normalizeClientDate(t.type === 'OUT' ? (t.dateIssue || t.timestamp) : (t.dateReceive || t.timestamp));
      if (!dt) return;
      if (!m[dt]) m[dt] = { 'วันที่': fmtDateTH(dt), 'รับเข้า(ตัน)': 0, 'จ่ายออก(ตัน)': 0 };
      const ton = calcTons(t.material, t.totalEa);
      if (t.type === 'IN') m[dt]['รับเข้า(ตัน)'] += ton; else m[dt]['จ่ายออก(ตัน)'] += ton;
    });
    return Object.values(m).map(x => ({ ...x, 'รับเข้า(ตัน)': Number(x['รับเข้า(ตัน)'].toFixed(3)), 'จ่ายออก(ตัน)': Number(x['จ่ายออก(ตัน)'].toFixed(3)) }));
  };

  if (scope === 'all') {
    addSheet(makeTxRows(), '1_Transactions');
    addSheet(makeLdRows(), '2_LD_Audit');
    addSheet(makeMatRows(), '3_By_Material');
    addSheet(makeCustRows(), '4_By_Customer');
    addSheet(makeAgingRows(), '5_Stock_Aging');
    addSheet(makeDailyRows(), '6_Daily_Summary');
    XLSX.writeFile(wb, `Warehouse_Report_All_${fmtDateTH(todayStr())}.xlsx`);
  } else {
    const mapTab = {
      tx: [makeTxRows, 'Transactions'],
      ld: [makeLdRows, 'LD_Audit'],
      material: [makeMatRows, 'By_Material'],
      customer: [makeCustRows, 'By_Customer'],
      aging: [makeAgingRows, 'Stock_Aging'],
      daily: [makeDailyRows, 'Daily_Summary']
    };
    const [fn, sheetName] = mapTab[state.reportTab] || mapTab.tx;
    addSheet(fn(), sheetName);
    XLSX.writeFile(wb, `Warehouse_${sheetName}_${fmtDateTH(todayStr())}.xlsx`);
  }
  showToast('ส่งออกไฟล์ Excel รายงานเรียบร้อยแล้ว', 'success');
}

/* ==================== 3. MATERIAL MASTER (CRUD & EXCEL) ==================== */
function renderMaster() {
  if ($('master-count-badge')) $('master-count-badge').textContent = fmtNum(state.master.length);
  const terms = ($('master-search')?.value || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rows = state.master.filter(m => {
    if (!terms.length) return true;
    const hay = `${m.material || ''} ${m.barcode || ''} ${m.description || ''} ${m.dimension || ''} ${m.color || ''}`.toLowerCase();
    return terms.every(t => hay.includes(t));
  });

  const isAdmin = String(state.session?.role || '').toUpperCase() === 'ADMIN';
  const box = $('master-list');
  if (!box) return;
  if (!rows.length) {
    box.innerHTML = `<div class="bg-white rounded-xl p-8 text-center text-xs text-slate-400 border border-slate-200">ไม่พบข้อมูลสินค้า</div>`;
    return;
  }

  box.innerHTML = rows.slice(0, 120).map(m => `
    <div class="bg-white rounded-xl p-3 border border-slate-200 shadow-xs flex items-center justify-between gap-2 text-xs">
      <div class="min-w-0">
        <p class="font-num font-extrabold text-slate-800">${esc(m.material)} <span class="text-slate-400 font-normal">• ${esc(m.barcode || '-')}</span></p>
        <p class="text-slate-600 truncate">${esc(m.description)}</p>
        <p class="font-num text-[10px] text-slate-500">1 Pal=${fmtNum(m.eaPerPallet)} | 1 Pk=${fmtNum(m.eaPerPack)} | ${fmtNum(m.weight)} kg/แผ่น</p>
      </div>
      ${isAdmin ? `
        <div class="flex items-center gap-1 shrink-0">
          <button type="button" onclick="openMasterModal('${escJs(m.material)}')" class="w-7 h-7 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200"><i class="fa-solid fa-pen text-[11px]"></i></button>
          <button type="button" onclick="deleteMasterItem('${escJs(m.material)}')" class="w-7 h-7 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100"><i class="fa-solid fa-trash-can text-[11px]"></i></button>
        </div>` : ''}
    </div>`).join('') + (rows.length > 120 ? `<p class="text-center text-[11px] text-slate-400">แสดง 120 รายการแรก (พิมพ์ค้นหาเพื่อกรองให้แคบลง)</p>` : '');
}

function openMasterModal(matCode = '') {
  const m = matCode ? getMasterByMat(matCode) : null;
  if ($('master-modal-title')) $('master-modal-title').textContent = m ? `แก้ไขสินค้า ${m.material}` : 'เพิ่มข้อมูลสินค้า (SKU)';
  $('m-orig-mat').value = m ? m.material : '';
  $('m-mat').value = m ? m.material : '';
  $('m-bar').value = m ? (m.barcode || '') : '';
  $('m-desc').value = m ? (m.description || '') : '';
  $('m-dim').value = m ? (m.dimension || '') : '';
  $('m-color').value = m ? (m.color || '') : '';
  $('m-eapk').value = m ? parseN(m.eaPerPack) : 0;
  $('m-pkpal').value = m ? parseN(m.packPerPallet) : 0;
  $('m-eapal').value = m ? parseN(m.eaPerPallet) : 0;
  $('m-weight').value = m ? parseN(m.weight) : 0;
  $('master-modal')?.classList.remove('hidden');
}

function closeMasterModal() { $('master-modal')?.classList.add('hidden'); }

async function saveMasterItem(e) {
  e.preventDefault();
  return withActionLock('saveMaster', async () => {
    const item = {
      originalMaterial: $('m-orig-mat').value.trim(),
      material: $('m-mat').value.trim(),
      barcode: $('m-bar').value.trim(),
      description: $('m-desc').value.trim(),
      dimension: $('m-dim').value.trim(),
      color: $('m-color').value.trim(),
      eaPerPack: parseN($('m-eapk').value),
      packPerPallet: parseN($('m-pkpal').value),
      eaPerPallet: parseN($('m-eapal').value),
      weight: parseN($('m-weight').value)
    };
    setLoading(true, 'กำลังบันทึกฐานข้อมูลสินค้า...');
    try {
      const res = await apiPost({ action: 'saveMasterItem', auth: getAuthPayload(), item });
      if (res.status !== 'ok') throw new Error(res.message || 'บันทึกสินค้าไม่สำเร็จ');
      applyServerPayload(res);
      closeMasterModal();
      refreshAllViews();
      showToast(`บันทึกสินค้า ${item.material} เรียบร้อย`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  });
}

async function deleteMasterItem(matCode) {
  const ok = await showConfirm(`ต้องการลบรหัสสินค้า ${matCode} ออกจากฐานข้อมูล Master ใช่หรือไม่?`, 'ยืนยันลบสินค้า');
  if (!ok) return;
  return withActionLock('delMaster', async () => {
    setLoading(true, `กำลังลบสินค้า ${matCode}...`);
    try {
      const res = await apiPost({ action: 'deleteMasterItem', auth: getAuthPayload(), material: matCode });
      if (res.status !== 'ok') throw new Error(res.message || 'ลบสินค้าไม่สำเร็จ');
      applyServerPayload(res);
      refreshAllViews();
      showToast(`ลบสินค้า ${matCode} เรียบร้อย`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  });
}

async function handleImportMasterExcel(e) {
  const file = e?.target?.files?.[0];
  if (e?.target) e.target.value = '';
  if (!file || typeof XLSX === 'undefined') return;

  return withActionLock('importMaster', async () => {
    setLoading(true, 'กำลังนำเข้าไฟล์ Material Master...');
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { cellDates: false });
      const raw = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
      const items = raw.map(r => ({
        rank: String(r.Rank || r.rank || '').trim(),
        barcode: String(r['Barcode no.'] || r.Barcode || r.barcode || '').trim(),
        material: String(r.Material || r.material || '').trim(),
        description: String(r.Description || r.description || '').trim(),
        dimension: String(r.Dimension || r.dimension || '').trim(),
        eaPerPack: parseN(r['Ea/Pack'] || r.eaPerPack),
        packPerPallet: parseN(r['Pack/Pal'] || r['Pack/Pallet'] || r.packPerPallet),
        eaPerPallet: parseN(r['Ea/Pallet'] || r.eaPerPallet),
        weight: parseN(r['Weight(kg)'] || r.Weight || r.weight),
        color: String(r.Color || r.color || '').trim()
      })).filter(x => x.material);

      if (!items.length) throw new Error('ไม่พบคอลัมน์ Material ในไฟล์ Excel');
      const res = await apiPost({ action: 'importMaster', auth: getAuthPayload(), items });
      if (res.status !== 'ok') throw new Error(res.message || 'นำเข้าไม่สำเร็จ');
      applyServerPayload(res);
      refreshAllViews();
      showToast(`นำเข้าฐานข้อมูล Master สำเร็จ ${fmtNum(items.length)} รายการ`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  });
}

function exportMasterExcel() {
  if (typeof XLSX === 'undefined') return showToast('ไม่พบไลบรารี Excel', 'warn');
  const rows = state.master.map(m => ({
    'Rank': m.rank || '', 'Barcode no.': m.barcode || '', 'Material': m.material || '',
    'Description': m.description || '', 'Dimension': m.dimension || '',
    'Ea/Pack': parseN(m.eaPerPack), 'Pack/Pal': parseN(m.packPerPallet),
    'Ea/Pallet': parseN(m.eaPerPallet), 'Weight(kg)': parseN(m.weight), 'Color': m.color || ''
  }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Material_Master');
  XLSX.writeFile(wb, `Material_Master_${fmtDateTH(todayStr())}.xlsx`);
  showToast('ส่งออกฐานข้อมูลสินค้าเรียบร้อย', 'success');
}

/* ==================== 4. ADMIN USER MANAGEMENT (5 ROLES) ==================== */
function renderUsers() {
  const box = $('users-list');
  if (!box) return;
  if (!state.users.length) {
    box.innerHTML = `<p class="text-slate-400 text-center py-3">ไม่พบรายชื่อผู้ใช้</p>`;
    return;
  }
  box.innerHTML = state.users.map(u => {
    const cfg = ROLE_CONFIG[String(u.role || '').toUpperCase()] || ROLE_CONFIG.VIEWER;
    const isSelf = u.username === state.session?.username;
    return `
      <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
        <div class="min-w-0">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="font-num font-extrabold text-slate-800">${esc(u.username)}</span>
            <span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full ${cfg.badgeClass}">${esc(cfg.label)}</span>
            ${u.status !== 'ACTIVE' ? `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-700">DISABLED</span>` : ''}
          </div>
          <p class="text-[11px] text-slate-600 truncate">${esc(u.displayName)}</p>
          ${u.lastLogin ? `<p class="text-[10px] text-slate-400 font-num">เข้าใช้ล่าสุด: ${esc(fmtDateTimeTH(u.lastLogin))}</p>` : ''}
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <button type="button" onclick="openUserModal('${escJs(u.username)}')" class="w-7 h-7 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-100"><i class="fa-solid fa-pen text-[11px]"></i></button>
          ${!isSelf ? `<button type="button" onclick="deleteUserAccount('${escJs(u.username)}')" class="w-7 h-7 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100"><i class="fa-solid fa-trash-can text-[11px]"></i></button>` : ''}
        </div>
      </div>`;
  }).join('');
}

function openUserModal(username = '') {
  const u = username ? state.users.find(x => x.username === username) : null;
  if ($('user-modal-title')) $('user-modal-title').textContent = u ? `แก้ไขบัญชี ${u.username}` : 'เพิ่มบัญชีผู้ใช้ใหม่';
  $('u-orig').value = u ? u.username : '';
  $('u-username').value = u ? u.username : '';
  $('u-username').readOnly = !!u;
  $('u-display').value = u ? u.displayName : '';
  $('u-role').value = u ? u.role : 'STOCK_IN';
  $('u-status').value = u ? u.status : 'ACTIVE';
  $('u-pass').value = '';
  $('u-pass').required = !u;
  if ($('u-pass-hint')) $('u-pass-hint').textContent = u ? '(เว้นว่างหากไม่ต้องการเปลี่ยนรหัส)' : '(อย่างน้อย 4 ตัวอักษร)';
  $('user-modal')?.classList.remove('hidden');
}

function closeUserModal() { $('user-modal')?.classList.add('hidden'); }

async function saveUserForm(e) {
  e.preventDefault();
  return withActionLock('saveUser', async () => {
    const payload = {
      originalUsername: $('u-orig').value.trim(),
      username: $('u-username').value.trim().toLowerCase(),
      displayName: $('u-display').value.trim(),
      role: $('u-role').value,
      status: $('u-status').value,
      password: $('u-pass').value
    };
    if (!payload.originalUsername && payload.password.length < 4) {
      return showToast('กรุณากำหนดรหัสผ่านอย่างน้อย 4 ตัวอักษร', 'warn');
    }
    setLoading(true, 'กำลังบันทึกข้อมูลบัญชีผู้ใช้...');
    try {
      const res = await apiPost({ action: 'saveUser', auth: getAuthPayload(), user: payload });
      if (res.status !== 'ok') throw new Error(res.message || 'บันทึกผู้ใช้ไม่สำเร็จ');
      applyServerPayload(res);
      closeUserModal();
      renderUsers();
      showToast(`บันทึกบัญชี ${payload.username} เรียบร้อย`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  });
}

async function deleteUserAccount(username) {
  const ok = await showConfirm(`ต้องการลบบัญชีผู้ใช้ "${username}" ออกจากระบบใช่หรือไม่?`, 'ยืนยันลบผู้ใช้');
  if (!ok) return;
  return withActionLock('delUser', async () => {
    setLoading(true, `กำลังลบบัญชี ${username}...`);
    try {
      const res = await apiPost({ action: 'deleteUser', auth: getAuthPayload(), username });
      if (res.status !== 'ok') throw new Error(res.message || 'ลบผู้ใช้ไม่สำเร็จ');
      applyServerPayload(res);
      renderUsers();
      showToast(`ลบบัญชี ${username} เรียบร้อย`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  });
}

/* ==================== 5. ADMIN ANNUAL BACKUP, SAFE PURGE & OFFLINE ARCHIVE ==================== */
function renderBackupStats() {
  const st = state.dbStats;
  const txCnt = st ? parseN(st.txCount) : state.transactions.length;
  const ldCnt = st ? parseN(st.ldCount) : state.ldPlans.length;
  const ldPending = st ? parseN(st.ldPendingCount) : state.ldPlans.filter(x => x.status === 'PENDING').length;
  const lotsAll = st ? parseN(st.lotsTotalCount) : state.lots.length;
  const lotsZero = st ? parseN(st.lotsZeroCount) : state.lots.filter(x => parseN(x.qtyBalance) === 0).length;

  if ($('bk-stat-tx')) $('bk-stat-tx').textContent = fmtNum(txCnt);
  if ($('bk-stat-ld')) $('bk-stat-ld').textContent = fmtNum(ldCnt);
  if ($('bk-stat-ld-sub')) $('bk-stat-ld-sub').textContent = `รอเทียบ ${fmtNum(ldPending)}`;
  if ($('bk-stat-lots0')) $('bk-stat-lots0').textContent = fmtNum(lotsZero);
  if ($('bk-stat-lots-all')) $('bk-stat-lots-all').textContent = `ทั้งหมด ${fmtNum(lotsAll)}`;

  if ($('bk-stat-health')) {
    const totalRows = txCnt + ldCnt + lotsAll;
    if (totalRows > 25000) {
      $('bk-stat-health').textContent = 'ควร Backup & ล้างปีเก่า';
      $('bk-stat-health').className = 'text-xs font-extrabold text-rose-600 mt-1';
    } else if (totalRows > 10000) {
      $('bk-stat-health').textContent = 'ปานกลาง';
      $('bk-stat-health').className = 'text-xs font-extrabold text-amber-600 mt-1';
    } else {
      $('bk-stat-health').textContent = 'เร็วปกติ';
      $('bk-stat-health').className = 'text-xs font-extrabold text-emerald-600 mt-1';
    }
  }

  // Populate Year Selector
  const sel = $('bk-year-select');
  if (sel) {
    const prev = sel.value || 'ALL';
    const years = Array.isArray(st?.availableYears) && st.availableYears.length
      ? st.availableYears
      : [String(new Date().getFullYear())];
    sel.innerHTML = `<option value="ALL">ข้อมูลทั้งหมดทุกปี (ALL)</option>` +
      years.map(y => `<option value="${esc(y)}">เฉพาะปี ค.ศ. ${esc(y)}</option>`).join('');
    if ([...sel.options].some(o => o.value === prev)) sel.value = prev;
  }
  updatePurgeLockUI();
}

async function refreshDbStats() {
  return withActionLock('dbStats', async () => {
    setLoading(true, 'กำลังตรวจสอบขนาดฐานข้อมูล Google Sheets...');
    try {
      const res = await apiPost({ action: 'getDbStats', auth: getAuthPayload() });
      if (res.status !== 'ok') throw new Error(res.message || 'เช็กขนาดฐานข้อมูลไม่สำเร็จ');
      if (res.dbStats) state.dbStats = res.dbStats;
      renderBackupStats();
      showToast('อัปเดตสถิติขนาดฐานข้อมูลเรียบร้อย', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  });
}

function updatePurgeLockUI() {
  const yr = $('bk-year-select')?.value || 'ALL';
  const unlocked = yr !== 'ALL' && !!state.backedUpYears[yr];
  $('bk-purge-locked-msg')?.classList.toggle('hidden', unlocked);
  $('bk-purge-controls')?.classList.toggle('hidden', !unlocked);
  if (unlocked && $('bk-purge-confirm-input')) {
    $('bk-purge-confirm-input').placeholder = `พิมพ์ PURGE-${yr} เพื่อยืนยัน`;
  }
}

async function exportAdminBackupExcel() {
  if (typeof XLSX === 'undefined') return showToast('ไม่พบไลบรารี Excel (SheetJS)', 'warn');
  const yr = $('bk-year-select')?.value || 'ALL';

  return withActionLock('adminBackup', async () => {
    setLoading(true, `กำลังดึงข้อมูล Backup (${yr}) ครบทุกแถวจาก Google Sheets...`);
    try {
      const res = await apiPost({ action: 'exportBackupData', auth: getAuthPayload(), year: yr });
      if (res.status !== 'ok') throw new Error(res.message || 'ดึงข้อมูล Backup ไม่สำเร็จ');

      const wb = XLSX.utils.book_new();
      const add = (rows, name) => XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.length ? rows : [{ 'Note': 'Empty' }]), name);

      add(res.transactions || [], 'Transactions');
      add(res.ldPlans || [], 'LD_Plans');
      add(res.lots || [], 'Stock_Lots');
      add(res.master || [], 'Material_Master');

      XLSX.writeFile(wb, `Warehouse_Backup_${yr}_${fmtDateTH(todayStr())}.xlsx`);
      if (yr !== 'ALL') {
        state.backedUpYears[yr] = true;
        updatePurgeLockUI();
      }
      showToast(`ดาวน์โหลดไฟล์ Backup (${yr}) สำเร็จ ครบทั้ง 4 ชีต!`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  });
}

async function executeAdminPurge() {
  const yr = $('bk-year-select')?.value || 'ALL';
  if (yr === 'ALL' || !state.backedUpYears[yr]) {
    return showToast('กรุณาดาวน์โหลดไฟล์ Backup ของปีที่เลือกก่อน', 'warn');
  }
  const expected = `PURGE-${yr}`;
  const typed = ($('bk-purge-confirm-input')?.value || '').trim().toUpperCase();
  if (typed !== expected) {
    return showToast(`กรุณาพิมพ์คำยืนยันให้ตรงกัน: ${expected}`, 'warn');
  }

  const purgeZeroLots = !!$('bk-purge-zero-lots')?.checked;
  const ok = await showConfirm(
    `ยืนยันล้างข้อมูล Transactions และ LD ที่ปิดงานแล้วของปี ${yr} ออกจาก Google Sheets ใช่หรือไม่? (สต็อกคงเหลือและ LD รอเทียบจะไม่ถูกลบ)`,
    `ยืนยัน Safe Purge ปี ${yr}`
  );
  if (!ok) return;

  return withActionLock('adminPurge', async () => {
    setLoading(true, `กำลังล้างข้อมูลปี ${yr} อย่างปลอดภัย...`);
    try {
      const res = await apiPost({
        action: 'purgeArchivedYear',
        auth: getAuthPayload(),
        year: yr,
        purgeZeroLots
      });
      if (res.status !== 'ok') throw new Error(res.message || 'ล้างข้อมูลไม่สำเร็จ');
      applyServerPayload(res);
      if ($('bk-purge-confirm-input')) $('bk-purge-confirm-input').value = '';
      delete state.backedUpYears[yr];
      renderBackupStats();
      refreshAllViews();
      showToast(res.message || `ล้างข้อมูลปี ${yr} เรียบร้อย`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  });
}

async function handleLoadOfflineBackup(e) {
  const file = e?.target?.files?.[0];
  if (e?.target) e.target.value = '';
  if (!file || typeof XLSX === 'undefined') return;

  setLoading(true, 'กำลังเปิดอ่านไฟล์ Backup แบบ Offline...');
  try {
    const wb = XLSX.read(await file.arrayBuffer(), { cellDates: false });
    const txSheet = wb.Sheets['Transactions'] || wb.Sheets[wb.SheetNames[0]];
    const ldSheet = wb.Sheets['LD_Plans'];
    const txRows = txSheet ? XLSX.utils.sheet_to_json(txSheet, { defval: '' }) : [];
    const ldRows = ldSheet ? XLSX.utils.sheet_to_json(ldSheet, { defval: '' }) : [];

    state.offlineArchive = { fileName: file.name, txRows, ldRows };
    if ($('offline-archive-meta')) {
      $('offline-archive-meta').textContent = `${file.name} • TX: ${fmtNum(txRows.length)} | LD: ${fmtNum(ldRows.length)} แถว`;
    }
    $('offline-archive-panel')?.classList.remove('hidden');
    renderOfflineArchiveSearch();
    showToast(`โหลดไฟล์ Backup "${file.name}" สำเร็จ`, 'success');
  } catch (err) {
    showToast('อ่านไฟล์ Backup ไม่สำเร็จ: ' + err.message, 'error');
  } finally {
    setLoading(false);
  }
}

function renderOfflineArchiveSearch() {
  const box = $('offline-archive-results');
  if (!box || !state.offlineArchive) return;

  const scope = $('offline-archive-scope')?.value || 'tx';
  const rows = scope === 'ld' ? state.offlineArchive.ldRows : state.offlineArchive.txRows;
  const terms = ($('offline-archive-search')?.value || '').trim().toLowerCase().split(/\s+/).filter(Boolean);

  const hits = rows.filter(r => {
    if (!terms.length) return true;
    const hay = Object.values(r).join(' ').toLowerCase();
    return terms.every(t => hay.includes(t));
  }).slice(0, 60);

  if (!hits.length) {
    box.innerHTML = `<p class="text-slate-400 text-center py-4">ไม่พบข้อมูลที่ตรงกับคำค้นหา</p>`;
    return;
  }

  box.innerHTML = hits.map(r => {
    if (scope === 'ld') {
      return `
        <div class="p-2 rounded-lg bg-slate-800 border border-slate-700 font-num space-y-0.5">
          <div class="flex justify-between">
            <span class="font-bold text-sky-300">${esc(r.truckId || r['ทะเบียนรถ'] || '-')} • ${esc(r.delivery || r.Delivery || '-')}</span>
            <span class="text-[10px] text-emerald-300">${esc(r.status || '-')}</span>
          </div>
          <p class="text-[11px] text-slate-200 font-sans">${esc(r.material || r.Material || '')} — ${esc(r.itemDescription || '')}</p>
          <p class="text-[10px] text-slate-400">แผน ${fmtNum(r.deliveryQty)} / จริง ${fmtNum(r.actualQty)} • ${esc(r.shipToName || r.soldToName || '-')}</p>
        </div>`;
    }
    return `
      <div class="p-2 rounded-lg bg-slate-800 border border-slate-700 font-num space-y-0.5">
        <div class="flex justify-between">
          <span class="font-bold text-emerald-300">${esc(r.type || '')} • ${esc(r.material || '')}</span>
          <span class="text-slate-300">${fmtNum(r.totalEa)} แผ่น</span>
        </div>
        <p class="text-[11px] text-slate-200 font-sans">${esc(r.description || '')}</p>
        <p class="text-[10px] text-slate-400">${esc(fmtDateTH(r.dateIssue || r.dateReceive || r.timestamp))} • ${esc(r.customer || '-')} • Ref: ${esc(r.batchRef || '-')}</p>
      </div>`;
  }).join('');
}

function clearOfflineArchive() {
  state.offlineArchive = null;
  $('offline-archive-panel')?.classList.add('hidden');
  if ($('offline-archive-search')) $('offline-archive-search').value = '';
}
