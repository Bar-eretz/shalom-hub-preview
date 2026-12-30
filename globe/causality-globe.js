/**
 * <causality-globe> — Zero-dependency embeddable WebGL globe module.
 * Living Atlas (Carved Ivory & Ebony) preset, transparent backdrop by default,
 * slow West-to-East Northern Hemisphere rotation starting on the Middle East,
 * with optional interactive drag-to-turn inertia.
 *
 * Usage:
 *   <script type="module" src="./causality-globe.js"></script>
 *   <causality-globe></causality-globe>
 *   <causality-globe interactive speed="3.5" lat="34" lon="40" background="transparent"></causality-globe>
 */

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;
const DEFAULT_TEX_BASE = new URL('./textures/', import.meta.url).href;

const GLOBE_VERT = `
attribute vec3 aPos;
attribute vec3 aNormal;
attribute vec2 aUv;

uniform mat4 uViewProj;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec2 vUv;

void main() {
  vWorldPos = aPos;
  vNormal = aNormal;
  vUv = aUv;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}
`;

const GLOBE_FRAG = `
precision highp float;

uniform sampler2D uAlbedo;
uniform sampler2D uRelief;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uFillDir;
uniform vec3 uRimDir;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec2 vUv;

vec3 toLinear(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

vec3 toSrgb(vec3 c) {
  return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
}

// Gentle AgX-inspired filmic curve to preserve ivory relief without white clipping
vec3 filmicTone(vec3 c) {
  c = max(c, vec3(0.0));
  vec3 a = c * (2.51 * c + 0.03);
  vec3 b = c * (2.43 * c + 0.59) + 0.14;
  return clamp(a / b, 0.0, 1.0);
}

void main() {
  vec3 albedoSrgb = texture2D(uAlbedo, vUv).rgb;
  vec3 reliefSample = texture2D(uRelief, vUv).rgb;

  float landMask = reliefSample.b;
  vec3 Nsphere = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorldPos);

  // Tangent frame aligned with equirectangular East / North
  vec3 East = normalize(vec3(Nsphere.z, 0.0, -Nsphere.x) + vec3(1e-6, 0.0, 0.0));
  if (length(vec2(Nsphere.x, Nsphere.z)) < 1e-4) {
    East = vec3(1.0, 0.0, 0.0);
  }
  vec3 North = normalize(cross(Nsphere, East));

  // Decode baked tangent-space relief normal (R=East, G=North)
  float reliefScale = mix(1.05, 2.85, landMask);
  float nx = (reliefSample.r * 2.0 - 1.0) * reliefScale;
  float ny = (reliefSample.g * 2.0 - 1.0) * reliefScale;
  float nz = sqrt(max(0.04, 1.0 - min(0.96, nx * nx + ny * ny)));
  vec3 N = normalize(East * nx + North * ny + Nsphere * nz);

  vec3 baseCol = toLinear(albedoSrgb);

  // Diffuse key lighting with subtle wrap for tactile museum sculpture feel
  float ndlRaw = dot(N, uSunDir);
  float ndlSphere = dot(Nsphere, uSunDir);
  float wrapKey = clamp((ndlRaw + 0.14) / 1.14, 0.0, 1.0);
  float macroShade = clamp((ndlSphere + 0.35) / 1.35, 0.0, 1.0);

  // Eduard Imhof warm sunlit ridge / cool slate valley separation
  vec3 warmLight = vec3(1.03, 0.99, 0.93);
  vec3 coolShadow = vec3(0.62, 0.71, 0.84);
  vec3 keyTone = mix(coolShadow, warmLight, smoothstep(0.16, 0.86, wrapKey));

  // Counter-sun studio fill & subtle grazing rim
  float fillAmt = max(0.0, dot(N, uFillDir)) * 0.16;
  float fresnel = pow(clamp(1.0 - max(0.0, dot(Nsphere, V)), 0.0, 1.0), 3.0);
  float rimAmt = fresnel * (0.24 + 0.22 * max(0.0, dot(Nsphere, uRimDir)));

  // Land: matte carved ivory with pronounced sculptural relief & zero white clipping
  float landKeyGain = mix(0.24, 0.96, wrapKey) * mix(0.72, 1.02, macroShade);
  vec3 landLit = baseCol * keyTone * landKeyGain
    + baseCol * vec3(0.68, 0.72, 0.78) * fillAmt
    + vec3(0.28, 0.33, 0.40) * rimAmt * 0.38;

  // Satin matte ebony ocean with subtly legible bathymetry & continental shelves
  vec3 H = normalize(uSunDir + V);
  float specBroad = pow(max(0.0, dot(N, H)), 12.0) * 0.04;
  float oceanKeyGain = mix(0.72, 1.75, wrapKey) * mix(0.78, 1.12, macroShade);
  vec3 oceanBase = baseCol + vec3(0.004, 0.008, 0.014);
  vec3 oceanLit = oceanBase * oceanKeyGain
    + oceanBase * vec3(0.55, 0.68, 0.84) * fillAmt * 1.15
    + vec3(0.10, 0.16, 0.24) * (specBroad + fresnel * 0.42);

  vec3 lit = mix(oceanLit, landLit, landMask);

  // Calibrated exposure matching Globe Studio carved_ivory_ebony reference
  lit *= 0.86;
  vec3 srgb = toSrgb(filmicTone(lit));
  srgb = clamp((srgb - 0.5) * 1.08 + 0.5, 0.0, 1.0);

  // Slight warm/cool subtle split matching Living Atlas
  float lum = dot(srgb, vec3(0.2126, 0.7152, 0.0722));
  srgb *= mix(vec3(0.95, 0.98, 1.04), vec3(1.03, 1.00, 0.95), lum);

  gl_FragColor = vec4(clamp(srgb, 0.0, 1.0), 1.0);
}
`;

