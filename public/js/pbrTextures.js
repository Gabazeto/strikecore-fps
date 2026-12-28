import * as THREE from 'three';

/**
 * Gera e reutiliza mapas procedurais de albedo, rugosidade, normais e oclusão ambiente.
 */
const _cache = new Map();

function seededRand(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function makeCanvas(size = 512) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return [c, c.getContext('2d')];
}

function finalizeTex(canvas, { isColor = true, repeat = [1, 1], anisotropy = 1 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = anisotropy;
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function surfaceMaps(heightCanvas, repeat = [1, 1]) {
  const size = heightCanvas.width;
  const heights = heightCanvas.getContext('2d').getImageData(0, 0, size, size).data;
  const [normalCanvas, normalCtx] = makeCanvas(size);
  const [aoCanvas, aoCtx] = makeCanvas(size);
  const normal = normalCtx.createImageData(size, size);
  const ao = aoCtx.createImageData(size, size);
  const random = seededRand(573);
  const field = new Float32Array(size * size);
  for (let i = 0; i < field.length; i++) {
    field[i] = heights[i * 4] / 255 + (random() - 0.5) * 0.04;
  }
  const at = (x, y) => field[((y + size) % size) * size + ((x + size) % size)];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const dx = (at(x - 1, y) - at(x + 1, y)) * 1.6;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 1.6;
      const nz = 1 / Math.hypot(dx, dy, 1);
      normal.data[i] = (dx * nz * 0.5 + 0.5) * 255;
      normal.data[i + 1] = (dy * nz * 0.5 + 0.5) * 255;
      normal.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      normal.data[i + 3] = 255;

      const surrounding = (at(x - 3, y) + at(x + 3, y) + at(x, y - 3) + at(x, y + 3)) * 0.25;
      const occlusion = 255 - 135 * Math.min(1, Math.max(0, surrounding - at(x, y)) * 1.8);
      ao.data[i] = ao.data[i + 1] = ao.data[i + 2] = occlusion;
      ao.data[i + 3] = 255;
    }
  }
  normalCtx.putImageData(normal, 0, 0);
  aoCtx.putImageData(ao, 0, 0);
  return {
    normalMap: finalizeTex(normalCanvas, { isColor: false, repeat }),
    aoMap: finalizeTex(aoCanvas, { isColor: false, repeat }),
  };
}

