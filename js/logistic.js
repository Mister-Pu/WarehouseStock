/* ==========================================================================
   Smart Warehouse v3.0.0 — Logistic LD Module (Production Only)
   Depends on: js/core.js
   Paired with: Code.gs v4.1 (Google Apps Script)
   Responsibilities: LD Template Download, 14-Column SAP Excel Upload,
                     Grouping by Truck ID + Upload Date (DD-MM-YYYY),
                     Trip & Line Tracking Views, Delete Pending Trip,
                     2-Sheet LD Excel Report Export
   ========================================================================== */

/* ==================== LD DATE & STATUS HELPERS ==================== */

/** Extracts standardized Upload Date (YYYY-MM-DD) for grouping & filtering */
function getLdUploadDate(ld) {
  if (!ld) return '';
  return normalizeClientDate(
    ld.uploadDate ||
    String(ld.uploadedAt || '').slice(0, 10) ||
    ld.planDate ||
    ''
  );
}

/** Returns badge styles & Thai label for LD status */
function getLdStatusMeta(status) {
  const s = String(status || 'PENDING').toUpperCase();
  if (s === 'COMPLETED') {
    return { cls: 'bg-emerald-100 text-emerald-800', border: 'border-emerald-200', label: 'ตรง 100% (COMPLETED)' };
  }
  if (s === 'PARTIAL') {
    return { cls: 'bg-orange-100 text-orange-800', border: 'border-orange-200', label: 'ส่งไม่ครบ (PARTIAL)' };
  }
  if (s === 'VARIANCE') {
    return { cls: 'bg-rose-100 text-rose-800', border: 'border-rose-200', label: 'มีส่วนต่าง (VARIANCE)' };
  }
  return { cls: 'bg-amber-100 text-amber-800', border: 'border-amber-200', label: 'รอเทียบ (PENDING)' };
}

/** Picks Excel column safely without confusing similar SAP headers */
function pickLdCol(row, exactNames, partialNames, excludeWords = []) {
  const keys = Object.keys(row || {});
  const norm = s => String(s || '').toLowerCase().replace(/[\s._-]+/g, '');

  for (const ex of exactNames) {
    const k = keys.find(key => norm(key) === norm(ex));
    if (k !== undefined) return row[k];
  }
  for (const p of partialNames) {
    const k = keys.find(key => {
      const nk = norm(key);
      if (excludeWords.some(w => nk.includes(norm(w)))) return false;
      return nk.includes(norm(p));
    });
    if (k !== undefined) return row[k];
  }
  return '';
}

/* ==================== DOWNLOAD LD TEMPLATE (14 COLUMNS) ==================== */
function downloadLdTemplate() {
  if (typeof XLSX === 'undefined') {
    return showToast('ไม่พบไลบรารี Excel (SheetJS) กรุณาตรวจสอบอินเทอร์เน็ต', 'warn');
  }
  const todayDisp = fmtDateTH(todayStr());
  const sample = [{
    'Delivery': '3060179026',
    'Act. Gds Mvmnt Date': todayDisp,
    'Sold-to Party': '110006193',
    'Sold-to Party Name': 'DOHOME PLC.',
    'Ship-to Party': '250006053',
    'Name ship-to party': 'DOHOME (Maptaphut)',
    'Material': '10012345',
    'Item Description': 'Stair Tread 10" 1200x25mm N2',
    'Delivery Quantity': 80,
    'Sales Unit': 'EA',
    'Net Weight': 768,
    'Means of Trans. ID': 'สร70-3128',
    'Transptn Plang Date': todayDisp,
    'Reference Document': 'SO-10001'
  }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sample), 'LD_Template');
  XLSX.writeFile(wb, 'Template_LD_14Cols.xlsx');
  showToast('ดาวน์โหลดไฟล์ Template LD (14 คอลัมน์) เรียบร้อย', 'success');
}