const ATMO_VERT = `
attribute vec3 aPos;
attribute vec3 aNormal;

uniform mat4 uViewProj;

varying vec3 vWorldPos;
varying vec3 vNormal;

void main() {
  vWorldPos = aPos;
  vNormal = aNormal;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}
`;

const ATMO_FRAG = `
precision highp float;

uniform vec3 uCamPos;
uniform vec3 uSunDir;

varying vec3 vWorldPos;
varying vec3 vNormal;

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorldPos);

  // Back-face outer shell (radius 1.036): ndotv is 0 at outer rim, ~0.26 right behind globe limb
  float ndotv = max(0.0, -dot(N, V));
  float halo = pow(smoothstep(0.0, 0.29, ndotv), 2.35);
  float sunBias = 0.72 + 0.28 * max(0.0, dot(N, uSunDir));

  vec3 col = vec3(0.55, 0.62, 0.69); // #8C9EA8 Living Atlas steel atmosphere
  float alpha = clamp(halo * sunBias * 0.42, 0.0, 0.44);

  // Premultiplied alpha for clean blending over both dark and light transparent pages
  gl_FragColor = vec4(col * alpha, alpha);
}
`;

function compileShader(gl, type, source) {
  const s = gl.createShader(type);
  gl.shaderSource(s, source);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error('Shader compile error: ' + log);
  }
  return s;
}

function createProgram(gl, vertSrc, fragSrc) {
  const p = gl.createProgram();
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(p);
    gl.deleteProgram(p);
    throw new Error('Program link error: ' + log);
  }
  return p;
}

