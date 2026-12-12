/* =========================================================================
   Energy Fibres WebGL2 Renderer — Ambrel Grid
   Instanced 96-segment Strands, Dual Particle Walls, Bokeh, Morphing Tube,
   Radial Iris & 2-Level 9-Tap Separable Gaussian Bloom (RGBA16F / RGBA8)
   ========================================================================= */

(function () {
  "use strict";

  // -----------------------------------------------------------------------
  // Fritsch–Carlson Monotone Cubic Track Evaluator (flat end tangents)
  // -----------------------------------------------------------------------
  function createTrack(keyframes) {
    const n = keyframes.length;
    const xs = keyframes.map((k) => k[0]);
    const ys = keyframes.map((k) => k[1]);
    const ms = new Float64Array(n);
    if (n >= 2) {
      const ds = new Float64Array(n - 1);
      const dxs = new Float64Array(n - 1);
      for (let i = 0; i < n - 1; i++) {
        dxs[i] = Math.max(1e-6, xs[i + 1] - xs[i]);
        ds[i] = (ys[i + 1] - ys[i]) / dxs[i];
      }
      ms[0] = 0;
      ms[n - 1] = 0;
      for (let i = 1; i < n - 1; i++) {
        if (ds[i - 1] * ds[i] <= 0) {
          ms[i] = 0;
        } else {
          const w1 = 2 * dxs[i] + dxs[i - 1];
          const w2 = dxs[i] + 2 * dxs[i - 1];
          ms[i] = (w1 + w2) / (w1 / ds[i - 1] + w2 / ds[i]);
        }
      }
      for (let i = 0; i < n - 1; i++) {
        if (Math.abs(ds[i]) < 1e-9) {
          ms[i] = 0;
          ms[i + 1] = 0;
        } else {
          const a = ms[i] / ds[i];
          const b = ms[i + 1] / ds[i];
          const s = a * a + b * b;
          if (s > 9) {
            const t = 3 / Math.sqrt(s);
            ms[i] = t * a * ds[i];
            ms[i + 1] = t * b * ds[i];
          }
        }
      }
    }
    return function evalTrack(tau) {
      if (tau <= xs[0]) return ys[0];
      if (tau >= xs[n - 1]) return ys[n - 1];
      let lo = 0;
      let hi = n - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (xs[mid] <= tau) lo = mid;
        else hi = mid;
      }
      const h = xs[hi] - xs[lo];
      const t = (tau - xs[lo]) / Math.max(1e-6, h);
      const t2 = t * t;
      const t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1;
      const h10 = t3 - 2 * t2 + t;
      const h01 = -2 * t3 + 3 * t2;
      const h11 = t3 - t2;
      return h00 * ys[lo] + h10 * h * ms[lo] + h01 * ys[hi] + h11 * h * ms[hi];
    };
  }

  function evalPiecewise(val, inPts, outPts) {
    if (val <= inPts[0]) return outPts[0];
    const last = inPts.length - 1;
    if (val >= inPts[last]) return outPts[last];
    for (let i = 0; i < last; i++) {
      if (val <= inPts[i + 1]) {
        const u = (val - inPts[i]) / Math.max(1e-6, inPts[i + 1] - inPts[i]);
        return outPts[i] + u * (outPts[i + 1] - outPts[i]);
      }
    }
    return outPts[last];
  }

  // Deterministic PRNG for strand seeds
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // 16-point Catmull-Rom loop path: enters low left, loops up, curls down, exits right
  const TUBE_POINTS = [
    [-2.45, -1.35, -1.6],
    [-1.75, -0.95, -0.9],
    [-1.05, -0.45, -0.3],
    [-0.45, 0.22, 0.15],
    [0.05, 0.86, 0.42],
    [0.52, 1.15, 0.35],
    [0.88, 0.92, -0.05],
    [0.92, 0.38, -0.48],
    [0.52, -0.22, -0.62],
    [-0.08, -0.58, -0.35],
    [-0.58, -0.38, 0.15],
    [-0.55, 0.25, 0.58],
    [-0.05, 0.64, 0.72],
    [0.65, 0.42, 0.45],
    [1.45, -0.08, 0.05],
    [2.35, -0.52, -0.55],
  ];

  // Keyframe tracks over story time tau (3.2 .. 22.6)
  const TRACKS = {
    camZ: createTrack([[3.2, 0], [3.6, 0.5], [4.0, 2.4], [4.4, 3.2], [5.4, 3.5], [7.0, 3.1], [8.5, 1.8], [10.5, 0.5], [12.0, 0.0], [16.0, 0.0], [16.8, 0.6], [17.3, 0.9], [17.7, 1.4], [18.1, 3.0], [18.5, 4.4], [18.6, 0.0], [22.6, 0.0]]),
    camYaw: createTrack([[3.2, 0], [4.2, 0.18], [5.8, 0.18], [7.8, 0.05], [9.5, 0.0], [22.6, 0.0]]),
    heroOriginDrop: createTrack([[3.2, 0], [4.4, 0.25], [6.6, 0.24], [8.5, 0.08], [10.0, 0.0], [22.6, 0.0]]),
    heroWaveAmp: createTrack([[3.2, 0.012], [4.4, 0.23], [6.8, 0.21], [8.2, 0.05], [10.0, 0.03], [22.6, 0.03]]),
    heroCurl: createTrack([[3.2, 0.0], [4.4, 0.35], [7.0, 0.3], [8.5, 0.08], [10.5, 0.05], [22.6, 0.05]]),
    heroSpreadMul: createTrack([[3.2, 1.0], [7.0, 1.0], [8.4, 0.38], [11.6, 0.25], [22.6, 0.25]]),
    heroDensityMul: createTrack([[3.2, 1.0], [7.0, 1.0], [8.4, 0.3], [11.6, 0.0], [22.6, 0.0]]),
    heroAlpha: createTrack([[3.2, 1.0], [7.0, 1.0], [8.4, 0.75], [9.4, 0.5], [11.6, 0.0], [22.6, 0.0]]),
    heroShiftRight: createTrack([[3.2, 0.0], [9.2, 0.0], [11.6, 0.45], [22.6, 0.45]]),
    wall1X: createTrack([[3.2, 0.47], [3.6, 0.48], [4.6, 0.53], [7.0, 0.55], [9.5, 0.65], [22.6, 0.65]]),
    wall1BeadAlpha: createTrack([[3.2, 0.1], [3.4, 1.0], [7.2, 1.0], [8.2, 0.0], [22.6, 0.0]]),
    bokehAlpha: createTrack([[3.2, 1.0], [3.3, 1.0], [4.6, 0.0], [22.6, 0.0]]),
    line1Reveal: createTrack([[4.0, 0.0], [4.15, 0.0], [4.6, 1.0], [7.0, 1.0], [8.2, 0.0], [22.6, 0.0]]),
    node1Glow: createTrack([[4.25, 0.0], [4.55, 1.0], [7.1, 1.0], [8.3, 0.0], [22.6, 0.0]]),
    brushReveal: createTrack([[4.55, 0.0], [4.6, 0.0], [4.7, 0.2], [4.85, 0.38], [5.0, 0.52], [5.2, 0.68], [5.5, 0.86], [5.9, 1.0], [10.4, 1.0], [11.6, 0.0], [22.6, 0.0]]),
    brushFocusOff: createTrack([[3.2, 2.8], [7.0, 2.8], [8.0, 0.4], [8.4, 0.0], [22.6, 0.0]]),
    brushWidthMul: createTrack([[3.2, 2.8], [7.0, 2.8], [8.2, 1.9], [11.6, 1.6], [22.6, 1.6]]),
    brushDroop: createTrack([[3.2, 2.2], [7.0, 2.0], [7.6, 0.9], [8.2, 0.2], [9.2, 0.1], [22.6, 0.1]]),
    brushSpread: createTrack([[3.2, 1.0], [7.0, 1.1], [8.2, 1.8], [9.5, 2.2], [22.6, 2.2]]),
    brushOriginX: createTrack([[3.2, 0.605], [7.0, 0.6], [8.5, 0.86], [9.8, 1.08], [22.6, 1.08]]),
    brushOriginY: createTrack([[3.2, 0.5], [7.0, 0.5], [8.5, 0.31], [9.8, 0.18], [22.6, 0.18]]),
    brushAlpha: createTrack([[4.5, 0.0], [4.7, 1.0], [9.8, 1.0], [11.6, 0.0], [22.6, 0.0]]),
    wall2X: createTrack([[8.4, 0.38], [9.1, 0.49], [9.25, 0.52], [9.8, 0.58], [10.5, 0.62], [11.5, 0.70], [22.6, 0.70]]),
    wall2Strength: createTrack([[8.4, 0.0], [8.5, 0.25], [9.05, 1.0], [10.4, 1.0], [11.2, 0.0], [22.6, 0.0]]),
    wall2BeadAlpha: createTrack([[8.5, 0.0], [8.55, 0.2], [9.0, 1.0], [10.4, 1.0], [11.2, 0.0], [22.6, 0.0]]),
    beamReveal: createTrack([[8.95, 0.0], [9.0, 0.0], [9.3, 0.2], [9.6, 0.45], [10.0, 0.8], [10.4, 1.0], [22.6, 1.0]]),
    beamAnchorX: createTrack([[9.0, 0.52], [9.3, 0.58], [9.8, 0.62], [10.4, 0.66], [11.5, 0.50], [22.6, 0.50]]),
    beamRoll: createTrack([[9.0, 0.0], [12.0, -0.35], [12.4, -0.52], [12.8, -0.70], [13.1, -1.15], [13.4, -1.80], [13.7, -2.62], [14.0, -3.10], [14.5, -Math.PI], [22.6, -Math.PI]]),
    beamRadius: createTrack([[9.0, 0.04], [10.8, 0.40], [12.0, 0.09], [13.2, 0.32], [13.4, 0.62], [13.8, 1.0], [14.6, 1.35], [15.7, 1.15], [16.4, 0.03], [16.8, 0.045], [18.6, 0.05], [22.6, 0.05]]),
    hourglassMix: createTrack([[12.8, 0.0], [13.6, 0.85], [14.1, 1.0], [15.7, 1.0], [16.4, 0.0], [22.6, 0.0]]),
    hourglassTwist: createTrack([[12.8, 0.6], [13.8, 1.75], [14.8, 2.75], [15.7, 2.4], [16.4, 0.3], [22.6, 0.3]]),
    beamFocusOff: createTrack([[9.0, 0.0], [13.0, 0.0], [13.35, 9.0], [13.8, 0.4], [14.2, 0.0], [22.6, 0.0]]),
    beamWidthMul: createTrack([[9.0, 1.5], [12.5, 1.8], [13.5, 3.6], [14.2, 2.88], [16.2, 2.4], [18.6, 2.2], [22.6, 2.2]]),
    tubeMix: createTrack([[15.7, 0.0], [16.0, 0.35], [16.4, 1.0], [18.6, 1.0], [22.6, 1.0]]),
    tubeScale: createTrack([[16.0, 0.70], [16.5, 0.82], [16.9, 0.98], [17.3, 1.08], [17.7, 1.22], [18.1, 1.50], [18.5, 1.90], [22.6, 1.90]]),
    tubeDriftX: createTrack([[16.0, 0.0], [17.5, 0.32], [18.5, 0.70], [22.6, 0.70]]),
    tubeTiltX: createTrack([[16.0, 0.0], [17.6, 0.52], [18.5, 0.90], [22.6, 0.90]]),
    beamAlpha: createTrack([[8.95, 0.0], [9.2, 1.0], [18.2, 1.0], [18.6, 0.0], [22.6, 0.0]]),
    irisAlpha: createTrack([[18.5, 0.0], [18.6, 0.4], [19.0, 1.0], [22.6, 1.0]]),
    irisInner: createTrack([[18.6, 0.03], [18.8, 0.04], [19.2, 0.09], [19.6, 0.16], [20.2, 0.32], [22.6, 0.32]]),
    irisOuter: createTrack([[18.6, 0.05], [18.8, 0.09], [19.2, 0.19], [19.6, 0.45], [20.2, 0.95], [22.6, 0.95]]),
    irisTilt: createTrack([[18.6, 0.8], [20.2, 0.5], [22.6, 0.5]]),
    irisY: createTrack([[18.6, 0.5], [20.2, 0.4], [22.6, 0.4]]),
    heroIntroLen: createTrack([[0.2, 0.0], [0.4, 0.26], [0.6, 0.43], [1.0, 0.72], [1.5, 0.90], [2.1, 1.0]]),
    heroIntroDensity: createTrack([[0.3, 0.30], [2.0, 1.0]]),
    heroIntroSettle: createTrack([[1.9, 0.0], [3.0, 1.0]]),
    bokehIntro: createTrack([[0.9, 0.0], [1.8, 1.0]]),
  };

  // -----------------------------------------------------------------------
  // GLSL Shaders (WebGL2 GLSL ES 3.00)
  // -----------------------------------------------------------------------
  const STRAND_VS = `#version 300 es
  precision highp float;

  in vec2 aSeg;       // x: t in [0..1], y: side in [-1, 1]
  in vec4 aSeed1;     // x: angle/layer seed, y: thickness, z: brightness, w: length/phase
  in vec4 aSeed2;     // x: curve phase, y: flow speed, z: wave freq, w: indexNorm

  uniform vec2 uRes;
  uniform float uDpr;
  uniform float uHalfW;
  uniform float uHalfH;
  uniform float uTime;
  uniform float uMode;        // 0: fan/brush, 1: beam/hourglass/tube, 2: radial iris
  uniform vec2 uOrigin;       // screen coords [0..1]
  uniform float uLength;
  uniform float uSpread;
  uniform float uReveal;
  uniform float uWaveAmp;
  uniform float uDroop;
  uniform float uCurl;
  uniform float uBaseWidth;
  uniform float uFocusZ;
  uniform float uDof;
  uniform float uCamZ;
  uniform float uCamYaw;
  uniform float uDensity;
  uniform float uAlpha;
  uniform float uWallX;
  uniform float uWallDim;     // 0.7 means dim left of wall to 30%
  uniform float uShiftX;
  uniform float uSnapAngles;  // >0 snaps to 7 layers or 72 hourglass strands
  uniform float uBiDir;       // >0 splits strands +- around stem (brush)
  uniform float uSharedStem;  // >0 keeps shared stem before node

  // Mode 1: beam -> hourglass -> tube
  uniform float uRoll;
  uniform float uBundleRad;
  uniform float uHourglassMix;
  uniform float uHourglassTwist;
  uniform float uTubeMix;
  uniform float uTubeScale;
  uniform float uTubeDriftX;
  uniform float uTubeTiltX;
  uniform vec3 uTubePts[16];

  // Mode 2: iris
  uniform float uIrisInner;
  uniform float uIrisOuter;
  uniform float uIrisTilt;

  out float vSide;
  out float vT;
  out float vAlpha;
  out float vHeat;
  out float vSat;

  vec2 toWorldXY(vec2 s) {
    return vec2((s.x - 0.5) * 2.0 * uHalfW, (0.5 - s.y) * 2.0 * uHalfH);
  }

  vec3 catmullRom(float u) {
    float fu = clamp(u, 0.0, 1.0) * 15.0;
    int i = int(floor(fu));
    float t = fu - float(i);
    int i0 = max(0, i - 1);
    int i1 = min(15, i);
    int i2 = min(15, i + 1);
    int i3 = min(15, i + 2);
    vec3 p0 = uTubePts[i0];
    vec3 p1 = uTubePts[i1];
    vec3 p2 = uTubePts[i2];
    vec3 p3 = uTubePts[i3];
    float t2 = t * t;
    float t3 = t2 * t;
    return 0.5 * ((2.0 * p1) + (-p0 + p2) * t + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2 + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3);
  }

  vec3 evalCenter(float tNorm, out float radialShade) {
    radialShade = 1.0;

    if (uMode < 0.5) {
      // FAN / BRUSH MODE (mirrored, pointing left)
      vec2 oW = toWorldXY(uOrigin);
      oW.x += uShiftX * uHalfW * 2.0;

      float layerSeed = aSeed1.x;
      if (uSnapAngles > 0.5 && aSeed2.w < 0.55) {
        layerSeed = floor(aSeed1.x * 7.0 + 0.5) / 7.0;
      }
      float sgn = (uBiDir > 0.5) ? (step(0.5, aSeed2.w) * 2.0 - 1.0) : ((layerSeed - 0.5) * 2.0);
      float bandBias = mix(layerSeed - 0.5, sgn * pow(abs(layerSeed - 0.5) * 2.0, 0.72) * 0.5, 0.65);
      float targetAngle = 3.14159265 + bandBias * uSpread;

      float totalLen = uLength * (0.82 + 0.34 * aSeed1.w) * uReveal;
      float ds = totalLen / 20.0;
      vec2 p = oW;
      float s0 = max(0.18, totalLen * (0.25 + 0.35 * aSeed2.x));
      float waveFreq = 1.6 + aSeed2.z * 2.0;
      float waveAmp = uWaveAmp * (0.35 + 0.65 * aSeed1.y);
      float az = (aSeed2.w - 0.5) * 1.4;
      float closeLens = (aSeed1.z > 0.965) ? 1.45 : 0.28;
      float zPos = 0.0;

      for (int i = 0; i < 20; i++) {
        float frac = float(i) / 20.0;
        float arc = frac * totalLen;
        float stemMask = (uSharedStem > 0.5) ? smoothstep(0.08, 0.24, frac) : 1.0;
        float b1 = 1.0 - exp(-arc / s0);
        float b2 = 1.0 - exp(-(arc * arc) / (s0 * s0));
        float bend = mix(b1, b2, 0.45) * stemMask;

        float waveGate = smoothstep(0.0, 0.35, frac);
        float wave = sin(arc * waveFreq + aSeed2.x * 6.2831 - uTime * (0.7 + aSeed2.y * 0.9) * 1.4) * waveAmp * waveGate;

        float extraCurl = aSeed1.w * (1.0 - aSeed2.z) * bandBias * 0.55 * uCurl * frac;
        float theta = mix(3.14159265, targetAngle, bend) + wave + extraCurl;

        // Gravity droop capped at -1.62 rad (straight down, never curls back)
        float gravity = uDroop * frac * frac * stemMask * 0.85;
        float curYDir = sin(theta) - gravity;
        float curXDir = cos(theta);
        float hAng = atan(curYDir, curXDir);
        if (hAng < -1.62 && curYDir < 0.0) hAng = -1.62;

        vec2 dir = vec2(cos(hAng), sin(hAng));
        p += dir * (ds * tNorm);
        zPos += sin(az) * ds * tNorm * closeLens;
      }
      return vec3(p, zPos);
    }

    if (uMode < 1.5) {
      // MODE 1: BEAM -> HOURGLASS -> SATIN CATMULL-ROM TUBE
      float strandIdx = floor(aSeed2.w * 72.0) / 72.0;
      float ph = mix(aSeed2.w, strandIdx, uHourglassMix) * 6.2831853;
      float r = uBundleRad * (0.65 + 0.5 * aSeed1.y);

      // Horn beam resting geometry (from W2 pointing left)
      vec2 ancW = toWorldXY(vec2(uWallX, 0.5));
      float beamLen = uLength * uReveal;
      float u = tNorm;
      float hornProfile = mix(0.06, 1.0, smoothstep(0.0, 0.85, u));
      float rHorn = r * hornProfile;
      vec3 pHorn = vec3(ancW.x - u * beamLen, ancW.y + sin(ph) * rHorn, cos(ph) * rHorn);
      // Roll beam around X-axis
      float cr = cos(uRoll);
      float sr = sin(uRoll);
      vec2 rYZ = vec2(pHorn.y * cr - pHorn.z * sr, pHorn.y * sr + pHorn.z * cr);
      pHorn.y = rYZ.x;
      pHorn.z = rYZ.y;

      // Ruled hourglass between two rings offset by uHourglassTwist
      float ringR = uBundleRad * (0.85 + 0.25 * aSeed1.y);
      float ph0 = ph;
      float ph1 = ph + uHourglassTwist;
      vec3 end0 = vec3(ringR * cos(ph0), -1.15 * uHalfH, ringR * sin(ph0));
      vec3 end1 = vec3(ringR * cos(ph1), 1.15 * uHalfH, ringR * sin(ph1));
      vec3 pHour = mix(end0, end1, u);
      // Lean / rotate hourglass by uRoll
      pHour.xy = mat2(cos(uRoll * 0.45), -sin(uRoll * 0.45), sin(uRoll * 0.45), cos(uRoll * 0.45)) * pHour.xy;

      // Satin 16-pt Catmull-Rom tube
      vec3 cPos = catmullRom(u);
      vec3 cNext = catmullRom(min(1.0, u + 0.02));
      vec3 tang = cNext - cPos;
      vec3 tDir = (length(tang) < 1e-5) ? vec3(1.0, 0.0, 0.0) : normalize(tang);
      vec3 refUp = abs(tDir.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
      vec3 norm = normalize(cross(tDir, refUp));
      vec3 binorm = normalize(cross(tDir, norm));
      float tubeRad = uBundleRad * (0.82 + 0.35 * aSeed1.y);
      vec3 pTube = cPos + (norm * cos(ph) + binorm * sin(ph)) * tubeRad;

      // Apply tube scale, X-tilt and drift
      float ctx = cos(uTubeTiltX);
      float stx = sin(uTubeTiltX);
      pTube.yz = vec2(pTube.y * ctx - pTube.z * stx, pTube.y * stx + pTube.z * ctx);
      pTube = pTube * uTubeScale + vec3(uTubeDriftX * uHalfW * 2.0, -uTubeDriftX * uHalfH * 0.55, 0.0);

      float rim = pow(abs(cos(ph)), 2.0);
      radialShade = mix(1.0, mix(0.12, 1.5, rim), uTubeMix);

      vec3 pBlended = mix(pHorn, pHour, uHourglassMix);
      return mix(pBlended, pTube, uTubeMix);
    }

    // MODE 2: RADIAL IRIS (720 fibres on shallow cone facing camera)
    float angle = aSeed2.w * 6.2831853 + (aSeed1.x - 0.5) * 0.04;
    float jitter = 0.86 + 0.24 * aSeed1.w;
    float rIn = uIrisInner * (0.9 + 0.2 * aSeed1.x);
    float rOut = uIrisOuter * jitter;
    float rad = mix(rIn, rOut, tNorm) * min(uHalfW, uHalfH) * 1.15;
    vec2 cen = toWorldXY(uOrigin);
    vec3 pIris = vec3(cos(angle) * rad, sin(angle) * rad, (1.0 - tNorm) * 0.32);
    float ci = cos(uIrisTilt);
    float si = sin(uIrisTilt);
    pIris.yz = vec2(pIris.y * ci - pIris.z * si, pIris.y * si + pIris.z * ci);
    pIris.xy += cen;
    return pIris;
  }

  vec4 projectToClip(vec3 worldPos, out float eyeZ) {
    // Camera at (0, 0, 6 - uCamZ) yawed by uCamYaw
    vec3 rel = worldPos - vec3(0.0, 0.0, 6.0 - uCamZ);
    float cy = cos(uCamYaw);
    float sy = sin(uCamYaw);
    vec3 camSpace = vec3(rel.x * cy - rel.z * sy, rel.y, rel.x * sy + rel.z * cy);
    eyeZ = -camSpace.z;
    float f = 1.0 / tan(radians(15.0)); // vertical FOV 30 deg -> half = 15 deg
    float aspect = max(0.3, uRes.x / max(1.0, uRes.y));
    float wClip = max(0.15, eyeZ);
    return vec4(camSpace.x * f / aspect, camSpace.y * f, (eyeZ - 0.1) * 0.01, wClip);
  }

  void main() {
    if (aSeed2.w > uDensity || uAlpha <= 0.002) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      vAlpha = 0.0;
      return;
    }

    float t = aSeg.x;
    float dt = 1.0 / 96.0;
    float s0, s1, s2;
    vec3 p0 = evalCenter(t, s0);
    vec3 pNext = evalCenter(min(1.0, t + dt), s1);
    vec3 pPrev = evalCenter(max(0.0, t - dt), s2);

    float wCur, wN, wP;
    vec4 cCur = projectToClip(p0, wCur);
    vec4 cNext = projectToClip(pNext, wN);
    vec4 cPrev = projectToClip(pPrev, wP);

    vec2 ndcCur = cCur.xy / cCur.w;
    vec2 ndcNext = cNext.xy / cNext.w;
    vec2 ndcPrev = cPrev.xy / cPrev.w;

    vec2 scrCur = (ndcCur * 0.5 + 0.5) * uRes;
    vec2 scrDelta = ((ndcNext - ndcPrev) * 0.5) * uRes;
    vec2 tang = (length(scrDelta) < 1e-4) ? vec2(1.0, 0.0) : normalize(scrDelta);
    vec2 normPx = vec2(-tang.y, tang.x);

    float randW = 0.55 + 0.9 * aSeed1.y;
    float sharpPx = uBaseWidth * uDpr * (6.0 / max(0.4, wCur)) * randW;
    float dofBlur = abs(wCur - uFocusZ) * uDof * uDpr;
    float totalPx = sharpPx + dofBlur;
    float dofAtten = clamp(sharpPx / max(0.001, totalPx), 0.05, 1.0);

    vec2 offsetNdc = (normPx * aSeg.y * totalPx * 0.5) / (uRes * 0.5);
    gl_Position = vec4(cCur.xy + offsetNdc * cCur.w, cCur.z, cCur.w);

    // Tip fade over soft 6% band
    float tipFade = smoothstep(1.0, 0.94, t) * smoothstep(0.0, 0.04, t);

    // Wall dim left of ragged x edge
    float sx = ndcCur.x * 0.5 + 0.5;
    float ragWall = uWallX + (aSeed1.z - 0.5) * 0.035;
    float wallMask = mix(1.0 - uWallDim, 1.0, smoothstep(ragWall - 0.03, ragWall + 0.03, sx));

    float distFade = (uMode > 1.5) ? mix(1.1, 0.7, t) : 1.0;
    float brightness = (0.55 + 0.9 * aSeed1.z) * s0 * distFade;

    vSide = aSeg.y;
    vT = t;
    vAlpha = uAlpha * dofAtten * tipFade * wallMask * brightness;
    vHeat = clamp(brightness * (1.0 - t * 0.45), 0.0, 1.5);
    vSat = clamp(t * 0.95 + (1.0 - aSeed1.z) * 0.3, 0.0, 1.0);
  }`;

  const STRAND_FS = `#version 300 es
  precision highp float;

  in float vSide;
  in float vT;
  in float vAlpha;
  in float vHeat;
  in float vSat;

  uniform vec3 uColHi;
  uniform vec3 uColGold;
  uniform vec3 uColDeep;

  out vec4 outCol;

  void main() {
    if (vAlpha <= 0.001) discard;
    float x = vSide;
    float body = exp(-x * x * 2.4);
    float core = exp(-x * x * 14.0);
    vec3 bodyCol = mix(uColGold, uColDeep, clamp(vSat, 0.0, 1.0));
    vec3 col = bodyCol * body + uColHi * (core * 0.9 * vHeat);
    outCol = vec4(col * vAlpha, vAlpha);
  }`;

  const BEAD_VS = `#version 300 es
  precision highp float;

  in vec4 aSeed1;
  in vec4 aSeed2;

  uniform vec2 uRes;
  uniform float uDpr;
  uniform float uHalfW;
  uniform float uHalfH;
  uniform float uTime;
  uniform vec2 uOrigin;
  uniform float uLength;
  uniform float uSpread;
  uniform float uWaveAmp;
  uniform float uDroop;
  uniform float uCurl;
  uniform float uCamZ;
  uniform float uCamYaw;
  uniform float uShiftX;
  uniform float uWallX;
  uniform float uBeadAlpha;
  uniform float uBiDir;
  uniform float uSharedStem;
  uniform float uBokehMode; // 0: wall beads, 1: 30 drifting bokeh discs

  out float vAlpha;
  out float vSoftDisc;

  vec2 toWorldXY(vec2 s) {
    return vec2((s.x - 0.5) * 2.0 * uHalfW, (0.5 - s.y) * 2.0 * uHalfH);
  }

  vec3 evalAtT(float tNorm) {
    vec2 oW = toWorldXY(uOrigin);
    oW.x += uShiftX * uHalfW * 2.0;
    float sgn = (uBiDir > 0.5) ? (step(0.5, aSeed2.w) * 2.0 - 1.0) : ((aSeed1.x - 0.5) * 2.0);
    float bandBias = mix(aSeed1.x - 0.5, sgn * pow(abs(aSeed1.x - 0.5) * 2.0, 0.72) * 0.5, 0.65);
    float targetAngle = 3.14159265 + bandBias * uSpread;
    float totalLen = uLength * (0.82 + 0.34 * aSeed1.w);
    float ds = totalLen / 28.0;
    vec2 p = oW;
    float s0 = max(0.18, totalLen * (0.25 + 0.35 * aSeed2.x));
    float waveFreq = 1.6 + aSeed2.z * 2.0;
    float waveAmp = uWaveAmp * (0.35 + 0.65 * aSeed1.y);
    float az = (aSeed2.w - 0.5) * 1.4;
    float zPos = 0.0;

    for (int i = 0; i < 28; i++) {
      float frac = float(i) / 28.0;
      if (frac > tNorm) break;
      float arc = frac * totalLen;
      float stemMask = (uSharedStem > 0.5) ? smoothstep(0.08, 0.24, frac) : 1.0;
      float b1 = 1.0 - exp(-arc / s0);
      float b2 = 1.0 - exp(-(arc * arc) / (s0 * s0));
      float bend = mix(b1, b2, 0.45) * stemMask;
      float wave = sin(arc * waveFreq + aSeed2.x * 6.2831 - uTime * (0.7 + aSeed2.y * 0.9) * 1.4) * waveAmp * smoothstep(0.0, 0.35, frac);
      float theta = mix(3.14159265, targetAngle, bend) + wave + aSeed1.w * (1.0 - aSeed2.z) * bandBias * 0.55 * uCurl * frac;
      float gravity = uDroop * frac * frac * stemMask * 0.85;
      float curYDir = sin(theta) - gravity;
      float hAng = atan(curYDir, cos(theta));
      if (hAng < -1.62 && curYDir < 0.0) hAng = -1.62;
      p += vec2(cos(hAng), sin(hAng)) * ds;
      zPos += sin(az) * ds * 0.28;
    }
    return vec3(p, zPos);
  }

  void main() {
    if (uBeadAlpha <= 0.002) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      vAlpha = 0.0;
      return;
    }

    if (uBokehMode > 0.5) {
      // 30 large defocused bokeh gold discs drifting slowly left
      float sx = fract(aSeed1.x - uTime * (0.012 + 0.014 * aSeed2.y) - uShiftX * 0.18);
      float sy = clamp(aSeed1.y + sin(uTime * 0.4 + aSeed2.x * 6.283) * 0.035, 0.05, 0.95);
      vec2 ndc = vec2(sx * 2.0 - 1.0, (1.0 - sy) * 2.0 - 1.0);
      gl_Position = vec4(ndc, 0.0, 1.0);
      float sz = (10.0 + aSeed1.z * aSeed1.z * 150.0) * uDpr;
      gl_PointSize = sz * (uRes.x < 700.0 ? 0.65 : 1.0);
      vAlpha = uBeadAlpha * 0.42 * (0.55 + 0.45 * aSeed2.z);
      vSoftDisc = 1.0;
      return;
    }

    // Wall bead sprites (62% lock onto ragged wall edge crossing)
    float targetWall = uWallX + (aSeed1.z - 0.5) * 0.035 - 0.008;
    float bestT = aSeed2.x * 0.55 + 0.18;
    if (aSeed2.w < 0.62) {
      float lo = 0.05;
      float hi = 0.95;
      for (int s = 0; s < 10; s++) {
        float mid = 0.5 * (lo + hi);
        vec3 pm = evalAtT(mid);
        float mx = (pm.x / (2.0 * uHalfW)) + 0.5;
        if (mx > targetWall) lo = mid; else hi = mid;
      }
      bestT = 0.5 * (lo + hi);
    }

    vec3 pos = evalAtT(bestT);
    vec3 rel = pos - vec3(0.0, 0.0, 6.0 - uCamZ);
    float cy = cos(uCamYaw);
    float sy = sin(uCamYaw);
    vec3 cam = vec3(rel.x * cy - rel.z * sy, rel.y, rel.x * sy + rel.z * cy);
    float eyeZ = max(0.15, -cam.z);
    float f = 1.0 / tan(radians(15.0));
    float aspect = max(0.3, uRes.x / max(1.0, uRes.y));
    float jitter = (aSeed2.z - 0.5) * 0.018;
    gl_Position = vec4(cam.x * f / aspect + jitter * eyeZ, cam.y * f, 0.0, eyeZ);

    bool isBigDisc = (aSeed1.w > 0.93);
    float basePx = (3.0 + aSeed1.z * aSeed1.z * 10.0) * (6.0 / eyeZ);
    basePx = min(basePx, 13.0);
    if (uRes.x < 700.0) basePx *= 0.72;
    if (isBigDisc) basePx = min(basePx * 7.0, 110.0);
    gl_PointSize = basePx * uDpr;

    float bright = 0.7 + 1.2 * aSeed2.y;
    vAlpha = uBeadAlpha * bright * (isBigDisc ? 0.16 : 1.0);
    vSoftDisc = isBigDisc ? 1.0 : 0.0;
  }`;

  const BEAD_FS = `#version 300 es
  precision highp float;

  in float vAlpha;
  in float vSoftDisc;

  uniform vec3 uColHi;
  uniform vec3 uColGold;

  out vec4 outCol;

  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;
    float fall = vSoftDisc > 0.5 ? exp(-r2 * 2.8) : exp(-r2 * 5.2);
    vec3 col = mix(uColGold, uColHi, fall);
    outCol = vec4(col * fall * vAlpha, fall * vAlpha);
  }`;

  const QUAD_VS = `#version 300 es
  precision highp float;
  out vec2 vUv;
  void main() {
    vec2 pos = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
    vUv = pos * 0.5 + 0.5;
    gl_Position = vec4(pos, 0.0, 1.0);
  }`;

  const BLUR_FS = `#version 300 es
  precision highp float;
  in vec2 vUv;
  uniform sampler2D uTex;
  uniform vec2 uDir;
  out vec4 outCol;
  void main() {
    const float w[5] = float[](0.227027, 0.1945946, 0.1216216, 0.054054, 0.016216);
    vec3 sum = texture(uTex, vUv).rgb * w[0];
    for (int i = 1; i < 5; i++) {
      vec2 off = uDir * float(i);
      sum += texture(uTex, vUv + off).rgb * w[i];
      sum += texture(uTex, vUv - off).rgb * w[i];
    }
    outCol = vec4(sum, 1.0);
  }`;

  const COMP_FS = `#version 300 es
  precision highp float;
  in vec2 vUv;
  uniform sampler2D uSharp;
  uniform sampler2D uBlur4;
  uniform sampler2D uBlur8;
  uniform vec3 uStageLin;
  out vec4 outCol;
  void main() {
    vec3 s = texture(uSharp, vUv).rgb;
    vec3 b4 = texture(uBlur4, vUv).rgb;
    vec3 b8 = texture(uBlur8, vUv).rgb;
    vec3 hdr = s + b4 * 0.26 + b8 * 0.34;
    vec3 tone = 1.0 - exp(-hdr * 0.95);
    vec3 lin = uStageLin + tone * (1.0 - uStageLin * 0.35);
    vec3 srgb = pow(clamp(lin, 0.0, 1.0), vec3(1.0 / 2.2));
    outCol = vec4(srgb, 1.0);
  }`;

  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error("Shader compile error:", gl.getShaderInfoLog(sh));
      return null;
    }
    return sh;
  }

  function linkProgram(gl, vsSrc, fsSrc) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) return null;
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error("Program link error:", gl.getProgramInfoLog(prog));
      return null;
    }
    return prog;
  }

  function hexToLinear(hex) {
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;
    return [r * r, g * g, b * b];
  }

  function makeSeeds(count, seedBase) {
    const rng = mulberry32(seedBase);
    const s1 = new Float32Array(count * 4);
    const s2 = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      s1[i * 4 + 0] = rng();
      s1[i * 4 + 1] = rng();
      s1[i * 4 + 2] = rng();
      s1[i * 4 + 3] = rng();
      s2[i * 4 + 0] = rng();
      s2[i * 4 + 1] = rng();
      s2[i * 4 + 2] = rng();
      s2[i * 4 + 3] = i / Math.max(1, count - 1);
    }
    return { s1, s2 };
  }

  function createFBO(gl, w, h, useFloat) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const intFmt = useFloat ? gl.RGBA16F : gl.RGBA8;
    const fmt = gl.RGBA;
    const type = useFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    gl.texImage2D(gl.TEXTURE_2D, 0, intFmt, w, h, 0, fmt, type, null);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex, w, h, ok };
  }

  window.initEnergyFibres = function initEnergyFibres(canvas, onFrameCallback) {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance" });
    if (!gl) return null;

    const floatExt = gl.getExtension("EXT_color_buffer_float");
    let useFloat = Boolean(floatExt);

    const strandProg = linkProgram(gl, STRAND_VS, STRAND_FS);
    const beadProg = linkProgram(gl, BEAD_VS, BEAD_FS);
    const blurProg = linkProgram(gl, QUAD_VS, BLUR_FS);
    const compProg = linkProgram(gl, QUAD_VS, COMP_FS);
    if (!strandProg || !beadProg || !blurProg || !compProg) return null;

    // Instanced segment geometry (96 segments -> 97 pairs = 194 verts)
    const SEGMENTS = 96;
    const segVerts = new Float32Array((SEGMENTS + 1) * 4);
    for (let i = 0; i <= SEGMENTS; i++) {
      const t = i / SEGMENTS;
      segVerts[i * 4 + 0] = t;
      segVerts[i * 4 + 1] = -1;
      segVerts[i * 4 + 2] = t;
      segVerts[i * 4 + 3] = 1;
    }
    const segBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, segBuf);
    gl.bufferData(gl.ARRAY_BUFFER, segVerts, gl.STATIC_DRAW);

    function createStrandVAO(count, seedNum) {
      const { s1, s2 } = makeSeeds(count, seedNum);
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);

      gl.bindBuffer(gl.ARRAY_BUFFER, segBuf);
      const locSeg = gl.getAttribLocation(strandProg, "aSeg");
      gl.enableVertexAttribArray(locSeg);
      gl.vertexAttribPointer(locSeg, 2, gl.FLOAT, false, 0, 0);

      const b1 = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b1);
      gl.bufferData(gl.ARRAY_BUFFER, s1, gl.STATIC_DRAW);
      const l1 = gl.getAttribLocation(strandProg, "aSeed1");
      gl.enableVertexAttribArray(l1);
      gl.vertexAttribPointer(l1, 4, gl.FLOAT, false, 0, 0);
      gl.vertexAttribDivisor(l1, 1);

      const b2 = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b2);
      gl.bufferData(gl.ARRAY_BUFFER, s2, gl.STATIC_DRAW);
      const l2 = gl.getAttribLocation(strandProg, "aSeed2");
      gl.enableVertexAttribArray(l2);
      gl.vertexAttribPointer(l2, 4, gl.FLOAT, false, 0, 0);
      gl.vertexAttribDivisor(l2, 1);

      gl.bindVertexArray(null);
      return { vao, count };
    }

    function createBeadVAO(count, seedNum) {
      const { s1, s2 } = makeSeeds(count, seedNum);
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);

      const b1 = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b1);
      gl.bufferData(gl.ARRAY_BUFFER, s1, gl.STATIC_DRAW);
      const l1 = gl.getAttribLocation(beadProg, "aSeed1");
      gl.enableVertexAttribArray(l1);
      gl.vertexAttribPointer(l1, 4, gl.FLOAT, false, 0, 0);

      const b2 = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b2);
      gl.bufferData(gl.ARRAY_BUFFER, s2, gl.STATIC_DRAW);
      const l2 = gl.getAttribLocation(beadProg, "aSeed2");
      gl.enableVertexAttribArray(l2);
      gl.vertexAttribPointer(l2, 4, gl.FLOAT, false, 0, 0);

      gl.bindVertexArray(null);
      return { vao, count };
    }

    const vaoHero = createStrandVAO(300, 101);
    const vaoBrush = createStrandVAO(460, 202);
    const vaoBeam = createStrandVAO(250, 303);
    const vaoIris = createStrandVAO(720, 404);
    const vaoWall1 = createBeadVAO(300, 505);
    const vaoWall2 = createBeadVAO(300, 606);
    const vaoBokeh = createBeadVAO(30, 707);
    const quadVAO = gl.createVertexArray();

    const colStageLin = hexToLinear("#0e0904");
    const colHiLin = hexToLinear("#f7e6c4");
    const colGoldLin = hexToLinear("#e7bd64");
    const colDeepLin = hexToLinear("#a56e36");

    let fboSharp, fbo4A, fbo4B, fbo8A, fbo8B;
    let curW = 0;
    let curH = 0;
    let curDpr = 1;

    function ensureSize() {
      curDpr = Math.min(window.devicePixelRatio || 1, 1.6);
      const w = Math.max(1, Math.floor(window.innerWidth * curDpr));
      const h = Math.max(1, Math.floor(window.innerHeight * curDpr));
      if (w === curW && h === curH && fboSharp) return;
      curW = w;
      curH = h;
      canvas.width = w;
      canvas.height = h;
      fboSharp = createFBO(gl, w, h, useFloat);
      if (useFloat && !fboSharp.ok) {
        useFloat = false;
        fboSharp = createFBO(gl, w, h, false);
      }
      const w4 = Math.max(1, Math.floor(w / 4));
      const h4 = Math.max(1, Math.floor(h / 4));
      const w8 = Math.max(1, Math.floor(w / 8));
      const h8 = Math.max(1, Math.floor(h / 8));
      fbo4A = createFBO(gl, w4, h4, useFloat);
      fbo4B = createFBO(gl, w4, h4, useFloat);
      fbo8A = createFBO(gl, w8, h8, useFloat);
      fbo8B = createFBO(gl, w8, h8, useFloat);
    }

    const tubeFlat = new Float32Array(TUBE_POINTS.length * 3);
    for (let i = 0; i < TUBE_POINTS.length; i++) {
      tubeFlat[i * 3 + 0] = TUBE_POINTS[i][0];
      tubeFlat[i * 3 + 1] = TUBE_POINTS[i][1];
      tubeFlat[i * 3 + 2] = TUBE_POINTS[i][2];
    }

    function setCommonStrandUniforms(aspect, halfW, halfH, elapsedSec) {
      gl.uniform2f(gl.getUniformLocation(strandProg, "uRes"), curW, curH);
      gl.uniform1f(gl.getUniformLocation(strandProg, "uDpr"), curDpr);
      gl.uniform1f(gl.getUniformLocation(strandProg, "uHalfW"), halfW);
      gl.uniform1f(gl.getUniformLocation(strandProg, "uHalfH"), halfH);
      gl.uniform1f(gl.getUniformLocation(strandProg, "uTime"), elapsedSec);
      gl.uniform3fv(gl.getUniformLocation(strandProg, "uColHi"), colHiLin);
      gl.uniform3fv(gl.getUniformLocation(strandProg, "uColGold"), colGoldLin);
      gl.uniform3fv(gl.getUniformLocation(strandProg, "uColDeep"), colDeepLin);
      gl.uniform3fv(gl.getUniformLocation(strandProg, "uTubePts"), tubeFlat);
    }

    const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let sSm = 0;
    let lastNow = performance.now();
    const startClock = lastNow;
    let rafId = 0;

    function frame(now) {
      rafId = requestAnimationFrame(frame);
      if (document.hidden) {
        lastNow = now;
        return;
      }

      const dt = Math.min(0.1, Math.max(0.001, (now - lastNow) * 0.001));
      lastNow = now;
      const elapsedSec = reduced ? 3.5 : (now - startClock) * 0.001;

      const K = Math.max(1, 0.22 * window.innerHeight);
      const targetS = Math.max(0, Math.min(22, window.scrollY / K));
      if (reduced) {
        sSm = targetS;
      } else {
        sSm = targetS + (sSm - targetS) * Math.exp(-dt / 0.15);
      }

      const tau = evalPiecewise(sSm, [0, 2.5, 3.0, 10.5, 11.1, 18.0], [3.2, 5.7, 7.0, 14.5, 15.7, 22.6]);

      if (typeof onFrameCallback === "function") {
        onFrameCallback({ sSm, tau, elapsedSec, reduced });
      }

      ensureSize();
      const aspect = curW / Math.max(1, curH);
      const halfH = 6.0 * Math.tan((15.0 * Math.PI) / 180.0);
      const halfW = halfH * aspect;
      const isNarrow = window.innerWidth <= 820 || aspect < 1.0;

      const introLen = reduced ? 1.0 : TRACKS.heroIntroLen(elapsedSec);
      const introDensity = reduced ? 1.0 : TRACKS.heroIntroDensity(elapsedSec);
      const introSettle = reduced ? 1.0 : TRACKS.heroIntroSettle(elapsedSec);
      const bokehIntro = reduced ? 1.0 : TRACKS.bokehIntro(elapsedSec);

      const camZ = TRACKS.camZ(tau);
      const camYaw = TRACKS.camYaw(tau);
      const heroY = (isNarrow ? 0.36 : 0.55) + TRACKS.heroOriginDrop(tau);
      const fanLenScale = isNarrow ? 1.5 : 1.0;
      const fanSpreadScale = isNarrow ? 0.85 : 1.0;
      const narrowObjScale = isNarrow ? 0.68 : 1.0;

      gl.bindFramebuffer(gl.FRAMEBUFFER, fboSharp.fbo);
      gl.viewport(0, 0, curW, curH);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);

      // -----------------------------------------------------------------
      // DRAW STRANDS
      // -----------------------------------------------------------------
      gl.useProgram(strandProg);
      setCommonStrandUniforms(aspect, halfW, halfH, elapsedSec);

      // 1) Hero Fan
      const heroAlpha = TRACKS.heroAlpha(tau) * Math.min(1, introLen * 1.4);
      if (heroAlpha > 0.002) {
        gl.bindVertexArray(vaoHero.vao);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uMode"), 0.0);
        gl.uniform2f(gl.getUniformLocation(strandProg, "uOrigin"), 1.0, heroY);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uLength"), 2.1 * halfW * fanLenScale);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uSpread"), 2.05 * fanSpreadScale * TRACKS.heroSpreadMul(tau));
        gl.uniform1f(gl.getUniformLocation(strandProg, "uReveal"), introLen);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uWaveAmp"), TRACKS.heroWaveAmp(tau));
        gl.uniform1f(gl.getUniformLocation(strandProg, "uDroop"), 0.08);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uCurl"), TRACKS.heroCurl(tau));
        gl.uniform1f(gl.getUniformLocation(strandProg, "uBaseWidth"), 2.1);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uFocusZ"), 6.0 - camZ * 0.9);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uDof"), 0.85);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uCamZ"), camZ);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uCamYaw"), camYaw);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uDensity"), introDensity * TRACKS.heroDensityMul(tau));
        gl.uniform1f(gl.getUniformLocation(strandProg, "uAlpha"), heroAlpha);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uWallX"), TRACKS.wall1X(tau));
        gl.uniform1f(gl.getUniformLocation(strandProg, "uWallDim"), 0.70 * introSettle);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uShiftX"), TRACKS.heroShiftRight(tau));
        gl.uniform1f(gl.getUniformLocation(strandProg, "uSnapAngles"), 1.0);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uBiDir"), 0.0);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uSharedStem"), 0.0);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uHourglassMix"), 0.0);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uTubeMix"), 0.0);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (SEGMENTS + 1) * 2, vaoHero.count);
      }

      // 2) Line-1 -> Node Brush
      const brushAlpha = TRACKS.brushAlpha(tau);
      const line1Rev = TRACKS.line1Reveal(tau);
      if (line1Rev > 0.002 && tau < 8.4) {
        gl.bindVertexArray(vaoBeam.vao);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uMode"), 0.0);
        gl.uniform2f(gl.getUniformLocation(strandProg, "uOrigin"), 1.0, 0.50);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uLength"), 0.90 * halfW * fanLenScale);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uSpread"), 0.02);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uReveal"), line1Rev);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uWaveAmp"), 0.01);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uDroop"), 0.0);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uCurl"), 0.0);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uBaseWidth"), 2.4);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uFocusZ"), 6.0);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uDof"), 0.4);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uCamZ"), camZ * 0.65);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uCamYaw"), camYaw * 0.5);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uDensity"), 0.06);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uAlpha"), 1.2 * (1.0 - smoothstepJS(7.0, 8.2, tau)));
        gl.uniform1f(gl.getUniformLocation(strandProg, "uWallX"), -2.0);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uWallDim"), 0.0);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uShiftX"), 0.0);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uSnapAngles"), 0.0);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uBiDir"), 0.0);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uSharedStem"), 0.0);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (SEGMENTS + 1) * 2, vaoBeam.count);
      }

      if (brushAlpha > 0.002) {
        gl.bindVertexArray(vaoBrush.vao);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uMode"), 0.0);
        gl.uniform2f(gl.getUniformLocation(strandProg, "uOrigin"), TRACKS.brushOriginX(tau), TRACKS.brushOriginY(tau));
        gl.uniform1f(gl.getUniformLocation(strandProg, "uLength"), 1.30 * halfW * fanLenScale);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uSpread"), TRACKS.brushSpread(tau) * fanSpreadScale);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uReveal"), TRACKS.brushReveal(tau));
        gl.uniform1f(gl.getUniformLocation(strandProg, "uWaveAmp"), 0.08);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uDroop"), TRACKS.brushDroop(tau));
        gl.uniform1f(gl.getUniformLocation(strandProg, "uCurl"), 0.14);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uBaseWidth"), TRACKS.brushWidthMul(tau));
        gl.uniform1f(gl.getUniformLocation(strandProg, "uFocusZ"), 6.0 + TRACKS.brushFocusOff(tau));
        gl.uniform1f(gl.getUniformLocation(strandProg, "uDof"), 1.0);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uCamZ"), camZ * 0.45);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uCamYaw"), camYaw * 0.4);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uDensity"), 1.0);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uAlpha"), brushAlpha);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uWallX"), TRACKS.wall2X(tau));
        gl.uniform1f(gl.getUniformLocation(strandProg, "uWallDim"), 0.70 * TRACKS.wall2Strength(tau));
        gl.uniform1f(gl.getUniformLocation(strandProg, "uShiftX"), 0.0);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uSnapAngles"), 0.0);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uBiDir"), 1.0);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uSharedStem"), 1.0);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (SEGMENTS + 1) * 2, vaoBrush.count);
      }

      // 3) Mode 1: Beam -> Twist Hourglass -> Collapsing Braided Satin Tube
      const beamAlpha = TRACKS.beamAlpha(tau);
      if (beamAlpha > 0.002) {
        gl.bindVertexArray(vaoBeam.vao);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uMode"), 1.0);
        gl.uniform2f(gl.getUniformLocation(strandProg, "uOrigin"), 0.5, 0.5);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uLength"), 1.65 * halfW * narrowObjScale);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uReveal"), TRACKS.beamReveal(tau));
        gl.uniform1f(gl.getUniformLocation(strandProg, "uWallX"), TRACKS.beamAnchorX(tau));
        gl.uniform1f(gl.getUniformLocation(strandProg, "uWallDim"), 0.0);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uRoll"), TRACKS.beamRoll(tau));
        gl.uniform1f(gl.getUniformLocation(strandProg, "uBundleRad"), TRACKS.beamRadius(tau) * narrowObjScale);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uHourglassMix"), TRACKS.hourglassMix(tau));
        gl.uniform1f(gl.getUniformLocation(strandProg, "uHourglassTwist"), TRACKS.hourglassTwist(tau));
        gl.uniform1f(gl.getUniformLocation(strandProg, "uTubeMix"), TRACKS.tubeMix(tau));
        gl.uniform1f(gl.getUniformLocation(strandProg, "uTubeScale"), TRACKS.tubeScale(tau) * narrowObjScale);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uTubeDriftX"), TRACKS.tubeDriftX(tau));
        gl.uniform1f(gl.getUniformLocation(strandProg, "uTubeTiltX"), TRACKS.tubeTiltX(tau));
        gl.uniform1f(gl.getUniformLocation(strandProg, "uBaseWidth"), TRACKS.beamWidthMul(tau));
        gl.uniform1f(gl.getUniformLocation(strandProg, "uFocusZ"), 6.0 + TRACKS.beamFocusOff(tau));
        gl.uniform1f(gl.getUniformLocation(strandProg, "uDof"), 0.75);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uCamZ"), camZ);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uCamYaw"), 0.0);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uDensity"), 1.0);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uAlpha"), beamAlpha);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (SEGMENTS + 1) * 2, vaoBeam.count);
      }

      // 4) Mode 2: 720-strand Radial Iris
      const irisAlpha = TRACKS.irisAlpha(tau);
      if (irisAlpha > 0.002) {
        gl.bindVertexArray(vaoIris.vao);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uMode"), 2.0);
        gl.uniform2f(gl.getUniformLocation(strandProg, "uOrigin"), 0.5, isNarrow ? 0.32 : TRACKS.irisY(tau));
        gl.uniform1f(gl.getUniformLocation(strandProg, "uIrisInner"), TRACKS.irisInner(tau) * narrowObjScale);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uIrisOuter"), TRACKS.irisOuter(tau) * narrowObjScale);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uIrisTilt"), TRACKS.irisTilt(tau));
        gl.uniform1f(gl.getUniformLocation(strandProg, "uBaseWidth"), 1.85);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uFocusZ"), 6.0);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uDof"), 0.45);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uCamZ"), 0.0);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uCamYaw"), 0.0);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uDensity"), 1.0);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uAlpha"), irisAlpha);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uWallDim"), 0.0);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uHourglassMix"), 0.0);
        gl.uniform1f(gl.getUniformLocation(strandProg, "uTubeMix"), 0.0);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (SEGMENTS + 1) * 2, vaoIris.count);
      }

      // -----------------------------------------------------------------
      // DRAW PARTICLE WALLS (W1, W2) & BOKEH DISCS
      // -----------------------------------------------------------------
      gl.useProgram(beadProg);
      gl.uniform2f(gl.getUniformLocation(beadProg, "uRes"), curW, curH);
      gl.uniform1f(gl.getUniformLocation(beadProg, "uDpr"), curDpr);
      gl.uniform1f(gl.getUniformLocation(beadProg, "uHalfW"), halfW);
      gl.uniform1f(gl.getUniformLocation(beadProg, "uHalfH"), halfH);
      gl.uniform1f(gl.getUniformLocation(beadProg, "uTime"), elapsedSec);
      gl.uniform3fv(gl.getUniformLocation(beadProg, "uColHi"), colHiLin);
      gl.uniform3fv(gl.getUniformLocation(beadProg, "uColGold"), colGoldLin);

      const w1Alpha = TRACKS.wall1BeadAlpha(tau) * introSettle;
      if (w1Alpha > 0.002) {
        gl.bindVertexArray(vaoWall1.vao);
        gl.uniform2f(gl.getUniformLocation(beadProg, "uOrigin"), 1.0, heroY);
        gl.uniform1f(gl.getUniformLocation(beadProg, "uLength"), 2.1 * halfW * fanLenScale);
        gl.uniform1f(gl.getUniformLocation(beadProg, "uSpread"), 2.05 * fanSpreadScale * TRACKS.heroSpreadMul(tau));
        gl.uniform1f(gl.getUniformLocation(beadProg, "uWaveAmp"), TRACKS.heroWaveAmp(tau));
        gl.uniform1f(gl.getUniformLocation(beadProg, "uDroop"), 0.08);
        gl.uniform1f(gl.getUniformLocation(beadProg, "uCurl"), TRACKS.heroCurl(tau));
        gl.uniform1f(gl.getUniformLocation(beadProg, "uCamZ"), camZ);
        gl.uniform1f(gl.getUniformLocation(beadProg, "uCamYaw"), camYaw);
        gl.uniform1f(gl.getUniformLocation(beadProg, "uShiftX"), TRACKS.heroShiftRight(tau));
        gl.uniform1f(gl.getUniformLocation(beadProg, "uWallX"), TRACKS.wall1X(tau));
        gl.uniform1f(gl.getUniformLocation(beadProg, "uBeadAlpha"), w1Alpha);
        gl.uniform1f(gl.getUniformLocation(beadProg, "uBiDir"), 0.0);
        gl.uniform1f(gl.getUniformLocation(beadProg, "uSharedStem"), 0.0);
        gl.uniform1f(gl.getUniformLocation(beadProg, "uBokehMode"), 0.0);
        gl.drawArrays(gl.POINTS, 0, vaoWall1.count);
      }

      const w2Alpha = TRACKS.wall2BeadAlpha(tau);
      if (w2Alpha > 0.002) {
        gl.bindVertexArray(vaoWall2.vao);
        gl.uniform2f(gl.getUniformLocation(beadProg, "uOrigin"), TRACKS.brushOriginX(tau), TRACKS.brushOriginY(tau));
        gl.uniform1f(gl.getUniformLocation(beadProg, "uLength"), 1.30 * halfW * fanLenScale);
        gl.uniform1f(gl.getUniformLocation(beadProg, "uSpread"), TRACKS.brushSpread(tau) * fanSpreadScale);
        gl.uniform1f(gl.getUniformLocation(beadProg, "uWaveAmp"), 0.08);
        gl.uniform1f(gl.getUniformLocation(beadProg, "uDroop"), TRACKS.brushDroop(tau));
        gl.uniform1f(gl.getUniformLocation(beadProg, "uCurl"), 0.14);
        gl.uniform1f(gl.getUniformLocation(beadProg, "uCamZ"), camZ * 0.45);
        gl.uniform1f(gl.getUniformLocation(beadProg, "uCamYaw"), camYaw * 0.4);
        gl.uniform1f(gl.getUniformLocation(beadProg, "uShiftX"), 0.0);
        gl.uniform1f(gl.getUniformLocation(beadProg, "uWallX"), TRACKS.wall2X(tau));
        gl.uniform1f(gl.getUniformLocation(beadProg, "uBeadAlpha"), w2Alpha);
        gl.uniform1f(gl.getUniformLocation(beadProg, "uBiDir"), 1.0);
        gl.uniform1f(gl.getUniformLocation(beadProg, "uSharedStem"), 1.0);
        gl.uniform1f(gl.getUniformLocation(beadProg, "uBokehMode"), 0.0);
        gl.drawArrays(gl.POINTS, 0, vaoWall2.count);
      }

      const bAlpha = TRACKS.bokehAlpha(tau) * bokehIntro;
      if (bAlpha > 0.002) {
        gl.bindVertexArray(vaoBokeh.vao);
        gl.uniform1f(gl.getUniformLocation(beadProg, "uBeadAlpha"), bAlpha);
        gl.uniform1f(gl.getUniformLocation(beadProg, "uShiftX"), (tau - 3.2) * 0.4);
        gl.uniform1f(gl.getUniformLocation(beadProg, "uBokehMode"), 1.0);
        gl.drawArrays(gl.POINTS, 0, vaoBokeh.count);
      }

      // Node-1 glowing anchor spark where Line-1 meets W1
      const n1Glow = TRACKS.node1Glow(tau);
      if (n1Glow > 0.005) {
        gl.bindVertexArray(vaoBokeh.vao);
        gl.uniform1f(gl.getUniformLocation(beadProg, "uBokehMode"), 0.0);
        gl.uniform2f(gl.getUniformLocation(beadProg, "uOrigin"), 0.605, 0.5);
        gl.uniform1f(gl.getUniformLocation(beadProg, "uWallX"), 0.605);
        gl.uniform1f(gl.getUniformLocation(beadProg, "uBeadAlpha"), n1Glow * 0.9);
        gl.drawArrays(gl.POINTS, 0, 8);
      }

      // -----------------------------------------------------------------
      // SEPARABLE 9-TAP GAUSSIAN BLOOM (1/4 and 1/8 resolution, 2 passes each)
      // -----------------------------------------------------------------
      gl.disable(gl.BLEND);
      gl.useProgram(blurProg);
      gl.bindVertexArray(quadVAO);

      // 1/4 Horizontal & Vertical
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo4A.fbo);
      gl.viewport(0, 0, fbo4A.w, fbo4A.h);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, fboSharp.tex);
      gl.uniform1i(gl.getUniformLocation(blurProg, "uTex"), 0);
      gl.uniform2f(gl.getUniformLocation(blurProg, "uDir"), 1.5 / fbo4A.w, 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo4B.fbo);
      gl.bindTexture(gl.TEXTURE_2D, fbo4A.tex);
      gl.uniform2f(gl.getUniformLocation(blurProg, "uDir"), 0.0, 1.5 / fbo4A.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 1/8 Horizontal & Vertical
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo8A.fbo);
      gl.viewport(0, 0, fbo8A.w, fbo8A.h);
      gl.bindTexture(gl.TEXTURE_2D, fbo4B.tex);
      gl.uniform2f(gl.getUniformLocation(blurProg, "uDir"), 1.8 / fbo8A.w, 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo8B.fbo);
      gl.bindTexture(gl.TEXTURE_2D, fbo8A.tex);
      gl.uniform2f(gl.getUniformLocation(blurProg, "uDir"), 0.0, 1.8 / fbo8A.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // Composite onto screen with tone curve 1 - exp(-c * 0.95) over #0e0904
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, curW, curH);
      gl.useProgram(compProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, fboSharp.tex);
      gl.uniform1i(gl.getUniformLocation(compProg, "uSharp"), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, fbo4B.tex);
      gl.uniform1i(gl.getUniformLocation(compProg, "uBlur4"), 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, fbo8B.tex);
      gl.uniform1i(gl.getUniformLocation(compProg, "uBlur8"), 2);
      gl.uniform3fv(gl.getUniformLocation(compProg, "uStageLin"), colStageLin);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function smoothstepJS(edge0, edge1, x) {
      const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
      return t * t * (3 - 2 * t);
    }

    rafId = requestAnimationFrame(frame);
    return {
      stop() {
        cancelAnimationFrame(rafId);
      },
    };
  };
})();
