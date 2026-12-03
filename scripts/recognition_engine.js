// ============================================================================
// Pokemon Battle Log - Universal Client-Side Image Recognition Engine
// Powered by Otsu Thresholding, 680-dim Spatial Pyramid PHOG & Geometric Solidity
// Standard Coordinate Space: 2532 x 1170
// ============================================================================

class PokemonRecognitionEngine {
  constructor() {
    this.isLoaded = false;
    this.roster = [];
    this.geoFeatures = {};
    this.typeFeaturesAfter = {};
    this.typeFeaturesBefore = {};
    this.badgeFeatures = {};
    this.switchFeatures = {};
    this.iconCache = new Map();
    this.typeIconCache = new Map();
    this.cropCanvas = null;
    this.templateCanvas = null;
    this.typeCropCanvas = null;
    this.typeTemplCanvas = null;
    this.switchCropCanvas = null;
    this.switch24Canvas = null;
  }

  _getBasePath() {
    if (typeof window !== 'undefined' && window.location.pathname.includes('/test/')) {
      return '../';
    }
    return '';
  }

  async loadDictionaries() {
    if (this.isLoaded) return true;
    const base = this._getBasePath();
    const cb = `?v=${Date.now()}`;
    try {
      const [rosterRes, geoRes, typeAfterRes, typeBeforeRes, badgeRes, switchRes] = await Promise.all([
        fetch(`${base}assets/clean_roster.json${cb}`),
        fetch(`${base}assets/pokemon_geo_phog_features.json${cb}`),
        fetch(`${base}assets/type_features.json${cb}`),
        fetch(`${base}assets/type_features_before.json${cb}`),
        fetch(`${base}assets/badge_features.json${cb}`),
        fetch(`${base}assets/pokemon_switch_features.json${cb}`)
      ]);

      this.roster = await rosterRes.json();
      const rawGeo = await geoRes.json();
      const rawTypeAfter = await typeAfterRes.json();
      const rawTypeBefore = await typeBeforeRes.json();
      const rawBadge = await badgeRes.json();
      const rawSwitch = await switchRes.json();

      // Decode Base64 features to Uint8Array / Float64Array
      this.geoFeatures = {};
      for (const [key, val] of Object.entries(rawGeo)) {
        this.geoFeatures[key] = {
          phog: this._base64ToUint8(val.phog),
          extent: Number(val.extent),
          aspectRatio: Number(val.aspectRatio),
          areaRatio: Number(val.areaRatio),
          normR: Number(val.normR !== undefined ? val.normR : 0.3333),
          normG: Number(val.normG !== undefined ? val.normG : 0.3333),
          normB: Number(val.normB !== undefined ? val.normB : 0.3333),
          redRatio: Number(val.redRatio !== undefined ? val.redRatio : 0.0)
        };
      }

      this.typeFeaturesAfter = {};
      for (const [key, val] of Object.entries(rawTypeAfter)) {
        if (key !== 'stellar' && key !== 'none') {
          this.typeFeaturesAfter[key] = this._base64ToUint8(val);
        }
      }

      this.typeFeaturesBefore = {};
      for (const [key, val] of Object.entries(rawTypeBefore)) {
        if (key !== 'stellar' && key !== 'none') {
          this.typeFeaturesBefore[key] = this._base64ToUint8(val);
        }
      }

      this.badgeFeatures = {};
      for (const [key, val] of Object.entries(rawBadge)) {
        this.badgeFeatures[key] = this._base64ToUint8(val);
      }

      // Switch 1080p 24x24 Centered Features
      this.switchFeatures = {};
      for (const [key, val] of Object.entries(rawSwitch)) {
        this.switchFeatures[key] = {
          aspectRatio: Number(val.aspectRatio),
          extent: Number(val.extent),
          normR: Number(val.normR),
          normG: Number(val.normG),
          normB: Number(val.normB),
          bytes: this._base64ToUint8(val.rgb24)
        };
      }

      this.isLoaded = true;
      console.log('Pokemon Recognition Engine Dictionaries Loaded successfully! (Including Switch 1080p 24x24 Features)');
      return true;
    } catch (e) {
      console.error('Failed to load recognition dictionaries:', e);
      return false;
    }
  }