/* ==================== IMPORT LD EXCEL (14 COLUMNS) ==================== */
async function handleImportLdExcel(e) {
  const input = e?.target;
  const file = input?.files?.[0];
  if (input) input.value = '';
  if (!file) return;

  if (typeof XLSX === 'undefined') {
    return showToast('ไม่พบไลบรารีอ่านไฟล์ Excel (SheetJS)', 'error');
  }

  return withActionLock('importLd', async () => {
    setLoading(true, 'กำลังอ่านและตรวจสอบไฟล์เอกสาร LD...');
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { cellDates: false });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) throw new Error('ไม่พบชีตข้อมูลในไฟล์ Excel');

      const ws = wb.Sheets[firstSheet];
      const rawRows = XLSX.utils.sheet_to_json(ws, { defval: '' });
      if (!rawRows.length) throw new Error('ไฟล์ Excel ไม่มีแถวข้อมูล');

      const items = rawRows.map(r => {
        const delivery = String(
          pickLdCol(r, ['Delivery'], ['delivery'], ['qty', 'quantity'])
        ).trim();
        const material = String(
          pickLdCol(r, ['Material', 'Mat No', 'Material No'], ['material'], ['date', 'avail', 'desc'])
        ).trim();
        const itemDescription = String(
          pickLdCol(r, ['Item Description', 'Description'], ['itemdesc', 'description'])
        ).trim();
        const deliveryQty = parseN(
          pickLdCol(r, ['Delivery Quantity', 'Quantity', 'Qty'], ['deliveryqty', 'quantity'])
        );
        const truckId = String(
          pickLdCol(r, ['Means of Trans. ID', 'Truck ID', 'ทะเบียนรถ'], ['meansoftrans', 'transid', 'truck'])
        ).trim();

        return {
          delivery,
          actGdsDate: normalizeClientDate(
            pickLdCol(r, ['Act. Gds Mvmnt Date', 'Act Gds Mvmnt Date'], ['gds', 'mvmnt'])
          ),
          soldToParty: String(
            pickLdCol(r, ['Sold-to Party'], ['soldtoparty'], ['name'])
          ).trim(),
          soldToName: String(
            pickLdCol(r, ['Sold-to Party Name'], ['soldtoname', 'soldtopartyname'])
          ).trim(),
          shipToParty: String(
            pickLdCol(r, ['Ship-to Party'], ['shiptoparty'], ['name'])
          ).trim(),
          shipToName: String(
            pickLdCol(r, ['Name ship-to party', 'Ship-to Party Name'], ['nameshipto', 'shiptoname'])
          ).trim(),
          material,
          itemDescription,
          deliveryQty,
          salesUnit: String(
            pickLdCol(r, ['Sales Unit', 'Unit'], ['salesunit']) || 'EA'
          ).trim(),
          netWeight: parseN(
            pickLdCol(r, ['Net Weight'], ['netweight', 'weight'])
          ),
          truckId,
          transptnPlanDate: normalizeClientDate(
            pickLdCol(r, ['Transptn Plang Date', 'Material Avail. Date'], ['transptn', 'plang', 'availdate'])
          ),
          refDocument: String(
            pickLdCol(r, ['Reference Document', 'Ref Document'], ['referencedoc', 'refdoc'])
          ).trim()
        };
      }).filter(it => it.delivery || it.material);

      if (!items.length) {
        throw new Error('ไม่พบคอลัมน์ Delivery หรือ Material ในไฟล์ที่เลือก กรุณาตรวจสอบหัวตาราง');
      }

      setLoading(true, `กำลังอัปโหลดเอกสาร LD (${fmtNum(items.length)} รายการ) ไปยัง Google Sheets...`);
      const res = await apiPost({
        action: 'importLdPlans',
        auth: getAuthPayload(),
        items
      });
      if (res.status !== 'ok') {
        throw new Error(res.message || 'อัปโหลดเอกสาร LD ไม่สำเร็จ');
      }

     applyServerPayload(res);
      if (Array.isArray(res.ldPlans)) state.ldPlans = res.ldPlans;
      if (Array.isArray(res.pendingTrips)) state.pendingTrips = res.pendingTrips;

      // เคลียร์ตัวกรองเพื่อให้เห็นรายการที่เพิ่งอัปโหลดทันที
      if ($('ld-status-filter')) $('ld-status-filter').value = 'ALL';
      if ($('ld-search')) $('ld-search').value = '';
      if ($('ld-date-from')) $('ld-date-from').value = '';
      if ($('ld-date-to')) $('ld-date-to').value = '';

      updateSyncHeader();

      const summary = res.importSummary || {
        addedCount: items.length,
        skippedCount: 0,
        unknownMaterials: []
      };
      renderLdImportAlert(summary);
      if (typeof renderLogistic === 'function') renderLogistic();
      if (typeof renderOutTripOptions === 'function') renderOutTripOptions();
      if (typeof refreshAllViews === 'function') refreshAllViews();
      showToast(`อัปโหลดเอกสาร LD สำเร็จ +${fmtNum(summary.addedCount)} รายการ`, 'success');
    } catch (err) {
      showToast(err.message || 'ไม่สามารถนำเข้าไฟล์ LD ได้', 'error');
    } finally {
      setLoading(false);
    }
  });
}

