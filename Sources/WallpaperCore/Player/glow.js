  // Glow: made by play() with what it shares (`ctx`), handing back what the rest of it uses.
  function makeGlow(ctx) {
    var gl = ctx.gl, link = ctx.link, passShape = ctx.passShape, acquire = ctx.acquire, release = ctx.release, general = ctx.general, put = ctx.put, FILL = ctx.FILL;
    // --- Glow -----------------------------------------------------------------
    //
    // A scene may glow where it is bright (bloom): what is brighter than a threshold is taken
    // out small, blurred and added back over the scene.

    ctx.fillVertex = [
      '#version 300 es',
      'in vec3 a_Position;',
      'in vec2 a_TexCoord;',
      'out vec2 v_Uv;',
      'void main() {',
      '  v_Uv = a_TexCoord;',
      '  gl_Position = vec4(a_TexCoord * 2.0 - 1.0, 0.0, 1.0);',
      '}'
    ].join('\n');
    var brightProgram = link(ctx.fillVertex, [
      '#version 300 es',
      'precision highp float;',
      'in vec2 v_Uv;',
      'uniform sampler2D u_Texture;',
      'uniform vec2 u_Texel;',
      'uniform float u_Threshold;',
      'uniform float u_Strength;',
      'out vec4 color;',
      'void main() {',
      '  vec3 c = (texture(u_Texture, v_Uv + u_Texel * vec2(-1.0, -1.0)).rgb + texture(u_Texture, v_Uv + u_Texel * vec2(1.0, -1.0)).rgb +',
      '            texture(u_Texture, v_Uv + u_Texel * vec2(-1.0, 1.0)).rgb + texture(u_Texture, v_Uv + u_Texel * vec2(1.0, 1.0)).rgb) * 0.25;',
      // As Wallpaper Engine's own glow: the brightest of the three channels over the
      // threshold says how much, so a deep blue light glows too, and the glow is made twice
      // as colorful as it is.
      '  float over = clamp(max(max(c.r, c.g), c.b) - u_Threshold, 0.0, 1.0);',
      '  c *= over;',
      '  c = c * 2.0 - dot(vec3(0.2989, 0.5870, 0.1140), c);',
      '  color = vec4(max(vec3(0.0), c * u_Strength), 1.0);',
      '}'
    ].join('\n'), 'the player\'s own shader');
    // Thirteen steps of an eighth of the picture apart, weighed as Wallpaper Engine's glow
    // weighs them, across and then down.
    var blurProgram = link(ctx.fillVertex, [
      '#version 300 es',
      'precision highp float;',
      'in vec2 v_Uv;',
      'uniform sampler2D u_Texture;',
      'uniform vec2 u_Step;',
      'out vec4 color;',
      'const float WEIGHT[7] = float[7](0.171834, 0.156756, 0.119007, 0.075189, 0.039533, 0.017298, 0.006299);',
      'void main() {',
      '  vec3 c = texture(u_Texture, v_Uv).rgb * WEIGHT[0];',
      '  for (int i = 1; i < 7; i++) {',
      '    c += (texture(u_Texture, v_Uv + u_Step * float(i)).rgb + texture(u_Texture, v_Uv - u_Step * float(i)).rgb) * WEIGHT[i];',
      '  }',
      '  color = vec4(c, 1.0);',
      '}'
    ].join('\n'), 'the player\'s own shader');

    function fill(target, program, source) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
      gl.viewport(0, 0, target.width, target.height);
      gl.useProgram(program.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, source.texture);
      gl.uniform1i(program.uniforms.u_Texture.location, 0);
    }

    // Each step downsamples four points or adds a wider halo to a finer level.
    // Only the first reduction extracts the light above the soft threshold.
    var hdrProgram, singleProgram;
    function hdrGlow(strength, threshold, tint) {
      var levels = Math.min(10, Math.max(1, Math.round(number(general.bloomhdriterations, defaults.general.bloomhdriterations))));
      // The one-iteration setting on the Ultra preset shows the scene as linear
      // RGB converted to sRGB, with no spread. Keep the original target intact.
      if (levels === 1) {
        if (!singleProgram) singleProgram = link(ctx.fillVertex, [
          '#version 300 es',
          'precision highp float;',
          'in vec2 v_Uv;',
          'uniform sampler2D u_Texture;',
          'out vec4 color;',
          'void main() {',
          '  vec3 c = clamp(texture(u_Texture, v_Uv).rgb, 0.0, 1.0);',
          '  vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;',
          '  color = vec4(mix(c * 12.92, hi, step(vec3(0.0031308), c)), 1.0);',
          '}'
        ].join('\n'), 'HDR transfer');
        if (!singleProgram) return;
        gl.disable(gl.BLEND);
        gl.bindVertexArray(passShape);
        fill(ctx.copyTarget, singleProgram, ctx.sceneTarget);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.bindVertexArray(null);
        return ctx.copyTarget;
      }
      if (!hdrProgram) hdrProgram = link(ctx.fillVertex, [
        '#version 300 es',
        'precision highp float;',
        'in vec2 v_Uv;',
        'uniform sampler2D u_Texture;',
        'uniform vec2 u_Offset;',
        'uniform vec3 u_Gain;',
        'uniform vec2 u_Knee;',
        'out vec4 color;',
        'void main() {',
        '  vec2 d = vec2(u_Offset.x, -u_Offset.y);',
        '  vec3 light = 0.25 * (texture(u_Texture, v_Uv+d).rgb + texture(u_Texture, v_Uv-d).rgb',
        '                   + texture(u_Texture, v_Uv+u_Offset).rgb + texture(u_Texture, v_Uv-u_Offset).rgb);',
        '  if (u_Knee.x >= 0.0) {',
        '    light = max(light, vec3(0.0));',
        '    float peak = max(light.r, max(light.g, light.b));',
        '    float excess = peak - u_Knee.x;',
        '    float t = clamp(excess + u_Knee.y, 0.0, 2.0 * u_Knee.y);',
        '    float soft = t * t / max(0.00001, 4.0 * u_Knee.y);',
        '    light *= max(excess, soft) / max(0.00001, peak);',
        '  }',
        '  color = vec4(light * u_Gain, 1.0);',
        '}'
      ].join('\n'), 'HDR bloom');
      if (!hdrProgram) return;
      var scatter = Math.max(0, Math.min(3, number(general.bloomhdrscatter, defaults.general.bloomhdrscatter)));
      var feather = Math.max(0, Math.min(1, number(general.bloomhdrfeather, defaults.general.bloomhdrfeather)));
      var uniforms = hdrProgram.uniforms;
      gl.useProgram(hdrProgram.program);
      gl.bindVertexArray(passShape);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(uniforms.u_Texture.location, 0);
      function draw(source, target, offset) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
        gl.viewport(0, 0, target.width, target.height);
        gl.bindTexture(gl.TEXTURE_2D, source.texture);
        gl.uniform2f(uniforms.u_Offset.location, offset / source.width, offset / source.height);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      var chain = [ctx.sceneTarget];
      gl.disable(gl.BLEND);
      // For N levels the contribution at level i is proportional to scatter^i.
      // The reference normalizes against the first and penultimate levels.
      var gain = strength / (1 + Math.pow(scatter, levels - 2));
      for (var i = 0; i < levels; i++) {
        var source = chain[i];
        var target = acquire(Math.floor(source.width / 2), Math.floor(source.height / 2), true);
        chain.push(target);
        if (i === 0) {
          gl.uniform3f(uniforms.u_Gain.location, gain * tint[0], gain * tint[1], gain * tint[2]);
          gl.uniform2f(uniforms.u_Knee.location, threshold, threshold * feather);
        } else {
          gl.uniform3f(uniforms.u_Gain.location, 1, 1, 1);
          gl.uniform2f(uniforms.u_Knee.location, -1, 0);
        }
        draw(source, target, i === 0 ? 1 : 1.15);
      }
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
      gl.uniform2f(uniforms.u_Knee.location, -1, 0);
      for (var j = chain.length - 1; j > 0; j--) {
        var weight = j === 1 ? 1 : scatter;
        gl.uniform3f(uniforms.u_Gain.location, weight, weight, weight);
        draw(chain[j], chain[j - 1], j === 1 ? 0 : 0.5);
        release(chain[j]);
      }
      gl.bindVertexArray(null);
    }

    function glow() {
      var tint = numbers(general.bloomtint, 3, defaults.general.bloomtint);
      if (ctx.sceneTarget.hdr) {
        var hdrStrength = number(general.bloomhdrstrength, defaults.general.bloomhdrstrength);
        if (hdrStrength > 0) return hdrGlow(hdrStrength, Math.max(0, number(general.bloomhdrthreshold, defaults.general.bloomhdrthreshold)), tint);
        return;
      }
      var strength = number(general.bloomstrength, defaults.general.bloomstrength);
      var threshold = number(general.bloomthreshold, defaults.general.bloomthreshold);
      if (!brightProgram || !blurProgram || !(strength > 0)) return;
      var quarter = acquire(ctx.sceneTarget.width / 4, ctx.sceneTarget.height / 4);
      var small = [acquire(ctx.sceneTarget.width / 8, ctx.sceneTarget.height / 8), acquire(ctx.sceneTarget.width / 8, ctx.sceneTarget.height / 8)];
      gl.disable(gl.BLEND);
      gl.bindVertexArray(passShape);
      fill(quarter, brightProgram, ctx.sceneTarget);
      gl.uniform2f(brightProgram.uniforms.u_Texel.location, 1 / ctx.sceneTarget.width, 1 / ctx.sceneTarget.height);
      gl.uniform1f(brightProgram.uniforms.u_Threshold.location, threshold);
      gl.uniform1f(brightProgram.uniforms.u_Strength.location, strength);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      fill(small[0], blurProgram, quarter);
      gl.uniform2f(blurProgram.uniforms.u_Step.location, 1 / small[0].width, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      fill(small[1], blurProgram, small[0]);
      gl.uniform2f(blurProgram.uniforms.u_Step.location, 0, 1 / small[0].height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, ctx.sceneTarget.framebuffer);
      gl.viewport(0, 0, ctx.sceneTarget.width, ctx.sceneTarget.height);
      put({ texture: small[1].texture }, FILL, [tint[0], tint[1], tint[2], 1], 'additive');
      release(quarter);
      small.forEach(release);
    }

    return { glow: glow };
  }

