import zlib from 'zlib';

export interface NseDayDeliveryEntry {
  dateLabel: string;
  isoDate: string;
  deliveryPct: number;
  deliveryQty: number;
  closePrice: number;
  tradedQty: number;
}

export interface NseDayOiEntry {
  dateLabel: string;
  isoDate: string;
  oi: number;
  futEqOi: number;
  mwpl: number;
}

export interface NseArchivesBundle {
  oiDaysLoaded: number;
  deliveryDaysLoaded: number;
  oiBySymbol: Map<string, NseDayOiEntry[]>;
  deliveryBySymbol: Map<string, NseDayDeliveryEntry[]>;
}

function unzipFirstFile(buf: Buffer): string {
  if (buf.length < 30 || buf.readUInt32LE(0) !== 0x04034b50) {
    throw new Error('Invalid ZIP buffer');
  }
  const method = buf.readUInt16LE(8);
  let compSize = buf.readUInt32LE(18);
  const nameLen = buf.readUInt16LE(26);
  const extraLen = buf.readUInt16LE(28);
  const dataStart = 30 + nameLen + extraLen;

  // If data descriptor bit is set and compSize is 0, read compSize from Central Directory (PK\x01\x02)
  if (compSize === 0) {
    const cdOffset = buf.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), dataStart);
    if (cdOffset !== -1 && cdOffset + 24 <= buf.length) {
      compSize = buf.readUInt32LE(cdOffset + 20);
    }
  }

  const slice =
    compSize > 0 && dataStart + compSize <= buf.length
      ? buf.subarray(dataStart, dataStart + compSize)
      : buf.subarray(dataStart);

  if (method === 0) return slice.toString('utf8');
  return zlib.inflateRawSync(slice).toString('utf8');
}

function getCandidateNseDates(maxCalendarLookback = 15): Array<{
  ddmmyyyy: string;
  dateLabel: string;
  isoDate: string;
}> {
  const out: Array<{ ddmmyyyy: string; dateLabel: string; isoDate: string }> = [];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  for (let i = 0; i < maxCalendarLookback; i++) {
    const d = new Date(Date.now() + 19800 * 1000 - i * 86400000);
    const wd = d.getUTCDay();
    if (wd === 0 || wd === 6) continue;
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const yyyy = d.getUTCFullYear();
    out.push({
      ddmmyyyy: `${dd}${mm}${yyyy}`,
      dateLabel: `${dd}-${months[d.getUTCMonth()]}`,
      isoDate: `${yyyy}-${mm}-${dd}`,
    });
  }
  return out;
}

export async function fetchLast6DaysNseArchives(
  targetSymbols: Set<string>
): Promise<NseArchivesBundle> {
  const candidates = getCandidateNseDates(15);
  const oiBySymbol = new Map<string, NseDayOiEntry[]>();
  const deliveryBySymbol = new Map<string, NseDayDeliveryEntry[]>();
  let oiDaysLoaded = 0;
  let deliveryDaysLoaded = 0;

  // Fetch in batches of 5 dates concurrently until we have >= 6 valid days for both OI & Delivery
  for (let i = 0; i < candidates.length && (oiDaysLoaded < 6 || deliveryDaysLoaded < 6); i += 4) {
    const batch = candidates.slice(i, i + 4);
    await Promise.all(
      batch.map(async (c) => {
        // 1. Combined OI ZIP
        if (oiDaysLoaded < 7) {
          try {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 5000);
            const r = await fetch(
              `https://nsearchives.nseindia.com/archives/nsccl/mwpl/combineoi_${c.ddmmyyyy}.zip`,
              { signal: ctrl.signal, headers: { 'User-Agent': 'Mozilla/5.0' } }
            );
            clearTimeout(timer);
            if (r.ok) {
              const buf = Buffer.from(await r.arrayBuffer());
              const csv = unzipFirstFile(buf);
              const lines = csv.split(/\r?\n/);
              let addedAny = false;
              for (let idx = 1; idx < lines.length; idx++) {
                const line = lines[idx];
                if (!line) continue;
                const cols = line.split(',');
                if (cols.length < 7) continue;
                const sym = (cols[3] ?? '').trim().toUpperCase();
                if (!targetSymbols.has(sym)) continue;
                const mwpl = Number(cols[4]) || 0;
                const oi = Number(cols[5]) || 0;
                const futEqOi = Number(cols[6]) || 0;
                if (!oiBySymbol.has(sym)) oiBySymbol.set(sym, []);
                oiBySymbol.get(sym)!.push({
                  dateLabel: c.dateLabel,
                  isoDate: c.isoDate,
                  oi,
                  futEqOi,
                  mwpl,
                });
                addedAny = true;
              }
              if (addedAny) oiDaysLoaded++;
            }
          } catch {
            // Skip missing holiday/weekend file
          }
        }

        // 2. Full Bhavcopy Delivery % CSV
        if (deliveryDaysLoaded < 7) {
          try {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 5500);
            const r = await fetch(
              `https://nsearchives.nseindia.com/products/content/sec_bhavdata_full_${c.ddmmyyyy}.csv`,
              { signal: ctrl.signal, headers: { 'User-Agent': 'Mozilla/5.0' } }
            );
            clearTimeout(timer);
            if (r.ok) {
              const csv = await r.text();
              const lines = csv.split(/\r?\n/);
              let addedAny = false;
              for (let idx = 1; idx < lines.length; idx++) {
                const line = lines[idx];
                if (!line) continue;
                const cols = line.split(',');
                if (cols.length < 15) continue;
                const sym = (cols[0] ?? '').trim().toUpperCase();
                if (!targetSymbols.has(sym)) continue;
                const series = (cols[1] ?? '').trim().toUpperCase();
                if (series !== 'EQ' && series !== 'BE') continue;
                const closePrice = Number((cols[8] ?? '').trim()) || 0;
                const tradedQty = Number((cols[10] ?? '').trim()) || 0;
                const delivQty = Number((cols[13] ?? '').trim()) || 0;
                const delivPct = Number((cols[14] ?? '').trim());
                if (!Number.isFinite(delivPct)) continue;
                if (!deliveryBySymbol.has(sym)) deliveryBySymbol.set(sym, []);
                deliveryBySymbol.get(sym)!.push({
                  dateLabel: c.dateLabel,
                  isoDate: c.isoDate,
                  deliveryPct: Number(delivPct.toFixed(2)),
                  deliveryQty: delivQty,
                  closePrice,
                  tradedQty,
                });
                addedAny = true;
              }
              if (addedAny) deliveryDaysLoaded++;
            }
          } catch {
            // Skip missing holiday/weekend file
          }
        }
      })
    );
  }

  // Sort chronologically oldest -> newest per symbol
  for (const list of oiBySymbol.values()) {
    list.sort((a, b) => a.isoDate.localeCompare(b.isoDate));
  }
  for (const list of deliveryBySymbol.values()) {
    list.sort((a, b) => a.isoDate.localeCompare(b.isoDate));
  }

  return {
    oiDaysLoaded,
    deliveryDaysLoaded,
    oiBySymbol,
    deliveryBySymbol,
  };
}
