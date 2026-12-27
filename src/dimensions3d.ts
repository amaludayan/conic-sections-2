import * as THREE from 'three';
import {
  BASE_ANGLE_DEG,
  BASE_ANGLE_RAD,
  CIRCLE_RADIUS,
  CIRCLE_Y,
  CONE_HEIGHT,
  CONE_RADIUS,
  DimensionCategory,
  ELLIPSE_ANGLE_DEG,
  ELLIPSE_ANGLE_RAD,
  ELLIPSE_CENTER_X,
  ELLIPSE_CENTER_Y,
  ELLIPSE_DX,
  ELLIPSE_DY,
  ELLIPSE_MAJOR,
  ELLIPSE_MINOR,
  ELLIPSE_SEMI_MAJOR,
  ELLIPSE_SEMI_MINOR,
  ELLIPSE_X_LEFT,
  ELLIPSE_X_RIGHT,
  ELLIPSE_Y_LEFT,
  ELLIPSE_Y_RIGHT,
  HALF_APEX_DEG,
  HYPERBOLA_BASE_HALF,
  HYPERBOLA_BASE_WIDTH,
  HYPERBOLA_HEIGHT,
  HYPERBOLA_X,
  PARABOLA_AXIS_LEN,
  PARABOLA_BASE_HALF,
  PARABOLA_BASE_WIDTH,
  PARABOLA_BOT_X,
  PARABOLA_TOP_X,
  PARABOLA_TOP_Y,
  PieceId,
  SLANT_HEIGHT,
  slantFromApex,
} from './conicMath';

export interface DimensionItem {
  group: THREE.Group;
  categories: Exclude<DimensionCategory, 'all' | 'off'>[];
  pieces: PieceId[];
}

export interface DimensionSystem {
  root: THREE.Group;
  items: DimensionItem[];
  updateVisibility: (category: DimensionCategory, focusedPiece: PieceId | 'all') => void;
  dispose: () => void;
}

const CAT_COLORS = {
  overall: '#1c1b18',
  horizontal: '#1d6fa5',
  vertical: '#c2410c',
  inclined: '#7c3aed',
  radial: '#b45309',
  angles: '#15803d',
  thickness: '#374151',
} as const;

