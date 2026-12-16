// Bộ đọc phiếu giao hàng: xử lý ảnh + tách mã hàng / số lượng từ kết quả OCR.
// Dùng chung cho trình duyệt (window.PL) và Node (module.exports) để kiểm thử.
(function (root) {
  const PL = {};

  // ---------- Ảnh xám ----------
  PL.gray = function (rgba, width, height) {
    const g = new Uint8Array(width * height);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
    return { g, width, height };
  };
  PL.crop = function (G, x, y, w, h) {
    x = Math.max(0, Math.round(x)); y = Math.max(0, Math.round(y));
    w = Math.min(G.width - x, Math.round(w)); h = Math.min(G.height - y, Math.round(h));
    if (w <= 2 || h <= 2) return null;
    const g = new Uint8Array(w * h);
    for (let r = 0; r < h; r++) g.set(G.g.subarray((y + r) * G.width + x, (y + r) * G.width + x + w), r * w);
    return { g, width: w, height: h };
  };
  PL.scale = function (G, f) {
    const w = Math.max(1, Math.round(G.width * f)), h = Math.max(1, Math.round(G.height * f));
    const g = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const sy = Math.min(G.height - 1, (y + 0.5) / f - 0.5), y0 = Math.max(0, Math.floor(sy)), y1 = Math.min(G.height - 1, y0 + 1), fy = Math.max(0, sy - y0);
      for (let x = 0; x < w; x++) {
        const sx = Math.min(G.width - 1, (x + 0.5) / f - 0.5), x0 = Math.max(0, Math.floor(sx)), x1 = Math.min(G.width - 1, x0 + 1), fx = Math.max(0, sx - x0);
        const a = G.g[y0 * G.width + x0], b = G.g[y0 * G.width + x1], c = G.g[y1 * G.width + x0], d = G.g[y1 * G.width + x1];
        g[y * w + x] = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
      }
    }
    return { g, width: w, height: h };
  };
  PL.otsuHist = function (hist, total) {
    let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sB = 0, wB = 0, best = 0, t = 128;
    for (let i = 0; i < 256; i++) {
      wB += hist[i]; if (!wB) continue; const wF = total - wB; if (!wF) break;
      sB += i * hist[i]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF);
      if (v > best) { best = v; t = i; }
    }
    return t;
  };
  PL.otsu = function (g) {
    const hist = new Uint32Array(256); for (let i = 0; i < g.length; i++) hist[g[i]]++;
    return PL.otsuHist(hist, g.length);
  };
  // Nhị phân hoá ô số lượng, xoá đường kẻ bảng, thêm lề trắng. Trả null nếu ô trống.
  PL.cleanCell = function (G, side) {
    side = side || {};
    const { width: w, height: h, g: src } = G, len = src.length;
    const hist = new Uint32Array(256);
    for (let i = 0; i < len; i++) hist[src[i]]++;
    const realLen = len - hist[255];
    if (realLen < 8) return null;
    let mn = 255, mx = 0;
    for (let v = 0; v < 255; v++) if (hist[v]) { if (v < mn) mn = v; if (v > mx) mx = v; }
    // bỏ qua phần trắng tinh (ngoài mép ảnh) khi tính ngưỡng; nếu giấy quá sáng chạm 255 nhưng vẫn có nét mực đậm thì tính trên toàn ô
    const useAll = realLen < len * 0.2;
    if (useAll && mn >= 200) return null;
    if (!useAll && mx - mn < 50) return null;
    if (useAll) mx = 255;
    if (mx - mn < 50) return null;
    const hUse = useAll ? hist : (() => { const c = Uint32Array.from(hist); c[255] = 0; return c; })();
    const tot = useAll ? len : realLen;
    const t = PL.otsuHist(hUse, tot);
    let acc = 0, bgL = 255, target = Math.floor(tot * 0.7);
    for (let v = 0; v < 256; v++) { acc += hUse[v]; if (acc > target) { bgL = v; break; } }
    const b = new Uint8Array(w * h); for (let i = 0; i < b.length; i++) b[i] = src[i] <= t ? 1 : 0;
    // đường kẻ dọc / ngang
    // chỉ xoá các đoạn mực dài liền mạch (nét đường kẻ), giữ lại chữ số nằm sát đường kẻ
    for (let x = 0; x < w; x++) { let s = -1; for (let y = 0; y <= h; y++) { const on = y < h && b[y * w + x]; if (on && s < 0) s = y; if (!on && s >= 0) { if (y - s > h * 0.62) for (let k = s; k < y; k++) b[k * w + x] = 2; s = -1; } } }
    for (let y = 0; y < h; y++) { let s = -1; for (let x = 0; x <= w; x++) { const on = x < w && b[y * w + x] === 1; if (on && s < 0) s = x; if (!on && s >= 0) { if (x - s > w * 0.45) for (let k = s; k < x; k++) b[y * w + k] = 2; s = -1; } } }
    for (let i = 0; i < b.length; i++) if (b[i] === 2) b[i] = 0;
    // cứu ô số lượng có nét bút (dấu tích, gạch) đè lên: bỏ các cột chỉ có nét mảnh/xiên, giữ thân chữ số

    // bỏ các đốm chạm mép (mảnh đường kẻ, chữ của ô bên cạnh)
    const lab = new Int32Array(w * h), keep = [0], hgt = [0], dep = [0], lx = [0], bx = [null]; let id = 0; const st = [];
    for (let i = 0; i < b.length; i++) {
      if (!b[i] || lab[i]) continue; id++; let edge = false, n = 0, sg = 0, minY = h, maxY = 0, minX = w, maxX = 0; st.push(i); lab[i] = id;
      while (st.length) {
        const p = st.pop(), x = p % w, y = (p - x) / w; n++; sg += G.g[p]; if (y < minY) minY = y; if (y > maxY) maxY = y; if (x < minX) minX = x; if (x > maxX) maxX = x;
        if ((x === 0 && !side.l) || y === 0 || (x === w - 1 && !side.r) || y === h - 1) edge = true;
        for (const q of [p - 1, p + 1, p - w, p + w]) if (q >= 0 && q < b.length && b[q] && !lab[q] && Math.abs((q % w) - x) <= 1) { lab[q] = id; st.push(q); }
      }
      const ch = maxY - minY + 1, cw = maxX - minX + 1; hgt[id] = ch; dep[id] = bgL - sg / n; lx[id] = minX; bx[id] = { minX, maxX, minY, maxY, cw, ch, n, edge };
      // mảnh đường kẻ dọc: cao gần bằng ô, rất mảnh → bỏ
      // mảnh đường kẻ: nét dọc rất mảnh (chữ số "1" thật có tỉ lệ ngang/cao từ 0,25 trở lên)
      keep[id] = !edge && n >= 6 && ch >= h * 0.18 && !(side.minH && ch < side.minH) && !(ch > h * 0.68 && cw < Math.max(5, w * 0.1)) && !(cw <= 3 && cw / ch < 0.12 && (!side.ez || minX < side.ez || maxX > w - 1 - side.ez));
    }
    // nét bút (dấu tích, gạch) đậm hơn hẳn chữ in: bỏ đi nếu vẫn còn chữ số in trong ô
    if (side.pen) for (let it = 0; it < 2; it++) { const kk = []; for (let k = 1; k <= id; k++) if (keep[k]) kk.push(k); if (kk.length < 2) break;
      const rk = kk.reduce((m, k) => lx[k] > lx[m] ? k : m, kk[0]), od = Math.max(...kk.filter(k => k !== rk).map(k => dep[k]));
      const mh = Math.max(...kk.filter(k => k !== rk).map(k => hgt[k]));
      if (dep[rk] > od * 1.3 + 6 && bx[rk].cw < mh * 0.6) keep[rk] = false; else break; }
    // ô số lượng: có một khối cỡ chữ số bị bỏ vì dính mép (chữ số bị nét bút nối ra đường kẻ) → không được coi là đọc chắc
    let lost = false;
    if (side.pen) { const kk = []; for (let k = 1; k <= id; k++) if (keep[k]) kk.push(k);
      if (kk.length) { const mh = kk.map(k => hgt[k]).sort((a, c) => a - c)[Math.floor(kk.length / 2)], ky0 = Math.min(...kk.map(k => bx[k].minY)), ky1 = Math.max(...kk.map(k => bx[k].maxY));
        for (let k = 1; k <= id; k++) { const q = bx[k]; if (keep[k] || !q.edge || q.n < 12) continue;
          const ov = Math.min(ky1, q.maxY) - Math.max(ky0, q.minY); if (q.cw >= mh * 0.6 && q.ch >= mh * 0.6 && q.ch <= mh * 2.6 && q.n >= q.cw * q.ch * 0.15 && ov >= mh * 0.5) lost = true; } } }
    let ink = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
    for (let i = 0; i < b.length; i++) if (b[i] && keep[lab[i]]) { ink++; const x = i % w, y = (i - x) / w; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (ink < 8) return null;
    const pad = 24, cw = x1 - x0 + 1 + pad * 2, ch = y1 - y0 + 1 + pad * 2, g = new Uint8Array(cw * ch).fill(255);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = y * w + x; if (b[i] && keep[lab[i]]) g[(y - y0 + pad) * cw + (x - x0 + pad)] = 0; }
    const comps = new Set(); for (let i = 0; i < b.length; i++) if (b[i] && keep[lab[i]]) comps.add(lab[i]);
    const hs = [...comps].map(k => hgt[k]).sort((a, c) => a - c), medH = hs.length ? hs[Math.floor(hs.length / 2)] : 0;
    return { g, width: cw, height: ch, inkH: y1 - y0 + 1, inkW: x1 - x0 + 1, nComp: comps.size, pad, medH, lost };
  };
  // Nhận dạng riêng chữ số "1" đứng một mình (bộ OCR hay bỏ sót)
  PL.looksLikeOne = function (C, expectH) {
    if (!C || C.nComp !== 1) return false;
    const { g, width: w, pad, inkW, inkH } = C; if (inkW / inkH > 0.62) return false;
    if (expectH && (inkH < expectH * 0.7 || inkH > expectH * 1.4)) return false;
    if (inkW / inkH < 0.4) return true;
    let narrow = 0, n = 0; const cs = [];
    for (let y = pad; y < pad + inkH; y++) { let l = -1, r = -1; for (let x = pad; x < pad + inkW; x++) if (!g[y * w + x]) { if (l < 0) l = x; r = x; } if (l < 0) continue; n++; if (r - l + 1 <= inkW * 0.5) { narrow++; cs.push((l + r) / 2); } }
    if (!n || narrow / n < 0.6) return false;
    const m = cs.reduce((a, b) => a + b, 0) / cs.length, sd = Math.sqrt(cs.reduce((a, b) => a + (b - m) * (b - m), 0) / cs.length);
    return sd < Math.max(1.5, inkW * 0.12);
  };
  PL.rot90 = function (G, d) {
    const { width: w, height: h } = G;
    if (d === 2) { const g = new Uint8Array(w * h); for (let i = 0; i < g.length; i++) g[i] = G.g[g.length - 1 - i]; return { g, width: w, height: h }; }
    const g = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = G.g[y * w + x]; if (d === 1) g[x * h + (h - 1 - y)] = v; else g[(w - 1 - x) * h + y] = v; }
    return { g, width: h, height: w };
  };
  // cắt ô (toạ độ trên ảnh đã nắn R) nhưng lấy điểm ảnh từ ảnh gốc G0 độ phân giải cao
  PL.cellHi = function (G0, k, deg, Gw, Gh, x0, y0, w, h, m) {
    const W = Math.max(1, Math.round(w * m)), H = Math.max(1, Math.round(h * m)), g = new Uint8Array(W * H);
    const t = deg * Math.PI / 180, c = Math.abs(deg) < 0.05 ? 1 : Math.cos(t), sn = Math.abs(deg) < 0.05 ? 0 : Math.sin(t), cx0 = Gw / 2, cy0 = Gh / 2, w0 = G0.width, h0 = G0.height;
    for (let v = 0; v < H; v++) for (let u = 0; u < W; u++) {
      const dx = x0 + u / m - cx0, dy = y0 + v / m - cy0, X = (cx0 + dx * c - dy * sn) / k, Y = (cy0 + dx * sn + dy * c) / k;
      const xi = Math.floor(X), yi = Math.floor(Y);
      if (xi < 0 || yi < 0 || xi >= w0 - 1 || yi >= h0 - 1) { g[v * W + u] = 255; continue; }
      const fx = X - xi, fy = Y - yi, i = yi * w0 + xi;
      g[v * W + u] = (G0.g[i] * (1 - fx) + G0.g[i + 1] * fx) * (1 - fy) + (G0.g[i + w0] * (1 - fx) + G0.g[i + w0 + 1] * fx) * fy;
    }
    return { g, width: W, height: H };
  };
  PL.toPGM = function (G) {
    const head = 'P5\n' + G.width + ' ' + G.height + '\n255\n', out = new Uint8Array(head.length + G.g.length);
    for (let i = 0; i < head.length; i++) out[i] = head.charCodeAt(i);
    out.set(G.g, head.length); return out;
  };
  PL.toRGBA = function (G) {
    const d = new Uint8ClampedArray(G.width * G.height * 4);
    for (let i = 0, j = 0; i < G.g.length; i++, j += 4) { d[j] = d[j + 1] = d[j + 2] = G.g[i]; d[j + 3] = 255; }
    return d;
  };


  // ---------- Nắn thẳng + tìm lưới bảng ----------
  PL.adaptiveBin = function (G, C) {
    const { g, width: w, height: h } = G, r = Math.max(8, Math.round(Math.max(w, h) / 70)), I = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) { let s = 0; for (let x = 0; x < w; x++) { s += g[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + s; } }
    const b = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
        const m = (I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
        b[y * w + x] = g[y * w + x] < m - (C || 14) ? 1 : 0;
      }
    }
    return { b, width: w, height: h };
  };
  // độ dốc (dy/dx) làm các dòng chữ / đường kẻ ngang nằm thẳng nhất
  PL.skew = function (B, range) {
    range = range || 10;
    const { b, width: w, height: h } = B, pts = [];
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 2) if (b[y * w + x]) pts.push(x, y);
    const score = s => { const off = Math.ceil(Math.abs(s) * w) + 2, bins = new Float64Array(h + 2 * off); for (let i = 0; i < pts.length; i += 2) bins[Math.round(pts[i + 1] - pts[i] * s) + off]++; let t = 0; for (const v of bins) t += v * v; return t; };
    let best = 0, bs = -1;
    for (let a = -range; a <= range; a += 0.25) { const s = Math.tan(a * Math.PI / 180), v = score(s); if (v > bs) { bs = v; best = a; } }
    let fine = best; for (let a = best - 0.25; a <= best + 0.25; a += 0.05) { const v = score(Math.tan(a * Math.PI / 180)); if (v > bs) { bs = v; fine = a; } }
    return fine; // độ
  };
  PL.rotate = function (G, deg) {
    if (Math.abs(deg) < 0.05) return G;
    const t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t), { width: w, height: h } = G, cx0 = w / 2, cy0 = h / 2, g = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = x - cx0, dy = y - cy0, sx = cx0 + dx * c - dy * s, sy = cy0 + dx * s + dy * c;
      const x0 = Math.floor(sx), y0 = Math.floor(sy);
      if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) { g[y * w + x] = 255; continue; }
      const fx = sx - x0, fy = sy - y0, i = y0 * w + x0;
      g[y * w + x] = (G.g[i] * (1 - fx) + G.g[i + 1] * fx) * (1 - fy) + (G.g[i + w] * (1 - fx) + G.g[i + w + 1] * fx) * fy;
    }
    return { g, width: w, height: h };
  };
  // đoạn thẳng ngang / dọc
  PL.lines = function (B) {
    const { b, width: w, height: h } = B, H = [], V = [], gap = 3, minH = w * 0.05, minV = Math.max(30, h * 0.018);
    const segs = (len, get, minL) => { const out = []; let s = -1, last = -1; for (let i = 0; i < len; i++) { if (get(i)) { if (s < 0) s = i; last = i; } else if (s >= 0 && i - last > gap) { if (last - s >= minL) out.push([s, last]); s = -1; } } if (s >= 0 && last - s >= minL) out.push([s, last]); return out; };
    const raw = [];
    for (let y = 0; y < h; y++) for (const [a, z] of segs(w, x => b[y * w + x], minH)) raw.push({ y, x0: a, x1: z });
    raw.sort((p, q) => p.y - q.y);
    const acc = (l, r) => { const wgt = r.x1 - r.x0, xm = (r.x0 + r.x1) / 2; l.sw += wgt; l.sy += r.y * wgt; l.sx += xm * wgt; l.sxx += xm * xm * wgt; l.sxy += xm * r.y * wgt; };
    let actH = [];
    for (const r of raw) {
      actH = actH.filter(l => r.y - l.yb <= 2);
      const l = actH.find(l => r.x0 < l.x1 && r.x1 > l.x0);
      if (l) { l.yb = r.y; l.x0 = Math.min(l.x0, r.x0); l.x1 = Math.max(l.x1, r.x1); acc(l, r); }
      else { const l2 = { yt: r.y, yb: r.y, x0: r.x0, x1: r.x1, sy: 0, sw: 0, sx: 0, sxx: 0, sxy: 0 }; acc(l2, r); H.push(l2); actH.push(l2); }
    }
    const rawV = [];
    if (B.wantV) for (let x = 0; x < w; x++) for (const [a, z] of segs(h, y => b[y * w + x], minV)) rawV.push({ x, y0: a, y1: z });
    rawV.sort((p, q) => p.x - q.x);
    let actV = [];
    for (const r of rawV) {
      actV = actV.filter(l => r.x - l.xr <= 2);
      const l = actV.find(l => r.y0 < l.y1 && r.y1 > l.y0);
      if (l) { l.xr = r.x; l.y0 = Math.min(l.y0, r.y0); l.y1 = Math.max(l.y1, r.y1); }
      else { const l2 = { xl: r.x, xr: r.x, y0: r.y0, y1: r.y1 }; V.push(l2); actV.push(l2); }
    }
    return { H: H.filter(l => l.yb - l.yt < Math.max(14, (l.x1 - l.x0) * 0.03)).map(l => { const d = l.sw * l.sxx - l.sx * l.sx; return { y: l.sy / l.sw, x0: l.x0, x1: l.x1, slope: d > 0 ? (l.sw * l.sxy - l.sx * l.sy) / d : 0, len: l.x1 - l.x0 }; }), V: V.filter(l => l.xr - l.xl < 14).map(l => ({ x: (l.xl + l.xr) / 2, y0: l.y0, y1: l.y1 })) };
  };
  // Các hàng của bảng có >= minCells ô (đường dọc dò riêng trong từng hàng, chịu được ảnh chụp xiên)
  PL.tableRows = function (L, B, minCells) {
    const { b, width: w } = B, W = w;
    const H = L.H.filter(l => l.x1 - l.x0 > W * 0.3).sort((a, b) => a.y - b.y), merged = [];
    for (const l of H) { const m = merged.find(m => Math.abs(m.y - l.y) < 8 && l.x0 < m.x1 && l.x1 > m.x0); if (m) { m.x0 = Math.min(m.x0, l.x0); m.x1 = Math.max(m.x1, l.x1); m.y = (m.y + l.y) / 2; } else merged.push({ ...l }); }
    // mép trên / dưới của ảnh làm đường kẻ ảo (ảnh chụp cận bị cắt mất đường kẻ)
    if (merged.length) { const hh = B.height, x0 = Math.min(...merged.map(m => m.x0)), x1 = Math.max(...merged.map(m => m.x1));
      if (merged[0].y > 30) merged.unshift({ y: 1, x0, x1, virt: true });
      if (merged[merged.length - 1].y < hh - 30) merged.push({ y: hh - 2, x0, x1, virt: true }); }
    const rows = [];
    for (let i = 0; i + 1 < merged.length; i++) {
      const a = merged[i]; let z = null;
      for (let j = i + 1; j < merged.length; j++) { const c = merged[j]; if (c.y - a.y < 25) continue; if (Math.min(a.x1, c.x1) - Math.max(a.x0, c.x0) > W * 0.3) { z = c; break; } }
      if (!z) continue;
      const hgt = z.y - a.y; if (hgt > W * 0.25) continue;
      const x0 = Math.max(0, Math.round(Math.min(a.x0, z.x0) - 30)), x1 = Math.min(w - 1, Math.round(Math.max(a.x1, z.x1) + 30));
      const yt = Math.round(a.y + 4), yb = Math.round(z.y - 4), n = yb - yt; if (n < 15) continue;
      const q = Math.max(3, Math.round(n * 0.15)), win = 2 + Math.round(n * 0.035), span = x1 - x0 + 1;
      const allArr = new Int32Array(span), topArr = new Int32Array(span), botArr = new Int32Array(span);
      for (let y = yt; y < yb; y++) {
        const row = y * w, isTop = y < yt + q, isBot = y >= yb - q;
        let cnt = 0;
        for (let k = Math.max(0, x0 - win); k <= Math.min(w - 1, x0 + win); k++) if (b[row + k]) cnt++;
        for (let x = x0; x <= x1; x++) {
          if (cnt > 0) { const idx = x - x0; allArr[idx]++; if (isTop) topArr[idx]++; if (isBot) botArr[idx]++; }
          const lx = x - win, rx = x + 1 + win;
          if (lx >= 0 && b[row + lx]) cnt--;
          if (rx < w && b[row + rx]) cnt++;
        }
      }
      const cov = new Float32Array(w);
      for (let idx = 0; idx < span; idx++) if (topArr[idx] / q > 0.6 && botArr[idx] / q > 0.6) cov[x0 + idx] = allArr[idx] / n;
      const xs = [];
      for (let x = x0; x <= x1; x++) if (cov[x] >= 0.85) { let e = x; while (e + 1 <= x1 && cov[e + 1] >= 0.85) e++; xs.push((x + e) / 2); x = e; }
      const ex0 = Math.max(a.x0, z.x0), ex1 = Math.min(a.x1, z.x1);
      let vl = false, vr = false;
      if (!xs.length || xs[0] - ex0 > 25) { xs.unshift(ex0); vl = true; }
      if (xs[xs.length - 1] < ex1 - 25) { xs.push(ex1); vr = true; }
      const ded = []; for (const x of xs) if (!ded.length || x - ded[ded.length - 1] > 12) ded.push(x);
      if (ded.length - 1 >= minCells) rows.push({ y0: a.y, y1: z.y, xs: ded, vl, vr });
    }
    return rows;
  };

  // ---------- Văn bản ----------
  PL.norm = s => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
  const strip = s => (s || '').replace(/^[^0-9A-Za-zÀ-ỹ]+|[^0-9A-Za-zÀ-ỹ]+$/g, '');
  const cx = b => (b.x0 + b.x1) / 2, cy = b => (b.y0 + b.y1) / 2;

  // Từ danh sách từ (text + bbox) của cả trang → thông tin phiếu và các dòng hàng.
  PL.analyze = function (words, W, H, codeLen) {
    codeLen = codeLen || 6;
    const ws = words.map(w => ({ text: w.text, t: strip(w.text), n: PL.norm(strip(w.text)), b: w.bbox, c: w.confidence }));
    const all = ws.map(w => w.text).join(' ');
    const info = {};
    let m = all.match(/\bARI\s?\d{8}\b/i) || all.match(/\b[A-Z]{2,4}\d{8}\b/);
    if (m) info.no = m[0].replace(/\s/g, '').toUpperCase();
    m = all.match(/\bSTO\s?\d{6,}/i); if (m) info.sto = m[0].replace(/\s/g, '').toUpperCase();
    m = all.match(/\bSO[A-Z]{0,4}\d{5,}/); if (m) info.so = m[0];
    m = all.match(/\b(\d{1,2})\s?[\/\-.]\s?(\d{1,2})\s?[\/\-.]\s?(20\d\d)\b/); if (m) info.date = m[1].padStart(2, '0') + '/' + m[2].padStart(2, '0') + '/' + m[3];

    // Tiêu đề bảng
    const isDV = w => /^(dv|bv|pv|ov|dy)$/.test(w.n);
    const isDon = w => /^(don|pon|bon|dan)$/.test(w.n);
    const isGia = w => /^gi[aá]?$/.test(w.n) || w.n === 'gia';
    const isMa = w => /^(ma|mi|m)$/.test(w.n);
    const isHang = w => /^hang$/.test(w.n);
    const isTT = w => /^tt$/.test(w.n);
    let hdr = { };
    for (const w of ws) {
      if (isGia(w)) { const d = ws.find(v => isDon(v) && Math.abs(cy(v.b) - cy(w.b)) < 40 && v.b.x1 <= w.b.x0 + 5 && w.b.x0 - v.b.x1 < 80); if (d) { hdr.don = d.b; hdr.gia = w.b; } }
    }
    for (const w of ws) {
      if (isHang(w)) { const d = ws.find(v => isMa(v) && Math.abs(cy(v.b) - cy(w.b)) < 40 && v.b.x1 <= w.b.x0 + 5 && w.b.x0 - v.b.x1 < 80); if (d && (!hdr.don || Math.abs(cy(d.b) - cy(hdr.don)) < 150)) hdr.ma = d.b; }
    }
    const refY = hdr.don ? cy(hdr.don) : hdr.ma ? cy(hdr.ma) : null;
    if (refY != null) {
      const dv = ws.filter(w => isDV(w) && Math.abs(cy(w.b) - refY) < 120).sort((a, b) => a.b.x0 - b.b.x0);
      if (dv.length) hdr.dv = (hdr.don ? dv.filter(w => w.b.x1 < hdr.don.x0) : dv).pop()?.b;
      const tt = ws.find(w => isTT(w) && Math.abs(cy(w.b) - refY) < 120); if (tt) hdr.tt = tt.b;
    }
    // Độ nghiêng từ tiêu đề
    let slope = 0;
    const hpts = [hdr.tt, hdr.ma, hdr.dv, hdr.don].filter(Boolean);
    if (hpts.length >= 2) { const a = hpts[0], z = hpts[hpts.length - 1]; if (cx(z) - cx(a) > 200) slope = (cy(z) - cy(a)) / (cx(z) - cx(a)); }
    if (Math.abs(slope) > 0.12) slope = 0;
    const headY = refY;
    // Đáy bảng: dòng "Thành tiền:" / "ĐK chiết khấu" bên dưới tiêu đề
    let footY = H;
    for (const w of ws) if ((/^(chiet|chiết)$/.test(w.n) || /^khau/.test(w.n) || /^thanh(tien)?$/.test(w.n)) && headY != null && cy(w.b) > headY + 60) {
      const near = ws.filter(v => Math.abs(cy(v.b) - cy(w.b)) < 30 && /^(dk|pk|bk|khau:?|tien:?|thanhtie.*)$/.test(v.n));
      if (near.length && cy(w.b) < footY && w.b.x0 < W * 0.8) footY = cy(w.b);
    }
    // Mã hàng
    const rows = [];
    for (const w of ws) {
      let t = w.t;
      if (/^[0-9OoIl|]{6,8}$/.test(t) && (t.match(/\d/g) || []).length >= 5) t = t.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1');
      if (!new RegExp('^\\d{' + codeLen + ',' + (codeLen + 1) + '}$').test(t)) continue;
      const b = w.b, y = cy(b) - slope * cx(b);
      if (headY != null && (cy(b) < headY + 15 || cy(b) > footY - 10)) continue;
      if (headY == null && b.x0 > W * 0.45) continue;
      if (hdr.don && b.x0 > hdr.don.x0 - 300) continue;
      if (hdr.ma && (b.x1 < hdr.ma.x0 - 220 || b.x0 > hdr.ma.x1 + 260)) continue;
      const code = t.slice(-codeLen);
      if (rows.some(r => Math.abs(r.ly - y) < (b.y1 - b.y0) * 0.8)) continue;
      // chữ cùng dòng (để gợi ý tên hàng)
      const same = ws.filter(v => v !== w && Math.abs((cy(v.b) - slope * cx(v.b)) - y) < (b.y1 - b.y0) * 0.7 && v.b.x0 > b.x1 && (!hdr.dv || v.b.x1 < hdr.dv.x0 - 10));
      rows.push({ code, raw: w.text, b, ly: y, conf: w.c, name: same.sort((a, c) => a.b.x0 - c.b.x0).map(v => v.text).join(' ').replace(/\s+/g, ' ').trim() });
    }
    rows.sort((a, b) => a.ly - b.ly);
    // Vùng cột số lượng
    for (const r of rows) {
      let xL, xR;
      const cw = r.b.x1 - r.b.x0, chH = r.b.y1 - r.b.y0;
      if (hdr.dv && hdr.don) { const gap = hdr.don.x0 - hdr.dv.x1; xL = hdr.dv.x1 + gap * 0.22; xR = hdr.don.x0 - gap * 0.08; }
      else if (hdr.don) { const gap = 0.19 * (hdr.don.x0 - r.b.x0); xL = hdr.don.x0 - gap * 0.78; xR = hdr.don.x0 - gap * 0.08; }
      else if (hdr.dv) { const gap = 0.23 * (hdr.dv.x1 - r.b.x0); xL = hdr.dv.x1 + gap * 0.22; xR = hdr.dv.x1 + gap * 0.92; }
      else { const span = W - r.b.x0; xL = r.b.x0 + span * 0.55; xR = r.b.x0 + span * 0.645; }
      const xm = (xL + xR) / 2, yc = cy(r.b) + slope * (xm - cx(r.b));
      r.qbox = { x0: xL, x1: xR, y0: yc - chH * 1.15, y1: yc + chH * 1.15 };
      // số lượng đọc được từ OCR cả trang trong ô này
      const cand = ws.filter(v => cx(v.b) > xL && cx(v.b) < xR + cw * 0.1 && cy(v.b) > r.qbox.y0 && cy(v.b) < r.qbox.y1 && /^\d{1,3}([.,]\d{3})*$/.test(v.t));
      if (cand.length) { const c = cand.sort((a, b) => b.c - a.c)[0]; r.qPage = { q: PL.toInt(c.t), conf: c.c }; }
    }
    return { info, rows, hdr, slope, headY, footY };
  };
  PL.toInt = s => { s = (s || '').replace(/[^\d.,]/g, ''); if (/^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, ''); else s = s.replace(/[.,].*$/, ''); const n = parseInt(s, 10); return isNaN(n) ? null : n; };

  // Chốt số lượng từ hai lần đọc
  PL.decide = function (r) {
    const a = r.qPage, b = r.qCell;
    if (a && b && a.q === b.q) return { q: a.q, sure: true };
    if (b && b.q != null && b.conf >= 75 && !a) return { q: b.q, sure: b.conf >= 88 };
    if (a && a.q != null && !b) return { q: a.q, sure: a.conf >= 88 };
    if (a && b) { const best = (b.conf >= a.conf ? b : a); return { q: best.q, sure: false }; }
    if (b && b.q != null) return { q: b.q, sure: false };
    return { q: null, sure: false };
  };




  // Số HĐ VAT: ô thứ 2 của các hàng ngay phía trên bảng hàng (6 số + 8 chữ/số)
  PL.keyVAT = t => (t || '').toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2').replace(/G/g, '6');
  PL.vatIn = function (t) {
    const m = (t || '').replace(/\s/g, '').toUpperCase().match(/\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[A-Z0-9]{6,10}/g) || [];
    const ok = m.filter(x => /[A-Z]/.test(x.slice(6)));
    return ok.find(x => x.length === 14) || ok[0] || null;
  };
  PL.readVAT = async function (R, rows, yTop, ocr) {
    const wl = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    const above = rows.filter(r => r.y1 <= yTop + 5 && r.xs.length >= 2).sort((a, b) => b.y0 - a.y0).slice(0, 6);
    let first = null;
    for (const order of [[1], [0, 2, 3]]) for (const r of above) for (const c of order) {
      if (c + 1 >= r.xs.length) continue;
      const cell = PL.crop(R, r.xs[c] + 3, r.y0 + 3, r.xs[c + 1] - r.xs[c] - 6, r.y1 - r.y0 - 6); if (!cell || cell.width < 40) continue;
      for (const [psm, k] of [['7', 1], ['6', 1.35], ['13', 0.8]]) {
        const t = ((await ocr(k === 1 ? cell : PL.scale(cell, k), { psm, wl, so: true })).text || '').replace(/\s/g, '').toUpperCase();
        const v = PL.vatIn(t); if (!v) continue;
        if (v.length === 14) return v; if (!first) first = v.slice(0, 14);
      }
    }
    if (first) return first;
    // dự phòng: đọc cả vùng phía trên bảng hàng
    if (above.length) {
      const y0 = Math.max(0, Math.min(...above.map(r => r.y0)) - 5), band = PL.crop(R, 0, y0, R.width, yTop - y0);
      if (band) { const v = PL.vatIn((await ocr(PL.scale(band, Math.min(1, 1100 / band.width)), { psm: '11', wl, so: true })).text); if (v) return v.slice(0, 14); }
    }
    return null;
  };
  PL.matchSO = function (t) {
    const m = (t || '').toUpperCase().replace(/[ \t]+/g, '').match(/S[O0Q]([A-Z]{2,5})([0-9OILSB]{4,8})/);
    return m ? 'SO' + m[1] + m[2].replace(/O/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8') : null;
  };
  PL.readSO = async function (R, yTop, ocr) {
    if (!(yTop > 60)) return null;
    const x0 = Math.round(R.width * 0.42), k = 900 / (R.width - x0);
    for (const [a, b] of [[0.2, 0.6], [0, 1]]) {
      const band = PL.crop(R, x0, yTop * a, R.width - x0, yTop * (b - a) - 4); if (!band) continue;
      const so = PL.matchSO((await ocr(PL.scale(band, Math.min(1.5, k)), { psm: '11', wl: '', so: true })).text);
      if (so) return so;
    }
    return null;
  };

  // ---------- Quy trình đọc một phiếu ----------
  // Chỉ đọc bảng hàng: Mã hàng, Diễn giải, ĐV, Số lượng.
  // G0: ảnh xám. ocr(G, {psm, wl, digits, words}) → {text, confidence, words?}
  // opt.known: Set mã đã có trong danh mục (khỏi đọc tên). Trả {items, warn}
  PL.readInvoice = async function (G0, ocr, opt) {
    opt = opt || {}; const codeLen = opt.codeLen || 6, step = opt.onStep || (async () => {}), known = opt.known || new Set();
    const MX = opt.maxDim || 1600; let G = PL.scale(G0, Math.min(1, MX / Math.max(G0.width, G0.height)));
    if (Math.max(G.width, G.height) < 1200) G = PL.scale(G, 1200 / Math.max(G.width, G.height));
    const kG = G.width / G0.width, hiM = kG < 0.95 ? Math.min(2, 1 / kG) : 1;
    await step('Nắn thẳng ảnh');
    const sm = PL.scale(G, Math.min(1, 700 / G.width)), ang = PL.skew(PL.adaptiveBin(sm), opt.wide ? 20 : 10);
    let a2 = ang, R = PL.rotate(G, ang), B = PL.adaptiveBin(R), L = PL.lines(B);
    // nắn lần hai theo chính các đường kẻ ngang dài của bảng
    const long = L.H.filter(l => l.len > R.width * 0.3).sort((p, q) => q.len - p.len).slice(0, 8);
    if (long.length) { const sl = long.map(l => l.slope).sort((p, q) => p - q)[Math.floor(long.length / 2)], d = Math.atan(sl) * 180 / Math.PI; if (Math.abs(d) > 0.12 && Math.abs(d) < 5) { a2 = ang + d; R = PL.rotate(G, a2); B = PL.adaptiveBin(R); L = PL.lines(B); } }
    await step('Tìm bảng hàng');
    const rows = PL.tableRows(L, B, 3);
    const groups = []; for (const r of rows) { const g = groups[groups.length - 1], pv = g && g[g.length - 1]; if (pv && Math.abs(pv.y1 - r.y0) < 10 && Math.abs(pv.xs[0] - r.xs[0]) < R.width * 0.08 && Math.abs(pv.xs[pv.xs.length - 1] - r.xs[r.xs.length - 1]) < R.width * 0.08) g.push(r); else groups.push([r]); }
    const out = { items: [], warn: [], angle: a2 };
    const cands = groups.filter(g => g.length >= 2).sort((x, y) => (Math.max(...y.map(r => r.xs.length)) - Math.max(...x.map(r => r.xs.length))) || (y.length - x.length));
    // tiêu đề: đọc cả dải tiêu đề một lần, gán chữ vào từng cột
    const readHead = async (head, psm) => {
      const x0 = head.xs[0], x1 = head.xs[head.xs.length - 1], im = PL.crop(R, x0, head.y0, x1 - x0, head.y1 - head.y0);
      if (!im) return null;
      const res = await ocr(im, { psm: psm || '11', wl: '', words: true }), txt = head.xs.slice(1).map(() => '');
      for (const w of res.words || []) { const c = x0 + (w.bbox.x0 + w.bbox.x1) / 2; let k = head.xs.findIndex((v, i) => i > 0 && c < v) - 1; if (k < 0) k = txt.length - 1; txt[k] += ' ' + w.text; }
      const col = {}; txt.forEach((t, k) => { t = PL.norm(t); if (/luong|luon|uong|so\s*l/.test(t)) col.qty = k; else if (/ma\s*h|hang/.test(t) && !/thanh/.test(t) && col.code == null) col.code = k; else if (/dien|giai/.test(t)) col.desc = k; else if (/\b[dbp]v\b|dvt/.test(t)) col.unit = k; });
      return col;
    };
    const snapG = g => { const cnt = {}; for (const r of g) cnt[r.xs.length] = (cnt[r.xs.length] || 0) + 1; const mode = +Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a] || b - a)[0];
      const best = g.find(r => r.xs.length === mode), T = best.xs;
      return g.map(r => { const offs = T.map(x => { let m = null; for (const v of r.xs) if (Math.abs(v - x) < 25 && (m == null || Math.abs(v - x) < Math.abs(m - x))) m = v; return m == null ? null : m - x; }).filter(v => v != null).sort((a, b) => a - b);
        const dx = offs.length ? offs[Math.floor(offs.length / 2)] : 0;
        return { ...r, vl: best.vl || r.vl, vr: best.vr || r.vr, xs: T.map(x => { let m = null; for (const v of r.xs) if (Math.abs(v - (x + dx)) < 15 && (m == null || Math.abs(v - x - dx) < Math.abs(m - x - dx))) m = v; return m == null ? x + dx : m; }) }; }); };
    for (let i = 0; i < cands.length; i++) cands[i] = snapG(cands[i]);
    for (let i = 0; i < groups.length; i++) groups[i] = snapG(groups[i]);
    let tbl = null, col = null, start = 1;
    // SO: bắt đầu ngay, chạy song song trên bộ đọc riêng
    const topG = cands[0] || groups.slice().sort((x, y) => Math.max(...y.map(r => r.xs.length)) - Math.max(...x.map(r => r.xs.length)))[0];
    const soP = !topG ? Promise.resolve(null) : opt.readVAT ? PL.readVAT(R, rows, topG[0].y0, ocr).then(v => { if (v) { out.vat = v; return null; } return opt.readSO !== false ? PL.readSO(R, topG[0].y0, ocr) : null; }).catch(() => null)
      : opt.readSO ? PL.readSO(R, topG[0].y0, ocr).catch(() => null) : Promise.resolve(null);
    if (opt.vatOnly) { out.so = await soP; return out; }   // chỉ cần Số HĐ VAT (mã và số lượng đã đọc chắc theo 3 vùng)
    const lay = opt.layout, sig = g => { const xs = g[0].xs, w = xs[xs.length - 1] - xs[0]; return xs.map(x => (x - xs[0]) / w); };
    if (lay && lay.col) for (const g of cands) { const s = sig(g); if (s.length === lay.sig.length && s.every((v, i) => Math.abs(v - lay.sig[i]) < 0.03)) { tbl = g; col = { ...lay.col }; out.cached = true; break; } }
    // bảng hàng: cột đầu (TT) rất hẹp, rồi tới Mã hàng, Diễn giải, ĐV, Số lượng — nhận theo hình dạng, không cần đủ 8 cột (ảnh bị cắt bên phải vẫn được)
    const isItemTable = g => { const xs = g[0].xs, w = xs[xs.length - 1] - xs[0], tt = xs[1] - xs[0], ma = xs[2] - xs[1];
      return xs.length >= 6 && tt < Math.max(w * 0.09, 12) && tt > 4 && ma > tt * 1.8 && (xs[3] - xs[2]) > ma; };
    // ảnh bị cắt bên trái, mất cột TT: còn Mã hàng | Diễn giải (rộng nhất) | ĐV | SL (hai cột hẹp hơn mã hàng)
    const noTT = g => { const xs = g[0].xs, w = xs[xs.length - 1] - xs[0], c0 = xs[1] - xs[0], c1 = xs[2] - xs[1], c2 = xs[3] - xs[2], c3 = xs.length > 4 ? xs[4] - xs[3] : 0;
      return !!g[0].vl && xs.length >= 5 && c0 > w * 0.1 && c1 > c0 * 2 && c2 < c0 * 0.85 && c3 > 0 && (c3 < c0 * 0.85 || (xs.length === 5 && g[0].vr)); };
    if (!tbl && opt.fixedCols) { const gi = cands.find(isItemTable) || groups.find(isItemTable); if (gi) { tbl = gi; col = { code: 1, desc: 2, unit: 3, qty: 4 }; } }
    if (!tbl && opt.fixedCols) { const gi = cands.find(noTT) || groups.find(noTT); if (gi) { tbl = gi; col = { code: 0, desc: 1, unit: 2, qty: 3 }; out.cutLeft = true; } }
    if (!tbl) for (const g of cands.slice(0, 4)) {
      await step('Đọc tiêu đề bảng');
      let c = await readHead(g[0]);
      if (!(c && (c.qty != null || c.code != null)) && g[0].xs.length >= 8) c = await readHead(g[0], '6');
      if (c && (c.qty != null || c.code != null)) { tbl = g; col = c; if (c.qty != null && c.code != null) out.layout = { sig: sig(g), col: c }; break; }
    }
    // không đọc được tiêu đề: bảng hàng của mẫu phiếu có 8 cột (TT, Mã hàng, Diễn giải, ĐV, SL, Đơn giá, CK, Thành tiền)
    if (!tbl) { const g8 = cands.find(g => g[0].xs.length >= 9); if (g8) { tbl = g8; col = {}; } }
    if (!tbl) { const g1 = groups.filter(g => g[0].xs.length >= 4).sort((x, y) => y.length - x.length)[0]; if (g1) { tbl = g1; col = {}; start = 0; } }
    if (!tbl) { await soP; if (!opt.turned) for (const [d, wide] of [[0, true], [2, false], [1, false], [-1, false]]) { const r2 = await PL.readInvoice(d ? PL.rot90(G0, d) : G0, ocr, { ...opt, turned: true, wide, layout: null }); if (r2.items.some(it => !opt.isValid || opt.isValid(it.code))) return r2; } out.warn.push('Không thấy bảng hàng. Hãy chụp thẳng, đủ sáng, thấy rõ các đường kẻ của bảng.'); return out; }
    const n = tbl[0].xs.length - 1;
    if (col.code == null) col.code = n >= 8 ? 1 : (col.desc != null ? col.desc - 1 : 0);
    if (col.desc == null) col.desc = col.code + 1;
    if (col.unit == null) col.unit = col.desc + 1;
    if (col.qty == null) col.qty = col.unit + 1;
    let digitH = 0;
    const cellImg = (r, c) => { const x0 = r.xs[c], x1 = r.xs[c + 1]; return PL.crop(R, x0 + 2, r.y0 + 2, x1 - x0 - 4, r.y1 - r.y0 - 4); };
    const prepCell = (r, c, clean, wl, dhOverride) => {
      if (c == null || c < 0 || c + 1 >= r.xs.length) return { skip: { text: '', confidence: 0 } };
      const isQty = wl !== '0123456789';
      const cx0 = (c === 0 && r.vl) ? 0 : isQty ? r.xs[c] + 3 : r.xs[c] - 4, cx1 = (c + 2 === r.xs.length && r.vr) ? R.width : r.xs[c + 1] + (isQty ? 1 : 4), cw0 = cx1 - cx0;
      let im = clean ? (hiM > 1 ? PL.cellHi(G0, kG, a2, G.width, G.height, cx0, r.y0 + 2, cw0, r.y1 - r.y0 - 4, hiM) : PL.crop(R, cx0, r.y0 + 2, cw0, r.y1 - r.y0 - 4)) : cellImg(r, c);
      if (!im) return { skip: { text: '', confidence: 0 } };
      const digits = !!wl && /^[0-9.,]+$/.test(wl);
      if (!clean) return { im, digits, wl };
      const dh = dhOverride || digitH;
      im = PL.cleanCell(im, { l: r.vl && c === 0, r: r.vr && c + 2 === r.xs.length, minH: isQty && dh ? dh * 0.6 : 0, ez: Math.round(7 * hiM), pen: isQty });
      if (!im) return { skip: { text: '', confidence: 100, empty: true } };
      const medH = im.medH || im.inkH;
      if (wl === '0123456789' && !digitH) digitH = medH;
      const lost = !!im.lost, one = wl !== '0123456789' && !lost && PL.looksLikeOne(im, dh);
      return { im, digits, wl, lost, one, medH };
    };
    const runPrep = async (p, psm, tgt) => {
      if (p.skip) return p.skip;
      const im = p.im.inkH ? PL.scale(p.im, Math.min(4, Math.max(0.3, (tgt || 30) / p.im.inkH))) : p.im;
      const res = await ocr(im, { psm, wl: p.wl, digits: p.digits });
      const t = (res.text || '').replace(/\s/g, '');
      if (p.one && (t === '' || t === '1' || res.confidence < 60)) return { text: '1', confidence: Math.max(res.confidence, t === '1' ? 95 : 85) };
      return p.lost ? { ...res, confidence: Math.min(res.confidence || 0, 40), lost: true } : res;
    };
    const read = async (r, c, psm, wl, clean, tgt, dh) => runPrep(prepCell(r, c, clean, wl, dh), psm, tgt);
    const tmpl = tbl[0].xs;
    const norm6 = t => { const d = (t || '').replace(/\D/g, ''); return d.length > codeLen ? d.slice(-codeLen) : d; };
    const fill = (d, r) => { if (!(col.code === 0 && r.vl && opt.isValid) || d.length >= codeLen || d.length < 4) return d; const m = ['1', '10'].map(p => p + d).filter(c => c.length === codeLen && opt.isValid(c)); return m.length === 1 ? m[0] : d; };
    // chuẩn bị trước kích thước chữ số từng dòng để có thể chạy song song trên 2 worker
    const preps = [];
    for (let i = start; i < tbl.length; i++) {
      const r = tbl[i], cp = prepCell(r, col.code, true, '0123456789');
      const rowDH = cp.medH || digitH;
      const qp = prepCell(r, col.qty, true, '0123456789.,', rowDH);
      preps.push({ r, idx: i + 1 - start, cp, qp, rowDH });
    }
    await step('Đọc ' + preps.length + ' dòng hàng');
    const rowResults = await Promise.all(preps.map(async ({ r, idx, cp, qp, rowDH }) => {
      const cd = await runPrep(cp, '7');
      const d1 = fill(norm6(cd.text), r);
      if (d1.length < codeLen - 1) {
        const qt0 = await runPrep(qp, '7'), q0 = qt0.empty ? null : PL.toInt(qt0.text);
        if (d1.length || (q0 != null && q0 > 0)) {
          return { warn: 'Dòng ' + idx + ': mã hàng không rõ' + (d1 ? ' (' + d1 + ')' : ''),
            it: { code: '', alt: '', codeOk: false, codeConf: 0, qty: q0 && q0 > 0 ? q0 : null, qtyOk: false, qtyConf: Math.round(qt0.confidence || 0), name: '', unit: '', same: false,
              note: 'Không đọc được mã hàng dòng này' + (d1 ? ' (chỉ thấy ' + d1 + ')' : '') + ', hãy so với ảnh và nhập tay' } };
        }
        return null;
      }
      const [cd2, qtInit] = await Promise.all([runPrep(cp, '6', 36), runPrep(qp, '7')]);
      const d2 = fill(norm6(cd2.text), r);
      const agree = d1 === d2 && d1.length === codeLen;
      let code = d1, alt = '';
      if (!agree) { if (d2.length === codeLen && (d1.length !== codeLen || cd2.confidence > cd.confidence)) { code = d2; alt = d1; } else alt = d2; }
      let qt = qtInit, q = qt.empty ? null : PL.toInt(qt.text), qOk = q != null && q > 0 && (qt.confidence || 0) >= 70;
      if (!qOk && !qt.empty) {
        const qt2 = await read(r, col.qty, '6', '0123456789.,', true, 36, rowDH), q2 = PL.toInt(qt2.text);
        if (q != null && q2 === q && q > 0 && !qt.lost && !qt2.lost) qOk = true;
        else if (q == null && q2 != null && q2 > 0 && (qt2.confidence || 0) >= 70 && !qt2.lost) { q = q2; qt = qt2; qOk = true; }
      }
      const it = { code, same: d1 === d2, alt: alt && alt !== code ? alt : '', codeConf: Math.round(Math.max(cd.confidence, cd2.confidence || 0)), codeOk: agree || (code.length === codeLen && d1 === d2),
        qty: q, qtyConf: Math.round(qt.confidence || 0), qtyOk: qOk, name: '', unit: '' };
      const needName = !opt.noName && (!!opt.alwaysName || !known.has(code) || !agree), needUnit = !opt.noName && (opt.knownUnit ? !opt.knownUnit.has(code) : needName);
      return { it, later: (needName || needUnit) ? [it, r, needName, needUnit] : null };
    }));
    const later = [];
    for (const res of rowResults) {
      if (!res) continue;
      if (res.warn) out.warn.push(res.warn);
      out.items.push(res.it);
      if (res.later) later.push(res.later);
    }
    await step(opt.readVAT || opt.readSO ? 'Đọc số phiếu' : 'Đọc tên hàng');
    const namesP = (async () => { for (const [it, r, nn, nu] of later) {
      if (nn) it.name = ((await read(r, col.desc, '6', '')).text || '').replace(/\s+/g, ' ').trim();
      if (nu) it.unit = ((await read(r, col.unit, '6', '')).text || '').replace(/\s+/g, '').trim();
    } })();
    [out.so] = await Promise.all([soP, namesP]);
    // không có mã nào hợp lệ (đọc nhầm bảng thông tin, ảnh ngược đầu hoặc nghiêng nhiều): thử nắn rộng hơn và xoay ảnh
    const nValid = out.items.filter(it => !opt.isValid || opt.isValid(it.code)).length;
    if (!nValid && !opt.turned) {
      for (const [d, wide] of [[0, true], [2, false], [1, false], [-1, false]]) {
        const r2 = await PL.readInvoice(d ? PL.rot90(G0, d) : G0, ocr, { ...opt, turned: true, wide, layout: null });
        if (r2.items.some(it => !opt.isValid || opt.isValid(it.code))) return r2;
      }
      if (opt.isValid) { out.items = []; out.warn.unshift('Không đọc được mã hàng nào có trong danh mục. Hãy chụp lại thẳng, đúng chiều phiếu, thấy rõ bảng hàng.'); }
    }
    out.R = R; out.tableBox = { x0: tmpl[0], x1: tmpl[tmpl.length - 1], y0: tbl[0].y0, y1: tbl[tbl.length - 1].y1 };
    return out;
  };

  // ---------- Đọc theo 3 vùng (khung canh trên camera): Số HĐ VAT, cột Mã hàng, cột Số lượng ----------
  // Bố cục chuẩn theo ảnh phiếu thật (khung hình dọc 3:4, toạ độ 0..1 theo chiều ngang/dọc ảnh)
  PL.ZONES = { vat: [0.22, 0.27, 0.78, 0.33], code: [0.04, 0.44, 0.28, 0.80], qty: [0.80, 0.44, 0.98, 0.80] };
  // Đổi bố cục 3:4 sang khung hình có tỉ lệ cao/rộng khác (giữ đúng tỉ lệ tờ phiếu, canh giữa theo chiều dọc)
  PL.zonesFor = function (aspect) {
    const out = {}; for (const k in PL.ZONES) { const [x0, y0, x1, y1] = PL.ZONES[k], f = y => (y * 4 / 3 - 2 / 3 + aspect / 2) / aspect; out[k] = [x0, f(y0), x1, f(y1)]; }
    return out;
  };
  // Tiền xử lý một vùng: cắt từ ảnh gốc → phóng 2x (theo cỡ chuẩn 1280) → xám → nhị phân hoá thích nghi (khử bóng) → xoá đường kẻ bảng
  // Trả ảnh đen trắng (0 = mực, 255 = nền) cùng vị trí các đường kẻ dọc/ngang đã xoá
  PL.zonePrep = function (G0, rect, vRun) {
    const k = 2 * 1280 / Math.max(G0.width, G0.height), x0 = Math.max(0, Math.round(rect[0])), y0 = Math.max(0, Math.round(rect[1]));
    const x1 = Math.min(G0.width, Math.round(rect[2])), y1 = Math.min(G0.height, Math.round(rect[3])); if (x1 - x0 < 8 || y1 - y0 < 8) return null;
    const C = PL.scale(PL.crop(G0, x0, y0, x1 - x0, y1 - y0), k), { width: w, height: h } = C;
    const ink = PL.adaptiveBin(C, 18).b;
    // nền phải đủ sáng: bỏ chấm lẻ ở vùng tối đều (bóng, mép giấy)
    const t = PL.otsu(C.g); for (let i = 0; i < ink.length; i++) if (C.g[i] > t + 25) ink[i] = 0;
    const erase = new Uint8Array(w * h), vx = [], hy = [];
    // đường kẻ: hàng/cột có trên 80% điểm đen, hoặc đoạn đen gần như liền mạch dài hơn hẳn chữ số
    // (ở cỡ chuẩn chữ số cao ~30 điểm: dọc ≥ 90, ngang ≥ 130; cho phép đứt 3 điểm và lệch 1 điểm vì ảnh chụp hơi nghiêng)
    const LV = Math.max(90, h * vRun), LH = Math.max(130, Math.min(w * 0.5, 260)), at = (x, y) => ink[y * w + x];
    for (let x = 0; x < w; x++) { let st = -1, gap = 0, c = 0;
      for (let y = 0; y <= h; y++) { const on = y < h && (at(x, y) || (x > 0 && at(x - 1, y)) || (x < w - 1 && at(x + 1, y)));
        if (on) { if (st < 0) st = y; gap = 0; c++; } else if (st >= 0 && ++gap > 3 || y === h) { if (st >= 0) { const e = y - gap; if (e - st >= LV) { vx.push(x); for (let yy = st; yy <= Math.min(h - 1, e); yy++) for (let xx = Math.max(0, x - 2); xx <= Math.min(w - 1, x + 2); xx++) erase[yy * w + xx] = 1; } } st = -1; gap = 0; } }
      if (c > h * 0.8) { vx.push(x); for (let y = 0; y < h; y++) erase[y * w + x] = 1; } }
    for (let y = 0; y < h; y++) { let st = -1, gap = 0, c = 0;
      for (let x = 0; x <= w; x++) { const on = x < w && (at(x, y) || (y > 0 && at(x, y - 1)) || (y < h - 1 && at(x, y + 1)));
        if (on) { if (st < 0) st = x; gap = 0; c++; } else if (st >= 0 && ++gap > 3 || x === w) { if (st >= 0) { const e = x - gap; if (e - st >= LH) { hy.push(y); for (let xx = st; xx <= Math.min(w - 1, e); xx++) for (let yy = Math.max(0, y - 2); yy <= Math.min(h - 1, y + 2); yy++) erase[yy * w + xx] = 1; } } st = -1; gap = 0; } }
      if (c > w * 0.8) { hy.push(y); for (let x = 0; x < w; x++) erase[y * w + x] = 1; } }
    // xoá luôn viền 1 điểm quanh đường kẻ (răng cưa)
    const g = new Uint8Array(w * h).fill(255);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!ink[i]) continue; let e = erase[i];
      if (!e) e = (x > 0 && erase[i - 1]) || (x < w - 1 && erase[i + 1]) || (y > 0 && erase[i - w]) || (y < h - 1 && erase[i + w]); if (!e) g[i] = 0; }
    const grp = a => { const o = []; for (const v of a) { const l = o[o.length - 1]; if (l && v - l[1] <= 3) l[1] = v; else o.push([v, v]); } return o.map(([a, b]) => (a + b) / 2); };
    return { g, width: w, height: h, k, x0, y0, vx: grp(vx), hy: grp(hy), gray: C };
  };
  // Bắt dính theo đường kẻ dọc: giữ phần giữa hai đường kẻ có chứa tâm khung (không lấn sang cột bên cạnh)
  PL.zoneSnap = function (Z, cx) {
    const xs = [0, ...Z.vx, Z.width], c = (cx - Z.x0) * Z.k; let a = 0, b = Z.width;
    for (let i = 0; i + 1 < xs.length; i++) if (xs[i] <= c && c <= xs[i + 1]) { a = xs[i]; b = xs[i + 1]; }
    a = Math.max(0, Math.round(a + (a ? 3 : 0))); b = Math.min(Z.width, Math.round(b - (b < Z.width ? 3 : 0)));
    if (b - a < 20) return Z;
    const w = b - a, g = new Uint8Array(w * Z.height); for (let y = 0; y < Z.height; y++) g.set(Z.g.subarray(y * Z.width + a, y * Z.width + b), y * w);
    return { ...Z, g, width: w, x0: Z.x0 + a / Z.k, gray: PL.crop(Z.gray, a, 0, w, Z.height) };
  };
  // thêm lề trắng (Tesseract đọc tốt hơn khi chữ không sát mép)
  PL.pad = function (G, p) { const w = G.width + 2 * p, h = G.height + 2 * p, g = new Uint8Array(w * h).fill(255); for (let y = 0; y < G.height; y++) g.set(G.g.subarray(y * G.width, (y + 1) * G.width), (y + p) * w + p); return { g, width: w, height: h }; };
  // zones: toạ độ 0..1 theo ảnh G0 (khung canh lúc chụp). Trả { vat, items, good, dbg }
  PL.readZones = async function (G0, ocr, zones, opt) {
    opt = opt || {}; const W = G0.width, H = G0.height, isValid = opt.isValid || (() => true), dbg = {}, out = { vat: '', items: [], good: false, dbg, rows: 0 };
    const px = (z, mx, my) => [(z[0] - mx) * W, (z[1] - my) * H, (z[2] + mx) * W, (z[3] + my) * H];
    // --- Vùng 1: Số HĐ VAT (chữ in hoa + số, một dòng) — chạy song song trên bộ đọc riêng
    const vatTask = (async () => {
    let Zv = PL.zonePrep(G0, px(zones.vat, 0.03, 0.035), 0);
    if (Zv) { Zv = PL.zoneSnap(Zv, (zones.vat[0] + zones.vat[2]) / 2 * W); dbg.vat = Zv;
      const wl = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', cy = ((zones.vat[1] + zones.vat[3]) / 2 * H - Zv.y0) * Zv.k;
      const ys = [0, ...Zv.hy, Zv.height], bands = []; for (let i = 0; i + 1 < ys.length; i++) if (ys[i + 1] - ys[i] > 24) bands.push([ys[i], ys[i + 1]]);
      bands.sort((a, b) => Math.abs((a[0] + a[1]) / 2 - cy) - Math.abs((b[0] + b[1]) / 2 - cy));
      let first = '';
      for (const [a, b] of bands.slice(0, opt.wide ? 10 : 4)) {
        const band = PL.crop(Zv, 0, Math.round(a + 2), Zv.width, Math.round(b - a - 4)); if (!band) continue;
        const got = [], gb = PL.crop(Zv.gray, 0, Math.round(a + 2), Zv.width, Math.round(b - a - 4));
        // 4 lần đọc: ảnh đen trắng + ảnh xám ở 3 cỡ; cần ≥ 3 lần trùng nhau mới chắc
        for (const im of [PL.pad(band, 16), gb, PL.scale(gb, 0.7), PL.scale(gb, 0.5)]) {
          if (!im) continue; const v = PL.vatIn(((await ocr(im, { psm: '7', wl, so: true })).text || ''));
          if (!v) { if (!got.length) break; continue; } got.push(v.slice(0, 14));
          if (got.filter(x => x === got[got.length - 1]).length >= 3) break; }
        if (!got.length) continue;
        const cnt = {}; for (const v of got) cnt[v] = (cnt[v] || 0) + 1; const best = Object.keys(cnt).sort((x, y) => cnt[y] - cnt[x])[0];
        if (cnt[best] >= 3) { out.vat = best; out.vatOk = true; break; } if (!first) first = best;
      }
      if (!out.vat && first) out.vat = first;
    }
    })().catch(() => {});
    // --- Vùng 2, 3: cột Mã hàng và cột Số lượng (chỉ số, đọc cả khối rồi tách từng dòng)
    try {
      let Zc = PL.zonePrep(G0, px(zones.code, 0.04, 0.03), 0), Zq = PL.zonePrep(G0, px(zones.qty, 0.04, 0.03), 0);
      if (!Zc || !Zq) return out;
      Zc = PL.zoneSnap(Zc, (zones.code[0] + zones.code[2]) / 2 * W); Zq = PL.zoneSnap(Zq, (zones.qty[0] + zones.qty[2]) / 2 * W); dbg.code = Zc; dbg.qty = Zq;
      const P = 20, linesOf = async (Z, psm, sc) => { const im = PL.pad(sc === 1 ? Z : PL.scale(Z, sc), P), r = await ocr(im, { psm, wl: '0123456789', digits: true, lines: true });
        return (r.lines || []).map(l => ({ t: (l.text || '').replace(/\D/g, ''), cy: Z.y0 + ((l.bbox.y0 + l.bbox.y1) / 2 - P) / sc / Z.k, h: (l.bbox.y1 - l.bbox.y0) / sc / Z.k, conf: l.confidence || 0 })).filter(l => l.t); };
      const codeOf = t => { if (t.length > 6) t = t.slice(-6); if (t.length === 5 && isValid('1' + t)) t = '1' + t; return t.length === 6 ? t : ''; };
      const c1 = await linesOf(Zc, '6', 1);
      const codes = c1.map(l => ({ ...l, c: codeOf(l.t) })).filter(l => l.c);
      let q1 = [];
      if (codes.length) {
        const hm = Math.max(...codes.map(l => l.h)), ya = Math.max(Zq.y0, Math.min(...codes.map(l => l.cy)) - hm * 2), yb = Math.min(Zq.y0 + Zq.height / Zq.k, Math.max(...codes.map(l => l.cy)) + hm * 2);
        const a = Math.round((ya - Zq.y0) * Zq.k), bb = Math.round((yb - Zq.y0) * Zq.k), zc = PL.crop(Zq, 0, a, Zq.width, bb - a);
        const Zq2 = zc ? { ...Zq, ...zc, y0: Zq.y0 + a / Zq.k } : Zq;
        q1 = await linesOf(Zq2, '6', 1);
      }
      const near = (L, y, tol) => { let b = null; for (const l of L) if (Math.abs(l.cy - y) < tol && (!b || Math.abs(l.cy - y) < Math.abs(b.cy - y))) b = l; return b; };
      // đọc lại từng ô một cách độc lập: cắt ô từ ảnh xám gốc ngang hàng với dòng, làm sạch riêng ô (ngưỡng Otsu của chính ô, bỏ vệt dính mép, bỏ nét bút)
      const cellRead = async (Z, l, isQty) => {
        const y0 = Math.max(0, Math.round(l.cy - l.h * 1.1)), hh = Math.min(Math.round(l.h * 2.2), G0.height - y0);
        let cell = PL.crop(G0, Math.round(Z.x0), y0, Math.round(Z.width / Z.k), hh); if (!cell) return null;
        cell = PL.cleanCell(PL.scale(cell, Z.k), { ez: 6, pen: isQty, minH: isQty ? l.h * Z.k * 0.6 : 0 }); if (!cell) return { t: '', empty: true };
        if (cell.lost) return { t: '', lost: true };
        const r = await ocr(PL.scale(cell, Math.min(4, Math.max(0.3, 30 / cell.inkH))), { psm: '7', wl: '0123456789', digits: true });
        return { t: (r.text || '').replace(/\D/g, ''), one: isQty && PL.looksLikeOne(cell, l.h * Z.k) };
      };
      out.items = await Promise.all(codes.map(async l => {
        const tol = Math.max(l.h * 0.8, 6 / Math.max(Zc.k, 0.01));
        const [cr, qr] = await Promise.all([cellRead(Zc, l, false), cellRead(Zq, l, true)]);
        const cc = cr ? codeOf(cr.t) : '';
        // mã: khối vùng và ô riêng phải ra cùng một mã (có trong danh mục); lệch nhau thì ưu tiên ô riêng và tô vàng
        const code = cc && isValid(cc) ? cc : l.c, alt = [l.c, cc].filter(x => x && x !== code)[0] || '';
        const codeOk = !!cc && cc === l.c && isValid(cc);
        const a = near(q1, l.cy, tol), qa = a && a.t.length <= 3 ? +a.t : null;
        const qc = qr && qr.t && qr.t.length <= 3 ? +qr.t : null;
        let qty = qc || qa || null, qOk = false;
        if (qr && !qr.lost) {
          if (qc && qc > 0 && qc === qa) { qty = qc; qOk = true; }                     // hai cách độc lập khớp nhau
          else if (qr.one && (!qr.t || qr.t === '1') && (qa === 1 || !qa)) { qty = 1; qOk = true; }   // một nét "1" đứng riêng
        }
        return { code, alt, codeOk, codeConf: Math.round(l.conf), qty, qtyOk: qOk, qtyConf: Math.round(a ? a.conf : 0), name: '', unit: '', same: codeOk, zone: true, cy: l.cy, h: l.h };
      }));
      // đếm số dòng có chữ trong cột mã (giữa hai đường kẻ ngang): ô cao cỡ một dòng hàng, nằm từ mã đầu tiên trở xuống, có chữ mà không ra mã → sót dòng
      const ys = [0, ...Zc.hy, Zc.height - 1].map(y => Zc.y0 + y / Zc.k), lh = out.items.length ? out.items.map(it => it.h || 0).sort((p, q) => p - q)[0] : 0; let missing = ys.length < 3 || !out.items.length;
      const firstY = out.items.length ? Math.min(...out.items.map(it => it.cy)) : 0;
      const inkOf = i => { const a = Math.round((ys[i] - Zc.y0) * Zc.k) + 3, b = Math.round((ys[i + 1] - Zc.y0) * Zc.k) - 3; if (b - a < 12) return 0;
        let ink = 0; for (let y = a; y < b; y++) for (let x = 0; x < Zc.width; x++) if (!Zc.g[y * Zc.width + x]) ink++; return ink >= (b - a) * 2 ? ink : 0; };
      const hasCode = i => out.items.some(it => it.cy > ys[i] && it.cy < ys[i + 1]);
      let i0 = ys.findIndex((y, i) => i + 1 < ys.length && y < firstY && firstY < ys[i + 1]); if (i0 < 0) i0 = ys.length;
      // đi xuống từ dòng có mã đầu tiên tới hết bảng (gặp khoảng trống cao): ô có chữ mà không ra mã → sót dòng
      for (let i = i0; i + 1 < ys.length; i++) {
        if (ys[i + 1] - ys[i] > lh * 4.5) break;
        if (!inkOf(i)) continue; out.rows++;
        if (!hasCode(i)) missing = true;
      }
      // đi ngược lên: các ô có chữ phía trên mã đầu tiên. Ô trên cùng phải đúng là tiêu đề "Mã hàng"; ô khác có chữ → dòng hàng bị sót
      const up = []; for (let i = i0 - 1; i >= 0; i--) { if (ys[i + 1] - ys[i] > lh * 4.5) break; if (inkOf(i)) up.push(i); }
      if (up.length) {
        if (up.length > 1) missing = true;
        const i = up[up.length - 1], a = Math.round((ys[i] - Zc.y0) * Zc.k) + 3, b = Math.round((ys[i + 1] - Zc.y0) * Zc.k) - 3, im = PL.crop(Zc, 0, a, Zc.width, b - a);
        const t = im ? ((await ocr(PL.pad(im, 16), { psm: '6', wl: '', eng: true })).text || '') : '';
        if (!/h[aàáâ]n?g|M[aãà]\s|M[aã]h/i.test(t)) missing = true;
      }
      out.missing = missing || out.rows < out.items.length;
    } finally {
      await vatTask;
    }
    out.good = !!out.vatOk && out.items.length > 0 && !out.missing && out.items.every(it => it.codeOk && it.qtyOk);
    return out;
  };

  // ---------- Quét phiếu: tìm tờ giấy, nắn thẳng, làm đều sáng, đo độ nét ----------
  // Thu nhỏ theo trung bình vùng (khử răng cưa)
  PL.shrink = function (G, maxDim) {
    const k = Math.max(1, Math.ceil(Math.max(G.width, G.height) / maxDim)), w = Math.floor(G.width / k), h = Math.floor(G.height / k), g = new Uint8Array(w * h), kk = k * k;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let j = 0; j < k; j++) { const o = (y * k + j) * G.width + x * k; for (let i = 0; i < k; i++) s += G.g[o + i]; } g[y * w + x] = s / kk; }
    return { g, width: w, height: h, k };
  };
  // Tìm 4 góc tờ phiếu khi cả tờ nằm trọn trong ảnh trên nền tối hơn. Không chắc chắn thì trả null (giữ nguyên ảnh).
  PL.findDoc = function (G) {
    const S = PL.shrink(G, 360), { width: w, height: h } = S, n = w * h, t0 = PL.otsu(S.g);
    let lo = 0, hi = 0, cl = 0, ch = 0; for (const v of S.g) if (v > t0) { hi += v; ch++; } else { lo += v; cl++; }
    if (!cl || !ch || hi / ch - lo / cl < 40) return null;              // giấy và nền không khác màu rõ
    const t = (t0 + lo / cl) / 2;                                        // hạ ngưỡng: phần giấy bị bóng đổ vẫn tính là giấy
    const lab = new Int32Array(n), st = []; let best = null;
    for (let i = 0; i < n; i++) {
      if (lab[i] || S.g[i] <= t) continue; const id = i + 1; lab[i] = id; st.push(i); let a = 0, bd = 0; const P = [];
      while (st.length) { const p = st.pop(), x = p % w, y = (p - x) / w; a++; P.push(p);
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) bd++;
        if (x > 0 && !lab[p - 1] && S.g[p - 1] > t) { lab[p - 1] = id; st.push(p - 1); } if (x < w - 1 && !lab[p + 1] && S.g[p + 1] > t) { lab[p + 1] = id; st.push(p + 1); }
        if (y > 0 && !lab[p - w] && S.g[p - w] > t) { lab[p - w] = id; st.push(p - w); } if (y < h - 1 && !lab[p + w] && S.g[p + w] > t) { lab[p + w] = id; st.push(p + w); } }
      if (!best || a > best.a) best = { a, bd, P };
    }
    if (!best || best.a < n * 0.18 || best.a > n * 0.95) return null;
    // diện tích đã lấp kín lỗ (chữ, đường kẻ) theo từng hàng
    const rl = new Int32Array(h).fill(w), rr = new Int32Array(h).fill(-1);
    for (const p of best.P) { const x = p % w, y = (p - x) / w; if (x < rl[y]) rl[y] = x; if (x > rr[y]) rr[y] = x; }
    let fa = 0; for (let y = 0; y < h; y++) if (rr[y] >= 0) fa += rr[y] - rl[y] + 1;
    if (best.bd > (w + h) * 2 * 0.03) return null;                         // tờ giấy chạm mép ảnh: bị cắt, không nắn
    let tl, tr, br, bl, a1 = 1e9, a2 = -1e9, a3 = -1e9, a4 = 1e9;
    for (const p of best.P) { const x = p % w, y = (p - x) / w;
      if (x + y < a1) { a1 = x + y; tl = [x, y]; } if (x + y > a2) { a2 = x + y; br = [x, y]; } if (x - y > a3) { a3 = x - y; tr = [x, y]; } if (x - y < a4) { a4 = x - y; bl = [x, y]; } }
    const Q = [tl, tr, br, bl], area = Math.abs(Q.reduce((s, q, i) => { const r = Q[(i + 1) % 4]; return s + q[0] * r[1] - r[0] * q[1]; }, 0)) / 2;
    if (area < fa * 0.92 || area > fa * 1.06) return null;            // không phải hình tứ giác (giấy cong, bị che)
    const md = Math.min(w, h) * 0.3;
    for (let i = 0; i < 4; i++) { const A = Q[(i + 3) % 4], B = Q[i], C = Q[(i + 1) % 4], u = [A[0] - B[0], A[1] - B[1]], v = [C[0] - B[0], C[1] - B[1]];
      const lu = Math.hypot(...u), lv = Math.hypot(...v); if (lv < md) return null;
      const ang = Math.acos((u[0] * v[0] + u[1] * v[1]) / (lu * lv)) * 180 / Math.PI; if (ang < 60 || ang > 120) return null; }
    // tinh chỉnh: kẻ đường thẳng theo từng cạnh giấy (bỏ hai đầu cạnh và các điểm lệch), góc = giao điểm hai cạnh
    const tt = new Int32Array(w).fill(h), bb = new Int32Array(w).fill(-1);
    for (const p of best.P) { const x = p % w, y = (p - x) / w; if (y < tt[x]) tt[x] = y; if (y > bb[x]) bb[x] = y; }
    const fit = (pts) => { let P = pts; const all = pts; for (let it = 0; it < 3; it++) { if (P.length < 8) return null; let sa = 0, sb = 0, saa = 0, sab = 0; for (const [a, b] of P) { sa += a; sb += b; saa += a * a; sab += a * b; }
        const m = P.length, den = m * saa - sa * sa; if (!den) return null; const k = (m * sab - sa * sb) / den, c = (sb - k * sa) / m;
        const res = P.map(([a, b]) => Math.abs(b - (k * a + c))).sort((x, y) => x - y), lim = Math.max(1.2, res[Math.floor(res.length * 0.7)] * 1.5); P = P.filter(([a, b]) => Math.abs(b - (k * a + c)) <= lim);
        if (it === 2) { const ok = all.filter(([a, b]) => Math.abs(b - (k * a + c)) <= 2).length; return ok >= all.length * 0.75 ? [k, c] : null; } } };   // cạnh không thẳng (bóng che, giấy cong) → không nắn
    const side = (from, to, get) => { const out = [], a0 = Math.min(from, to), a1 = Math.max(from, to), cut = (a1 - a0) * 0.15; for (let a = Math.ceil(a0 + cut); a <= a1 - cut; a++) { const b = get(a); if (b != null) out.push([a, b]); } return fit(out); };
    const L = side(tl[1], bl[1], y => rr[y] >= 0 ? rl[y] : null), R2 = side(tr[1], br[1], y => rr[y] >= 0 ? rr[y] : null);   // x = k·y + c
    const T = side(tl[0], tr[0], x => bb[x] >= 0 ? tt[x] : null), B2 = side(bl[0], br[0], x => bb[x] >= 0 ? bb[x] : null);   // y = k·x + c
    if (L && R2 && T && B2) { const X = (V, H) => { const x = (V[0] * H[1] + V[1]) / (1 - V[0] * H[0]); return [x, H[0] * x + H[1]]; };
      const Q2 = [X(L, T), X(R2, T), X(R2, B2), X(L, B2)];
      if (Q2.every((q, i) => Math.hypot(q[0] - Q[i][0], q[1] - Q[i][1]) < Math.min(w, h) * 0.08)) for (let i = 0; i < 4; i++) Q[i] = Q2[i]; else return null; }
    else return null;
    // co vào trong 1,5% để không lẫn viền nền tối
    const cx = Q.reduce((s, q) => s + q[0], 0) / 4, cy = Q.reduce((s, q) => s + q[1], 0) / 4, k = S.k;
    return Q.map(q => [((q[0] + (cx - q[0]) * 0.015) + 0.5) * k, ((q[1] + (cy - q[1]) * 0.015) + 0.5) * k]);
  };
  // Nắn tứ giác về hình chữ nhật (biến đổi phối cảnh)
  PL.warpDoc = function (G, Q, maxDim) {
    const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    let W = Math.max(d(Q[0], Q[1]), d(Q[3], Q[2])), H = Math.max(d(Q[0], Q[3]), d(Q[1], Q[2]));
    const f = Math.min(1, (maxDim || 2400) / Math.max(W, H)); W = Math.round(W * f); H = Math.round(H * f);
    // ma trận đồng nhất ánh xạ (u,v) của ảnh ra → (x,y) của ảnh gốc
    const src = [[0, 0], [W - 1, 0], [W - 1, H - 1], [0, H - 1]], A = [], bv = [];
    for (let i = 0; i < 4; i++) { const [u, v] = src[i], [x, y] = Q[i]; A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); bv.push(x); A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); bv.push(y); }
    for (let c = 0; c < 8; c++) { let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; [A[c], A[p]] = [A[p], A[c]]; [bv[c], bv[p]] = [bv[p], bv[c]];
      for (let r = 0; r < 8; r++) if (r !== c) { const m = A[r][c] / A[c][c]; for (let k = c; k < 8; k++) A[r][k] -= m * A[c][k]; bv[r] -= m * bv[c]; } }
    const M = bv.map((v, i) => v / A[i][i]), g = new Uint8Array(W * H), GW = G.width, GH = G.height;
    for (let v = 0; v < H; v++) for (let u = 0; u < W; u++) {
      const z = M[6] * u + M[7] * v + 1, x = (M[0] * u + M[1] * v + M[2]) / z, y = (M[3] * u + M[4] * v + M[5]) / z;
      const x0 = Math.min(GW - 2, Math.max(0, Math.floor(x))), y0 = Math.min(GH - 2, Math.max(0, Math.floor(y))), fx = Math.min(1, Math.max(0, x - x0)), fy = Math.min(1, Math.max(0, y - y0)), o = y0 * GW + x0;
      g[v * W + u] = (G.g[o] * (1 - fx) + G.g[o + 1] * fx) * (1 - fy) + (G.g[o + GW] * (1 - fx) + G.g[o + GW + 1] * fx) * fy;
    }
    return { g, width: W, height: H };
  };
  // Làm đều sáng: chia cho độ sáng nền giấy ước lượng tại chỗ (xoá bóng đổ, giấy ngả màu)
  PL.flatten = function (G) {
    const { width: w, height: h } = G, k = Math.max(8, Math.round(Math.max(w, h) / 60)), bw = Math.ceil(w / k), bh = Math.ceil(h / k), B = new Float32Array(bw * bh);
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) { const hist = new Uint32Array(256); let c = 0;
      for (let y = by * k; y < Math.min(h, by * k + k); y += 2) for (let x = bx * k; x < Math.min(w, bx * k + k); x += 2) { hist[G.g[y * w + x]]++; c++; }
      let a = 0, v = 255; for (; v > 0; v--) { a += hist[v]; if (a >= c * 0.2) break; } B[by * bw + bx] = v; }   // mức sáng của 20% điểm sáng nhất ≈ màu giấy
    // làm mượt lưới nền (lấy trung bình 3×3, hai lần)
    for (let it = 0; it < 2; it++) { const T = Float32Array.from(B); for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { let s = 0, c = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const X = x + i, Y = y + j; if (X >= 0 && Y >= 0 && X < bw && Y < bh) { s += T[Y * bw + X]; c++; } } B[y * bw + x] = s / c; } }
    const g = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) { const sy = Math.min(bh - 1, Math.max(0, y / k - 0.5)), y0 = Math.floor(sy), y1 = Math.min(bh - 1, y0 + 1), fy = sy - y0;
      for (let x = 0; x < w; x++) { const sx = Math.min(bw - 1, Math.max(0, x / k - 0.5)), x0 = Math.floor(sx), x1 = Math.min(bw - 1, x0 + 1), fx = sx - x0;
        const bg = (B[y0 * bw + x0] * (1 - fx) + B[y0 * bw + x1] * fx) * (1 - fy) + (B[y1 * bw + x0] * (1 - fx) + B[y1 * bw + x1] * fx) * fy;
        g[y * w + x] = Math.min(255, G.g[y * w + x] * 240 / Math.max(bg, 40)); } }
    return { g, width: w, height: h };
  };
  // Độ nét: trung bình độ chênh sáng ở các cạnh chữ (đo ở cỡ chuẩn 900 điểm), ảnh mờ cho số nhỏ
  PL.sharpness = function (G) {
    const S = PL.scale(G, Math.min(1, 900 / Math.max(G.width, G.height))), { width: w, height: h } = S, v = [];
    for (let y = 1; y < h - 1; y += 1) for (let x = 1; x < w - 1; x += 1) { const i = y * w + x, l = 4 * S.g[i] - S.g[i - 1] - S.g[i + 1] - S.g[i - w] - S.g[i + w]; v.push(Math.abs(l)); }
    v.sort((a, b) => b - a); const top = v.slice(0, Math.max(1, Math.floor(v.length * 0.01)));
    return top.reduce((a, b) => a + b, 0) / top.length;
  };
  // Chuẩn bị ảnh trước khi đọc: nắn tờ phiếu nếu thấy đủ 4 góc (làm đều sáng đã thử: làm đọc sai, không dùng)
  PL.prepScan = function (G, maxDim) {
    const Q = PL.findDoc(G); let out = G, warped = false;
    if (Q) { out = PL.warpDoc(G, Q, maxDim || 2400); warped = true; } else out = PL.scale(G, Math.min(1, (maxDim || 2400) / Math.max(G.width, G.height)));
    return { G: out, warped, quad: Q };
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = PL; else root.PL = PL;
})(typeof window !== 'undefined' ? window : globalThis);