/** Terra batida: poeira compactada, trilhas, seixos e rachaduras suaves */
export function getDirtPBR(repeat = [12, 12]) {
  const key = `dirt_${repeat.join('x')}`;
  if (_cache.has(key)) return _cache.get(key);

  const S = 512;
  const r = seededRand(101);
  const [cCol, col] = makeCanvas(S);
  const [cRgh, rgh] = makeCanvas(S);
  const [cBmp, bmp] = makeCanvas(S);

  col.fillStyle = '#bd9c74';
  col.fillRect(0, 0, S, S);
  rgh.fillStyle = '#e8e8e8';
  rgh.fillRect(0, 0, S, S);
  bmp.fillStyle = '#808080';
  bmp.fillRect(0, 0, S, S);

  // Manchas orgânicas de poeira / solo compactado
  for (let i = 0; i < 95; i++) {
    const x = r() * S;
    const y = r() * S;
    const rad = 22 + r() * 78;
    const light = r() > 0.45;
    const g = col.createRadialGradient(x, y, 2, x, y, rad);
    g.addColorStop(0, light ? 'rgba(222,194,154,0.28)' : 'rgba(130,96,62,0.26)');
    g.addColorStop(1, 'rgba(189,156,116,0)');
    col.fillStyle = g;
    col.beginPath();
    col.arc(x, y, rad, 0, Math.PI * 2);
    col.fill();

    const gb = bmp.createRadialGradient(x, y, 2, x, y, rad);
    gb.addColorStop(0, light ? 'rgba(170,170,170,0.35)' : 'rgba(75,75,75,0.35)');
    gb.addColorStop(1, 'rgba(128,128,128,0)');
    bmp.fillStyle = gb;
    bmp.beginPath();
    bmp.arc(x, y, rad, 0, Math.PI * 2);
    bmp.fill();

    // Regiões compactadas são ligeiramente menos ásperas
    const gr = rgh.createRadialGradient(x, y, 2, x, y, rad);
    gr.addColorStop(0, light ? 'rgba(250,250,250,0.3)' : 'rgba(195,195,195,0.35)');
    gr.addColorStop(1, 'rgba(232,232,232,0)');
    rgh.fillStyle = gr;
    rgh.beginPath();
    rgh.arc(x, y, rad, 0, Math.PI * 2);
    rgh.fill();
  }

  // Marcas sutis de junta/ladrilho industrial desgastado
  col.strokeStyle = 'rgba(92,68,45,0.24)';
  col.lineWidth = 3;
  col.strokeRect(1.5, 1.5, S - 3, S - 3);
  bmp.strokeStyle = 'rgba(45,45,45,0.65)';
  bmp.lineWidth = 4;
  bmp.strokeRect(1.5, 1.5, S - 3, S - 3);

  // Pedregulhos e micro-grãos
  for (let i = 0; i < 4200; i++) {
    const x = r() * S;
    const y = r() * S;
    const sz = r() > 0.9 ? 3 : r() > 0.5 ? 2 : 1;
    const dark = r() > 0.52;
    col.fillStyle = dark ? 'rgba(84,60,38,0.28)' : 'rgba(245,228,200,0.22)';
    col.fillRect(x, y, sz, sz);
    bmp.fillStyle = dark ? 'rgba(55,55,55,0.45)' : 'rgba(205,205,205,0.45)';
    bmp.fillRect(x, y, sz, sz);
  }

  // Micro-rachaduras finas
  col.strokeStyle = 'rgba(72,50,30,0.28)';
  bmp.strokeStyle = 'rgba(28,28,28,0.6)';
  for (let i = 0; i < 9; i++) {
    let x = r() * S;
    let y = r() * S;
    col.lineWidth = 1.2;
    bmp.lineWidth = 1.6;
    col.beginPath();
    bmp.beginPath();
    col.moveTo(x, y);
    bmp.moveTo(x, y);
    for (let s = 0; s < 5; s++) {
      x += (r() - 0.5) * 42;
      y += (r() - 0.5) * 42;
      col.lineTo(x, y);
      bmp.lineTo(x, y);
    }
    col.stroke();
    bmp.stroke();
  }

  const out = {
    map: finalizeTex(cCol, { isColor: true, repeat }),
    roughnessMap: finalizeTex(cRgh, { isColor: false, repeat }),
    ...surfaceMaps(cBmp, repeat),
  };
  _cache.set(key, out);
  return out;
}

