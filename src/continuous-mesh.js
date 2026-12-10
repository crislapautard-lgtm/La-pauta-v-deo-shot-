const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/**
 * A single continuous texture is warped over a triangle grid. Unlike the old
 * cut-out limb sprites, every triangle shares its edge with its neighbours.
 */
export function createContinuousMesh(width, height, columns = 10, rows = 20) {
  if (!(width > 0 && height > 0)) throw new Error('La malla necesita una imagen válida.');
  const vertices = [];
  for (let y = 0; y <= rows; y += 1) {
    for (let x = 0; x <= columns; x += 1) {
      vertices.push({ x: width * x / columns, y: height * y / rows, u: x / columns, v: y / rows });
    }
  }
  const triangles = [];
  const stride = columns + 1;
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < columns; x += 1) {
      const a = y * stride + x, b = a + 1, c = a + stride, d = c + 1;
      if ((x + y) % 2 === 0) triangles.push([a, b, d], [a, d, c]);
      else triangles.push([a, b, c], [b, d, c]);
    }
  }
  return { width, height, columns, rows, vertices, triangles };
}

export function deformContinuousMesh(mesh, controls = [], root = { x: 0, y: 0 }) {
  const result = mesh.vertices.map((vertex) => {
    let dx = 0, dy = 0, total = 0;
    for (const control of controls) {
      const radius = Math.max(0.025, control.radius || 0.09);
      const nx = (vertex.x - control.x) / mesh.width;
      const ny = (vertex.y - control.y) / mesh.height;
      const weight = Math.exp(-((nx * nx + ny * ny) / (2 * radius * radius)));
      dx += (control.dx || 0) * weight;
      dy += (control.dy || 0) * weight;
      total += weight;
    }
    // Normalize nearby influences so neighbouring triangles deform smoothly.
    const influence = total > 0.0001 ? Math.min(1, total) : 0;
    const offsetX = total > 0.0001 ? dx / total * influence : 0;
    const offsetY = total > 0.0001 ? dy / total * influence : 0;
    return {
      x: vertex.x + offsetX + root.x * mesh.width,
      y: vertex.y + offsetY + root.y * mesh.height,
    };
  });
  return result;
}

function affineFromTriangles(source, target) {
  const [p0, p1, p2] = source, [q0, q1, q2] = target;
  const denominator = p0.x * (p1.y - p2.y) + p1.x * (p2.y - p0.y) + p2.x * (p0.y - p1.y);
  if (Math.abs(denominator) < 1e-8) return null;
  const solve = (key) => {
    const a = (q0[key] * (p1.y - p2.y) + q1[key] * (p2.y - p0.y) + q2[key] * (p0.y - p1.y)) / denominator;
    const c = (q0[key] * (p2.x - p1.x) + q1[key] * (p0.x - p2.x) + q2[key] * (p1.x - p0.x)) / denominator;
    const e = (q0[key] * (p1.x * p2.y - p2.x * p1.y) + q1[key] * (p2.x * p0.y - p0.x * p2.y) + q2[key] * (p0.x * p1.y - p1.x * p0.y)) / denominator;
    return [a, c, e];
  };
  const [a, c, e] = solve('x'), [b, d, f] = solve('y');
  return [a, b, c, d, e, f];
}

export function drawContinuousMesh(ctx, texture, mesh, deformed, box) {
  if (!ctx || !texture || !mesh || !deformed || deformed.length !== mesh.vertices.length) return false;
  const scale = Math.min(box.width / mesh.width, box.height / mesh.height);
  const offsetX = box.x + (box.width - mesh.width * scale) / 2;
  const offsetY = box.y + (box.height - mesh.height * scale) / 2;
  const destination = deformed.map((point) => ({ x: offsetX + point.x * scale, y: offsetY + point.y * scale }));
  for (const triangle of mesh.triangles) {
    const sourcePoints = triangle.map((index) => mesh.vertices[index]);
    const targetPoints = triangle.map((index) => destination[index]);
    const matrix = affineFromTriangles(sourcePoints, targetPoints);
    if (!matrix) continue;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(targetPoints[0].x, targetPoints[0].y);
    ctx.lineTo(targetPoints[1].x, targetPoints[1].y);
    ctx.lineTo(targetPoints[2].x, targetPoints[2].y);
    ctx.closePath();
    ctx.clip();
    ctx.transform(...matrix.map((value, index) => index === 4 || index === 5 ? value * scale + (index === 4 ? offsetX : offsetY) : value));
    ctx.drawImage(texture, 0, 0);
    ctx.restore();
  }
  return true;
}

export const meshMath = Object.freeze({ clamp });
