  // Script-created models share geometry, while each layer has its own pose and material values.
  var IModelData = Object.freeze({ POSITION: 'position', NORMAL: 'normal', TANGENT_SIGNED: 'tangentSigned', UV: 'uv', COLOR: 'color' });

  function createModelData(ctx, config) {
    var gl = ctx.gl;
    var fields = ['position', 'normal', 'tangentSigned', 'uv', 'color'], widths = [3, 3, 4, 2, 4];
    var model = { parts: [], users: new Set(), destroyed: false };
    var box = config && config.boundingBoxMins && config.boundingBoxMaxs ?
      [new Vec3(config.boundingBoxMins), new Vec3(config.boundingBoxMaxs)] : null;

    function requireData(ok, message) {
      if (!ok) throw new TypeError('IModelData: ' + message);
    }

    // Validate the entire change before touching a buffer. A later invalid shape
    // must not leave earlier shapes updated on only some of the layers.
    function prepare(old, change, replacing) {
      requireData(change && typeof change === 'object', 'expected a shape');
      var format = change.vertexFormat || (old && old.format);
      requireData(Array.isArray(format) && format[0] === 'position', 'vertexFormat must start with POSITION');
      var offsets = {}, stride = 0, last = -1;
      format.forEach(function (field) {
        var index = fields.indexOf(field);
        requireData(index > last, 'unknown or out-of-order vertex attribute');
        offsets[field] = stride;
        stride += widths[index];
        last = index;
      });
      var vertices = change.vertexBuffer === undefined && old ? old.vertices : change.vertexBuffer;
      var indices = change.indexBuffer === undefined && old ? old.indices : change.indexBuffer;
      requireData(vertices instanceof Float32Array && vertices.length && vertices.length % stride === 0,
                  'vertexBuffer must contain whole Float32 vertices');
      var count = vertices.length / stride;
      if (indices != null) {
        requireData(indices instanceof Uint16Array || indices instanceof Uint32Array, 'expected Uint16 or Uint32 indices');
        requireData(indices.length % 3 === 0, 'incomplete triangle');
        if (!old || indices !== old.indices || old.count !== count) {
          for (var i = 0; i < indices.length; i++) requireData(indices[i] < count, 'index out of bounds');
        }
      } else requireData(count % 3 === 0, 'incomplete triangle');
      if (!replacing) {
        requireData(old && format.join() === old.format.join() && count === old.count, 'use replaceData for a new layout');
        requireData(indices == null ? !old.indices : old.indices && indices.constructor === old.indices.constructor &&
                    indices.length === old.indices.length, 'use replaceData for a new index buffer');
      }
      var material = change.material === undefined ? (old && old.material) : change.material;
      if (typeof material === 'string' && ctx.workshopAsset) material = ctx.workshopAsset(material);
      if (material && (!old || replacing || material !== old.material)) {
        var pass = ctx.materialPass(material);
        if (pass && ctx.checkModelInputs) ctx.checkModelInputs(pass, offsets);
      }
      var next = { format: format.slice(), offsets: offsets, stride: stride, count: count, material: material,
                   vertices: vertices, indices: indices, dynamic: change.isVertexBufferDynamic,
                   dynamicIndex: change.isIndexBufferDynamic };
      if (old && next.dynamic === undefined) next.dynamic = old.dynamic;
      if (old && next.dynamicIndex === undefined) next.dynamicIndex = old.dynamicIndex;
      return next;
    }

    function release(part) {
      if (!part.shape) return;
      gl.deleteVertexArray(part.shape);
      gl.deleteBuffer(part.vbo);
      if (part.ibo) gl.deleteBuffer(part.ibo);
    }

    // Supply missing standard attributes without dropping optional data. Keep
    // the original CPU layout for bounds, validation and later applyData calls.
    function upload(part, old) {
      var fresh = !old;
      part.shape = fresh ? gl.createVertexArray() : old.shape;
      part.vbo = fresh ? gl.createBuffer() : old.vbo;
      gl.bindVertexArray(part.shape);
      if (fresh || part.vertices !== old.vertices) {
        part.vertices = part.vertices.slice();
        var data = part.vertices, stride = part.stride;
        var offsets = Object.assign({}, part.offsets);
        if (offsets.normal === undefined) { offsets.normal = stride; stride += 3; }
        if (offsets.uv === undefined) { offsets.uv = stride; stride += 2; }
        if (stride !== part.stride) {
          data = new Float32Array(part.count * stride);
          for (var i = 0; i < part.count; i++) {
            var start = i * part.stride, at = i * stride;
            for (var j = 0; j < part.stride; j++) data[at + j] = part.vertices[start + j];
            if (part.offsets.normal === undefined) data[at + offsets.normal + 2] = 1;
          }
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, part.vbo);
        if (fresh) {
          gl.bufferData(gl.ARRAY_BUFFER, data, part.dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
          function bind(slot, size, offset) {
            if (offset === undefined) return;
            gl.enableVertexAttribArray(slot);
            gl.vertexAttribPointer(slot, size, gl.FLOAT, false, stride * 4, offset * 4);
          }
          bind(0, 3, offsets.position);
          bind(8, 3, offsets.normal);
          bind(1, 2, offsets.uv);
          bind(3, 4, offsets.color);
          bind(11, 4, offsets.tangentSigned);
        } else gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
      }
      if (part.indices) {
        part.ibo = fresh ? gl.createBuffer() : old.ibo;
        if (fresh || part.indices !== old.indices) {
          part.indices = part.indices.slice();
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, part.ibo);
          if (fresh) gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, part.indices, part.dynamicIndex ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
          else gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, part.indices);
        }
        part.counted = part.indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
        part.length = part.indices.length;
      }
      gl.bindVertexArray(null);
      return part;
    }

    function bounds() {
      var low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
      if (box) {
        low = [box[0].x, box[0].y, box[0].z];
        high = [box[1].x, box[1].y, box[1].z];
      } else model.parts.forEach(function (part) {
        for (var i = 0; i < part.vertices.length; i += part.stride) {
          for (var a = 0; a < 3; a++) {
            low[a] = Math.min(low[a], part.vertices[i + a]);
            high[a] = Math.max(high[a], part.vertices[i + a]);
          }
        }
      });
      if (!model.parts.length) return null;
      var middle = low.map(function (v, i) { return (high[i] + v) / 2; });
      return { middle: middle, radius: Math.hypot(high[0] - middle[0], high[1] - middle[1], high[2] - middle[2]) };
    }

    function change(shapes, replacing) {
      requireData(!model.destroyed, 'model has been destroyed');
      if (!Array.isArray(shapes)) shapes = [shapes];
      var parts = model.parts.slice(), refresh = replacing;
      shapes.forEach(function (patch, i) {
        var old = parts[i];
        if (patch === null && replacing) parts[i] = null;
        else {
          parts[i] = prepare(old, patch, replacing);
          if (!old || parts[i].material !== old.material) refresh = true;
        }
      });
      shapes.forEach(function (_, i) {
        if (parts[i]) upload(parts[i], replacing ? null : model.parts[i]);
        if (replacing && model.parts[i]) release(model.parts[i]);
      });
      model.parts = parts.filter(Boolean);
      model.bounds = bounds();
      model.users.forEach(function (update) { update(refresh); });
      ctx.dirty = true;
      ctx.changed();
    }

    model.dispose = function () {
      if (model.destroyed && !model.users.size) {
        model.parts.forEach(release);
        model.parts = [];
      }
    };
    requireData(config && Array.isArray(config.shapes) && config.shapes.length, 'expected shapes');
    var handle = Object.freeze({
      applyData: function (shapes) { change(shapes, false); },
      replaceData: function (shapes) {
        if (ctx.updatingScript) throw new Error('replaceData cannot run in update');
        change(shapes, true);
      }
    });
    change(config.shapes, true);
    ctx.scriptModels.set(handle, model);
    return handle;
  }