/** Concreto arquitetônico/industrial com juntas, sujeira na base e poros */
export function getConcretePBR(baseHex = '#9e8870', repeat = [4, 1], withBaseGrime = true) {
  const key = `conc_${baseHex}_${repeat.join('x')}_${withBaseGrime}`;
  if (_cache.has(key)) return _cache.get(key);

  const S = 512;
  const r = seededRand(202 + baseHex.charCodeAt(1));
  const [cCol, col] = makeCanvas(S);
  const [cRgh, rgh] = makeCanvas(S);
  const [cBmp, bmp] = makeCanvas(S);

  col.fillStyle = baseHex;
  col.fillRect(0, 0, S, S);
  rgh.fillStyle = '#d8d8d8';
  rgh.fillRect(0, 0, S, S);
  bmp.fillStyle = '#808080';
  bmp.fillRect(0, 0, S, S);

  // Painéis de forma de concreto
  for (let py = 0; py < 2; py++) {
    for (let px = 0; px < 2; px++) {
      const shade = (r() - 0.5) * 18;
      col.fillStyle = shade > 0 ? `rgba(255,246,232,${shade / 255})` : `rgba(40,30,20,${-shade / 255})`;
      col.fillRect(px * 256 + 4, py * 256 + 4, 248, 248);
    }
  }
  col.strokeStyle = 'rgba(42,32,24,0.36)';
  col.lineWidth = 4;
  bmp.strokeStyle = 'rgba(30,30,30,0.8)';
  bmp.lineWidth = 6;
  for (const pos of [0, 256]) {
    col.beginPath(); col.moveTo(pos, 0); col.lineTo(pos, S); col.stroke();
    col.beginPath(); col.moveTo(0, pos); col.lineTo(S, pos); col.stroke();
    bmp.beginPath(); bmp.moveTo(pos, 0); bmp.lineTo(pos, S); bmp.stroke();
    bmp.beginPath(); bmp.moveTo(0, pos); bmp.lineTo(S, pos); bmp.stroke();
  }

  // Furos de tirante de concreto
  for (const [fx, fy] of [[42,42],[214,42],[298,42],[470,42],[42,214],[214,214],[298,214],[470,214],[42,298],[214,298],[298,298],[470,298],[42,470],[214,470],[298,470],[470,470]]) {
    col.fillStyle = 'rgba(40,32,24,0.45)';
    col.beginPath(); col.arc(fx, fy, 4, 0, Math.PI * 2); col.fill();
    bmp.fillStyle = '#202020';
    bmp.beginPath(); bmp.arc(fx, fy, 5, 0, Math.PI * 2); bmp.fill();
  }

  // Poros e manchas de umidade/poeira
  for (let i = 0; i < 42; i++) {
    const x = r() * S;
    const y = r() * S;
    const rad = 16 + r() * 54;
    const g = col.createRadialGradient(x, y, 2, x, y, rad);
    g.addColorStop(0, r() > 0.5 ? 'rgba(60,46,34,0.14)' : 'rgba(248,236,216,0.1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    col.fillStyle = g;
    col.beginPath(); col.arc(x, y, rad, 0, Math.PI * 2); col.fill();
  }

  // Escorrimentos verticais sutis
  for (let i = 0; i < 24; i++) {
    const x = r() * S;
    const h = 40 + r() * 140;
    const gs = col.createLinearGradient(x, 0, x, h);
    gs.addColorStop(0, 'rgba(48,36,26,0.18)');
    gs.addColorStop(1, 'rgba(48,36,26,0)');
    col.fillStyle = gs;
    col.fillRect(x, 0, 2 + r() * 5, h);
  }

  if (withBaseGrime) {
    const grime = col.createLinearGradient(0, S * 0.58, 0, S);
    grime.addColorStop(0, 'rgba(180,145,105,0)');
    grime.addColorStop(1, 'rgba(166,128,88,0.42)');
    col.fillStyle = grime;
    col.fillRect(0, 0, S, S);
  }

  for (let i = 0; i < 3600; i++) {
    const x = r() * S;
    const y = r() * S;
    const dark = r() > 0.48;
    col.fillStyle = dark ? 'rgba(45,35,25,0.14)' : 'rgba(255,244,225,0.1)';
    col.fillRect(x, y, 2, 2);
    bmp.fillStyle = dark ? 'rgba(70,70,70,0.4)' : 'rgba(185,185,185,0.4)';
    bmp.fillRect(x, y, 2, 2);
    rgh.fillStyle = dark ? 'rgba(235,235,235,0.35)' : 'rgba(175,175,175,0.3)';
    rgh.fillRect(x, y, 3, 3);
  }

  const out = {
    map: finalizeTex(cCol, { isColor: true, repeat }),
    roughnessMap: finalizeTex(cRgh, { isColor: false, repeat }),
    ...surfaceMaps(cBmp, repeat),
  };
  _cache.set(key, out);
  return out;
}

/** Madeira envelhecida para caixas táticas (tábuas, veios, moldura, diagonal e pregos) */
export function getCrateWoodPBR(baseHex = '#8c7356', stripeHex = '#c28836') {
  const key = `wood_${baseHex}_${stripeHex}`;
  if (_cache.has(key)) return _cache.get(key);

  const S = 512;
  const r = seededRand(303 + stripeHex.charCodeAt(2));
  const [cCol, col] = makeCanvas(S);
  const [cRgh, rgh] = makeCanvas(S);
  const [cBmp, bmp] = makeCanvas(S);

  col.fillStyle = baseHex;
  col.fillRect(0, 0, S, S);
  rgh.fillStyle = '#d4d4d4';
  rgh.fillRect(0, 0, S, S);
  bmp.fillStyle = '#808080';
  bmp.fillRect(0, 0, S, S);

  // Tábuas horizontais + fendas
  const planks = 6;
  const ph = S / planks;
  for (let i = 0; i < planks; i++) {
    const y = i * ph;
    const tint = (r() - 0.5) * 20;
    col.fillStyle = tint > 0 ? `rgba(255,236,205,${tint / 255})` : `rgba(38,24,14,${-tint / 255})`;
    col.fillRect(0, y, S, ph);

    // Veios de madeira
    for (let g = 0; g < 18; g++) {
      const gy = y + r() * ph;
      col.strokeStyle = r() > 0.5 ? 'rgba(55,36,20,0.22)' : 'rgba(220,190,145,0.12)';
      col.lineWidth = 1 + r() * 1.5;
      col.beginPath();
      col.moveTo(0, gy);
      col.bezierCurveTo(S * 0.3, gy + (r() - 0.5) * 8, S * 0.7, gy + (r() - 0.5) * 8, S, gy);
      col.stroke();

      bmp.strokeStyle = 'rgba(60,60,60,0.35)';
      bmp.lineWidth = 1;
      bmp.beginPath();
      bmp.moveTo(0, gy);
      bmp.lineTo(S, gy + (r() - 0.5) * 4);
      bmp.stroke();
    }

    // Fenda escura entre tábuas
    col.fillStyle = 'rgba(30,20,12,0.72)';
    col.fillRect(0, y, S, 4);
    bmp.fillStyle = '#181818';
    bmp.fillRect(0, y, S, 5);
  }

  // Moldura e travessa em X
  col.strokeStyle = 'rgba(58,42,28,0.88)';
  col.lineWidth = 42;
  col.strokeRect(21, 21, S - 42, S - 42);
  bmp.strokeStyle = '#cfcfcf';
  bmp.lineWidth = 44;
  bmp.strokeRect(21, 21, S - 42, S - 42);

  col.strokeStyle = 'rgba(50,35,22,0.58)';
  col.lineWidth = 22;
  col.beginPath();
  col.moveTo(42, 42); col.lineTo(S - 42, S - 42);
  col.moveTo(S - 42, 42); col.lineTo(42, S - 42);
  col.stroke();
  bmp.strokeStyle = '#bababa';
  bmp.lineWidth = 24;
  bmp.beginPath();
  bmp.moveTo(42, 42); bmp.lineTo(S - 42, S - 42);
  bmp.moveTo(S - 42, 42); bmp.lineTo(42, S - 42);
  bmp.stroke();

  // Faixa de identificação militar
  col.fillStyle = stripeHex;
  col.fillRect(42, S / 2 - 24, S - 84, 48);
  rgh.fillStyle = '#a8a8a8';
  rgh.fillRect(42, S / 2 - 24, S - 84, 48);

  // Pregos metálicos nos cantos
  for (const [nx, ny] of [[24,24],[S-24,24],[24,S-24],[S-24,S-24],[24,S/2],[S-24,S/2]]) {
    col.fillStyle = '#221f1c';
    col.beginPath(); col.arc(nx, ny, 5, 0, Math.PI * 2); col.fill();
    bmp.fillStyle = '#f0f0f0';
    bmp.beginPath(); bmp.arc(nx, ny, 5, 0, Math.PI * 2); bmp.fill();
  }

  // Poeira e desgaste nas bordas
  for (let i = 0; i < 1400; i++) {
    const x = r() * S;
    const y = r() * S;
    col.fillStyle = r() > 0.5 ? 'rgba(255,244,225,0.09)' : 'rgba(35,24,14,0.12)';
    col.fillRect(x, y, 2, 2);
  }

  const out = {
    map: finalizeTex(cCol, { isColor: true }),
    roughnessMap: finalizeTex(cRgh, { isColor: false }),
    ...surfaceMaps(cBmp),
  };
  _cache.set(key, out);
  return out;
}

/** Metal pintado e desgastado com ferrugem leve para tambores/estruturas */
export function getRustedMetalPBR(baseHex = '#486c82') {
  const key = `metal_${baseHex}`;
  if (_cache.has(key)) return _cache.get(key);

  const S = 256;
  const r = seededRand(404 + baseHex.charCodeAt(2));
  const [cCol, col] = makeCanvas(S);
  const [cRgh, rgh] = makeCanvas(S);
  const [cBmp, bmp] = makeCanvas(S);

  col.fillStyle = baseHex;
  col.fillRect(0, 0, S, S);
  // Pintura semi-metálica com variação de brilho
  rgh.fillStyle = '#888888';
  rgh.fillRect(0, 0, S, S);
  bmp.fillStyle = '#808080';
  bmp.fillRect(0, 0, S, S);

  // Escovado horizontal
  for (let i = 0; i < 240; i++) {
    const y = r() * S;
    col.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.06)';
    col.fillRect(0, y, S, 1);
  }

  // Manchas de ferrugem áspera
  for (let i = 0; i < 26; i++) {
    const x = r() * S;
    const y = r() * S;
    const rad = 8 + r() * 30;
    const g = col.createRadialGradient(x, y, 2, x, y, rad);
    g.addColorStop(0, 'rgba(112,56,28,0.68)');
    g.addColorStop(0.6, 'rgba(142,74,34,0.35)');
    g.addColorStop(1, 'rgba(112,56,28,0)');
    col.fillStyle = g;
    col.beginPath(); col.arc(x, y, rad, 0, Math.PI * 2); col.fill();

    const gr = rgh.createRadialGradient(x, y, 2, x, y, rad);
    gr.addColorStop(0, 'rgba(245,245,245,0.9)');
    gr.addColorStop(1, 'rgba(136,136,136,0)');
    rgh.fillStyle = gr;
    rgh.beginPath(); rgh.arc(x, y, rad, 0, Math.PI * 2); rgh.fill();

    const gb = bmp.createRadialGradient(x, y, 2, x, y, rad);
    gb.addColorStop(0, 'rgba(52,52,52,0.75)');
    gb.addColorStop(1, 'rgba(128,128,128,0)');
    bmp.fillStyle = gb;
    bmp.beginPath(); bmp.arc(x, y, rad, 0, Math.PI * 2); bmp.fill();
  }

  // Riscos metálicos brilhantes
  for (let i = 0; i < 32; i++) {
    const x = r() * S;
    const y = r() * S;
    const l = 12 + r() * 34;
    col.strokeStyle = 'rgba(205,205,205,0.32)';
    col.lineWidth = 1;
    col.beginPath(); col.moveTo(x, y); col.lineTo(x + l, y + (r() - 0.5) * 10); col.stroke();
    rgh.strokeStyle = '#303030';
    rgh.beginPath(); rgh.moveTo(x, y); rgh.lineTo(x + l, y + (r() - 0.5) * 10); rgh.stroke();
  }

  const out = {
    map: finalizeTex(cCol, { isColor: true }),
    roughnessMap: finalizeTex(cRgh, { isColor: false }),
    ...surfaceMaps(cBmp),
  };
  _cache.set(key, out);
  return out;
}

