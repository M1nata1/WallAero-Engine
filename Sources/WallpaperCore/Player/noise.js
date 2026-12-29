  // ------------------------------------------------------------------ pictures made here
  //
  // Textures a scene names without bringing them: Wallpaper Engine has them, a scene's
  // package does not. They are drawn here to the same purpose — a flat color, noise, the soft
  // shapes particles are made of — and so look alike, not the same.

  // A value that is the same every time for the same place: noise that does not change from
  // one start of the wallpaper to the next.
  function hash(x, y, seed) {
    var h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 2147483647);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }

  // Smooth noise that repeats every `period` cells, so that a texture of it tiles.
  function wrapped(cell, period) {
    return ((cell % period) + period) % period;
  }
  function smoothNoise(x, y, period, seed) {
    var x0 = Math.floor(x), y0 = Math.floor(y);
    var fx = x - x0, fy = y - y0;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    var left = wrapped(x0, period), right = wrapped(x0 + 1, period);
    var up = wrapped(y0, period), down = wrapped(y0 + 1, period);
    var a = hash(left, up, seed), b = hash(right, up, seed);
    var c = hash(left, down, seed), d = hash(right, down, seed);
    var top = a + (b - a) * fx;
    var bottom = c + (d - c) * fx;
    return top + (bottom - top) * fy;
  }

  // Clouds: noise of gradients — soft, without the blots noise of values has — of several
  // sizes laid over one another, grey around the middle. Each size repeats across the
  // picture, so that it tiles; the gradients of its cells are worked out once.
  function cloudsPixels(size) {
    var values = new Float64Array(size * size);
    var weight = 0.6, cells = 4;
    for (var octave = 0; octave < 6; octave++) {
      var gx = new Float64Array(cells * cells), gy = new Float64Array(cells * cells);
      for (var cy = 0; cy < cells; cy++) {
        for (var cx = 0; cx < cells; cx++) {
          var angle = hash(cx, cy, octave + 1) * Math.PI * 2;
          gx[cy * cells + cx] = Math.cos(angle);
          gy[cy * cells + cx] = Math.sin(angle);
        }
      }
      for (var y = 0; y < size; y++) {
        var py = y / size * cells, y0 = Math.floor(py), fy = py - y0;
        var uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
        var up = (y0 % cells) * cells, down = ((y0 + 1) % cells) * cells;
        for (var x = 0; x < size; x++) {
          var px = x / size * cells, x0 = Math.floor(px), fx = px - x0;
          var ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
          var left = x0 % cells, right = (x0 + 1) % cells;
          var a = gx[up + left] * fx + gy[up + left] * fy;
          var b = gx[up + right] * (fx - 1) + gy[up + right] * fy;
          var c = gx[down + left] * fx + gy[down + left] * (fy - 1);
          var d = gx[down + right] * (fx - 1) + gy[down + right] * (fy - 1);
          var top = a + (b - a) * ux;
          var bottom = c + (d - c) * ux;
          values[y * size + x] += weight * (top + (bottom - top) * uy);
        }
      }
      weight *= 0.5;
      cells *= 2;
    }
    var pixels = new Uint8Array(size * size * 4);
    for (var i = 0; i < size * size; i++) {
      var shade = Math.round(Math.max(0, Math.min(1, 0.5 + values[i])) * 255);
      pixels[i * 4] = pixels[i * 4 + 1] = pixels[i * 4 + 2] = shade;
      pixels[i * 4 + 3] = 255;
    }
    return pixels;
  }

  function noisePixels(size) {
    var pixels = new Uint8Array(size * size * 4);
    for (var i = 0; i < size * size * 4; i++) {
      pixels[i] = Math.round(hash(i % (size * 4), Math.floor(i / (size * 4)), 7) * 255);
    }
    return pixels;
  }

  // A ramp from black to white: down the picture, or across it.
  function rampPixels(size, across, reverse) {
    var pixels = new Uint8Array(size * size * 4);
    for (var y = 0; y < size; y++) {
      for (var x = 0; x < size; x++) {
        var share = (across ? x : y) / (size - 1);
        var shade = Math.round((reverse ? 1 - share : share) * 255);
        var at = (y * size + x) * 4;
        pixels[at] = pixels[at + 1] = pixels[at + 2] = shade;
        pixels[at + 3] = 255;
      }
    }
    return pixels;
  }

  // The colors of a soap film, across the picture: for effects that color by how bright.
  function rainbowPixels(size) {
    var pixels = new Uint8Array(size * size * 4);
    for (var y = 0; y < size; y++) {
      for (var x = 0; x < size; x++) {
        var turn = x / size * Math.PI * 2;
        var at = (y * size + x) * 4;
        pixels[at] = Math.round((0.72 + 0.28 * Math.cos(turn)) * 255);
        pixels[at + 1] = Math.round((0.72 + 0.28 * Math.cos(turn - 2.094)) * 255);
        pixels[at + 2] = Math.round((0.72 + 0.28 * Math.cos(turn + 2.094)) * 255);
        pixels[at + 3] = 255;
      }
    }
    return pixels;
  }

  // Cells, as light on the floor of a pool is: bright where two cells meet. It repeats, so a
  // texture of it tiles; `soft` makes the lines wide and faint, for a glow.
  function cellsPixels(size, soft) {
    var cells = 6;
    var points = [];
    for (var cy = 0; cy < cells; cy++) {
      for (var cx = 0; cx < cells; cx++) {
        points.push([(cx + 0.15 + 0.7 * hash(cx, cy, 71)) / cells, (cy + 0.15 + 0.7 * hash(cx, cy, 73)) / cells]);
      }
    }
    var pixels = new Uint8Array(size * size * 4);
    var reach = (soft ? 0.5 : 0.22) / cells;
    for (var y = 0; y < size; y++) {
      for (var x = 0; x < size; x++) {
        var u = (x + 0.5) / size, v = (y + 0.5) / size;
        var nearest = 9, second = 9;
        var homeX = Math.floor(u * cells), homeY = Math.floor(v * cells);
        for (var dy = -1; dy <= 1; dy++) {
          for (var dx = -1; dx <= 1; dx++) {
            var gx = homeX + dx, gy = homeY + dy;
            var point = points[((gy % cells) + cells) % cells * cells + ((gx % cells) + cells) % cells];
            // The point of a cell beyond the edge is the one of the cell at the other edge.
            var px = point[0] + Math.floor(gx / cells), py = point[1] + Math.floor(gy / cells);
            var far = Math.sqrt((px - u) * (px - u) + (py - v) * (py - v));
            if (far < nearest) {
              second = nearest;
              nearest = far;
            } else if (far < second) {
              second = far;
            }
          }
        }
        var edge = Math.max(0, 1 - (second - nearest) / reach);
        var shade = Math.round(Math.pow(edge, soft ? 1.5 : 3) * 255);
        var at = (y * size + x) * 4;
        pixels[at] = pixels[at + 1] = pixels[at + 2] = shade;
        pixels[at + 3] = 255;
      }
    }
    return pixels;
  }


  // The unseeded particle fields use Perlin's fixed permutation. The one-dimensional
  // field steers new particles, the two-dimensional one offsets their starting
  // positions, and turbulence samples the three-dimensional field on each axis.
  var particlePermutation = [
    151, 160, 137, 91, 90, 15, 131, 13, 201, 95, 96, 53, 194, 233, 7, 225,
    140, 36, 103, 30, 69, 142, 8, 99, 37, 240, 21, 10, 23, 190, 6, 148,
    247, 120, 234, 75, 0, 26, 197, 62, 94, 252, 219, 203, 117, 35, 11, 32,
    57, 177, 33, 88, 237, 149, 56, 87, 174, 20, 125, 136, 171, 168, 68, 175,
    74, 165, 71, 134, 139, 48, 27, 166, 77, 146, 158, 231, 83, 111, 229, 122,
    60, 211, 133, 230, 220, 105, 92, 41, 55, 46, 245, 40, 244, 102, 143, 54,
    65, 25, 63, 161, 1, 216, 80, 73, 209, 76, 132, 187, 208, 89, 18, 169,
    200, 196, 135, 130, 116, 188, 159, 86, 164, 100, 109, 198, 173, 186, 3, 64,
    52, 217, 226, 250, 124, 123, 5, 202, 38, 147, 118, 126, 255, 82, 85, 212,
    207, 206, 59, 227, 47, 16, 58, 17, 182, 189, 28, 42, 223, 183, 170, 213,
    119, 248, 152, 2, 44, 154, 163, 70, 221, 153, 101, 155, 167, 43, 172, 9,
    129, 22, 39, 253, 19, 98, 108, 110, 79, 113, 224, 232, 178, 185, 112, 104,
    218, 246, 97, 228, 251, 34, 242, 193, 238, 210, 144, 12, 191, 179, 162, 241,
    81, 51, 145, 235, 249, 14, 239, 107, 49, 192, 214, 31, 181, 199, 106, 157,
    184, 84, 204, 176, 115, 121, 50, 45, 127, 4, 150, 254, 138, 236, 205, 93,
    222, 114, 67, 29, 24, 72, 243, 141, 128, 195, 78, 66, 215, 61, 156, 180
  ];

  function noise1Corner(i, x) {
    var h = particlePermutation[i & 255], t = 1 - x * x;
    return t * t * t * t * (1 + (h & 7)) * (h & 8 ? -x : x);
  }
  function particleNoise1(x) {
    var i = Math.floor(x);
    return 0.395 * (noise1Corner(i, x - i) + noise1Corner(i + 1, x - i - 1));
  }

  function noise2Corner(i, j, x, y, seed) {
    var t = 0.5 - x * x - y * y;
    if (t <= 0) return 0;
    if (seed !== undefined) {
      // Running remaps need more gradient combinations than a shifted
      // permutation can supply. Hash the lattice point so adjacent triangles
      // share their corners, and keep the signs tied to the coordinate axes.
      var hash = Math.imul(seed ^ Math.imul(i, 501125321) ^ Math.imul(j, 1136930381), 0x27d4eb2d);
      hash ^= hash >>> 15;
      if (hash & 1) x = -x;
      if (hash & 2) y = -y;
      var slope = 1 + Math.SQRT2;
      return t * t * t * t * (hash & 4 ? slope * x + y : x + slope * y);
    }
    var h = particlePermutation[(i + particlePermutation[j & 255]) & 255] & 63;
    var u = h >= 4 ? y : x, v = h >= 4 ? x : y;
    return t * t * t * t * ((h & 1 ? -u : u) + 2 * (h & 2 ? -v : v));
  }
  function particleNoise2(x, y, seed) {
    var skew = (x + y) * (Math.sqrt(3) - 1) / 2;
    var i = Math.floor(x + skew), j = Math.floor(y + skew);
    var g = (3 - Math.sqrt(3)) / 6, unskew = (i + j) * g;
    x += unskew - i;
    y += unskew - j;
    var a = x > y ? 1 : 0, b = 1 - a;
    return (seed === undefined ? 45.23065 : 38.28368759) * (
      noise2Corner(i, j, x, y, seed) +
      noise2Corner(i + a, j + b, x - a + g, y - b + g, seed) +
      noise2Corner(i + 1, j + 1, x - 1 + 2 * g, y - 1 + 2 * g, seed));
  }

  function particleOctaves(x, y, count, seed) {
    var sum = 0, weight = 1, total = 0;
    for (var i = 0; i < count; i++) {
      sum += weight * (y === undefined ? particleNoise1(x) :
        particleNoise2(x, y, seed === undefined ? undefined : seed + i));
      total += weight;
      x *= 2;
      if (y !== undefined) y *= 2;
      weight *= 0.5;
    }
    return sum / total;
  }

  function noise3Corner(i, j, k, x, y, z) {
    var t = 0.6 - x * x - y * y - z * z;
    if (t <= 0) return 0;
    var p = particlePermutation, h = p[(i + p[(j + p[k & 255]) & 255]) & 255] % 12;
    var u = h < 8 ? x : y, v = h < 4 ? y : z;
    return t * t * t * t * ((h & 1 ? -u : u) + (h & 2 ? -v : v));
  }
  function particleNoise3(x, y, z) {
    var skew = (x + y + z) / 3;
    var i = Math.floor(x + skew), j = Math.floor(y + skew), k = Math.floor(z + skew);
    var unskew = (i + j + k) / 6;
    x += unskew - i;
    y += unskew - j;
    z += unskew - k;
    var a = +(x >= y && x >= z), b = +(y > x && y >= z), c = 1 - a - b;
    var d = +(x >= y || x >= z), e = +(y > x || y >= z), f = 2 - d - e;
    // The y == z > x boundary occurs throughout emitters squeezed onto
    // the X axis. WE leaves the intermediate lattice offsets at zero there.
    if (y === z && x < y) a = b = c = d = e = f = 0;
    var middle =
      noise3Corner(i + a, j + b, k + c, x - a + 1/6, y - b + 1/6, z - c + 1/6) +
      noise3Corner(i + d, j + e, k + f, x - d + 1/3, y - e + 1/3, z - f + 1/3);
    // The last corner in Wallpaper Engine uses the gradient at k, even though
    // its displacement is measured from k + 1.
    return 32 * (noise3Corner(i, j, k, x, y, z) + middle +
      noise3Corner(i + 1, j + 1, k, x - 0.5, y - 0.5, z - 0.5));
  }