function renderLdImportAlert(summary) {
  const alertBox = $('ld-import-alert');
  if (!alertBox) return;

  const unkList = Array.isArray(summary.unknownMaterials) ? summary.unknownMaterials : [];
  const hasUnk = unkList.length > 0;

  alertBox.className = `p-3 rounded-xl text-xs space-y-1 ${
    hasUnk
      ? 'bg-amber-50 border border-amber-300 text-amber-900'
      : 'bg-emerald-50 border border-emerald-200 text-emerald-800'
  }`;

  alertBox.innerHTML = `
    <p class="font-extrabold">
      <i class="fa-solid ${hasUnk ? 'fa-triangle-exclamation text-amber-600' : 'fa-circle-check text-emerald-600'} mr-1"></i>
      นำเข้าเอกสาร LD สำเร็จ: เพิ่มใหม่ ${fmtNum(summary.addedCount)} รายการ • ข้ามข้อมูลซ้ำ ${fmtNum(summary.skippedCount)} รายการ
    </p>
    ${hasUnk ? `
      <p class="text-[11px]">
        ⚠️ พบ ${fmtNum(unkList.length)} รหัส Material ที่ยังไม่มีในฐานข้อมูล Master:
        <strong class="font-num">${esc(unkList.map(u => u.material).join(', '))}</strong>
      </p>` : ''}`;

  alertBox.classList.remove('hidden');
}