/** Rampa estriada industrial com faixas de segurança */
export function getRampPBR() {
  const key = 'ramp_pbr';
  if (_cache.has(key)) return _cache.get(key);

  const S = 256;
  const [cCol, col] = makeCanvas(S);
  const [cRgh, rgh] = makeCanvas(S);
  const [cBmp, bmp] = makeCanvas(S);

  col.fillStyle = '#8b7762';
  col.fillRect(0, 0, S, S);
  rgh.fillStyle = '#dcdcdc';
  rgh.fillRect(0, 0, S, S);
  bmp.fillStyle = '#707070';
  bmp.fillRect(0, 0, S, S);

  for (let y = 0; y < S; y += 26) {
    col.fillStyle = '#625243';
    col.fillRect(0, y, S, 9);
    bmp.fillStyle = '#d0d0d0';
    bmp.fillRect(0, y, S, 9);
  }
  col.fillStyle = '#c49047';
  col.fillRect(0, 0, 14, S);
  col.fillRect(S - 14, 0, 14, S);

  const out = {
    map: finalizeTex(cCol, { isColor: true, repeat: [1, 2] }),
    roughnessMap: finalizeTex(cRgh, { isColor: false, repeat: [1, 2] }),
    ...surfaceMaps(cBmp, [1, 2]),
  };
  _cache.set(key, out);
  return out;
}

