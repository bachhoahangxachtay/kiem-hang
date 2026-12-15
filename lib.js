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
  PL.otsu = function (g) {
    const hist = new Array(256).fill(0); for (const v of g) hist[v]++;
    let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sB = 0, wB = 0, best = 0, t = 128;
    for (let i = 0; i < 256; i++) {
      wB += hist[i]; if (!wB) continue; const wF = g.length - wB; if (!wF) break;
      sB += i * hist[i]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF);
      if (v > best) { best = v; t = i; }
    }
    return t;
  };
  // Nhị phân hoá ô số lượng, xoá đường kẻ bảng, thêm lề trắng. Trả null nếu ô trống.
  PL.cleanCell = function (G, side) {
    side = side || {};
    // bỏ qua phần trắng tinh (ngoài mép ảnh) khi tính ngưỡng sáng/tối
    const real = G.g.filter(v => v < 255); if (real.length < G.g.length * 0.2) return null;
    let mn = 255, mx = 0; for (const v of real) { if (v < mn) mn = v; if (v > mx) mx = v; }
    if (mx - mn < 50) return null;
    const t = PL.otsu(real), { width: w, height: h } = G;
    const b = new Uint8Array(w * h); for (let i = 0; i < b.length; i++) b[i] = G.g[i] <= t ? 1 : 0;
    // đường kẻ dọc / ngang
    // chỉ xoá các đoạn mực dài liền mạch (nét đường kẻ), giữ lại chữ số nằm sát đường kẻ
    for (let x = 0; x < w; x++) { let s = -1; for (let y = 0; y <= h; y++) { const on = y < h && b[y * w + x]; if (on && s < 0) s = y; if (!on && s >= 0) { if (y - s > h * 0.62) for (let k = s; k < y; k++) b[k * w + x] = 2; s = -1; } } }
    for (let y = 0; y < h; y++) { let s = -1; for (let x = 0; x <= w; x++) { const on = x < w && b[y * w + x] === 1; if (on && s < 0) s = x; if (!on && s >= 0) { if (x - s > w * 0.45) for (let k = s; k < x; k++) b[y * w + k] = 2; s = -1; } } }
    for (let i = 0; i < b.length; i++) if (b[i] === 2) b[i] = 0;
    // bỏ các đốm chạm mép (mảnh đường kẻ, chữ của ô bên cạnh)
    const lab = new Int32Array(w * h), keep = [0], hgt = [0]; let id = 0; const st = [];
    for (let i = 0; i < b.length; i++) {
      if (!b[i] || lab[i]) continue; id++; let edge = false, n = 0, minY = h, maxY = 0, minX = w, maxX = 0; st.push(i); lab[i] = id;
      while (st.length) {
        const p = st.pop(), x = p % w, y = (p - x) / w; n++; if (y < minY) minY = y; if (y > maxY) maxY = y; if (x < minX) minX = x; if (x > maxX) maxX = x;
        if ((x === 0 && !side.l) || y === 0 || (x === w - 1 && !side.r) || y === h - 1) edge = true;
        for (const q of [p - 1, p + 1, p - w, p + w]) if (q >= 0 && q < b.length && b[q] && !lab[q] && Math.abs((q % w) - x) <= 1) { lab[q] = id; st.push(q); }
      }
      const ch = maxY - minY + 1, cw = maxX - minX + 1; hgt[id] = ch;
      // mảnh đường kẻ dọc: cao gần bằng ô, rất mảnh → bỏ
      // mảnh đường kẻ: nét dọc rất mảnh (chữ số "1" thật có tỉ lệ ngang/cao từ 0,25 trở lên)
      keep[id] = !edge && n >= 6 && ch >= h * 0.18 && !(side.minH && ch < side.minH) && !(ch > h * 0.68 && cw < Math.max(5, w * 0.1)) && !(cw <= 3 && cw / ch < 0.12 && (!side.ez || minX < side.ez || maxX > w - 1 - side.ez));
    }
    let ink = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
    for (let i = 0; i < b.length; i++) if (b[i] && keep[lab[i]]) { ink++; const x = i % w, y = (i - x) / w; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (ink < 8) return null;
    const pad = 24, cw = x1 - x0 + 1 + pad * 2, ch = y1 - y0 + 1 + pad * 2, g = new Uint8Array(cw * ch).fill(255);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = y * w + x; if (b[i] && keep[lab[i]]) g[(y - y0 + pad) * cw + (x - x0 + pad)] = 0; }
    const comps = new Set(); for (let i = 0; i < b.length; i++) if (b[i] && keep[lab[i]]) comps.add(lab[i]);
    const hs = [...comps].map(k => hgt[k]).sort((a, c) => a - c), medH = hs.length ? hs[Math.floor(hs.length / 2)] : 0;
    return { g, width: cw, height: ch, inkH: y1 - y0 + 1, inkW: x1 - x0 + 1, nComp: comps.size, pad, medH };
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
    for (const r of raw) { const l = H.find(l => r.y - l.yb <= 2 && r.x0 < l.x1 && r.x1 > l.x0); if (l) { l.yb = r.y; l.x0 = Math.min(l.x0, r.x0); l.x1 = Math.max(l.x1, r.x1); acc(l, r); } else { const l2 = { yt: r.y, yb: r.y, x0: r.x0, x1: r.x1, sy: 0, sw: 0, sx: 0, sxx: 0, sxy: 0 }; acc(l2, r); H.push(l2); } }
    const rawV = [];
    if (B.wantV) for (let x = 0; x < w; x++) for (const [a, z] of segs(h, y => b[y * w + x], minV)) rawV.push({ x, y0: a, y1: z });
    rawV.sort((p, q) => p.x - q.x);
    for (const r of rawV) { const l = V.find(l => r.x - l.xr <= 2 && r.y0 < l.y1 && r.y1 > l.y0); if (l) { l.xr = r.x; l.y0 = Math.min(l.y0, r.y0); l.y1 = Math.max(l.y1, r.y1); } else V.push({ xl: r.x, xr: r.x, y0: r.y0, y1: r.y1 }); }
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
      const q = Math.max(3, Math.round(n * 0.15)), win = 2 + Math.round(n * 0.035);
      const cov = new Float32Array(w);
      for (let x = x0; x <= x1; x++) {
        let all = 0, top = 0, bot = 0;
        for (let y = yt; y < yb; y++) { let hit = 0; for (let k = -win; k <= win; k++) { const xx = x + k; if (xx >= 0 && xx < w && b[y * w + xx]) { hit = 1; break; } } if (hit) { all++; if (y < yt + q) top++; if (y >= yb - q) bot++; } }
        cov[x] = (top / q > 0.6 && bot / q > 0.6) ? all / n : 0;
      }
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
  PL.readVAT = async function (R, rows, yTop, ocr) {
    const above = rows.filter(r => r.y1 <= yTop + 5 && r.xs.length >= 3).sort((a, b) => b.y0 - a.y0).slice(0, 6);
    for (const r of above) {
      const cell = PL.crop(R, r.xs[1] + 3, r.y0 + 3, r.xs[2] - r.xs[1] - 6, r.y1 - r.y0 - 6); if (!cell) continue;
      // Số HĐ VAT: đúng 6 số + 8 chữ/số. Đọc ra thừa/thiếu ký tự thì đọc lại theo cách khác
      let first = null;
      for (const [psm, k] of [['7', 1], ['6', 1.35], ['13', 0.8]]) {
        const t = ((await ocr(k === 1 ? cell : PL.scale(cell, k), { psm, wl: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', so: true })).text || '').replace(/\s/g, '').toUpperCase();
        // 6 số đầu là ngày (năm-tháng-ngày), phần sau có chữ cái: loại ô "Ngày VAT" và các ô số khác
        const m = t.match(/\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[A-Z0-9]{6,10}/); if (!m || !/[A-Z]/.test(m[0].slice(6))) break;
        if (m[0].length === 14) return m[0];
        if (!first) first = m[0].slice(0, 14);
      }
      if (first) return first;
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
    const lay = opt.layout, sig = g => { const xs = g[0].xs, w = xs[xs.length - 1] - xs[0]; return xs.map(x => (x - xs[0]) / w); };
    if (lay && lay.col) for (const g of cands) { const s = sig(g); if (s.length === lay.sig.length && s.every((v, i) => Math.abs(v - lay.sig[i]) < 0.03)) { tbl = g; col = { ...lay.col }; out.cached = true; break; } }
    // bảng hàng: cột đầu (TT) rất hẹp, rồi tới Mã hàng, Diễn giải, ĐV, Số lượng — nhận theo hình dạng, không cần đủ 8 cột (ảnh bị cắt bên phải vẫn được)
    const isItemTable = g => { const xs = g[0].xs, w = xs[xs.length - 1] - xs[0], tt = xs[1] - xs[0], ma = xs[2] - xs[1];
      return xs.length >= 6 && tt < Math.max(w * 0.09, 12) && tt > 4 && ma > tt * 1.8 && (xs[3] - xs[2]) > ma; };
    if (!tbl && opt.fixedCols) { const gi = cands.find(isItemTable) || groups.find(isItemTable); if (gi) { tbl = gi; col = { code: 1, desc: 2, unit: 3, qty: 4 }; } }
    if (!tbl) for (const g of cands.slice(0, 4)) {
      await step('Đọc tiêu đề bảng');
      let c = await readHead(g[0]);
      if (!(c && (c.qty != null || c.code != null)) && g[0].xs.length >= 8) c = await readHead(g[0], '6');
      if (c && (c.qty != null || c.code != null)) { tbl = g; col = c; if (c.qty != null && c.code != null) out.layout = { sig: sig(g), col: c }; break; }
    }
    // không đọc được tiêu đề: bảng hàng của mẫu phiếu có 8 cột (TT, Mã hàng, Diễn giải, ĐV, SL, Đơn giá, CK, Thành tiền)
    if (!tbl) { const g8 = cands.find(g => g[0].xs.length >= 9); if (g8) { tbl = g8; col = {}; } }
    if (!tbl) { const g1 = groups.filter(g => g[0].xs.length >= 4).sort((x, y) => y.length - x.length)[0]; if (g1) { tbl = g1; col = {}; start = 0; } }
    if (!tbl) { await soP; if (!opt.turned) for (const [d, wide] of [[0, true], [2, false], [1, false], [-1, false]]) { const r2 = await PL.readInvoice(d ? PL.rot90(G0, d) : G0, ocr, { ...opt, turned: true, wide, layout: null }); if (r2.items.length) return r2; } out.warn.push('Không thấy bảng hàng. Hãy chụp thẳng, đủ sáng, thấy rõ các đường kẻ của bảng.'); return out; }
    const n = tbl[0].xs.length - 1;
    if (col.code == null) col.code = n >= 8 ? 1 : (col.desc != null ? col.desc - 1 : 0);
    if (col.desc == null) col.desc = col.code + 1;
    if (col.unit == null) col.unit = col.desc + 1;
    if (col.qty == null) col.qty = col.unit + 1;
    let digitH = 0;
    const cellImg = (r, c) => { const x0 = r.xs[c], x1 = r.xs[c + 1]; return PL.crop(R, x0 + 2, r.y0 + 2, x1 - x0 - 4, r.y1 - r.y0 - 4); };
    const read = async (r, c, psm, wl, clean, tgt) => {
      if (c == null || c < 0 || c + 1 >= r.xs.length) return { text: '', confidence: 0 };
      // ô mã hàng: cắt rộng sang trái (số "1" đầu nằm sát đường kẻ trái); ô số lượng (canh phải): chỉ cắt rộng sang phải, bên trái cắt gọn trong ô để không dính chữ cột ĐV
      const isQty = wl !== '0123456789';
      // cột bị cắt ở mép ảnh (biên ảo): cắt ô tới tận mép ảnh, vì đường kẻ ngang thường hết trước mép ảnh vài điểm
      const cx0 = (c === 0 && r.vl) ? 0 : isQty ? r.xs[c] + 3 : r.xs[c] - 4, cx1 = (c + 2 === r.xs.length && r.vr) ? R.width : r.xs[c + 1] + 4, cw0 = cx1 - cx0;
      let im = clean ? (hiM > 1 ? PL.cellHi(G0, kG, a2, G.width, G.height, cx0, r.y0 + 2, cw0, r.y1 - r.y0 - 4, hiM) : PL.crop(R, cx0, r.y0 + 2, cw0, r.y1 - r.y0 - 4)) : cellImg(r, c); if (!im) return { text: '', confidence: 0 };
      const digits = !!wl && /^[0-9.,]+$/.test(wl);
      if (!clean) return ocr(im, { psm, wl, digits });
      im = PL.cleanCell(im, { l: r.vl && c === 0, r: r.vr && c + 2 === r.xs.length, minH: isQty && digitH ? digitH * 0.6 : 0, ez: Math.round(7 * hiM) }); if (!im) return { text: '', confidence: 100, empty: true };
      if (wl === '0123456789') digitH = im.medH || im.inkH;
      const one = wl !== '0123456789' && PL.looksLikeOne(im, digitH);
      const res = await ocr(PL.scale(im, Math.min(4, Math.max(0.3, (tgt || 30) / im.inkH))), { psm, wl, digits });
      const t = (res.text || '').replace(/\s/g, '');
      if (one && (t === '' || t === '1' || res.confidence < 60)) return { text: '1', confidence: Math.max(res.confidence, t === '1' ? 95 : 85) };
      return res;
    };
    const tmpl = tbl[0].xs;
    const later = [];
    for (let i = start; i < tbl.length; i++) {
      const r = tbl[i];
      await step('Đọc dòng ' + (i + 1 - start));
      // mã hàng: đọc hai lần theo hai cách (cỡ chữ và chế độ khác nhau); hai lần khớp nhau mới coi là chắc
      const norm6 = t => { const d = (t || '').replace(/\D/g, ''); return d.length > codeLen ? d.slice(-codeLen) : d; };
      const cd = await read(r, col.code, '7', '0123456789', true);
      const d1 = norm6(cd.text);
      if (d1.length < codeLen - 1) { if (d1.length) out.warn.push('Dòng ' + i + ': mã hàng không rõ (' + d1 + ')'); continue; }
      const cd2 = await read(r, col.code, '6', '0123456789', true, 36), d2 = norm6(cd2.text);
      const agree = d1 === d2 && d1.length === codeLen;
      let code = d1, alt = '';
      if (!agree) { if (d2.length === codeLen && (d1.length !== codeLen || cd2.confidence > cd.confidence)) { code = d2; alt = d1; } else alt = d2; }
      // số lượng: đọc lại lần hai khi lần đầu chưa chắc
      let qt = await read(r, col.qty, '7', '0123456789.,', true);
      let q = qt.empty ? null : PL.toInt(qt.text), qOk = q != null && q > 0 && (qt.confidence || 0) >= 70;
      if (!qOk && !qt.empty) { const qt2 = await read(r, col.qty, '6', '0123456789.,', true, 36), q2 = PL.toInt(qt2.text);
        if (q != null && q2 === q && q > 0) qOk = true; else if (q == null && q2 != null && q2 > 0 && (qt2.confidence || 0) >= 70) { q = q2; qt = qt2; qOk = true; } }
      const it = { code, same: d1 === d2, alt: alt && alt !== code ? alt : '', codeConf: Math.round(Math.max(cd.confidence, cd2.confidence || 0)), codeOk: agree || (code.length === codeLen && d1 === d2),
        qty: q, qtyConf: Math.round(qt.confidence || 0), qtyOk: qOk, name: '', unit: '' };
      out.items.push(it);
      const needName = !opt.noName && (!!opt.alwaysName || !known.has(code) || !agree), needUnit = !opt.noName && (opt.knownUnit ? !opt.knownUnit.has(code) : needName);
      if (needName || needUnit) later.push([it, r, needName, needUnit]);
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

  if (typeof module !== 'undefined' && module.exports) module.exports = PL; else root.PL = PL;
})(typeof window !== 'undefined' ? window : globalThis);
