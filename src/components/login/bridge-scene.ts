import * as THREE from "three";
import { Reflector } from "three/addons/objects/Reflector.js";

/**
 * A ponte do logo (arco sobre o tabuleiro, com tirantes) em 3D, à noite, com veículos cruzando.
 * Só ilustra a tela de entrada: não mostra nem recebe dado algum do painel.
 * Unidades em metros; o eixo X acompanha o tabuleiro.
 */

const SPAN = 64;
const RISE = 14;
const DECK_Y = 6;
const DECK_HALF = 5.2;
const ARCH_Z = 5.9;
const ROAD = 420;

const COLORS = {
  sky: 0x0b1a0e,
  haze: 0x16301b,
  concrete: 0xb9c4b6,
  steel: 0xe9efe6,
  asphalt: 0x222b25,
  lamp: 0xffcf7a,
  tail: 0xff4a36,
  gold: 0xc9a227,
};

/** Altura do arco sobre o tabuleiro em cada ponto do vão. */
const archY = (x: number) => DECK_Y + RISE * (1 - (2 * x) ** 2 / SPAN ** 2);

/** Arco com seção que engrossa perto dos apoios, em vez de um tubo uniforme. */
function archGeometry(): THREE.BufferGeometry {
  const steps = 72;
  const shape = new THREE.Shape();
  const thick = (x: number) => 0.55 + 0.6 * Math.abs((2 * x) / SPAN) ** 2;
  const xs = Array.from({ length: steps + 1 }, (_, i) => -SPAN / 2 + (SPAN * i) / steps);
  xs.forEach((x, i) =>
    i ? shape.lineTo(x, archY(x) + thick(x)) : shape.moveTo(x, archY(x) + thick(x)),
  );
  [...xs].reverse().forEach((x) => shape.lineTo(x, archY(x) - thick(x)));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: 0.9,
    bevelEnabled: true,
    bevelSize: 0.08,
    bevelThickness: 0.08,
    bevelSegments: 1,
    curveSegments: 1,
  });
  g.translate(0, 0, -0.45);
  return g;
}