/** Tecido tático ripstop (bump + roughness) para coletes/uniformes dos personagens */
export function getFabricPBR() {
  const key = 'fabric_ripstop';
  if (_cache.has(key)) return _cache.get(key);

  const S = 128;
  const [cCol, col] = makeCanvas(S);
  const [cRgh, rgh] = makeCanvas(S);
  const [cBmp, bmp] = makeCanvas(S);

  col.fillStyle = '#e6e3de';
  col.fillRect(0, 0, S, S);
  rgh.fillStyle = '#dcdcdc';
  rgh.fillRect(0, 0, S, S);
  bmp.fillStyle = '#808080';
  bmp.fillRect(0, 0, S, S);

  // Micro-trama cruzada ripstop
  for (let i = 0; i < S; i += 4) {
    col.fillStyle = i % 16 === 0 ? '#c7c4bd' : '#d9d6cf';
    col.fillRect(i, 0, 1, S);
    col.fillRect(0, i, S, 1);
    bmp.fillStyle = i % 16 === 0 ? '#b8b8b8' : '#969696';
    bmp.fillRect(i, 0, 1, S);
    bmp.fillRect(0, i, S, 1);
    rgh.fillStyle = i % 16 === 0 ? '#c4c4c4' : '#e6e6e6';
    rgh.fillRect(i, 0, 1, S);
    rgh.fillRect(0, i, S, 1);
  }

  const out = {
    map: finalizeTex(cCol, { repeat: [6, 6] }),
    roughnessMap: finalizeTex(cRgh, { isColor: false, repeat: [6, 6] }),
    ...surfaceMaps(cBmp, [6, 6]),
  };
  _cache.set(key, out);
  return out;
}