export function buildDimensionSystem(thicknessMm: number, kerfMm: number): DimensionSystem {
  const root = new THREE.Group();
  root.name = 'dimensions_root';
  const items: DimensionItem[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const registerGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const registerMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  function makeLabelSprite(text: string, subText: string | undefined, accentHex: string, scaleFactor = 1): THREE.Sprite {
    const padX = 16;
    const fontMain = '600 28px "IBM Plex Mono", monospace';
    const fontSub = '500 18px "DM Sans", sans-serif';

    const measure = document.createElement('canvas').getContext('2d')!;
    measure.font = fontMain;
    const mainW = measure.measureText(text).width;
    let subW = 0;
    if (subText) {
      measure.font = fontSub;
      subW = measure.measureText(subText).width;
    }

    const w = Math.ceil(Math.max(mainW, subW) + padX * 2 + 12);
    const h = subText ? 66 : 44;

    const canvas = document.createElement('canvas');
    canvas.width = w * 2;
    canvas.height = h * 2;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(2, 2);

    // Architectural crisp pill-free rectangular callout tag
    ctx.fillStyle = 'rgba(252, 250, 246, 0.94)';
    ctx.strokeStyle = 'rgba(28, 27, 24, 0.24)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(1, 1, w - 2, h - 2, 4);
    ctx.fill();
    ctx.stroke();

    // Accent strip on left edge inside label canvas
    ctx.fillStyle = accentHex;
    ctx.fillRect(1, 1, 5, h - 2);

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    if (subText) {
      ctx.font = fontSub;
      ctx.fillStyle = '#5c584e';
      ctx.fillText(subText, padX + 4, 19);
      ctx.font = fontMain;
      ctx.fillStyle = '#1c1b18';
      ctx.fillText(text, padX + 4, 44);
    } else {
      ctx.font = fontMain;
      ctx.fillStyle = '#1c1b18';
      ctx.fillText(text, padX + 4, h / 2 + 1);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    textures.push(tex);

    const mat = registerMat(
      new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        sizeAttenuation: true,
      })
    );
    const sprite = new THREE.Sprite(mat);
    const worldH = (h / 10.5) * scaleFactor;
    const worldW = (w / h) * worldH;
    sprite.scale.set(worldW, worldH, 1);
    sprite.renderOrder = 30;
    return sprite;
  }

  function makeLine(points: THREE.Vector3[], colorHex: string, dashed = false, opacity = 0.92): THREE.Line {
    const geo = registerGeo(new THREE.BufferGeometry().setFromPoints(points));
    let mat: THREE.Material;
    if (dashed) {
      mat = registerMat(
        new THREE.LineDashedMaterial({
          color: colorHex,
          dashSize: 2.2,
          gapSize: 1.4,
          transparent: true,
          opacity,
          depthTest: false,
        })
      );
    } else {
      mat = registerMat(
        new THREE.LineBasicMaterial({
          color: colorHex,
          transparent: true,
          opacity,
          depthTest: false,
        })
      );
    }
    const line = new THREE.Line(geo, mat);
    if (dashed) line.computeLineDistances();
    line.renderOrder = 20;
    return line;
  }

  function makeArrowCone(pos: THREE.Vector3, dir: THREE.Vector3, colorHex: string, size = 2.0): THREE.Mesh {
    const geo = registerGeo(new THREE.ConeGeometry(size * 0.42, size, 12));
    const mat = registerMat(
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.96,
        depthTest: false,
      })
    );
    const cone = new THREE.Mesh(geo, mat);
    cone.position.copy(pos);
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    cone.renderOrder = 22;
    return cone;
  }

  function addLinearDim(opts: {
    a: THREE.Vector3;
    b: THREE.Vector3;
    extA?: THREE.Vector3;
    extB?: THREE.Vector3;
    text: string;
    subText?: string;
    color: string;
    categories: Exclude<DimensionCategory, 'all' | 'off'>[];
    pieces: PieceId[];
    labelOffset?: THREE.Vector3;
    labelScale?: number;
    doubleArrow?: boolean;
  }) {
    const g = new THREE.Group();
    const { a, b, extA, extB, text, subText, color, labelOffset, labelScale = 1, doubleArrow = true } = opts;

    // Extension lines (subtle dashed)
    if (extA) g.add(makeLine([extA, a], color, true, 0.55));
    if (extB) g.add(makeLine([extB, b], color, true, 0.55));

    // Main dimension line
    g.add(makeLine([a, b], color, false, 0.95));

    const dir = b.clone().sub(a);
    const len = dir.length();
    if (len > 0.1) {
      dir.normalize();
      if (doubleArrow) {
        g.add(makeArrowCone(a.clone().addScaledVector(dir, 1.0), dir.clone().negate(), color, 2.0));
        g.add(makeArrowCone(b.clone().addScaledVector(dir, -1.0), dir, color, 2.0));
      } else {
        g.add(makeArrowCone(b.clone().addScaledVector(dir, -1.0), dir, color, 2.0));
      }
    }

    const mid = a.clone().add(b).multiplyScalar(0.5);
    if (labelOffset) mid.add(labelOffset);
    const sprite = makeLabelSprite(text, subText, color, labelScale);
    sprite.position.copy(mid);
    g.add(sprite);

    root.add(g);
    items.push({ group: g, categories: opts.categories, pieces: opts.pieces });
  }

  function addAngleArc(opts: {
    center: THREE.Vector3;
    radius: number;
    uAxis: THREE.Vector3;
    vAxis: THREE.Vector3;
    startAngle: number;
    endAngle: number;
    text: string;
    subText?: string;
    color: string;
    categories: Exclude<DimensionCategory, 'all' | 'off'>[];
    pieces: PieceId[];
    labelRadiusOffset?: number;
  }) {
    const g = new THREE.Group();
    const segs = 28;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= segs; i++) {
      const a = opts.startAngle + ((opts.endAngle - opts.startAngle) * i) / segs;
      const p = opts.center
        .clone()
        .addScaledVector(opts.uAxis, Math.cos(a) * opts.radius)
        .addScaledVector(opts.vAxis, Math.sin(a) * opts.radius);
      pts.push(p);
    }
    g.add(makeLine(pts, opts.color, false, 0.92));

    const midA = (opts.startAngle + opts.endAngle) / 2;
    const labelR = opts.radius + (opts.labelRadiusOffset ?? 6);
    const lp = opts.center
      .clone()
      .addScaledVector(opts.uAxis, Math.cos(midA) * labelR)
      .addScaledVector(opts.vAxis, Math.sin(midA) * labelR);
    const sprite = makeLabelSprite(opts.text, opts.subText, opts.color, 0.88);
    sprite.position.copy(lp);
    g.add(sprite);

    root.add(g);
    items.push({ group: g, categories: opts.categories, pieces: opts.pieces });
  }

  const slotWidthMm = thicknessMm + kerfMm;
  const tCm = thicknessMm / 10;

  // =========================================================================
  // 1. OVERALL CONE DIMENSIONS
  // =========================================================================
  // Base Diameter along X (front edge)
  addLinearDim({
    a: new THREE.Vector3(-CONE_RADIUS, 0.3, 64),
    b: new THREE.Vector3(CONE_RADIUS, 0.3, 64),
    extA: new THREE.Vector3(-CONE_RADIUS, 0.3, 0),
    extB: new THREE.Vector3(CONE_RADIUS, 0.3, 0),
    text: 'Ø 100.0 cm',
    subText: 'Base Diameter',
    color: CAT_COLORS.overall,
    categories: ['overall', 'horizontal', 'radial'],
    pieces: ['base', 'triangle'],
    labelOffset: new THREE.Vector3(0, 3.2, 0),
    labelScale: 1.08,
  });

  // Base Diameter along Z (left side)
  addLinearDim({
    a: new THREE.Vector3(-64, 0.3, -CONE_RADIUS),
    b: new THREE.Vector3(-64, 0.3, CONE_RADIUS),
    extA: new THREE.Vector3(0, 0.3, -CONE_RADIUS),
    extB: new THREE.Vector3(0, 0.3, CONE_RADIUS),
    text: 'Ø 100.0 cm',
    subText: 'Depth / Cross Ø',
    color: CAT_COLORS.overall,
    categories: ['overall', 'horizontal', 'radial'],
    pieces: ['base'],
    labelOffset: new THREE.Vector3(0, 3.2, 0),
    labelScale: 0.95,
  });

  // Base Radius R = 50 cm (right side on floor)
  addLinearDim({
    a: new THREE.Vector3(0, 0.6, 40),
    b: new THREE.Vector3(CONE_RADIUS, 0.6, 40),
    extA: new THREE.Vector3(0, 0.6, 0),
    extB: new THREE.Vector3(CONE_RADIUS, 0.6, 0),
    text: 'R = 50.0 cm',
    subText: 'Base Radius',
    color: CAT_COLORS.radial,
    categories: ['overall', 'radial', 'horizontal'],
    pieces: ['base'],
    labelOffset: new THREE.Vector3(0, 3.2, 0),
    labelScale: 0.92,
  });

  // Overall Vertical Height H = 100 cm (left outside)
  addLinearDim({
    a: new THREE.Vector3(-62, 0, 0),
    b: new THREE.Vector3(-62, CONE_HEIGHT, 0),
    extA: new THREE.Vector3(-CONE_RADIUS, 0, 0),
    extB: new THREE.Vector3(0, CONE_HEIGHT, 0),
    text: '100.0 cm',
    subText: 'Cone Height (H)',
    color: CAT_COLORS.vertical,
    categories: ['overall', 'vertical'],
    pieces: ['triangle'],
    labelOffset: new THREE.Vector3(-12, 0, 0),
    labelScale: 1.08,
  });

  // Left Slant Height L = 111.80 cm
  const leftNormal = new THREE.Vector3(-100, 50, 0).normalize();
  addLinearDim({
    a: new THREE.Vector3(-CONE_RADIUS, 0, 0).addScaledVector(leftNormal, 11),
    b: new THREE.Vector3(0, CONE_HEIGHT, 0).addScaledVector(leftNormal, 11),
    extA: new THREE.Vector3(-CONE_RADIUS, 0, 0),
    extB: new THREE.Vector3(0, CONE_HEIGHT, 0),
    text: `${SLANT_HEIGHT.toFixed(1)} cm`,
    subText: 'Left Slant Edge',
    color: CAT_COLORS.inclined,
    categories: ['overall', 'inclined'],
    pieces: ['triangle'],
    labelOffset: leftNormal.clone().multiplyScalar(8),
    labelScale: 1.0,
  });

  // Right Slant Height L = 111.80 cm (offset further out so slot markers sit neatly inside)
  const rightNormal = new THREE.Vector3(100, 50, 0).normalize();
  addLinearDim({
    a: new THREE.Vector3(CONE_RADIUS, 0, 0).addScaledVector(rightNormal, 26),
    b: new THREE.Vector3(0, CONE_HEIGHT, 0).addScaledVector(rightNormal, 26),
    extA: new THREE.Vector3(CONE_RADIUS, 0, 0),
    extB: new THREE.Vector3(0, CONE_HEIGHT, 0),
    text: `${SLANT_HEIGHT.toFixed(1)} cm`,
    subText: 'Right Slant Edge',
    color: CAT_COLORS.inclined,
    categories: ['inclined'],
    pieces: ['triangle'],
    labelOffset: rightNormal.clone().multiplyScalar(8),
    labelScale: 0.94,
  });

  // Thickness callout directly on Base Disc front edge
  addLinearDim({
    a: new THREE.Vector3(-22, -tCm, 54),
    b: new THREE.Vector3(-22, 0, 54),
    extA: new THREE.Vector3(-22, -tCm, 45),
    extB: new THREE.Vector3(-22, 0, 45),
    text: `t = ${thicknessMm.toFixed(1)} mm`,
    subText: `Slot W: ${slotWidthMm.toFixed(1)} mm`,
    color: CAT_COLORS.thickness,
    categories: ['overall', 'vertical', 'angles'],
    pieces: ['base', 'triangle'],
    labelOffset: new THREE.Vector3(-12, -4, 4),
    labelScale: 0.88,
  });

  // =========================================================================
  // 2. CONE & CUTTING ANGLES
  // =========================================================================
  // Cone Base Angle (Left bottom) 63.4°
  addAngleArc({
    center: new THREE.Vector3(-CONE_RADIUS, 0, 0),
    radius: 17,
    uAxis: new THREE.Vector3(1, 0, 0),
    vAxis: new THREE.Vector3(0, 1, 0),
    startAngle: 0,
    endAngle: BASE_ANGLE_RAD,
    text: `${BASE_ANGLE_DEG.toFixed(1)}°`,
    subText: 'Base Angle',
    color: CAT_COLORS.angles,
    categories: ['overall', 'angles'],
    pieces: ['triangle'],
    labelRadiusOffset: 6.5,
  });

  // Cone Half-Apex Angle 26.6° (and full 53.1°)
  addAngleArc({
    center: new THREE.Vector3(0, CONE_HEIGHT, 0),
    radius: 20,
    uAxis: new THREE.Vector3(0, -1, 0),
    vAxis: new THREE.Vector3(-1, 0, 0),
    startAngle: -Math.atan2(50, 100),
    endAngle: Math.atan2(50, 100),
    text: `${(HALF_APEX_DEG * 2).toFixed(1)}°`,
    subText: `Apex (±${HALF_APEX_DEG.toFixed(1)}°)`,
    color: CAT_COLORS.angles,
    categories: ['angles'],
    pieces: ['triangle'],
    labelRadiusOffset: 7,
  });

  // =========================================================================
  // 3. RIGHT-SLANT-EDGE SLOT POSITIONS (critical for cutting the Triangle!)
  // =========================================================================
  const slotMarks: Array<{ y: number; name: string; slotLen: string; piece: PieceId }> = [
    { y: CIRCLE_Y, name: 'C', slotLen: '14.0', piece: 'circle' },
    { y: ELLIPSE_Y_RIGHT, name: 'E', slotLen: '36.9', piece: 'ellipse' },
    { y: PARABOLA_TOP_Y, name: 'P', slotLen: '28.0', piece: 'parabola' },
    { y: HYPERBOLA_HEIGHT, name: 'H', slotLen: '15.0', piece: 'hyperbola' },
  ];

  // Draw crisp cumulative slant distance callouts from Apex down the right edge
  const edgePts: Array<{ pt: THREE.Vector3; label: string; sub: string; piece: PieceId }> = slotMarks.map((m) => ({
    pt: new THREE.Vector3(CONE_RADIUS - 0.5 * m.y, m.y, 0),
    label: `${slantFromApex(m.y).toFixed(1)} cm`,
    sub: `${m.name} slot · len ${m.slotLen}`,
    piece: m.piece,
  }));

  edgePts.forEach((ep, i) => {
    const out = rightNormal.clone().multiplyScalar(10 + (i % 2) * 3);
    addLinearDim({
      a: ep.pt,
      b: ep.pt.clone().add(out),
      text: ep.label,
      subText: ep.sub,
      color: CAT_COLORS.angles,
      categories: ['angles', 'inclined'],
      pieces: ['triangle', ep.piece],
      labelOffset: rightNormal.clone().multiplyScalar(7.5),
      labelScale: 0.78,
      doubleArrow: false,
    });
  });

  // =========================================================================
  // 4. CIRCLE DIMENSIONS (y = 72 cm, Ø28 cm, R14 cm)
  // =========================================================================
  addLinearDim({
    a: new THREE.Vector3(-CIRCLE_RADIUS, CIRCLE_Y + 4, 0),
    b: new THREE.Vector3(CIRCLE_RADIUS, CIRCLE_Y + 4, 0),
    extA: new THREE.Vector3(-CIRCLE_RADIUS, CIRCLE_Y, 0),
    extB: new THREE.Vector3(CIRCLE_RADIUS, CIRCLE_Y, 0),
    text: `Ø ${(CIRCLE_RADIUS * 2).toFixed(1)} cm`,
    subText: `R = ${CIRCLE_RADIUS.toFixed(1)} cm`,
    color: CAT_COLORS.radial,
    categories: ['radial', 'horizontal'],
    pieces: ['circle'],
    labelOffset: new THREE.Vector3(0, 5.2, 12),
    labelScale: 0.9,
  });

  addLinearDim({
    a: new THREE.Vector3(CIRCLE_RADIUS + 4, 0, -14),
    b: new THREE.Vector3(CIRCLE_RADIUS + 4, CIRCLE_Y, -14),
    extA: new THREE.Vector3(0, 0, -14),
    extB: new THREE.Vector3(0, CIRCLE_Y, -14),
    text: `${CIRCLE_Y.toFixed(1)} cm`,
    subText: 'Circle Height',
    color: CAT_COLORS.vertical,
    categories: ['vertical'],
    pieces: ['circle'],
    labelOffset: new THREE.Vector3(6, 12, -2),
    labelScale: 0.85,
  });

  // =========================================================================
  // 5. ELLIPSE DIMENSIONS (2a = 73.78, 2b = 58.69, tilt 32.8°)
  // =========================================================================
  const eA = new THREE.Vector3(ELLIPSE_X_LEFT, ELLIPSE_Y_LEFT, 0);
  const eB = new THREE.Vector3(ELLIPSE_X_RIGHT, ELLIPSE_Y_RIGHT, 0);
  const ePerpUp = new THREE.Vector3(-Math.sin(ELLIPSE_ANGLE_RAD), Math.cos(ELLIPSE_ANGLE_RAD), 0);

  // Major axis 2a (along ellipse front-up edge)
  addLinearDim({
    a: eA.clone().addScaledVector(ePerpUp, 5),
    b: eB.clone().addScaledVector(ePerpUp, 5),
    extA: eA,
    extB: eB,
    text: `2a = ${ELLIPSE_MAJOR.toFixed(1)} cm`,
    subText: `a = ${ELLIPSE_SEMI_MAJOR.toFixed(1)} · Slot`,
    color: CAT_COLORS.inclined,
    categories: ['inclined', 'radial'],
    pieces: ['ellipse'],
    labelOffset: new THREE.Vector3(-2, 5, 16),
    labelScale: 0.9,
  });

  // Minor axis 2b (across Z width)
  addLinearDim({
    a: new THREE.Vector3(ELLIPSE_CENTER_X, ELLIPSE_CENTER_Y, -ELLIPSE_SEMI_MINOR),
    b: new THREE.Vector3(ELLIPSE_CENTER_X, ELLIPSE_CENTER_Y, ELLIPSE_SEMI_MINOR),
    text: `2b = ${ELLIPSE_MINOR.toFixed(1)} cm`,
    subText: `b = ${ELLIPSE_SEMI_MINOR.toFixed(1)} cm`,
    color: CAT_COLORS.horizontal,
    categories: ['horizontal', 'radial'],
    pieces: ['ellipse'],
    labelOffset: new THREE.Vector3(-6, 5, 6),
    labelScale: 0.88,
  });

  // Left vertical height of Ellipse (18 cm)
  addLinearDim({
    a: new THREE.Vector3(ELLIPSE_X_LEFT - 6, 0, 0),
    b: new THREE.Vector3(ELLIPSE_X_LEFT - 6, ELLIPSE_Y_LEFT, 0),
    extA: new THREE.Vector3(ELLIPSE_X_LEFT, 0, 0),
    extB: eA,
    text: `${ELLIPSE_Y_LEFT.toFixed(1)} cm`,
    subText: 'Ellipse Low',
    color: CAT_COLORS.vertical,
    categories: ['vertical'],
    pieces: ['ellipse', 'triangle'],
    labelOffset: new THREE.Vector3(-11, 0, 0),
    labelScale: 0.84,
  });

  // Right vertical height of Ellipse (58 cm)
  addLinearDim({
    a: new THREE.Vector3(56, 0, 0),
    b: new THREE.Vector3(56, ELLIPSE_Y_RIGHT, 0),
    extA: new THREE.Vector3(CONE_RADIUS, 0, 0),
    extB: eB,
    text: `${ELLIPSE_Y_RIGHT.toFixed(1)} cm`,
    subText: 'Ellipse High',
    color: CAT_COLORS.vertical,
    categories: ['vertical'],
    pieces: ['ellipse', 'triangle'],
    labelOffset: new THREE.Vector3(11, 10, 0),
    labelScale: 0.84,
  });

  // Horizontal span of Ellipse Δx = 62 cm
  addLinearDim({
    a: new THREE.Vector3(ELLIPSE_X_LEFT, 10, 12),
    b: new THREE.Vector3(ELLIPSE_X_RIGHT, 10, 12),
    extA: eA,
    extB: new THREE.Vector3(ELLIPSE_X_RIGHT, 10, 0),
    text: `Δx = ${ELLIPSE_DX.toFixed(1)} cm`,
    subText: `Rise Δy = ${ELLIPSE_DY.toFixed(1)} cm`,
    color: CAT_COLORS.horizontal,
    categories: ['horizontal'],
    pieces: ['ellipse'],
    labelOffset: new THREE.Vector3(0, -4, 4),
    labelScale: 0.82,
  });

  // Ellipse inclination angle 32.8°
  addAngleArc({
    center: eA,
    radius: 16,
    uAxis: new THREE.Vector3(1, 0, 0),
    vAxis: new THREE.Vector3(0, 1, 0),
    startAngle: 0,
    endAngle: ELLIPSE_ANGLE_RAD,
    text: `${ELLIPSE_ANGLE_DEG.toFixed(1)}°`,
    subText: 'Ellipse Tilt',
    color: CAT_COLORS.angles,
    categories: ['angles'],
    pieces: ['ellipse'],
    labelRadiusOffset: 7,
  });

  // =========================================================================
  // 6. PARABOLA DIMENSIONS (100 cm base, 55.9 cm inclined axis, 50 cm vertical)
  // =========================================================================
  // Parabola base width across Z
  addLinearDim({
    a: new THREE.Vector3(PARABOLA_BOT_X, 2, -PARABOLA_BASE_HALF),
    b: new THREE.Vector3(PARABOLA_BOT_X, 2, PARABOLA_BASE_HALF),
    text: `W = ${PARABOLA_BASE_WIDTH.toFixed(1)} cm`,
    subText: 'Parabola Base (x=0)',
    color: CAT_COLORS.horizontal,
    categories: ['horizontal'],
    pieces: ['parabola', 'base'],
    labelOffset: new THREE.Vector3(4, 3, 24),
    labelScale: 0.88,
  });

  // Parabola inclined axis length 55.9 cm
  addLinearDim({
    a: new THREE.Vector3(PARABOLA_BOT_X, 0, 20),
    b: new THREE.Vector3(PARABOLA_TOP_X, PARABOLA_TOP_Y, 20),
    extA: new THREE.Vector3(PARABOLA_BOT_X, 0, 0),
    extB: new THREE.Vector3(PARABOLA_TOP_X, PARABOLA_TOP_Y, 0),
    text: `${PARABOLA_AXIS_LEN.toFixed(1)} cm`,
    subText: `Axis · Slot ${(PARABOLA_AXIS_LEN / 2).toFixed(1)}`,
    color: CAT_COLORS.inclined,
    categories: ['inclined'],
    pieces: ['parabola'],
    labelOffset: new THREE.Vector3(5, 2, 12),
    labelScale: 0.88,
  });

  // Parabola vertical vertex height 50 cm
  addLinearDim({
    a: new THREE.Vector3(PARABOLA_TOP_X, 0, -28),
    b: new THREE.Vector3(PARABOLA_TOP_X, PARABOLA_TOP_Y, -28),
    extA: new THREE.Vector3(PARABOLA_TOP_X, 0, 0),
    extB: new THREE.Vector3(PARABOLA_TOP_X, PARABOLA_TOP_Y, 0),
    text: `${PARABOLA_TOP_Y.toFixed(1)} cm`,
    subText: 'Parabola Ht',
    color: CAT_COLORS.vertical,
    categories: ['vertical'],
    pieces: ['parabola'],
    labelOffset: new THREE.Vector3(6, 0, -4),
    labelScale: 0.84,
  });

  // Parabola angle 63.4°
  addAngleArc({
    center: new THREE.Vector3(PARABOLA_BOT_X, 0, 0),
    radius: 14,
    uAxis: new THREE.Vector3(1, 0, 0),
    vAxis: new THREE.Vector3(0, 1, 0),
    startAngle: 0,
    endAngle: BASE_ANGLE_RAD,
    text: `${BASE_ANGLE_DEG.toFixed(1)}°`,
    subText: 'Parabola Tilt',
    color: CAT_COLORS.angles,
    categories: ['angles'],
    pieces: ['parabola'],
    labelRadiusOffset: 7,
  });

  // =========================================================================
  // 7. HYPERBOLA DIMENSIONS (x = +35 cm, base 71.4 cm, height 30 cm, 90°)
  // =========================================================================
  // Base width across Z
  addLinearDim({
    a: new THREE.Vector3(HYPERBOLA_X, 2, -HYPERBOLA_BASE_HALF),
    b: new THREE.Vector3(HYPERBOLA_X, 2, HYPERBOLA_BASE_HALF),
    text: `W = ${HYPERBOLA_BASE_WIDTH.toFixed(1)} cm`,
    subText: 'Hyperbola Base',
    color: CAT_COLORS.horizontal,
    categories: ['horizontal'],
    pieces: ['hyperbola', 'base'],
    labelOffset: new THREE.Vector3(8, 3, 18),
    labelScale: 0.86,
  });

  // Vertical height 30 cm
  addLinearDim({
    a: new THREE.Vector3(HYPERBOLA_X + 6, 0, 18),
    b: new THREE.Vector3(HYPERBOLA_X + 6, HYPERBOLA_HEIGHT, 18),
    extA: new THREE.Vector3(HYPERBOLA_X, 0, 18),
    extB: new THREE.Vector3(HYPERBOLA_X, HYPERBOLA_HEIGHT, 0),
    text: `${HYPERBOLA_HEIGHT.toFixed(1)} cm`,
    subText: `Ht · Slot ${(HYPERBOLA_HEIGHT / 2).toFixed(1)}`,
    color: CAT_COLORS.vertical,
    categories: ['vertical'],
    pieces: ['hyperbola'],
    labelOffset: new THREE.Vector3(10, 0, 2),
    labelScale: 0.86,
  });

  // Horizontal offset from center x = +35 cm (and 15 cm from right rim)
  addLinearDim({
    a: new THREE.Vector3(0, 1.0, 24),
    b: new THREE.Vector3(HYPERBOLA_X, 1.0, 24),
    extA: new THREE.Vector3(0, 1.0, 0),
    extB: new THREE.Vector3(HYPERBOLA_X, 1.0, 0),
    text: '35.0 cm',
    subText: '15 cm from rim',
    color: CAT_COLORS.horizontal,
    categories: ['horizontal', 'angles'],
    pieces: ['hyperbola', 'base'],
    labelOffset: new THREE.Vector3(0, 4.0, 2),
    labelScale: 0.84,
  });

  // 90° right-angle indicator for Hyperbola
  const rightSq = [
    new THREE.Vector3(HYPERBOLA_X, 0, 6),
    new THREE.Vector3(HYPERBOLA_X, 6, 6),
    new THREE.Vector3(HYPERBOLA_X, 6, 0),
  ];
  const hypAngleGrp = new THREE.Group();
  hypAngleGrp.add(makeLine(rightSq, CAT_COLORS.angles, false, 0.9));
  const hypAngLbl = makeLabelSprite('90.0°', 'Vertical', CAT_COLORS.angles, 0.78);
  hypAngLbl.position.set(HYPERBOLA_X + 6, 9, 10);
  hypAngleGrp.add(hypAngLbl);
  root.add(hypAngleGrp);
  items.push({ group: hypAngleGrp, categories: ['angles'], pieces: ['hyperbola'] });

  function updateVisibility(category: DimensionCategory, focusedPiece: PieceId | 'all') {
    for (const item of items) {
      if (category === 'off') {
        item.group.visible = false;
        continue;
      }
      const catMatch = category === 'all' || item.categories.includes(category);
      const pieceMatch = focusedPiece === 'all' || item.pieces.includes(focusedPiece);
      item.group.visible = catMatch && pieceMatch;
    }
  }

  return {
    root,
    items,
    updateVisibility,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
  };
}