/** Água: reflexo da cena ondulado e escurecido conforme o ângulo de visão. */
const waterShader = {
  name: "Agua",
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    time: { value: 0 },
    deep: { value: new THREE.Color(0x0a1b10) },
    haze: { value: new THREE.Color(COLORS.haze) },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 vWorld;
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec3 color;
    uniform vec3 deep;
    uniform vec3 haze;
    uniform float time;
    varying vec4 vUv;
    varying vec3 vWorld;
    void main() {
      vec2 p = vWorld.xz;
      float w = sin(p.y * 1.7 + time * 0.9 + sin(p.x * 0.35)) * 0.5
              + sin(p.y * 3.9 - time * 1.3 + p.x * 0.6) * 0.3
              + sin(p.y * 7.3 + p.x * 1.7 + time * 1.9) * 0.2;
      vec4 uv = vUv;
      uv.x += w * 0.006 * uv.w;
      uv.y += w * 0.014 * uv.w;
      // o reflexo se alonga na vertical, como luz em água mexida
      vec3 mirror = vec3(0.0);
      for (int i = -3; i <= 3; i++) {
        vec4 s = uv;
        s.y += float(i) * 0.0045 * uv.w;
        s.x += float(i) * w * 0.0016 * uv.w;
        mirror += texture2DProj(tDiffuse, s).rgb * (i == 0 ? 0.22 : 0.13);
      }
      vec3 view = normalize(cameraPosition - vWorld);
      float fresnel = 0.16 + 0.62 * pow(1.0 - max(view.y, 0.0), 4.0);
      vec3 c = mix(deep, mirror, fresnel);
      float far = smoothstep(90.0, 260.0, distance(cameraPosition, vWorld));
      c = mix(c, haze, far * 0.85);
      gl_FragColor = vec4(c + color * 0.0, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

/** Céu: claro junto à serra, escuro no alto (onde fica o texto). */
function sky(): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(500, 24, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        low: { value: new THREE.Color(0x55796a) },
        high: { value: new THREE.Color(0x14281b) },
      },
      vertexShader:
        "varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `uniform vec3 low; uniform vec3 high; varying float h;
        void main() {
          gl_FragColor = vec4(mix(low, high, smoothstep(0.0, 0.3, h)), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  return mesh;
}

/** Serra ao fundo: silhueta em camadas, clareando com a distância. */
function ridge(z: number, height: number, seed: number, color: number): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(-260, -2);
  for (let i = 0; i <= 80; i++) {
    const x = -260 + (520 * i) / 80;
    const h =
      Math.sin(i * 0.21 + seed) * 0.42 +
      Math.sin(i * 0.47 + seed * 2.3) * 0.24 +
      Math.sin(i * 1.13 + seed * 4.1) * 0.08;
    shape.lineTo(x, height * (0.75 + h * 0.6));
  }
  shape.lineTo(260, -2);
  const mesh = new THREE.Mesh(
    new THREE.ShapeGeometry(shape),
    new THREE.MeshBasicMaterial({ color, fog: false }),
  );
  mesh.position.z = z;
  return mesh;
}

interface Vehicle {
  group: THREE.Group;
  speed: number;
}

function vehicle(kind: "bus" | "car", body: number, direction: 1 | -1, start: number): Vehicle {
  const group = new THREE.Group();
  const [len, tall, wide] = kind === "bus" ? [11.5, 2.9, 2.5] : [4.2, 0.85, 1.8];
  const paint = new THREE.MeshStandardMaterial({ color: body, roughness: 0.45, metalness: 0.1 });
  const glass = new THREE.MeshBasicMaterial({ color: kind === "bus" ? 0xffe2a8 : 0x1a2620 });
  const add = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z = 0) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    group.add(mesh);
  };
  add(len, tall, wide, paint, 0, 0.45 + tall / 2);
  if (kind === "bus") {
    // janelas separadas por colunas: lê como ônibus de turismo, não como uma caixa acesa
    for (let i = 0; i < 6; i++) add(1.45, 0.95, wide + 0.04, glass, -4.5 + i * 1.72, 2.35);
    add(0.06, 1.3, wide - 0.3, glass, len / 2 + 0.01, 2.1);
  } else add(2.2, 0.62, wide - 0.2, glass, -0.25, 0.45 + tall + 0.3);
  const tire = new THREE.MeshStandardMaterial({ color: 0x0c100d, roughness: 0.9 });
  const wheel = new THREE.CylinderGeometry(0.46, 0.46, wide + 0.06, 14).rotateX(Math.PI / 2);
  for (const x of [-len * 0.3, len * 0.32]) {
    const m = new THREE.Mesh(wheel, tire);
    m.position.set(x, 0.46, 0);
    group.add(m);
  }
  const head = new THREE.MeshBasicMaterial({ color: 0xfff2d2 });
  const tail = new THREE.MeshBasicMaterial({ color: COLORS.tail });
  for (const z of [-wide * 0.34, wide * 0.34]) {
    add(0.08, 0.24, 0.42, head, len / 2 + 0.03, 0.95, z);
    add(0.08, 0.2, 0.42, tail, -len / 2 - 0.03, 0.95, z);
  }
  // facho no asfalto, à frente
  const beam = new THREE.Mesh(
    new THREE.PlaneGeometry(9, 2.4).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader:
        "varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader:
        "varying vec2 v; void main(){ float a = pow(1.0 - v.x, 1.6) * smoothstep(0.0, 0.45, v.y) * smoothstep(1.0, 0.55, v.y); gl_FragColor = vec4(1.0, 0.86, 0.6, a * 0.42); }",
    }),
  );
  beam.position.set(len / 2 + 4.6, 0.06, 0);
  group.add(beam);
  group.position.set(start, DECK_Y + 0.42, direction * 2.35);
  if (direction < 0) group.rotation.y = Math.PI;
  return { group, speed: direction * (kind === "bus" ? 8 : 11) };
}