/**
 * Gera um mapa de ambiente (IBL) quente a partir de um céu solar procedural,
 * dando reflexos naturais aos metais, armas e visores sem baixar HDRIs externos.
 */
export function createWarmSkyEnvironment(renderer, sunDirection) {
  const width = 512;
  const height = width / 2;
  const pixels = new Uint16Array(width * height * 4);
  const ground = new THREE.Color(0x745641);
  const horizon = new THREE.Color(0xd1bc9d);
  const zenith = new THREE.Color(0x497da5);
  const color = new THREE.Color();
  const encode = THREE.DataUtils.toHalfFloat;
  for (let y = 0; y < height; y++) {
    const latitude = ((y + 0.5) / height - 0.5) * Math.PI;
    const vertical = Math.sin(latitude);
    const radial = Math.cos(latitude);
    for (let x = 0; x < width; x++) {
      const longitude = ((x + 0.5) / width - 0.5) * 2 * Math.PI;
      const light = radial * (Math.cos(longitude) * sunDirection.x +
        Math.sin(longitude) * sunDirection.z) + vertical * sunDirection.y;
      const skyMix = Math.pow(Math.abs(vertical), 0.55);
      color.copy(horizon).lerp(vertical > 0 ? zenith : ground, skyMix);
      const cloudBand = Math.exp(-Math.pow((vertical - 0.22) * 7.5, 2));
      const cloud = Math.max(0, Math.sin(longitude * 5 + vertical * 31) *
        Math.cos(longitude * 9 - vertical * 14) - 0.16) * cloudBand * 0.22;
      const sun = Math.exp(Math.min(0, light - 1) * 35) * 0.48 +
        Math.exp(Math.min(0, light - 1) * 5200) * 18;
      const index = (y * width + x) * 4;
      pixels[index] = encode(color.r + cloud + sun);
      pixels[index + 1] = encode(color.g + cloud + sun * 0.78);
      pixels[index + 2] = encode(color.b + cloud + sun * 0.49);
      pixels[index + 3] = encode(1);
    }
  }
  const background = new THREE.DataTexture(pixels, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  background.mapping = THREE.EquirectangularReflectionMapping;
  background.colorSpace = THREE.LinearSRGBColorSpace;
  background.minFilter = background.magFilter = THREE.LinearFilter;
  background.needsUpdate = true;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromEquirectangular(background).texture;
  pmrem.dispose();
  return { background, environment };
}

// Aproxima a difusão subcutânea da pele com incidência difusa mais larga.
export function applySkinScattering(material) {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
        float skinLightCos = dot(normal, directionalLights[0].direction);
        float skinWrap = clamp((skinLightCos + 0.42) / 1.42, 0.0, 1.0);
        float skinScatter = max(skinWrap - max(0.0, skinLightCos), 0.0);
        reflectedLight.indirectDiffuse *= 1.0 + vec3(0.52, 0.20, 0.10) * skinScatter;
      #endif`
    );
  };
  material.needsUpdate = true;
}