function buildSphere(radius, segLon, segLat) {
  const verts = [];
  const norms = [];
  const uvs = [];
  const indices = [];

  for (let iv = 0; iv <= segLat; iv++) {
    const v = iv / segLat;
    const lat = (90.0 - v * 180.0) * DEG;
    const cosLat = Math.cos(lat);
    const sinLat = Math.sin(lat);

    for (let iu = 0; iu <= segLon; iu++) {
      const u = iu / segLon;
      const lon = (u * 360.0 - 180.0) * DEG;
      const sinLon = Math.sin(lon);
      const cosLon = Math.cos(lon);

      const nx = cosLat * sinLon;
      const ny = sinLat;
      const nz = cosLat * cosLon;

      verts.push(nx * radius, ny * radius, nz * radius);
      norms.push(nx, ny, nz);
      uvs.push(u, v);
    }
  }

  const stride = segLon + 1;
  for (let iv = 0; iv < segLat; iv++) {
    for (let iu = 0; iu < segLon; iu++) {
      const a = iv * stride + iu;
      const b = a + stride;
      const c = a + 1;
      const d = b + 1;
      // CCW outward winding: (-North) x East = +N
      indices.push(a, b, c);
      indices.push(c, b, d);
    }
  }

  return {
    positions: new Float32Array(verts),
    normals: new Float32Array(norms),
    uvs: new Float32Array(uvs),
    indices: new Uint16Array(indices),
  };
}