/* ==================== FILTER & GROUP BY TRUCK + UPLOAD DATE ==================== */
function getFilteredLdData() {
  const from = $('ld-date-from')?.value || '';
  const to = $('ld-date-to')?.value || '';
  const statusFilter = $('ld-status-filter')?.value || 'ALL';
  const terms = ($('ld-search')?.value || '').trim().toLowerCase().split(/\s+/).filter(Boolean);

  const lines = (state.ldPlans || []).filter(ld => {
    const upDate = getLdUploadDate(ld);
    if (from && upDate && upDate < from) return false;
    if (to && upDate && upDate > to) return false;

    const st = String(ld.status || 'PENDING').toUpperCase();
    if (statusFilter !== 'ALL' && st !== statusFilter) return false;

    if (terms.length) {
      const hay = [
        ld.truckId, ld.delivery, ld.material, ld.itemDescription,
        ld.soldToParty, ld.soldToName, ld.shipToParty, ld.shipToName,
        ld.refDocument, ld.batchRef, ld.verifiedBy, ld.varianceReason,
        fmtDateTH(upDate), fmtDateTH(ld.transptnPlanDate), fmtDateTH(ld.actGdsDate)
      ].join(' ').toLowerCase();
      if (!terms.every(t => hay.includes(t))) return false;
    }
    return true;
  });

  // Consolidate into 1 card per Truck ID + Upload Date
  const tripMap = {};
  lines.forEach(ld => {
    const upDate = getLdUploadDate(ld);
    const truckLabel = ld.truckId || 'ไม่ระบุทะเบียนรถ';
    const groupKey = `${ld.truckId || 'NO-TRUCK'}|${upDate}`;

    if (!tripMap[groupKey]) {
      tripMap[groupKey] = {
        groupKey,
        truckId: truckLabel,
        uploadDate: upDate,
        lines: [],
        deliveriesSet: new Set(),
        customersSet: new Set(),
        statuses: new Set(),
        pendingServerTripKeys: new Set(),
        planQty: 0,
        actualQty: 0,
        netWeightKg: 0,
        pendingCount: 0,
        verifyAttempts: 0,
        verifiedBy: '',
        verifiedAt: '',
        varianceReason: '',
        batchRefs: new Set()
      };
    }

    const t = tripMap[groupKey];
    t.lines.push(ld);
    if (ld.delivery) t.deliveriesSet.add(ld.delivery);
    if (ld.shipToName || ld.soldToName) t.customersSet.add(ld.shipToName || ld.soldToName);

    const st = String(ld.status || 'PENDING').toUpperCase();
    t.statuses.add(st);
    if (st === 'PENDING') {
      t.pendingCount++;
      t.pendingServerTripKeys.add(ld.tripKey || groupKey);
    }

    t.planQty += parseN(ld.deliveryQty);
    t.actualQty += parseN(ld.actualQty);
    t.netWeightKg += parseN(ld.netWeight);
    t.verifyAttempts = Math.max(t.verifyAttempts, parseN(ld.verifyAttempts));
    if (ld.verifiedBy) t.verifiedBy = ld.verifiedBy;
    if (ld.verifiedAt) t.verifiedAt = ld.verifiedAt;
    if (ld.varianceReason) t.varianceReason = ld.varianceReason;
    if (ld.batchRef) t.batchRefs.add(ld.batchRef);
  });

  const trips = Object.values(tripMap).map(t => {
    let overallStatus = 'PENDING';
    if (t.pendingCount === 0) {
      if (t.statuses.has('VARIANCE')) overallStatus = 'VARIANCE';
      else if (t.statuses.has('PARTIAL')) overallStatus = 'PARTIAL';
      else overallStatus = 'COMPLETED';
    }
    return {
      ...t,
      overallStatus,
      deliveries: [...t.deliveriesSet].sort(),
      customers: [...t.customersSet],
      batchRefList: [...t.batchRefs],
      pendingTripKeyList: [...t.pendingServerTripKeys],
      netWeightTon: t.netWeightKg / 1000
    };
  }).sort((a, b) =>
    (b.uploadDate || '').localeCompare(a.uploadDate || '') ||
    (a.truckId || '').localeCompare(b.truckId || '')
  );

  return { lines, trips };
}

/* ==================== VIEW MODE & TRIP ACTIONS ==================== */
function setLdViewMode(m) {
  state.ldViewMode = m;
  if ($('ld-mode-trips')) {
    $('ld-mode-trips').className = `px-2.5 py-1 rounded ${m === 'trips' ? 'bg-sky-600 text-white' : 'text-slate-600'}`;
  }
  if ($('ld-mode-lines')) {
    $('ld-mode-lines').className = `px-2.5 py-1 rounded ${m === 'lines' ? 'bg-sky-600 text-white' : 'text-slate-600'}`;
  }
  renderLogistic();
}

function toggleExpandTrip(groupKey) {
  state.expandedTrips[groupKey] = !state.expandedTrips[groupKey];
  renderLogistic();
}

async function deletePendingTrip(groupKey, truckId) {
  const { trips } = getFilteredLdData();
  const targetTrip = trips.find(t => t.groupKey === groupKey);
  const serverKeys = targetTrip?.pendingTripKeyList?.length ? targetTrip.pendingTripKeyList : [groupKey];

  const ok = await showConfirm(
    `ต้องการลบรายการ LD ที่ยังรอเทียบ (PENDING) ของรถ ${truckId} จำนวน ${fmtNum(targetTrip?.pendingCount || 0)} รายการ ออกจากระบบใช่หรือไม่?`,
    'ยืนยันลบเที่ยวรถ LD'
  );
  if (!ok) return;

  return withActionLock('deleteLdTrip', async () => {
    setLoading(true, `กำลังลบรายการรอเทียบของรถ ${truckId}...`);
    try {
      let totalDeleted = 0;
      let lastRes = null;
      for (const tk of serverKeys) {
        const res = await apiPost({
          action: 'deleteLdTrip',
          auth: getAuthPayload(),
          tripKey: tk
        });
        if (res.status !== 'ok') throw new Error(res.message || 'ลบเที่ยวรถไม่สำเร็จ');
        totalDeleted += parseN(res.deletedCount);
        lastRes = res;
      }
      if (lastRes) applyServerPayload(lastRes);
      updateSyncHeader();
      refreshAllViews();
      showToast(`ลบรายการ LD รอเทียบของรถ ${truckId} สำเร็จ (${fmtNum(totalDeleted)} แถว)`, 'success');
    } catch (err) {
      showToast(err.message || 'ลบเที่ยวรถไม่สำเร็จ', 'error');
    } finally {
      setLoading(false);
    }
  });
}