/** Metal escovado/anodizado para armas (roughness + bump finos) */
export function getGunmetalPBR() {
  const key = 'gunmetal_pbr';
  if (_cache.has(key)) return _cache.get(key);

  const S = 128;
  const r = seededRand(505);
  const [cRgh, rgh] = makeCanvas(S);
  const [cBmp, bmp] = makeCanvas(S);

  rgh.fillStyle = '#787878';
  rgh.fillRect(0, 0, S, S);
  bmp.fillStyle = '#808080';
  bmp.fillRect(0, 0, S, S);

  // Escovado linear metálico
  for (let y = 0; y < S; y++) {
    const v = 105 + Math.floor(r() * 48);
    bmp.fillStyle = `rgb(${v},${v},${v})`;
    bmp.fillRect(0, y, S, 1);
    const rv = 88 + Math.floor(r() * 68);
    rgh.fillStyle = `rgb(${rv},${rv},${rv})`;
    rgh.fillRect(0, y, S, 1);
  }
  // Micro riscos de uso
  for (let i = 0; i < 18; i++) {
    const x = r() * S;
    const y = r() * S;
    rgh.strokeStyle = 'rgba(42,42,42,0.55)';
    rgh.lineWidth = 1;
    rgh.beginPath();
    rgh.moveTo(x, y);
    rgh.lineTo(x + 8 + r() * 18, y + (r() - 0.5) * 4);
    rgh.stroke();
  }

  const out = {
    roughnessMap: finalizeTex(cRgh, { isColor: false, repeat: [2, 2] }),
    bumpMap: finalizeTex(cBmp, { isColor: false, repeat: [2, 2] }),
  };
  _cache.set(key, out);
  return out;
}

/** Polímero texturizado (stippling) para empunhaduras, carregadores e guardamão */
export function getGripPBR() {
  const key = 'grip_stipple_pbr';
  if (_cache.has(key)) return _cache.get(key);

  const S = 128;
  const r = seededRand(606);
  const [cRgh, rgh] = makeCanvas(S);
  const [cBmp, bmp] = makeCanvas(S);

  rgh.fillStyle = '#dcdcdc';
  rgh.fillRect(0, 0, S, S);
  bmp.fillStyle = '#808080';
  bmp.fillRect(0, 0, S, S);

  for (let y = 0; y < S; y += 3) {
    for (let x = 0; x < S; x += 3) {
      const hi = r() > 0.45;
      bmp.fillStyle = hi ? '#b8b8b8' : '#4a4a4a';
      bmp.fillRect(x, y, 2, 2);
      rgh.fillStyle = hi ? '#d2d2d2' : '#f2f2f2';
      rgh.fillRect(x, y, 2, 2);
    }
  }

  const out = {
    roughnessMap: finalizeTex(cRgh, { isColor: false, repeat: [3, 3] }),
    bumpMap: finalizeTex(cBmp, { isColor: false, repeat: [3, 3] }),
  };
  _cache.set(key, out);
  return out;
}