function instanced(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  positions: THREE.Vector3[],
  scaleY?: (p: THREE.Vector3) => number,
) {
  const mesh = new THREE.InstancedMesh(geometry, material, positions.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  positions.forEach((p, i) =>
    mesh.setMatrixAt(i, m.compose(p, q, new THREE.Vector3(1, scaleY?.(p) ?? 1, 1))),
  );
  mesh.frustumCulled = false;
  return mesh;
}

function buildBridge(): THREE.Group {
  const g = new THREE.Group();
  const concrete = new THREE.MeshStandardMaterial({ color: COLORS.concrete, roughness: 0.88 });
  const steel = new THREE.MeshStandardMaterial({
    color: COLORS.steel,
    roughness: 0.5,
    metalness: 0.15,
  });
  const lampMat = new THREE.MeshBasicMaterial({ color: COLORS.lamp });
  const box = (
    w: number,
    h: number,
    d: number,
    m: THREE.Material,
    x: number,
    y: number,
    z: number,
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    g.add(mesh);
  };

  // tabuleiro: laje, vigas de borda e pista
  box(ROAD, 0.7, DECK_HALF * 2, concrete, 0, DECK_Y, 0);
  box(
    ROAD,
    0.06,
    DECK_HALF * 2 - 1.2,
    new THREE.MeshStandardMaterial({ color: COLORS.asphalt, roughness: 0.95 }),
    0,
    DECK_Y + 0.38,
    0,
  );
  for (const z of [-ARCH_Z, ARCH_Z]) {
    box(SPAN + 2, 1.3, 0.9, steel, 0, DECK_Y - 0.1, z);
    for (const y of [0.85, 1.3]) box(ROAD, 0.07, 0.07, steel, 0, DECK_Y + y, z * 0.86);
  }
  const dashes: THREE.Vector3[] = [];
  for (let x = -120; x <= 120; x += 6) dashes.push(new THREE.Vector3(x, DECK_Y + 0.43, 0));
  g.add(
    instanced(
      new THREE.BoxGeometry(2.6, 0.02, 0.16),
      new THREE.MeshBasicMaterial({ color: 0xb9a35a }),
      dashes,
    ),
  );
  const posts: THREE.Vector3[] = [];
  for (let x = -130; x <= 130; x += 2.5)
    for (const z of [-ARCH_Z, ARCH_Z]) posts.push(new THREE.Vector3(x, DECK_Y + 0.8, z * 0.86));
  g.add(instanced(new THREE.BoxGeometry(0.08, 1.1, 0.08), steel, posts));

  // arcos, tirantes e luzes que acompanham a curva
  const arch = archGeometry();
  const hangers: THREE.Vector3[] = [];
  const bulbs: THREE.Vector3[] = [];
  for (const z of [-ARCH_Z, ARCH_Z]) {
    const mesh = new THREE.Mesh(arch, steel);
    mesh.position.z = z;
    g.add(mesh);
    for (let i = 1; i < 14; i++) {
      const x = -SPAN / 2 + (SPAN * i) / 14;
      hangers.push(new THREE.Vector3(x, (archY(x) + DECK_Y) / 2, z));
    }
    for (let i = 0; i <= 40; i++) {
      const x = -SPAN / 2 + 1.5 + ((SPAN - 3) * i) / 40;
      bulbs.push(new THREE.Vector3(x, archY(x) + 0.15, z + Math.sign(z) * 0.6));
    }
  }
  g.add(
    instanced(
      new THREE.CylinderGeometry(0.1, 0.1, 1, 6),
      steel,
      hangers,
      (p) => (p.y - DECK_Y) * 2,
    ),
  );
  g.add(instanced(new THREE.SphereGeometry(0.17, 8, 6), lampMat, bulbs));

  // contraventamento entre os arcos, só onde sobra altura para os veículos
  for (const x of [-15, -7.5, 0, 7.5, 15]) box(0.5, 0.5, ARCH_Z * 2, steel, x, archY(x), 0);

  // pilares: os dois do arco são maiores e entram na água
  const pier = (x: number, wide: number) => {
    const geo = new THREE.CylinderGeometry(1, 1.25, DECK_Y + 5, 4, 1);
    geo.rotateY(Math.PI / 4);
    const mesh = new THREE.Mesh(geo, concrete);
    mesh.scale.set(wide, 1, 6.4);
    mesh.position.set(x, (DECK_Y - 5) / 2 - 0.4, 0);
    g.add(mesh);
  };
  pier(-SPAN / 2, 2.1);
  pier(SPAN / 2, 2.1);
  for (const s of [-1, 1]) for (let i = 1; i <= 5; i++) pier(s * (SPAN / 2 + i * 24), 1.1);
  return g;
}

/** Monta a cena no canvas. Devolve a função que para e libera tudo. */
export function mountBridgeScene(
  canvas: HTMLCanvasElement,
  opts: { still: boolean; onReady: () => void },
): () => void {
  const host = canvas.parentElement!;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COLORS.sky);
  scene.fog = new THREE.Fog(COLORS.haze, 90, 330);
  const camera = new THREE.PerspectiveCamera(34, 1, 0.5, 900);

  // a serra fica de frente para a câmera, que olha na diagonal
  const hills = new THREE.Group();
  hills.add(ridge(-190, 30, 1.4, 0x34584a), ridge(-150, 17, 3.9, 0x203d30));
  hills.rotation.y = 0.72;
  scene.add(sky(), hills);
  scene.add(buildBridge());

  // luar frio de um lado, reflexo do céu e holofotes quentes na base dos arcos
  scene.add(new THREE.HemisphereLight(0x6f9a86, 0x0a140c, 0.85));
  const moon = new THREE.DirectionalLight(0xc4dfd6, 1.5);
  moon.position.set(40, 60, 70);
  scene.add(moon);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const spot = new THREE.SpotLight(COLORS.lamp, 2100, 60, 0.7, 1, 2);
      spot.position.set(sx * (SPAN / 2 - 1), DECK_Y - 1.5, sz * (ARCH_Z + 5));
      spot.target.position.set(sx * 13, archY(13), sz * ARCH_Z);
      scene.add(spot, spot.target);
    }

  const water = new Reflector(new THREE.PlaneGeometry(700, 700), {
    textureWidth: 1024,
    textureHeight: 1024,
    clipBias: 0.002,
    shader: waterShader,
  });
  water.rotation.x = -Math.PI / 2;
  water.position.y = -1.2;
  scene.add(water);
  const time = (water.material as THREE.ShaderMaterial).uniforms.time;

  const traffic = [
    vehicle("bus", 0x2d6a2e, 1, -14),
    vehicle("car", 0xd8ddd6, 1, 34),
    vehicle("car", 0x8f9a93, -1, 12),
    vehicle("bus", 0xf0f2ec, -1, -58),
    vehicle("car", COLORS.gold, -1, 70),
  ];
  traffic.forEach((v) => scene.add(v.group));

  // a câmera acompanha o ponteiro de leve
  const aim = { x: 0, y: 0 };
  const eased = { x: 0, y: 0 };
  const onPointer = (e: PointerEvent) => {
    aim.x = (e.clientX / window.innerWidth) * 2 - 1;
    aim.y = (e.clientY / window.innerHeight) * 2 - 1;
  };
  const placeCamera = () => {
    const portrait = Math.min(1.35, Math.max(1, 0.95 / camera.aspect));
    const angle = 0.72 + eased.x * 0.07;
    const radius = 96 * portrait;
    camera.position.set(Math.sin(angle) * radius, 10.5 - eased.y * 2.2, Math.cos(angle) * radius);
    camera.lookAt(2, 13.5, 0);
  };
  const resize = () => {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (opts.still) draw();
  };
  const draw = () => {
    placeCamera();
    renderer.render(scene, camera);
  };

  const timer = new THREE.Timer();
  let frame = 0;
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop);
    timer.update(now);
    const dt = Math.min(timer.getDelta(), 0.05);
    time.value += dt;
    for (const v of traffic) {
      const p = v.group.position;
      p.x += v.speed * dt;
      if (Math.abs(p.x) > 125) p.x = -Math.sign(p.x) * 125;
    }
    eased.x += (aim.x - eased.x) * Math.min(1, dt * 2.2);
    eased.y += (aim.y - eased.y) * Math.min(1, dt * 2.2);
    draw();
  };
  // aba em segundo plano ou janela estreita (painel oculto): nada é desenhado
  const sync = () => {
    cancelAnimationFrame(frame);
    if (!opts.still && !document.hidden && host.clientWidth) frame = requestAnimationFrame(loop);
  };

  const observer = new ResizeObserver(() => {
    resize();
    sync();
  });
  observer.observe(host);
  resize();
  draw();
  opts.onReady();
  sync();
  if (!opts.still) window.addEventListener("pointermove", onPointer, { passive: true });
  document.addEventListener("visibilitychange", sync);

  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    window.removeEventListener("pointermove", onPointer);
    document.removeEventListener("visibilitychange", sync);
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      for (const mat of [m.material ?? []].flat()) mat.dispose();
    });
    water.dispose();
    renderer.dispose();
  };
}