function normalize3(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function mat4Multiply(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
    out[c * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

function mat4Perspective(fovRad, aspect, near, far) {
  const f = 1.0 / Math.tan(fovRad * 0.5);
  const nf = 1.0 / (near - far);
  const out = new Float32Array(16);
  out[0] = f / Math.max(0.05, aspect);
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

function mat4LookAt(eye, target, up) {
  const z = normalize3([eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]]);
  const x = normalize3(cross3(up, z));
  const y = cross3(z, x);
  const out = new Float32Array(16);
  out[0] = x[0]; out[4] = x[1]; out[8] = x[2]; out[12] = -dot3(x, eye);
  out[1] = y[0]; out[5] = y[1]; out[9] = y[2]; out[13] = -dot3(y, eye);
  out[2] = z[0]; out[6] = z[1]; out[10] = z[2]; out[14] = -dot3(z, eye);
  out[3] = 0;    out[7] = 0;    out[11] = 0;    out[15] = 1;
  return out;
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!String(url).startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load texture: ${url}`));
    img.src = url;
  });
}

function uploadTexture(gl, img, anisoExt, maxAniso) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.generateMipmap(gl.TEXTURE_2D);
  if (anisoExt && maxAniso > 1) {
    gl.texParameterf(gl.TEXTURE_2D, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, maxAniso));
  }
  return tex;
}

function parseBoolAttr(val) {
  if (val === null || val === undefined) return false;
  const s = String(val).trim().toLowerCase();
  return s !== 'false' && s !== '0' && s !== 'no';
}

export class CausalityGlobe {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.lat = Number.isFinite(Number(options.lat)) ? Number(options.lat) : 34.0;
    this.lon = Number.isFinite(Number(options.lon)) ? Number(options.lon) : 40.0;
    this.speed = Number.isFinite(Number(options.speed)) ? Number(options.speed) : 4.5;
    this.distance = Number.isFinite(Number(options.distance)) ? Number(options.distance) : 4.22;
    this.fovDeg = Number.isFinite(Number(options.fov)) ? Number(options.fov) : 34.0;
    this.interactive = Boolean(options.interactive);
    this.paused = Boolean(options.paused);
    this.texBase = options.textures || DEFAULT_TEX_BASE;
    if (!this.texBase.endsWith('/')) this.texBase += '/';

    this._dragging = false;
    this._velLon = 0;
    this._velLat = 0;
    this._lastPtrX = 0;
    this._lastPtrY = 0;
    this._lastPtrTime = 0;
    this._visible = true;
    this._tabVisible = !document.hidden;
    this._ready = false;
    this._disposed = false;
    this._raf = 0;
    this._lastFrameMs = 0;
    this._aspect = 1;

    this._initGL();
    this._bindEvents();
    this.resize();
    this._loadTextures();
  }

  _initGL() {
    const opts = { alpha: true, premultipliedAlpha: true, antialias: true, powerPreference: 'default' };
    const gl = this.canvas.getContext('webgl2', opts)
      || this.canvas.getContext('webgl', opts)
      || this.canvas.getContext('experimental-webgl', opts);
    if (!gl) {
      throw new Error('WebGL is not supported in this browser.');
    }
    this.gl = gl;
    this.anisoExt = gl.getExtension('EXT_texture_filter_anisotropic')
      || gl.getExtension('MOZ_EXT_texture_filter_anisotropic')
      || gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
    this.maxAniso = this.anisoExt ? gl.getParameter(this.anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT) : 1;

    this.globeProg = createProgram(gl, GLOBE_VERT, GLOBE_FRAG);
    this.atmoProg = createProgram(gl, ATMO_VERT, ATMO_FRAG);

    this.globeLoc = {
      aPos: gl.getAttribLocation(this.globeProg, 'aPos'),
      aNormal: gl.getAttribLocation(this.globeProg, 'aNormal'),
      aUv: gl.getAttribLocation(this.globeProg, 'aUv'),
      uViewProj: gl.getUniformLocation(this.globeProg, 'uViewProj'),
      uAlbedo: gl.getUniformLocation(this.globeProg, 'uAlbedo'),
      uRelief: gl.getUniformLocation(this.globeProg, 'uRelief'),
      uCamPos: gl.getUniformLocation(this.globeProg, 'uCamPos'),
      uSunDir: gl.getUniformLocation(this.globeProg, 'uSunDir'),
      uFillDir: gl.getUniformLocation(this.globeProg, 'uFillDir'),
      uRimDir: gl.getUniformLocation(this.globeProg, 'uRimDir'),
    };
    this.atmoLoc = {
      aPos: gl.getAttribLocation(this.atmoProg, 'aPos'),
      aNormal: gl.getAttribLocation(this.atmoProg, 'aNormal'),
      uViewProj: gl.getUniformLocation(this.atmoProg, 'uViewProj'),
      uCamPos: gl.getUniformLocation(this.atmoProg, 'uCamPos'),
      uSunDir: gl.getUniformLocation(this.atmoProg, 'uSunDir'),
    };

    const gMesh = buildSphere(1.0, 96, 64);
    this.globeBuf = this._uploadMesh(gMesh);

    const aMesh = buildSphere(1.036, 64, 48);
    this.atmoBuf = this._uploadMesh(aMesh);

    gl.clearColor(0, 0, 0, 0);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
  }

  _uploadMesh(mesh) {
    const gl = this.gl;
    const pos = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, pos);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.positions, gl.STATIC_DRAW);

    const norm = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, norm);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.normals, gl.STATIC_DRAW);

    const uv = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uv);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.uvs, gl.STATIC_DRAW);

    const idx = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idx);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);

    return { pos, norm, uv, idx, count: mesh.indices.length };
  }

  async _loadTextures() {
    try {
      const [albedoImg, reliefImg] = await Promise.all([
        loadImage(this.texBase + 'living_atlas_albedo.webp'),
        loadImage(this.texBase + 'living_atlas_relief.webp'),
      ]);
      if (this._disposed) return;
      const gl = this.gl;
      this.albedoTex = uploadTexture(gl, albedoImg, this.anisoExt, this.maxAniso);
      this.reliefTex = uploadTexture(gl, reliefImg, this.anisoExt, this.maxAniso);
      this._ready = true;
      this.render();
      this._startLoop();
      this.canvas.dispatchEvent(new CustomEvent('ready', { bubbles: true, composed: true }));
    } catch (err) {
      console.error('[causality-globe]', err);
      this.canvas.dispatchEvent(new CustomEvent('error', { detail: err, bubbles: true, composed: true }));
    }
  }

  _bindEvents() {
    this._onPointerDown = (e) => {
      if (!this.interactive || (e.button !== undefined && e.button !== 0)) return;
      this._dragging = true;
      this._velLon = 0;
      this._velLat = 0;
      this._lastPtrX = e.clientX;
      this._lastPtrY = e.clientY;
      this._lastPtrTime = performance.now();
      this.canvas.style.cursor = 'grabbing';
      try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
      e.preventDefault();
    };

    this._onPointerMove = (e) => {
      if (!this._dragging) return;
      const now = performance.now();
      const dt = Math.max(1, now - this._lastPtrTime) / 1000;
      const dx = e.clientX - this._lastPtrX;
      const dy = e.clientY - this._lastPtrY;
      this._lastPtrX = e.clientX;
      this._lastPtrY = e.clientY;
      this._lastPtrTime = now;

      const minDim = Math.max(200, Math.min(this.canvas.clientWidth || 400, this.canvas.clientHeight || 400));
      const sens = 155 / minDim;
      const dLon = -dx * sens;
      const dLat = dy * sens;

      this.lon = this._wrapLon(this.lon + dLon);
      this.lat = Math.max(-78, Math.min(78, this.lat + dLat));
      this._velLon = Math.max(-180, Math.min(180, dLon / dt));
      this._velLat = Math.max(-120, Math.min(120, dLat / dt));
      this.render();
    };

    this._onPointerUp = (e) => {
      if (!this._dragging) return;
      this._dragging = false;
      this.canvas.style.cursor = this.interactive ? 'grab' : 'default';
      try { this.canvas.releasePointerCapture(e.pointerId); } catch (_) {}
      if (Math.abs(this._velLon) > 0.05 || Math.abs(this._velLat) > 0.05) {
        this._startLoop();
      }
    };

    this._onVisibility = () => {
      this._tabVisible = !document.hidden;
      if (this._tabVisible) {
        this._lastFrameMs = performance.now();
        this._startLoop();
      } else {
        this._stopLoop();
      }
    };

    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointercancel', this._onPointerUp);
    document.addEventListener('visibilitychange', this._onVisibility);

    this._updateCursor();

    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this.resize());
      this._ro.observe(this.canvas.parentElement || this.canvas);
    } else {
      window.addEventListener('resize', () => this.resize());
    }

    if (typeof IntersectionObserver !== 'undefined') {
      this._io = new IntersectionObserver((entries) => {
        const entry = entries[0];
        this._visible = entry ? entry.isIntersecting : true;
        if (this._visible && this._tabVisible) {
          this._lastFrameMs = performance.now();
          this._startLoop();
        } else if (!this._visible) {
          this._stopLoop();
        }
      }, { threshold: 0.01 });
      this._io.observe(this.canvas);
    }
  }

  _updateCursor() {
    this.canvas.style.cursor = this.interactive ? (this._dragging ? 'grabbing' : 'grab') : 'default';
    this.canvas.style.touchAction = this.interactive ? 'none' : 'auto';
  }

  _wrapLon(lon) {
    let x = ((lon + 180) % 360 + 360) % 360 - 180;
    return x;
  }

  setInteractive(flag) {
    this.interactive = Boolean(flag);
    if (!this.interactive && this._dragging) {
      this._dragging = false;
    }
    this._updateCursor();
  }

  setView(lat, lon) {
    if (Number.isFinite(Number(lat))) this.lat = Math.max(-78, Math.min(78, Number(lat)));
    if (Number.isFinite(Number(lon))) this.lon = this._wrapLon(Number(lon));
    this._velLon = 0;
    this._velLat = 0;
    this.render();
  }

  pause() {
    this.paused = true;
    if (!this._dragging && Math.abs(this._velLon) <= 0.05 && Math.abs(this._velLat) <= 0.05) {
      this._stopLoop();
    }
  }

  play() {
    this.paused = false;
    this._lastFrameMs = performance.now();
    this._startLoop();
  }

  resize() {
    const parent = this.canvas.parentElement || this.canvas;
    const cssW = Math.max(1, parent.clientWidth || 300);
    const cssH = Math.max(1, parent.clientHeight || 300);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(cssW * dpr));
    const h = Math.max(1, Math.round(cssH * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this._aspect = cssW / cssH;
    this.gl.viewport(0, 0, w, h);
    if (this._ready) this.render();
  }

  _startLoop() {
    if (this._disposed || this._raf || !this._ready || !this._visible || !this._tabVisible) return;
    this._lastFrameMs = performance.now();
    const tick = (now) => {
      this._raf = 0;
      if (this._disposed || !this._visible || !this._tabVisible) return;
      const dt = Math.min(0.1, Math.max(0, (now - this._lastFrameMs) / 1000));
      this._lastFrameMs = now;

      let dirty = false;
      if (!this._dragging) {
        const hasInertia = Math.abs(this._velLon) > 0.05 || Math.abs(this._velLat) > 0.05;
        if (hasInertia) {
          this.lon = this._wrapLon(this.lon + this._velLon * dt);
          this.lat = Math.max(-78, Math.min(78, this.lat + this._velLat * dt));
          const damp = Math.exp(-dt * 4.2);
          this._velLon *= damp;
          this._velLat *= damp;
          dirty = true;
        }
        if (!this.paused && Math.abs(this.speed) > 1e-4) {
          // West-to-East Earth rotation: camera moves westward (-lon)
          const inertiaFactor = hasInertia ? Math.max(0, 1 - Math.abs(this._velLon) / 25) : 1;
          this.lon = this._wrapLon(this.lon - this.speed * dt * inertiaFactor);
          dirty = true;
        }
      }

      if (dirty) this.render();
      const needsMoreFrames =
        (!this.paused && Math.abs(this.speed) > 1e-4) ||
        this._dragging ||
        Math.abs(this._velLon) > 0.05 ||
        Math.abs(this._velLat) > 0.05;
      if (needsMoreFrames) {
        this._raf = requestAnimationFrame(tick);
      }
    };
    this._raf = requestAnimationFrame(tick);
  }

  _stopLoop() {
    if (this._raf) {
      cancelAnimationFrame(this._raf);
      this._raf = 0;
    }
  }

  render() {
    if (!this._ready || this._disposed) return;
    const gl = this.gl;

    const latR = this.lat * DEG;
    const lonR = this.lon * DEG;
    const cosLat = Math.cos(latR);
    const camDir = [cosLat * Math.sin(lonR), Math.sin(latR), cosLat * Math.cos(lonR)];
    const camPos = [camDir[0] * this.distance, camDir[1] * this.distance, camDir[2] * this.distance];

    // Guarantee full globe + atmosphere fits inside narrow/portrait AND wide containers
    if (this._aspect < 1.0) {
      const fovRad = this.fovDeg * DEG;
      const tanHalfH = Math.tan(fovRad * 0.5) * this._aspect;
      const fitDist = 1.18 / Math.max(0.08, Math.sin(Math.atan(tanHalfH)));
      const effDist = Math.max(this.distance, fitDist);
      camPos[0] = camDir[0] * effDist;
      camPos[1] = camDir[1] * effDist;
      camPos[2] = camDir[2] * effDist;
    }

    const worldUp = [0, 1, 0];
    const camRight = normalize3(cross3(worldUp, camDir));
    const camUp = normalize3(cross3(camDir, camRight));

    // Camera-relative raking studio sunlight (matching carved_ivory_ebony upper-left key)
    const sunDir = normalize3([
      -camRight[0] * 0.72 + camUp[0] * 0.44 + camDir[0] * 0.54,
      -camRight[1] * 0.72 + camUp[1] * 0.44 + camDir[1] * 0.54,
      -camRight[2] * 0.72 + camUp[2] * 0.44 + camDir[2] * 0.54,
    ]);
    const fillDir = normalize3([
      camRight[0] * 0.70 - camUp[0] * 0.42 + camDir[0] * 0.58,
      camRight[1] * 0.70 - camUp[1] * 0.42 + camDir[1] * 0.58,
      camRight[2] * 0.70 - camUp[2] * 0.42 + camDir[2] * 0.58,
    ]);
    const rimDir = normalize3([
      camUp[0] * 0.85 - camDir[0] * 0.30,
      camUp[1] * 0.85 - camDir[1] * 0.30,
      camUp[2] * 0.85 - camDir[2] * 0.30,
    ]);

    const proj = mat4Perspective(this.fovDeg * DEG, this._aspect, 0.2, 20.0);
    const view = mat4LookAt(camPos, [0, 0, 0], worldUp);
    const viewProj = mat4Multiply(proj, view);

    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 1. Atmosphere outer halo (back faces, premultiplied alpha)
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.cullFace(gl.FRONT);
    gl.useProgram(this.atmoProg);
    gl.uniformMatrix4fv(this.atmoLoc.uViewProj, false, viewProj);
    gl.uniform3fv(this.atmoLoc.uCamPos, camPos);
    gl.uniform3fv(this.atmoLoc.uSunDir, sunDir);
    this._bindMeshAttribs(this.atmoBuf, this.atmoLoc, false);
    gl.drawElements(gl.TRIANGLES, this.atmoBuf.count, gl.UNSIGNED_SHORT, 0);

    // 2. Main Living Atlas globe sphere (opaque, depth-tested)
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.cullFace(gl.BACK);
    gl.useProgram(this.globeProg);
    gl.uniformMatrix4fv(this.globeLoc.uViewProj, false, viewProj);
    gl.uniform3fv(this.globeLoc.uCamPos, camPos);
    gl.uniform3fv(this.globeLoc.uSunDir, sunDir);
    gl.uniform3fv(this.globeLoc.uFillDir, fillDir);
    gl.uniform3fv(this.globeLoc.uRimDir, rimDir);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.albedoTex);
    gl.uniform1i(this.globeLoc.uAlbedo, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.reliefTex);
    gl.uniform1i(this.globeLoc.uRelief, 1);
    this._bindMeshAttribs(this.globeBuf, this.globeLoc, true);
    gl.drawElements(gl.TRIANGLES, this.globeBuf.count, gl.UNSIGNED_SHORT, 0);
  }

  _bindMeshAttribs(buf, loc, withUv) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf.pos);
    gl.enableVertexAttribArray(loc.aPos);
    gl.vertexAttribPointer(loc.aPos, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, buf.norm);
    gl.enableVertexAttribArray(loc.aNormal);
    gl.vertexAttribPointer(loc.aNormal, 3, gl.FLOAT, false, 0, 0);

    if (withUv && loc.aUv >= 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf.uv);
      gl.enableVertexAttribArray(loc.aUv);
      gl.vertexAttribPointer(loc.aUv, 2, gl.FLOAT, false, 0, 0);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buf.idx);
  }

  dispose() {
    this._disposed = true;
    this._stopLoop();
    this._ro?.disconnect();
    this._io?.disconnect();
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerUp);
    document.removeEventListener('visibilitychange', this._onVisibility);
    const gl = this.gl;
    if (gl) {
      [this.globeBuf, this.atmoBuf].forEach((b) => {
        if (!b) return;
        gl.deleteBuffer(b.pos);
        gl.deleteBuffer(b.norm);
        gl.deleteBuffer(b.uv);
        gl.deleteBuffer(b.idx);
      });
      if (this.albedoTex) gl.deleteTexture(this.albedoTex);
      if (this.reliefTex) gl.deleteTexture(this.reliefTex);
      gl.deleteProgram(this.globeProg);
      gl.deleteProgram(this.atmoProg);
    }
  }
}

export class CausalityGlobeElement extends HTMLElement {
  static get observedAttributes() {
    return ['lat', 'lon', 'speed', 'distance', 'interactive', 'background', 'textures', 'paused', 'silent-fallback'];
  }

  constructor() {
    super();
    this._shadow = this.attachShadow({ mode: 'open' });
    this._shadow.innerHTML = `
      <style>
        :host {
          display: block;
          position: relative;
          width: 100%;
          height: 100%;
          min-width: 80px;
          min-height: 80px;
          background: transparent;
          overflow: hidden;
        }
        canvas {
          display: block;
          width: 100%;
          height: 100%;
          background: transparent;
          outline: none;
        }
        .fallback {
          display: none;
          position: absolute;
          inset: 0;
          align-items: center;
          justify-content: center;
          font: 13px/1.4 system-ui, -apple-system, sans-serif;
          color: #8c9aa8;
          text-align: center;
          padding: 16px;
        }
      </style>
      <canvas part="canvas" aria-label="Rotating 3D Living Atlas Globe"></canvas>
      <div class="fallback">WebGL is unavailable in this browser.</div>
    `;
    this._canvas = this._shadow.querySelector('canvas');
    this._fallback = this._shadow.querySelector('.fallback');
    this._globe = null;
  }

  connectedCallback() {
    this._applyBackground();
    const silent = this.hasAttribute('silent-fallback');
    if (silent) {
      this._canvas.setAttribute('aria-hidden', 'true');
      this._canvas.removeAttribute('aria-label');
    }
    if (this._globe) return;
    this._canvas.addEventListener('ready', () => {
      this.setAttribute('data-ready', 'true');
    }, { once: true });
    try {
      this._globe = new CausalityGlobe(this._canvas, {
        lat: this.getAttribute('lat') ?? 34,
        lon: this.getAttribute('lon') ?? 40,
        speed: this.getAttribute('speed') ?? 4.5,
        distance: this.getAttribute('distance') ?? 4.22,
        interactive: this.hasAttribute('interactive') ? parseBoolAttr(this.getAttribute('interactive')) : false,
        paused: this.hasAttribute('paused') ? parseBoolAttr(this.getAttribute('paused')) : false,
        textures: this.getAttribute('textures') || DEFAULT_TEX_BASE,
      });
    } catch (err) {
      if (silent) {
        console.warn('[causality-globe]', err);
        this.style.display = 'none';
      } else {
        console.error('[causality-globe]', err);
        this._canvas.style.display = 'none';
        this._fallback.style.display = 'flex';
      }
    }
  }

  disconnectedCallback() {
    if (this._globe) {
      this._globe.dispose();
      this._globe = null;
    }
  }

  attributeChangedCallback(name, oldVal, newVal) {
    if (oldVal === newVal) return;
    if (name === 'background') {
      this._applyBackground();
      return;
    }
    if (!this._globe) return;
    switch (name) {
      case 'lat':
        this._globe.setView(newVal, this._globe.lon);
        break;
      case 'lon':
        this._globe.setView(this._globe.lat, newVal);
        break;
      case 'speed':
        this._globe.speed = Number.isFinite(Number(newVal)) ? Number(newVal) : 4.5;
        break;
      case 'distance':
        this._globe.distance = Number.isFinite(Number(newVal)) ? Number(newVal) : 4.22;
        this._globe.render();
        break;
      case 'interactive':
        this._globe.setInteractive(newVal !== null && parseBoolAttr(newVal));
        break;
      case 'paused':
        if (newVal !== null && parseBoolAttr(newVal)) this._globe.pause();
        else this._globe.play();
        break;
    }
  }

  _applyBackground() {
    const bg = (this.getAttribute('background') || 'transparent').trim();
    if (bg === 'slate') {
      this.style.background = 'radial-gradient(circle at 50% 48%, #1E242D 0%, #0D1014 68%)';
    } else {
      this.style.background = bg;
    }
  }

  get interactive() { return this._globe ? this._globe.interactive : parseBoolAttr(this.getAttribute('interactive')); }
  set interactive(v) {
    if (v) this.setAttribute('interactive', '');
    else this.removeAttribute('interactive');
  }

  get speed() { return this._globe ? this._globe.speed : Number(this.getAttribute('speed') ?? 4.5); }
  set speed(v) { this.setAttribute('speed', String(v)); }

  setView(lat, lon) { this._globe?.setView(lat, lon); }
  pause() { this.setAttribute('paused', ''); }
  play() { this.removeAttribute('paused'); }
}

if (typeof customElements !== 'undefined' && !customElements.get('causality-globe')) {
  customElements.define('causality-globe', CausalityGlobeElement);
}