  _base64ToUint8(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  _normalizePokeName(name) {
    if (!name) return "";
    return name.split('(')[0].split('（')[0].trim();
  }

  _matchTypeTemplate(ctx, x, y, w, h, dict) {
    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = 20;
    cropCanvas.height = 20;
    const cropCtx = cropCanvas.getContext('2d', { willReadFrequently: true });
    cropCtx.imageSmoothingEnabled = true;
    cropCtx.imageSmoothingQuality = 'high';
    cropCtx.drawImage(ctx.canvas, x, y, w, h, 0, 0, 20, 20);

    const imgData = cropCtx.getImageData(0, 0, 20, 20).data;
    let rSum = 0, gSum = 0, bSum = 0;
    for (let i = 0; i < 1600; i += 4) {
      rSum += imgData[i];
      gSum += imgData[i + 1];
      bSum += imgData[i + 2];
    }
    const meanR = rSum / 400.0;
    const meanG = gSum / 400.0;
    const meanB = bSum / 400.0;

    let bestType = 'none';
    let bestScore = 999999999.0;

    for (const [tName, tb] of Object.entries(dict)) {
      let diff = 0.0;
      let tbR = 0, tbG = 0, tbB = 0;
      const isRgb = (tb.length === 1200);

      for (let p = 0; p < 400; p++) {
        const k = p * 4;   // RGBA stride in imgData
        const t = isRgb ? (p * 3) : (p * 4);   // RGB or RGBA stride in tb
        const dr = imgData[k] - tb[t];
        const dg = imgData[k + 1] - tb[t + 1];
        const db = imgData[k + 2] - tb[t + 2];
        diff += (dr * dr + dg * dg + db * db);
        tbR += tb[t];
        tbG += tb[t + 1];
        tbB += tb[t + 2];
      }
      const tbMeanR = tbR / 400.0;
      const tbMeanG = tbG / 400.0;
      const tbMeanB = tbB / 400.0;
      const dmr = meanR - tbMeanR;
      const dmg = meanG - tbMeanG;
      const dmb = meanB - tbMeanB;
      const meanDiff = (dmr * dmr + dmg * dmg + dmb * dmb);

      const totalScore = diff + (100.0 * meanDiff);

      if (totalScore < bestScore) {
        bestScore = totalScore;
        bestType = tName;
      }
    }
    return { type: bestType, score: bestScore };
  }

  _computeOtsuThreshold(diffArray) {
    const hist = new Int32Array(256);
    const total = diffArray.length;
    if (total === 0) return 35;

    for (let i = 0; i < total; i++) {
      const bin = Math.min(255, Math.max(0, Math.floor(diffArray[i])));
      hist[bin]++;
    }

    let sum = 0.0;
    for (let i = 0; i < 256; i++) sum += i * hist[i];

    let sumB = 0.0;
    let wB = 0;
    let varMax = 0.0;
    let threshold = 35;

    for (let t = 0; t < 256; t++) {
      wB += hist[t];
      if (wB === 0) continue;
      const wF = total - wB;
      if (wF === 0) break;

      sumB += t * hist[t];
      const mB = sumB / wB;
      const mF = (sum - sumB) / wF;
      const varBetween = wB * wF * (mB - mF) * (mB - mF);
      if (varBetween > varMax) {
        varMax = varBetween;
        threshold = t;
      }
    }
    return Math.max(20, threshold);
  }

  _computePHOG680(gray, mask) {
    const gx = new Float64Array(32 * 32);
    const gy = new Float64Array(32 * 32);
    const mag = new Float64Array(32 * 32);
    const ori = new Float64Array(32 * 32);

    for (let y = 1; y < 31; y++) {
      for (let x = 1; x < 31; x++) {
        const idx = y * 32 + x;
        const dx = gray[idx + 1] - gray[idx - 1];
        const dy = gray[idx + 32] - gray[idx - 32];
        const mdx = (mask[idx + 1] - mask[idx - 1]) * 0.5;
        const mdy = (mask[idx + 32] - mask[idx - 32]) * 0.5;
        const totDx = dx + mdx;
        const totDy = dy + mdy;
        const m = Math.sqrt(totDx * totDx + totDy * totDy);
        let ang = Math.atan2(totDy, totDx);
        if (ang < 0) ang += Math.PI;
        mag[idx] = m;
        ori[idx] = ang;
      }
    }

    const binSize = Math.PI / 8.0;
    const phog = new Float64Array(680);
    let offset = 0;

    const gridSizes = [1, 2, 4, 8];
    for (const gridSize of gridSizes) {
      const cellPixels = 32 / gridSize;
      for (let cy = 0; cy < gridSize; cy++) {
        for (let cx = 0; cx < gridSize; cx++) {
          const cellIdx = offset + (cy * gridSize + cx) * 8;
          const startX = Math.floor(cx * cellPixels);
          const endX = Math.floor((cx + 1) * cellPixels);
          const startY = Math.floor(cy * cellPixels);
          const endY = Math.floor((cy + 1) * cellPixels);

          for (let py = startY; py < endY; py++) {
            for (let px = startX; px < endX; px++) {
              const idx = py * 32 + px;
              const m = mag[idx];
              if (m > 0) {
                const b = Math.min(7, Math.floor(ori[idx] / binSize));
                phog[cellIdx + b] += m;
              }
            }
          }
        }
      }
      offset += (gridSize * gridSize * 8);
    }

    let normSum = 0.0;
    for (let k = 0; k < 680; k++) normSum += phog[k] * phog[k];
    const norm = Math.sqrt(normSum) + 0.000001;

    const phogBytes = new Uint8Array(680);
    for (let k = 0; k < 680; k++) {
      phogBytes[k] = Math.min(255, Math.floor((phog[k] / norm) * 255.0));
    }
    return phogBytes;
  }

  _extractLiveGeoPHOG(ctx, x, y, w, h) {
    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = w;
    cropCanvas.height = h;
    const cropCtx = cropCanvas.getContext('2d', { willReadFrequently: true });
    cropCtx.drawImage(ctx.canvas, x, y, w, h, 0, 0, w, h);

    const imgData = cropCtx.getImageData(0, 0, w, h).data;

    // Corner background sampling
    const getPixel = (cx, cy) => {
      const idx = (cy * w + cx) * 4;
      return [imgData[idx], imgData[idx + 1], imgData[idx + 2]];
    };

    const c1 = getPixel(3, 3);
    const c2 = getPixel(w - 4, 3);
    const c3 = getPixel(3, h - 4);
    const c4 = getPixel(w - 4, h - 4);

    const bgR = (c1[0] + c2[0] + c3[0] + c4[0]) / 4.0;
    const bgG = (c1[1] + c2[1] + c3[1] + c4[1]) / 4.0;
    const bgB = (c1[2] + c2[2] + c3[2] + c4[2]) / 4.0;

    const diffs = new Float64Array(w * h);
    let idx = 0;
    for (let cy = 0; cy < h; cy++) {
      for (let cx = 0; cx < w; cx++) {
        const pIdx = (cy * w + cx) * 4;
        const dr = imgData[pIdx] - bgR;
        const dg = imgData[pIdx + 1] - bgG;
        const db = imgData[pIdx + 2] - bgB;
        diffs[idx++] = Math.sqrt(dr * dr + dg * dg + db * db);
      }
    }

    const otsuT = this._computeOtsuThreshold(diffs);

    const rowFg = new Int32Array(h);
    const colFg = new Int32Array(w);
    let fgCount = 0;
    let rSum = 0.0, gSum = 0.0, bSum = 0.0;
    let reddish = 0;
    for (let cy = 0; cy < h; cy++) {
      for (let cx = 0; cx < w; cx++) {
        if (diffs[cy * w + cx] >= otsuT) {
          fgCount++;
          rowFg[cy]++;
          colFg[cx]++;
          const pIdx = (cy * w + cx) * 4;
          const r = imgData[pIdx], g = imgData[pIdx + 1], b = imgData[pIdx + 2];
          rSum += r; gSum += g; bSum += b;
          if (r > g + 15 && r > b + 15) reddish++;
        }
      }
    }

    // Projection profile noise trimming: ignore stray 1-3 isolated pixels on edges
    const noiseColThresh = 4;
    const noiseRowThresh = 4;

    let minX = 0, maxX = w - 1, minY = 0, maxY = h - 1;
    for (let cx = 0; cx < w; cx++) {
      if (colFg[cx] >= noiseColThresh) { minX = cx; break; }
    }
    for (let cx = w - 1; cx >= 0; cx--) {
      if (colFg[cx] >= noiseColThresh) { maxX = cx; break; }
    }
    for (let cy = 0; cy < h; cy++) {
      if (rowFg[cy] >= noiseRowThresh) { minY = cy; break; }
    }
    for (let cy = h - 1; cy >= 0; cy--) {
      if (rowFg[cy] >= noiseRowThresh) { maxY = cy; break; }
    }

    if (fgCount === 0 || minX >= maxX || minY >= maxY) {
      minX = 0; maxX = w - 1; minY = 0; maxY = h - 1;
    }

    const bw = (maxX - minX) + 1;
    const bh = (maxY - minY) + 1;
    const boxArea = bw * bh;
    const liveExtent = boxArea > 0 ? (fgCount / boxArea) : 0.5;
    const liveAspect = bw / bh;

    // Normalize to 32x32 canvas - fill background color first to avoid transparent black padding
    const t32Canvas = document.createElement('canvas');
    t32Canvas.width = 32;
    t32Canvas.height = 32;
    const t32Ctx = t32Canvas.getContext('2d', { willReadFrequently: true });
    t32Ctx.fillStyle = `rgb(${Math.round(bgR)}, ${Math.round(bgG)}, ${Math.round(bgB)})`;
    t32Ctx.fillRect(0, 0, 32, 32);

    t32Ctx.imageSmoothingEnabled = true;
    t32Ctx.imageSmoothingQuality = 'high';

    const scale = Math.min(28.0 / bw, 28.0 / bh);
    const tw = Math.floor(bw * scale);
    const th = Math.floor(bh * scale);
    const tx = Math.floor((32 - tw) / 2);
    const ty = Math.floor((32 - th) / 2);

    t32Ctx.drawImage(cropCanvas, minX, minY, bw, bh, tx, ty, tw, th);
    const t32Data = t32Ctx.getImageData(0, 0, 32, 32).data;

    const mask = new Uint8Array(32 * 32);
    const gray = new Float64Array(32 * 32);
    let mass32 = 0;
    idx = 0;

    for (let cy = 0; cy < 32; cy++) {
      for (let cx = 0; cx < 32; cx++) {
        const inBox = (cx >= tx && cx < tx + tw && cy >= ty && cy < ty + th);
        if (!inBox) {
          mask[idx] = 0;
          gray[idx] = (bgR * 0.299 + bgG * 0.587 + bgB * 0.114);
          idx++;
          continue;
        }

        const pIdx = (cy * 32 + cx) * 4;
        const r = t32Data[pIdx];
        const g = t32Data[pIdx + 1];
        const b = t32Data[pIdx + 2];
        const dr = r - bgR;
        const dg = g - bgG;
        const db = b - bgB;
        const diff = Math.sqrt(dr * dr + dg * dg + db * db);
        const isFg = diff >= (otsuT * 0.75);

        mask[idx] = isFg ? 255 : 0;
        gray[idx] = (r * 0.299 + g * 0.587 + b * 0.114);
        if (isFg) mass32++;
        idx++;
      }
    }

    const livePhog = this._computePHOG680(gray, mask);
    const totalColor = rSum + gSum + bSum + 0.0001;
    return {
      phog: livePhog,
      extent: liveExtent,
      aspectRatio: liveAspect,
      areaRatio: (mass32 / 1024.0),
      normR: rSum / totalColor,
      normG: gSum / totalColor,
      normB: bSum / totalColor,
      redRatio: fgCount > 0 ? (reddish / fgCount) : 0.0
    };
  }

  async _loadTypeTemplate(typeName) {
    if (!typeName) return null;
    if (this.typeIconCache.has(typeName)) {
      return this.typeIconCache.get(typeName);
    }
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        this.typeIconCache.set(typeName, img);
        resolve(img);
      };
      img.onerror = () => {
        this.typeIconCache.set(typeName, null);
        resolve(null);
      };
      img.src = `${this._getBasePath()}assets/type_icons/template_${typeName}.png`;
    });
  }

  async _matchTypeIconTemplate(ctx, x, y, w = 40, h = 40) {
    const TYPES = [
      'normal', 'fire', 'water', 'grass', 'electric', 'ice',
      'fighting', 'poison', 'ground', 'flying', 'psychic', 'bug',
      'rock', 'ghost', 'dragon', 'steel', 'dark', 'fairy'
    ];

    if (!this.typeCropCanvas) {
      this.typeCropCanvas = document.createElement('canvas');
      this.typeCropCanvas.width = 40;
      this.typeCropCanvas.height = 40;
    }
    if (!this.typeTemplCanvas) {
      this.typeTemplCanvas = document.createElement('canvas');
      this.typeTemplCanvas.width = 40;
      this.typeTemplCanvas.height = 40;
    }

    const cCtx = this.typeCropCanvas.getContext('2d', { willReadFrequently: true });
    cCtx.clearRect(0, 0, 40, 40);
    cCtx.drawImage(ctx.canvas, x, y, w, h, 0, 0, 40, 40);
    const cropData = cCtx.getImageData(0, 0, 40, 40).data;

    // 画面切り出し領域の平均輝度および彩度をチェック（暗い背景や無彩色のグレー背景なら即 none）
    let totalBright = 0;
    let totalColorDiff = 0;
    for (let i = 0; i < cropData.length; i += 4) {
      const r = cropData[i];
      const g = cropData[i + 1];
      const b = cropData[i + 2];
      totalBright += (r + g + b) / 3;
      totalColorDiff += Math.abs(r - g) + Math.abs(g - b) + Math.abs(b - r);
    }
    const avgBright = totalBright / (40 * 40);

    // 暗い画面 (avgBright < 60) は属性アイコンではないため即 none (空スロット対策)
    // ※無彩色判定(avgColorDiff)はノーマルやはがねタイプを誤って弾くおそれがあるため撤廃
    if (avgBright < 60) {
      return { type: 'none', score: 999999 };
    }

    const tCtx = this.typeTemplCanvas.getContext('2d', { willReadFrequently: true });

    let bestType = 'none';
    let minDiff = Infinity;

    for (const type of TYPES) {
      const templImg = await this._loadTypeTemplate(type);
      if (!templImg) continue;

      tCtx.clearRect(0, 0, 40, 40);
      tCtx.drawImage(templImg, 0, 0, 40, 40);
      const templData = tCtx.getImageData(0, 0, 40, 40).data;

      let sumDiff = 0;
      let count = 0;

      for (let i = 0; i < templData.length; i += 4) {
        const a = templData[i + 3];
        if (a < 50) continue;

        const weight = a / 255.0;
        const dR = templData[i] - cropData[i];
        const dG = templData[i + 1] - cropData[i + 1];
        const dB = templData[i + 2] - cropData[i + 2];

        sumDiff += (dR * dR * 0.299 + dG * dG * 0.587 + dB * dB * 0.114) * weight;
        count += weight;
      }

      if (count > 0) {
        const mse = sumDiff / count;
        if (mse < minDiff) {
          minDiff = mse;
          bestType = type;
        }
      }
    }

    // 属性アイコンと似ていない場合（単タイプ時の空スロットなど）は none (閾値を4500に厳格化してグレー誤認を防止)
    if (minDiff > 4500) {
      return { type: 'none', score: minDiff };
    }

    return { type: bestType, score: minDiff };
  }

  async _loadPokemonIcon(fileName) {
    if (!fileName) return null;
    if (this.iconCache.has(fileName)) {
      return this.iconCache.get(fileName);
    }
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        this.iconCache.set(fileName, img);
        resolve(img);
      };
      img.onerror = () => {
        this.iconCache.set(fileName, null);
        resolve(null);
      };
      img.src = `${this._getBasePath()}assets/pokemon_icons/` + fileName;
    });
  }

  async _loadPokemonIconBase64(fileName, targetW = 96, targetH = 96) {
    if (!fileName) return null;
    const cacheKey = `${fileName}_${targetW}x${targetH}`;
    if (!this.iconBase64Cache) this.iconBase64Cache = new Map();
    if (this.iconBase64Cache.has(cacheKey)) {
      return this.iconBase64Cache.get(cacheKey);
    }
    const img = await this._loadPokemonIcon(fileName);
    if (!img) return null;
    const c = document.createElement('canvas');
    c.width = targetW;
    c.height = targetH;
    const cCtx = c.getContext('2d');
    cCtx.drawImage(img, 0, 0, targetW, targetH);
    const b64 = c.toDataURL('image/png');
    this.iconBase64Cache.set(cacheKey, b64);
    return b64;
  }

  async _matchPokemonTemplate(ctx, x, y, w, h, candidateEntries) {
    if (!candidateEntries || candidateEntries.length === 0) return '???';
    if (candidateEntries.length === 1) return candidateEntries[0].display;

    // ★ pamo3 完全再現: OpenCV matchTemplate (TM_CCOEFF_NORMED with alpha mask)
    // pamo3原典: cDx (Line 279603)
    const controller = (typeof window !== 'undefined') ? window.autoModeController : null;
    if (controller && typeof controller.matchTemplate === 'function' && controller.pawmiWorker) {
      const cropW = Math.max(105, Math.round(w));
      const cropH = Math.max(105, Math.round(h));
      const cropC = document.createElement('canvas');
      cropC.width = cropW;
      cropC.height = cropH;
      const cropCtx = cropC.getContext('2d');
      cropCtx.drawImage(ctx.canvas, x, y, w, h, 0, 0, cropW, cropH);
      const cropB64 = cropC.toDataURL('image/png');

      let bestScore = -Infinity;
      let bestDisplay = candidateEntries[0].display;
      const scoredCandidates = [];

      // 候補が絞り込まれている（10体以下）場合のみ 0.65 早期確定を許可
      const allowEarlyBreak = candidateEntries.length <= 10;

      for (const entry of candidateEntries) {
        if (!entry.file) continue;
        // pamo3 原典 Line 279624 準拠: テンプレートを切り出しサイズにリサイズしてマッチング
        const templB64 = await this._loadPokemonIconBase64(entry.file, 96, 96);
        if (!templB64) continue;

        // pamo3 原典完全準拠パラメータ: useAlphaMask: true, alphaThreshold: 8
        const score = await controller.matchTemplate(cropB64, templB64, {
          useAlphaMask: true,
          alphaThreshold: 8
        });

        scoredCandidates.push({ display: entry.display, score });
        if (score > bestScore) {
          bestScore = score;
          bestDisplay = entry.display;
        }

        // pamo3 原典早期確定ロジック (Line 279631: if (d >= 0.65) break;)
        if (allowEarlyBreak && score >= 0.65) {
          break;
        }
      }

      if (scoredCandidates.length > 1) {
        scoredCandidates.sort((a, b) => b.score - a.score);
        const topStr = scoredCandidates.slice(0, 3).map(c => `${c.display}(${c.score.toFixed(3)})`).join(', ');
        console.log(`[RecognitionEngine:pamo3-OpenCV] 候補相関スコア上位: ${topStr} ➔ 特定: ${bestDisplay}`);
      }

      // 暗い画面や非見せ合い画面で誤マッチした場合のガード (スコアが極端に低ければ ??? を返す)
      if (bestScore < 0.40 && candidateEntries.length > 5) {
        console.warn(`[RecognitionEngine] 相関スコアが低すぎるため未確定と判定 (bestScore=${bestScore.toFixed(3)} < 0.40)`);
        return '???';
      }

      return bestDisplay;
    }

    // --- フォールバック: OpenCV Worker が非利用の場合 (MSE) ---
    const matchSize = 64;
    if (!this.cropCanvas) {
      this.cropCanvas = document.createElement('canvas');
      this.cropCanvas.width = matchSize;
      this.cropCanvas.height = matchSize;
    }
    if (!this.templateCanvas) {
      this.templateCanvas = document.createElement('canvas');
      this.templateCanvas.width = matchSize;
      this.templateCanvas.height = matchSize;
    }

    const cCtx = this.cropCanvas.getContext('2d', { willReadFrequently: true });
    cCtx.clearRect(0, 0, matchSize, matchSize);
    cCtx.drawImage(ctx.canvas, x, y, w, h, 0, 0, matchSize, matchSize);
    const cropData = cCtx.getImageData(0, 0, matchSize, matchSize).data;

    const tCtx = this.templateCanvas.getContext('2d', { willReadFrequently: true });

    let bestDisplay = candidateEntries[0].display;
    let minDiff = Infinity;
    const scoredCandidates = [];

    for (const entry of candidateEntries) {
      if (!entry.file) continue;
      const templImg = await this._loadPokemonIcon(entry.file);
      if (!templImg) continue;

      tCtx.clearRect(0, 0, matchSize, matchSize);
      tCtx.drawImage(templImg, 0, 0, matchSize, matchSize);
      const templData = tCtx.getImageData(0, 0, matchSize, matchSize).data;

      // アルファ透過マスクを考慮したピクセルカラー差分自乗和 (Masked MSE)
      let sumDiff = 0;
      let pixelWeight = 0;

      for (let i = 0; i < templData.length; i += 4) {
        const tA = templData[i + 3];
        if (tA < 40) continue; // テンプレートの透明部分はスキップ

        const w = tA / 255.0;
        const dR = templData[i] - cropData[i];
        const dG = templData[i + 1] - cropData[i + 1];
        const dB = templData[i + 2] - cropData[i + 2];

        // 輝度・色差重み付け (人間の視覚感度準拠)
        const diff = (dR * dR * 0.299 + dG * dG * 0.587 + dB * dB * 0.114) * w;
        sumDiff += diff;
        pixelWeight += w;
      }

      if (pixelWeight > 0) {
        const avgDiff = sumDiff / pixelWeight;
        scoredCandidates.push({ display: entry.display, score: avgDiff });
        if (avgDiff < minDiff) {
          minDiff = avgDiff;
          bestDisplay = entry.display;
        }
      }
    }

    if (scoredCandidates.length > 1) {
      scoredCandidates.sort((a, b) => a.score - b.score);
      const topStr = scoredCandidates.slice(0, 3).map(c => `${c.display}(${Math.round(c.score)})`).join(', ');
      console.log(`[RecognitionEngine:IconScore] 候補スコア上位: ${topStr}`);
    }

    // 全画像のロードに失敗した場合は幾何特徴量 (GeoPHOG) にフォールバック
    if (minDiff === Infinity) {
      return this._matchPokemonGeoPHOG(ctx, x, y, w, h, candidateEntries);
    }

    return bestDisplay;
  }

  _matchPokemonGeoPHOG(ctx, x, y, w, h, candidateEntries) {
    if (!candidateEntries || candidateEntries.length === 0) return '???';
    if (candidateEntries.length === 1) return candidateEntries[0].display;

    const live = this._extractLiveGeoPHOG(ctx, x, y, w, h);
    if (!live) return candidateEntries[0].display;

    // 候補数に応じた動的ペナルティ重み付け（解決策B）
    // 候補が少数（<= 4体）の場合はシルエット全体の幾何形状（extent, areaRatio, aspectRatio）を強化
    const numCandidates = candidateEntries.length;
    let weightAspect = 380.0;
    let weightExtent = 420.0;
    let weightArea = 250.0;

    if (numCandidates <= 4) {
      // 少数候補（リキキリン/アヤシシ/ヤレユータン等）: 隙間充填率(extent)とアスペクト比を強化
      weightAspect = 500.0;
      weightExtent = 850.0;
      weightArea = 250.0;
    } else if (numCandidates <= 8) {
      weightAspect = 450.0;
      weightExtent = 550.0;
      weightArea = 250.0;
    }

    let bestDisplay = '';
    let bestDist = 999999999.0;

    for (const entry of candidateEntries) {
      const ref = this.geoFeatures[entry.id];
      if (!ref) continue;

      let distPhog = 0.0;
      for (let k = 0; k < 680; k++) {
        distPhog += Math.abs(live.phog[k] - ref.phog[k]);
      }

      const aspectRatioDiff = Math.abs(live.aspectRatio - ref.aspectRatio);
      const extentDiff = Math.abs(live.extent - ref.extent);
      const areaDiff = Math.abs(live.areaRatio - ref.areaRatio);

      // 色情報ペナルティ（正規化RGBマンハッタン距離 ＋ 赤み比率差分）
      let colorPenalty = 0.0;
      if (ref.normR !== undefined && live.normR !== undefined) {
        const colorDistNorm = Math.abs(live.normR - ref.normR) + Math.abs(live.normG - ref.normG) + Math.abs(live.normB - ref.normB);
        const colorDistRed = Math.abs(live.redRatio - ref.redRatio);
        const weightColorNorm = (numCandidates <= 6) ? 1800.0 : 600.0;
        const weightColorRed = (numCandidates <= 6) ? 1500.0 : 600.0;
        colorPenalty = (weightColorNorm * colorDistNorm) + (weightColorRed * colorDistRed);
      }

      const totalDist = distPhog + (weightAspect * aspectRatioDiff) + (weightExtent * extentDiff) + (weightArea * areaDiff) + colorPenalty;

      if (totalDist < bestDist) {
        bestDist = totalDist;
        bestDisplay = entry.display;
      }
    }
    return bestDisplay || candidateEntries[0].display;
  }

  // ★ Switch 1080p 専用: 24x24 中央配置特徴抽出 (背景色 #94013F 除去 ＋ レーザー光ノイズトリミング)
  _extractLiveSwitch24(ctx, x, y, w, h) {
    const cropW = Math.round(w);
    const cropH = Math.round(h);

    if (!this.switchCropCanvas) {
      this.switchCropCanvas = document.createElement('canvas');
    }
    this.switchCropCanvas.width = cropW;
    this.switchCropCanvas.height = cropH;
    const cropCtx = this.switchCropCanvas.getContext('2d', { willReadFrequently: true });
    cropCtx.drawImage(ctx.canvas, x, y, w, h, 0, 0, cropW, cropH);

    const imgData = cropCtx.getImageData(0, 0, cropW, cropH).data;
    const bgR = 148, bgG = 1, bgB = 63;

    const colFg = new Int32Array(cropW);
    const rowFg = new Int32Array(cropH);
    let fgCount = 0;
    let rSum = 0.0, gSum = 0.0, bSum = 0.0;

    for (let cy = 0; cy < cropH; cy++) {
      for (let cx = 0; cx < cropW; cx++) {
        const pIdx = (cy * cropW + cx) * 4;
        const r = imgData[pIdx];
        const g = imgData[pIdx + 1];
        const b = imgData[pIdx + 2];
        const dr = r - bgR;
        const dg = g - bgG;
        const db = b - bgB;
        const diff = Math.sqrt(dr * dr + dg * dg + db * db);
        if (diff > 50) {
          fgCount++;
          colFg[cx]++;
          rowFg[cy]++;
          rSum += r;
          gSum += g;
          bSum += b;
        }
      }
    }

    // レーザー光・斜線ノイズ除去用トリミング閾値 (noiseThresh = 8)
    const noiseThresh = 8;
    let minX = 0, maxX = cropW - 1, minY = 0, maxY = cropH - 1;
    for (let cx = 0; cx < cropW; cx++) {
      if (colFg[cx] >= noiseThresh) { minX = cx; break; }
    }
    for (let cx = cropW - 1; cx >= 0; cx--) {
      if (colFg[cx] >= noiseThresh) { maxX = cx; break; }
    }
    for (let cy = 0; cy < cropH; cy++) {
      if (rowFg[cy] >= noiseThresh) { minY = cy; break; }
    }
    for (let cy = cropH - 1; cy >= 0; cy--) {
      if (rowFg[cy] >= noiseThresh) { maxY = cy; break; }
    }

    if (fgCount === 0 || minX >= maxX || minY >= maxY) {
      minX = 0; maxX = cropW - 1; minY = 0; maxY = cropH - 1;
    }

    const bw = (maxX - minX) + 1;
    const bh = (maxY - minY) + 1;
    const aspect = bw / bh;
    const totalColor = rSum + gSum + bSum + 0.0001;

    if (!this.switch24Canvas) {
      this.switch24Canvas = document.createElement('canvas');
      this.switch24Canvas.width = 24;
      this.switch24Canvas.height = 24;
    }
    const t24Ctx = this.switch24Canvas.getContext('2d', { willReadFrequently: true });
    t24Ctx.fillStyle = 'rgb(148, 1, 63)';
    t24Ctx.fillRect(0, 0, 24, 24);

    t24Ctx.imageSmoothingEnabled = true;
    t24Ctx.imageSmoothingQuality = 'high';

    const scale = Math.min(20.0 / bw, 20.0 / bh);
    const tw = Math.round(bw * scale);
    const th = Math.round(bh * scale);
    const tx = Math.floor((24 - tw) / 2);
    const ty = Math.floor((24 - th) / 2);

    t24Ctx.drawImage(this.switchCropCanvas, minX, minY, bw, bh, tx, ty, tw, th);
    const t24Data = t24Ctx.getImageData(0, 0, 24, 24).data;

    const bytes = new Uint8Array(24 * 24 * 3);
    let bIdx = 0;
    for (let i = 0; i < 24 * 24; i++) {
      const k = i * 4;
      bytes[bIdx++] = t24Data[k];
      bytes[bIdx++] = t24Data[k + 1];
      bytes[bIdx++] = t24Data[k + 2];
    }

    return {
      aspect: aspect,
      normR: rSum / totalColor,
      normG: gSum / totalColor,
      normB: bSum / totalColor,
      bytes: bytes
    };
  }

  // ★ Switch 1080p 専用マッチング: 24x24 加重MSE ＋ アスペクト比差分 ＋ 正規化RGB色差 (正解率98.72%)
  _matchPokemonSwitch(ctx, x, y, w, h, candidateEntries) {
    if (!candidateEntries || candidateEntries.length === 0) return '???';
    if (candidateEntries.length === 1) return candidateEntries[0].display;

    const live = this._extractLiveSwitch24(ctx, x, y, w, h);
    let bestDisplay = candidateEntries[0].display;
    let minScore = Infinity;
    const scoredCandidates = [];

    for (const entry of candidateEntries) {
      const feat = this.switchFeatures[entry.id];
      if (!feat) continue;

      const refBytes = feat.bytes;
      const liveBytes = live.bytes;

      let sumDiff = 0.0;
      for (let p = 0; p < 576; p++) {
        const k = p * 3;
        const dr = liveBytes[k] - refBytes[k];
        const dg = liveBytes[k + 1] - refBytes[k + 1];
        const db = liveBytes[k + 2] - refBytes[k + 2];
        sumDiff += (dr * dr * 0.299 + dg * dg * 0.587 + db * db * 0.114);
      }
      const mse = sumDiff / 576.0;
      const aspectDiff = Math.abs(live.aspect - feat.aspectRatio);
      const colorDist = Math.abs(live.normR - feat.normR) + Math.abs(live.normG - feat.normG) + Math.abs(live.normB - feat.normB);

      // 検証で実証された最適パラメータ: MSE + (150 * aspectDiff) + (800 * colorDist)
      const score = mse + (150.0 * aspectDiff) + (800.0 * colorDist);
      scoredCandidates.push({ display: entry.display, score, mse, aspectDiff, colorDist });

      if (score < minScore) {
        minScore = score;
        bestDisplay = entry.display;
      }
    }

    if (scoredCandidates.length > 1) {
      scoredCandidates.sort((a, b) => a.score - b.score);
      const topStr = scoredCandidates.slice(0, 3).map(c => `${c.display}(スコア${Math.round(c.score)})`).join(', ');
      console.log(`[RecognitionEngine:Switch24] 候補上位: ${topStr} ➔ 特定: ${bestDisplay}`);
    }

    return bestDisplay;
  }

  _getCandidates(t1, t2) {
    let c = [];
    if (t1 !== 'none' && t2 !== 'none') {
      c = this.roster.filter(r => (r.t1 === t1 && r.t2 === t2) || (r.t1 === t2 && r.t2 === t1));
    }
    if (c.length === 0 && (t1 !== 'none' || t2 !== 'none')) {
      const single = t1 !== 'none' ? t1 : t2;
      c = this.roster.filter(r => r.t1 === single && (!r.t2 || r.t2 === 'none'));
      if (c.length === 0) {
        c = this.roster.filter(r => r.t1 === single || r.t2 === single);
      }
    }
    if (c.length === 0) c = this.roster;
    return c;
  }

  _getSlotBadgeScores(ctx, slotY) {
    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = 20;
    cropCanvas.height = 20;
    const cropCtx = cropCanvas.getContext('2d', { willReadFrequently: true });
    cropCtx.imageSmoothingEnabled = true;
    cropCtx.imageSmoothingQuality = 'high';
    cropCtx.drawImage(ctx.canvas, 505, slotY + 15, 70, 85, 0, 0, 20, 20);

    const imgData = cropCtx.getImageData(0, 0, 20, 20).data;
    const b = new Uint8Array(400);
    let whiteCount = 0;

    for (let cy = 0; cy < 20; cy++) {
      for (let cx = 0; cx < 20; cx++) {
        const idx = (cy * 20 + cx) * 4;
        const lum = imgData[idx] * 0.299 + imgData[idx + 1] * 0.587 + imgData[idx + 2] * 0.114;
        const isWhite = lum > 180;
        b[cy * 20 + cx] = isWhite ? 255 : 0;
        if (isWhite) whiteCount++;
      }
    }

    const scores = { 1: 999999, 2: 999999, 3: 999999, 4: 999999 };
    for (const numStr of ['1', '2', '3', '4']) {
      const ref = this.badgeFeatures[numStr];
      if (!ref) continue;
      let diff = 0;
      for (let k = 0; k < 400; k++) {
        diff += Math.abs(b[k] - ref[k]);
      }
      scores[parseInt(numStr, 10)] = diff;
    }

    return {
      isSelected: (whiteCount >= 150),
      whiteCount,
      scores
    };
  }

  _resolveMySelection(ctx, myTeamList) {
    const slot0Y = 178;
    const slotPitch = 137;

    const teamTypeInfo = myTeamList.map(pName => {
      const norm = this._normalizePokeName(pName);
      const matched = this.roster.find(r => r.display === pName || r.name === pName || this._normalizePokeName(r.name) === norm);
      return {
        name: pName,
        t1: matched ? matched.t1 : 'none',
        t2: matched ? matched.t2 : 'none'
      };
    });

    // 1. 各スロットのバッジ認識（1〜4の差分スコア取得）
    const slotBadges = [];
    for (let i = 0; i < 6; i++) {
      const sy = slot0Y + i * slotPitch;
      const badgeInfo = this._getSlotBadgeScores(ctx, sy);
      slotBadges.push({ slot: i, ...badgeInfo });
    }

    // 選出されたスロットを抽出（通常4つ、もし足りない場合は白画素数の多い順に補完）
    let selectedSlots = slotBadges.filter(s => s.isSelected);
    if (selectedSlots.length < 4) {
      const sortedByWhite = [...slotBadges].sort((a, b) => b.whiteCount - a.whiteCount);
      selectedSlots = sortedByWhite.slice(0, 4);
    } else if (selectedSlots.length > 4) {
      selectedSlots = selectedSlots.sort((a, b) => b.whiteCount - a.whiteCount).slice(0, 4);
    }

    // 2. 4つの選出スロットに対して [1, 2, 3, 4] の1対1最適割当（24通りの全順列コスト最小化）
    const permutations = [
      [1,2,3,4], [1,2,4,3], [1,3,2,4], [1,3,4,2], [1,4,2,3], [1,4,3,2],
      [2,1,3,4], [2,1,4,3], [2,3,1,4], [2,3,4,1], [2,4,1,3], [2,4,3,1],
      [3,1,2,4], [3,1,4,2], [3,2,1,4], [3,2,4,1], [3,4,1,2], [3,4,2,1],
      [4,1,2,3], [4,1,3,2], [4,2,1,3], [4,2,3,1], [4,3,1,2], [4,3,2,1]
    ];

    let bestTotalCost = Infinity;
    let bestPerm = [1, 2, 3, 4];

    for (const perm of permutations) {
      let cost = 0;
      for (let k = 0; k < 4; k++) {
        const num = perm[k];
        cost += selectedSlots[k].scores[num];
      }
      if (cost < bestTotalCost) {
        bestTotalCost = cost;
        bestPerm = perm;
      }
    }

    const selectedSlotIndices = {};
    for (let k = 0; k < 4; k++) {
      const sIdx = selectedSlots[k].slot;
      const num = bestPerm[k];
      selectedSlotIndices[num] = sIdx;
    }

    // 3. タイプ判定とチームメンバーの1対1最小コスト割当
    const slotTypes = [];
    for (let i = 0; i < 6; i++) {
      const sy = slot0Y + i * slotPitch;
      const res1 = this._matchTypeTemplate(ctx, 710, sy + 12, 45, 45, this.typeFeaturesAfter);
      const res2 = this._matchTypeTemplate(ctx, 765, sy + 12, 45, 45, this.typeFeaturesAfter);
      const t1 = res1.score < 12000000 ? res1.type : 'none';
      const t2 = res2.score < 12000000 ? res2.type : 'none';
      slotTypes.push({ index: i, t1, t2, res1, res2 });
    }

    const costMatrix = Array.from({ length: 6 }, () => new Float64Array(6));
    for (let s = 0; s < 6; s++) {
      const st = slotTypes[s];
      for (let t = 0; t < 6; t++) {
        const m = teamTypeInfo[t] || { t1: 'none', t2: 'none' };
        let cost = 1000.0;

        if (st.t1 !== 'none' && st.t2 !== 'none') {
          if ((m.t1 === st.t1 && m.t2 === st.t2) || (m.t1 === st.t2 && m.t2 === st.t1)) {
            cost = (st.res1.score + st.res2.score) / 1000000.0;
          } else if (m.t1 === st.t1 || m.t2 === st.t1 || m.t1 === st.t2 || m.t2 === st.t2) {
            cost = 50.0 + (st.res1.score / 1000000.0);
          }
        } else if (st.t2 !== 'none') {
          if (m.t1 === st.t2 && (!m.t2 || m.t2 === 'none')) {
            cost = st.res2.score / 1000000.0;
          } else if (m.t1 === st.t2 || m.t2 === st.t2) {
            cost = 60.0 + (st.res2.score / 1000000.0);
          }
        }
        costMatrix[s][t] = cost;
      }
    }

    const slotToTeam = {};
    const assignedTeams = new Set();
    for (let step = 0; step < 6; step++) {
      let minCost = 999999.0;
      let bestSlot = -1;
      let bestTeam = -1;
      for (let s = 0; s < 6; s++) {
        if (slotToTeam[s] !== undefined) continue;
        for (let t = 0; t < 6; t++) {
          if (assignedTeams.has(t)) continue;
          if (costMatrix[s][t] < minCost) {
            minCost = costMatrix[s][t];
            bestSlot = s;
            bestTeam = t;
          }
        }
      }
      if (bestSlot !== -1 && bestTeam !== -1) {
        slotToTeam[bestSlot] = bestTeam;
        assignedTeams.add(bestTeam);
      }
    }

    const resultSelection = { 1: '', 2: '', 3: '', 4: '' };
    for (const num of [1, 2, 3, 4]) {
      if (selectedSlotIndices[num] !== undefined) {
        const sIdx = selectedSlotIndices[num];
        const tIdx = slotToTeam[sIdx];
        if (tIdx !== undefined && myTeamList[tIdx]) {
          resultSelection[num] = myTeamList[tIdx];
        }
      }
    }
    return resultSelection;
  }

  async _extractTrainerName(sCtx, mode, isSwitch1080p = false) {
    try {
      if (typeof Tesseract === 'undefined') {
        console.warn('Tesseract.js is not loaded. Skipping trainer name OCR.');
        return '';
      }

      // Crop coordinates
      let cropX, cropY, cropW, cropH;
      if (isSwitch1080p) {
        // ★ pamo3 完全準拠ネイティブ座標 (1920x1080)
        cropX = 1562;
        cropY = 95.4;
        cropW = 280;
        cropH = 47.6;
      } else {
        // iPhoneスクショ用座標 (2532x1170 space)
        cropX = (mode === 'BEFORE') ? 1800 : 1650;
        cropY = (mode === 'BEFORE') ? 50 : 98;
        cropW = (mode === 'BEFORE') ? 550 : 450;
        cropH = (mode === 'BEFORE') ? 80 : 70;
      }

      cropX = Math.round(cropX);
      cropY = Math.round(cropY);
      cropW = Math.round(cropW);
      cropH = Math.round(cropH);

      // Extract and binarize
      const tempCanvas = document.createElement('canvas');
      tempCanvas.width = cropW;
      tempCanvas.height = cropH;
      const tempCtx = tempCanvas.getContext('2d', { willReadFrequently: true });
      tempCtx.drawImage(sCtx.canvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);

      const srcData = tempCtx.getImageData(0, 0, cropW, cropH).data;

      // Scale 2x for optimal OCR
      const ocrCanvas = document.createElement('canvas');
      ocrCanvas.width = cropW * 2;
      ocrCanvas.height = cropH * 2;
      const ocrCtx = ocrCanvas.getContext('2d');
      const outImgData = ocrCtx.createImageData(cropW * 2, cropH * 2);
      const outData = outImgData.data;

      for (let y = 0; y < cropH; y++) {
        for (let x = 0; x < cropW; x++) {
          const idx = (y * cropW + x) * 4;
          const r = srcData[idx], g = srcData[idx + 1], b = srcData[idx + 2];
          // Pure white text detection on pink background
          const isText = (r > 205 && g > 205 && b > 205) || (g > 165 && b > 165 && r > 180);
          const val = isText ? 0 : 255; // Text is black (0), Background is white (255)

          for (let dy = 0; dy < 2; dy++) {
            for (let dx = 0; dx < 2; dx++) {
              const oIdx = ((y * 2 + dy) * (cropW * 2) + (x * 2 + dx)) * 4;
              outData[oIdx] = val;
              outData[oIdx + 1] = val;
              outData[oIdx + 2] = val;
              outData[oIdx + 3] = 255;
            }
          }
        }
      }
      ocrCtx.putImageData(outImgData, 0, 0);

      // Recognize multi-lingual text using Tesseract.js
      // Languages supported: Japanese, English, Chinese (Sim/Tra), Korean, Spanish, French, German, Italian
      const lang = 'jpn+eng+chi_sim+chi_tra+kor+spa+fra+deu+ita';
      const ocrRes = await Tesseract.recognize(ocrCanvas, lang, {
        logger: () => {}
      });

      let text = (ocrRes && ocrRes.data && ocrRes.data.text) ? ocrRes.data.text : '';
      text = text.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
      return text;
    } catch (err) {
      console.warn('Trainer name OCR error:', err);
      return '';
    }
  }

  /**
   * Main Recognition Entrypoint for Image / Canvas
   * @param {HTMLImageElement | HTMLCanvasElement | ImageBitmap} imageSource
   * @param {Array<string>} [myTeam] Optional user registered 6-pokemon team for AFTER mode
   * @returns {Promise<{mode: 'BEFORE'|'AFTER', opponent: Array<string>, mySelection?: Array<string>, trainerName?: string}>}
   */
  async recognize(imageSource, myTeam = [], forcedMode = 'auto') {
    await this.loadDictionaries();

    const srcW = imageSource.videoWidth || imageSource.naturalWidth || imageSource.width || 2532;
    const srcH = imageSource.videoHeight || imageSource.naturalHeight || imageSource.height || 1170;
    const aspect = srcW / srcH;

    // Switch 16:9 (1920x1080 / 1280x720) かどうか判定
    const isSwitch1080p = (Math.abs(aspect - (16 / 9)) < 0.05 || (Math.abs(srcW - 1920) < 15 && Math.abs(srcH - 1080) < 15));

    // Standardize to Canvas
    const standardCanvas = document.createElement('canvas');
    if (isSwitch1080p) {
      // 1920x1080 ネイティブ空間 (pamo3 完全準拠)
      standardCanvas.width = 1920;
      standardCanvas.height = 1080;
    } else {
      // 2532x1170 空間 (iPhone手動スクショ用)
      standardCanvas.width = 2532;
      standardCanvas.height = 1170;
    }
    const sCtx = standardCanvas.getContext('2d', { willReadFrequently: true });
    sCtx.imageSmoothingEnabled = true;
    sCtx.imageSmoothingQuality = 'high';
    sCtx.drawImage(imageSource, 0, 0, standardCanvas.width, standardCanvas.height);

    // 1. Detect Mode: BEFORE (Selection screen) vs AFTER (Battle preparation screen)
    let detectedMode;
    if (forcedMode === 'not_selected' || forcedMode === 'BEFORE') {
      detectedMode = 'BEFORE';
    } else if (forcedMode === 'selected' || forcedMode === 'AFTER') {
      detectedMode = 'AFTER';
    } else {
      if (isSwitch1080p) {
        // 1080p 判定 (pamo3: 1750.2, 172.0)
        const testBefore = this._matchTypeTemplate(sCtx, 1750, 172, 40, 40, this.typeFeaturesBefore);
        detectedMode = (testBefore.score < 10000000) ? 'BEFORE' : 'AFTER';
      } else {
        const testBefore = this._matchTypeTemplate(sCtx, 2117, 137 + 12, 45, 45, this.typeFeaturesBefore);
        const testAfter = this._matchTypeTemplate(sCtx, 1912, 160 + 12, 45, 45, this.typeFeaturesAfter);
        const isBefore = (testBefore.score < testAfter.score) || (testBefore.score < 10000000);
        detectedMode = isBefore ? 'BEFORE' : 'AFTER';
      }
    }

    // OCR Trainer Name in parallel / background
    const trainerNamePromise = this._extractTrainerName(sCtx, detectedMode, isSwitch1080p);

    if (detectedMode === 'BEFORE') {
      const opponent = [];

      if (isSwitch1080p) {
        // ★ pamo3 完全一致ネイティブ座標 (1920x1080)
        for (let i = 0; i < 6; i++) {
          const iconX = 1620.8;
          const iconY = 159.5 + 125.9 * i;
          const iconW = 104.6;
          const iconH = 104.6;

          const t1X = 1750.2;
          const t2X = 1801.0;
          const typeY = 172.0 + 126.0 * i;
          const tW = 40.0;
          const tH = 40.0;
          const res1 = await this._matchTypeIconTemplate(sCtx, t1X, typeY, tW, tH);
          const res2 = await this._matchTypeIconTemplate(sCtx, t2X, typeY, tW, tH);
          const t1 = res1.type;
          const t2 = res2.type;

          const candidates = this._getCandidates(t1, t2);
          const pName = this._matchPokemonSwitch(sCtx, iconX, iconY, iconW, iconH, candidates);
          opponent.push(pName);

          const slotLog = `スロット${i + 1}: t1=${t1}(差${Math.round(res1.score)}), t2=${t2}(差${Math.round(res2.score)}) ➔ 候補${candidates.length}体 ➔ 特定: ${pName}`;
          console.log('[RecognitionEngine]', slotLog);
          if (typeof window.logEngineStep === 'function') {
            window.logEngineStep(i, t1, t2, pName, slotLog);
          }
        }
      } else {
        // iPhoneスクショ互換座標 (2532x1170)
        const slot0Y = 137;
        const slotPitch = 137;
        const iconX = 1955, iconW = 130, iconYOff = 2, iconH = 118;
        const t1X = 2117, t1YOff = 12, t2X = 2173, t2YOff = 12, tW = 45, tH = 45;

        for (let i = 0; i < 6; i++) {
          const slotY = slot0Y + i * slotPitch;
          const res1 = this._matchTypeTemplate(sCtx, t1X, slotY + t1YOff, tW, tH, this.typeFeaturesBefore);
          const res2 = this._matchTypeTemplate(sCtx, t2X, slotY + t2YOff, tW, tH, this.typeFeaturesBefore);
          const t1 = res1.score < 8000000 ? res1.type : 'none';
          const t2 = res2.score < 8000000 ? res2.type : 'none';

          const candidates = this._getCandidates(t1, t2);
          const pName = this._matchPokemonGeoPHOG(sCtx, iconX, slotY + iconYOff, iconW, iconH, candidates);
          opponent.push(pName);
        }
      }

      const trainerName = await trainerNamePromise;

      return {
        mode: 'BEFORE',
        opponent,
        trainerName
      };
    } else {
      // AFTER Mode
      const slot0Y = 178;
      const slotPitch = 137;
      const iconX = 1760, iconW = 120, iconYOff = 2, iconH = 118;
      const t1X = 1912, t1YOff = 12, t2X = 1970, t2YOff = 12, tW = 45, tH = 45;

      const opponent = [];
      for (let i = 0; i < 6; i++) {
        const slotY = slot0Y + i * slotPitch;
        const res1 = this._matchTypeTemplate(sCtx, t1X, slotY + t1YOff, tW, tH, this.typeFeaturesAfter);
        const res2 = this._matchTypeTemplate(sCtx, t2X, slotY + t2YOff, tW, tH, this.typeFeaturesAfter);
        const t1 = res1.score < 15000000 ? res1.type : 'none';
        const t2 = res2.score < 15000000 ? res2.type : 'none';

        const candidates = this._getCandidates(t1, t2);
        const pName = this._matchPokemonGeoPHOG(sCtx, iconX, slotY + iconYOff, iconW, iconH, candidates);
        opponent.push(pName);
      }

      // My Selection
      let mySelection = [];
      if (myTeam && myTeam.length > 0) {
        const selObj = this._resolveMySelection(sCtx, myTeam);
        mySelection = [selObj[1], selObj[2], selObj[3], selObj[4]];
      }

      const trainerName = await trainerNamePromise;

      return {
        mode: 'AFTER',
        opponent,
        mySelection,
        trainerName
      };
    }
  }
}

// Attach globally
window.PokemonRecognitionEngine = PokemonRecognitionEngine;
window.recognitionEngine = new PokemonRecognitionEngine();