/* ==================== RENDER LOGISTIC VIEW ==================== */
function renderLogistic() {
  const { lines, trips } = getFilteredLdData();

  const pendingC = trips.filter(t => t.overallStatus === 'PENDING').length;
  const compC = trips.filter(t => t.overallStatus === 'COMPLETED').length;
  const varC = trips.filter(t => t.overallStatus === 'PARTIAL' || t.overallStatus === 'VARIANCE').length;
  const totTon = trips.reduce((s, t) => s + t.netWeightTon, 0);

  if ($('ld-kpi-pending')) $('ld-kpi-pending').textContent = `${fmtNum(pendingC)} คัน`;
  if ($('ld-kpi-completed')) $('ld-kpi-completed').textContent = `${fmtNum(compC)} คัน`;
  if ($('ld-kpi-variance')) $('ld-kpi-variance').textContent = `${fmtNum(varC)} คัน`;
  if ($('ld-kpi-ton')) $('ld-kpi-ton').textContent = fmtTon(totTon);

  const box = $('ld-content');
  if (!box) return;

  if (!lines.length) {
    box.innerHTML = `<div class="bg-white rounded-xl p-8 text-center text-xs text-slate-400 border border-slate-200">ไม่พบเอกสาร LD ตามเงื่อนไขที่เลือก</div>`;
    return;
  }

  const role = String(state.session?.role || '').toUpperCase();
  const canWrite = role === 'ADMIN' || role === 'LOGISTIC';

  // Mode 1: Grouped by Truck ID + Upload Date
  if (state.ldViewMode === 'trips') {
    box.innerHTML = trips.map(t => renderLdTripCard(t, canWrite)).join('');
    return;
  }

  // Mode 2: Flat Table of All LD Lines
  box.innerHTML = `
    <div class="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
      <div class="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-[11px] font-bold text-slate-600 font-num">
        <span>แสดงทั้งหมด ${fmtNum(lines.length)} รายการ (เลื่อนซ้าย-ขวาเพื่อดูคอลัมน์ครบ)</span>
        <span>รวม ${fmtTon(totTon)} ตัน</span>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full text-left border-collapse text-[11px] font-num whitespace-nowrap">
          <thead class="bg-slate-900 text-white">
            <tr>
              <th class="px-2.5 py-2">วันที่อัปโหลด</th>
              <th class="px-2.5 py-2">ทะเบียนรถ</th>
              <th class="px-2.5 py-2">สถานะ</th>
              <th class="px-2.5 py-2">Delivery</th>
              <th class="px-2.5 py-2">Material</th>
              <th class="px-2.5 py-2">รายละเอียดสินค้า</th>
              <th class="px-2.5 py-2 text-right">แผน (EA)</th>
              <th class="px-2.5 py-2 text-right">จริง (EA)</th>
              <th class="px-2.5 py-2 text-right">ส่วนต่าง</th>
              <th class="px-2.5 py-2 text-right">นน.(kg)</th>
              <th class="px-2.5 py-2">ปลายทาง (Ship-to)</th>
              <th class="px-2.5 py-2">แผนโหลด (SAP)</th>
              <th class="px-2.5 py-2">ผู้เทียบ / เหตุผล</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            ${lines.slice(0, 300).map(ld => {
              const meta = getLdStatusMeta(ld.status);
              const diff = parseN(ld.diffQty);
              const diffCls = String(ld.status).toUpperCase() === 'PENDING'
                ? 'text-slate-400'
                : diff === 0
                  ? 'text-emerald-700 font-bold'
                  : 'text-rose-600 font-bold';
              return `
                <tr class="hover:bg-slate-50">
                  <td class="px-2.5 py-2 font-bold text-slate-700">${esc(fmtDateTH(getLdUploadDate(ld)))}</td>
                  <td class="px-2.5 py-2 font-extrabold text-sky-800">${esc(ld.truckId || '-')}</td>
                  <td class="px-2.5 py-2"><span class="px-1.5 py-0.5 rounded text-[10px] font-bold ${meta.cls}">${esc(ld.status || 'PENDING')}</span></td>
                  <td class="px-2.5 py-2">${esc(ld.delivery || '-')}</td>
                  <td class="px-2.5 py-2 font-bold">${esc(ld.material || '-')}</td>
                  <td class="px-2.5 py-2 max-w-[200px] truncate font-sans" title="${esc(ld.itemDescription)}">${esc(ld.itemDescription || '-')}</td>
                  <td class="px-2.5 py-2 text-right font-bold">${fmtNum(ld.deliveryQty)}</td>
                  <td class="px-2.5 py-2 text-right">${fmtNum(ld.actualQty)}</td>
                  <td class="px-2.5 py-2 text-right ${diffCls}">${String(ld.status).toUpperCase() === 'PENDING' ? '-' : (diff > 0 ? '+' : '') + fmtNum(diff)}</td>
                  <td class="px-2.5 py-2 text-right">${fmtNum(ld.netWeight)}</td>
                  <td class="px-2.5 py-2 max-w-[160px] truncate font-sans">${esc(ld.shipToName || ld.soldToName || '-')}</td>
                  <td class="px-2.5 py-2 text-slate-500">${esc(fmtDateTH(ld.transptnPlanDate))}</td>
                  <td class="px-2.5 py-2 max-w-[180px] truncate font-sans text-slate-500">${esc(ld.verifiedBy ? `${ld.verifiedBy}${ld.varianceReason ? ' • ' + ld.varianceReason : ''}` : '-')}</td>
                </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
      ${lines.length > 300 ? `<p class="p-2 text-center text-[11px] text-slate-400">แสดง 300 แถวแรก (กดปุ่ม Export LD เพื่อดูครบทั้งหมด ${fmtNum(lines.length)} แถว)</p>` : ''}
    </div>`;
}

function renderLdTripCard(t, canWrite) {
  const meta = getLdStatusMeta(t.overallStatus);
  const expanded = !!state.expandedTrips[t.groupKey];

  let detailHtml = '';
  if (expanded) {
    // Sub-group lines by Delivery inside the expanded card
    const byDel = {};
    t.lines.forEach(ld => {
      const dk = ld.delivery || 'NO-DELIVERY';
      if (!byDel[dk]) {
        byDel[dk] = {
          delivery: dk,
          soldToName: ld.soldToName || '',
          shipToName: ld.shipToName || '',
          sapPlanDate: ld.transptnPlanDate || '',
          actGdsDate: ld.actGdsDate || '',
          refDocument: ld.refDocument || '',
          items: []
        };
      }
      byDel[dk].items.push(ld);
    });

    detailHtml = `
      <div class="bg-slate-50 border-t border-slate-200 p-3 space-y-2.5">
        ${Object.values(byDel).sort((a, b) => a.delivery.localeCompare(b.delivery)).map(d => `
          <div class="bg-white rounded-xl border border-slate-200 p-2.5 space-y-1.5">
            <div class="flex items-start justify-between gap-2 text-[11px] border-b border-slate-100 pb-1.5">
              <div class="min-w-0">
                <p class="font-num font-extrabold text-slate-800">
                  <i class="fa-solid fa-file-invoice text-sky-600 mr-1"></i>Delivery: ${esc(d.delivery)}
                  ${d.refDocument ? `<span class="text-slate-400 font-normal">• Ref: ${esc(d.refDocument)}</span>` : ''}
                </p>
                <p class="text-slate-600 truncate">${esc(d.shipToName || d.soldToName || '-')}</p>
              </div>
              <div class="text-right text-[10px] text-slate-400 font-num shrink-0">
                ${d.sapPlanDate ? `<p>แผน SAP: ${esc(fmtDateTH(d.sapPlanDate))}</p>` : ''}
                ${d.actGdsDate ? `<p>Gds Date: ${esc(fmtDateTH(d.actGdsDate))}</p>` : ''}
              </div>
            </div>
            <div class="space-y-1">
              ${d.items.map(it => {
                const stMeta = getLdStatusMeta(it.status);
                const isPending = String(it.status || 'PENDING').toUpperCase() === 'PENDING';
                const diff = parseN(it.diffQty);
                return `
                  <div class="flex items-center justify-between gap-2 text-[11px] font-num bg-slate-50 rounded-lg px-2.5 py-1.5">
                    <div class="min-w-0">
                      <span class="font-extrabold text-slate-800">${esc(it.material)}</span>
                      <span class="text-slate-600 font-sans"> — ${esc(it.itemDescription)}</span>
                    </div>
                    <div class="text-right shrink-0 flex items-center gap-1.5">
                      <span class="font-bold text-slate-700">แผน ${fmtNum(it.deliveryQty)} ${esc(it.salesUnit || 'EA')}</span>
                      ${!isPending ? `
                        <span class="${diff === 0 ? 'text-emerald-700' : 'text-rose-600'} font-extrabold">
                          / จริง ${fmtNum(it.actualQty)} (${diff > 0 ? '+' : ''}${fmtNum(diff)})
                        </span>` : ''}
                      <span class="px-1.5 py-0.5 rounded text-[9px] font-bold ${stMeta.cls}">${esc(it.status || 'PENDING')}</span>
                    </div>
                  </div>`;
              }).join('')}
            </div>
          </div>`).join('')}
      </div>`;
  }

  return `
    <div class="bg-white rounded-xl border ${meta.border} shadow-xs overflow-hidden">
      <div class="p-3.5 space-y-1.5">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap font-num">
              <span class="font-extrabold text-sm text-slate-800">
                <i class="fa-solid fa-truck text-sky-600 mr-1"></i>${esc(t.truckId)}
              </span>
              <span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full ${meta.cls}">${esc(meta.label)}</span>
            </div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            ${canWrite && t.pendingCount > 0 ? `
              <button type="button" onclick="deletePendingTrip('${escJs(t.groupKey)}','${escJs(t.truckId)}')" class="w-7 h-7 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 text-xs" title="ลบรายการรอเทียบ">
                <i class="fa-solid fa-trash-can"></i>
              </button>` : ''}
            <button type="button" onclick="toggleExpandTrip('${escJs(t.groupKey)}')" class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px]">
              ${expanded ? 'ซ่อน' : 'ดูรายการ'} <i class="fa-solid fa-chevron-${expanded ? 'up' : 'down'} ml-0.5"></i>
            </button>
          </div>
        </div>

        <div class="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-500 font-num">
          <span><i class="fa-regular fa-calendar mr-1"></i>วันที่อัปโหลด: <strong>${esc(fmtDateTH(t.uploadDate))}</strong></span>
          <span>${fmtNum(t.deliveries.length)} ใบส่ง • ${fmtNum(t.lines.length)} รายการ</span>
          <span class="font-bold text-sky-700">${fmtTon(t.netWeightTon)} ตัน (${fmtNum(t.planQty)} แผ่น)</span>
        </div>

        ${t.customers.length ? `
          <p class="text-[11px] text-slate-600 truncate">
            <i class="fa-solid fa-store text-slate-400 mr-1"></i>${esc(t.customers.join(', '))}
          </p>` : ''}

        ${t.verifiedBy ? `
          <p class="text-[10px] text-slate-500 font-num">
            เทียบโดย: <strong>${esc(t.verifiedBy)}</strong>
            ${t.verifiedAt ? ` • ${esc(fmtDateTimeTH(t.verifiedAt))}` : ''}
            ${t.verifyAttempts ? ` • ตรวจ ${fmtNum(t.verifyAttempts)} รอบ` : ''}
            ${t.batchRefList.length ? ` • Ref: ${esc(t.batchRefList.join(', '))}` : ''}
          </p>` : ''}

        ${t.varianceReason ? `
          <p class="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1">
            <i class="fa-solid fa-comment-dots mr-1"></i><strong>เหตุผลส่วนต่าง:</strong> ${esc(t.varianceReason)}
          </p>` : ''}
      </div>
      ${detailHtml}
    </div>`;
}

/* ==================== EXPORT LD REPORT EXCEL (2 SHEETS) ==================== */
function exportLdReportExcel() {
  if (typeof XLSX === 'undefined') {
    return showToast('ไม่พบไลบรารี Excel (SheetJS)', 'warn');
  }
  const { lines, trips } = getFilteredLdData();
  if (!lines.length) {
    return showToast('ไม่มีข้อมูลเอกสาร LD ให้ส่งออกตามเงื่อนไขที่เลือก', 'warn');
  }

  const tripRows = trips.map(t => ({
    'วันที่อัปโหลด': fmtDateTH(t.uploadDate),
    'ทะเบียนรถ': t.truckId,
    'สถานะรวม': t.overallStatus,
    'จำนวนใบส่ง(Delivery)': t.deliveries.length,
    'เลข Delivery ทั้งหมด': t.deliveries.join(', '),
    'จำนวนรายการสินค้า': t.lines.length,
    'ยอดแผนรวม(แผ่น)': t.planQty,
    'ยอดจ่ายจริงรวม(แผ่น)': t.actualQty,
    'ส่วนต่างรวม(แผ่น)': t.overallStatus === 'PENDING' ? 0 : (t.actualQty - t.planQty),
    'น้ำหนักรวม(ตัน)': Number(t.netWeightTon.toFixed(3)),
    'ปลายทาง/ร้านค้า': t.customers.join(', '),
    'จำนวนรอบตรวจ': t.verifyAttempts,
    'ผู้ตรวจเทียบ': t.verifiedBy || '-',
    'เวลาตรวจเทียบ': t.verifiedAt ? fmtDateTimeTH(t.verifiedAt) : '-',
    'Batch_Ref': t.batchRefList.join(', '),
    'เหตุผลส่วนต่าง': t.varianceReason || ''
  }));

  const lineRows = lines.map(ld => ({
    'วันที่อัปโหลด': fmtDateTH(getLdUploadDate(ld)),
    'ทะเบียนรถ (Means of Trans. ID)': ld.truckId || '',
    'สถานะ': ld.status || 'PENDING',
    'Delivery': ld.delivery || '',
    'Act. Gds Mvmnt Date': fmtDateTH(ld.actGdsDate),
    'Transptn Plang Date': fmtDateTH(ld.transptnPlanDate),
    'Sold-to Party': ld.soldToParty || '',
    'Sold-to Party Name': ld.soldToName || '',
    'Ship-to Party': ld.shipToParty || '',
    'Name ship-to party': ld.shipToName || '',
    'Material': ld.material || '',
    'Item Description': ld.itemDescription || '',
    'Delivery Quantity': parseN(ld.deliveryQty),
    'Sales Unit': ld.salesUnit || 'EA',
    'Net Weight (kg)': parseN(ld.netWeight),
    'Reference Document': ld.refDocument || '',
    'ยอดจ่ายจริง (Actual)': parseN(ld.actualQty),
    'ส่วนต่าง (Diff)': String(ld.status).toUpperCase() === 'PENDING' ? 0 : parseN(ld.diffQty),
    'รอบตรวจ (Attempts)': parseN(ld.verifyAttempts),
    'เหตุผลส่วนต่าง': ld.varianceReason || '',
    'ผู้ตรวจเทียบ': ld.verifiedBy || '',
    'เวลาตรวจเทียบ': ld.verifiedAt ? fmtDateTimeTH(ld.verifiedAt) : '',
    'Batch_Ref': ld.batchRef || '',
    'ผู้อัปโหลด': ld.uploadedBy || '',
    'เวลาอัปโหลด': ld.uploadedAt ? fmtDateTimeTH(ld.uploadedAt) : ''
  }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(tripRows), '1_LD_Trip_Summary');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(lineRows), '2_LD_All_Lines');
  XLSX.writeFile(wb, `LD_Report_${fmtDateTH(todayStr())}.xlsx`);
  showToast('ส่งออกรายงาน LD (2 ชีต) เรียบร้อยแล้ว', 'success');
}
