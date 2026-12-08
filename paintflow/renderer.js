"use strict";

const vertexSource = `#version 300 es
out vec2 uv;
void main() {
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  uv = vec2(corner.x, 1.0 - corner.y);
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`;

const fragmentSource = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D source;
uniform sampler2D flowMap;
uniform sampler2D styledSource;
uniform vec2 aspect;
uniform float strength;
uniform float scale;
uniform float brushwork;
uniform float stylization;
uniform float protection;
uniform float time;
uniform bool painting;

const float TAU = 6.2831853;

vec2 guideVector(vec4 guide) {
  return (guide.rg * 255.0 - 128.0) * (0.45 / 127.0);
}

vec4 sampleColor(vec2 coord) {
  vec4 original = texture(source, coord);
  if (stylization > 0.0) original.rgb = mix(original.rgb, texture(styledSource, coord).rgb, stylization);
  return original;
}

vec2 current(vec2 p) {
  vec2 coord = p / aspect + 0.5;
  vec4 guide = texture(flowMap, coord);
  vec2 base = guideVector(guide);

  // Two traveling bands modulate the current. Both use whole harmonics so
  // the loop returns to the same shape and velocity after one full phase.
  float phase = time * TAU / 18.0;
  float pulse = 0.88 + 0.23 * sin(phase + p.x * 5.0 - p.y * 3.0)
                     + 0.09 * sin(phase * 2.0 - p.y * 8.0);
  float waves = mix(23.0, 8.0, scale);
  vec2 wiggle = vec2(
    sin(p.y * waves + phase) * cos(p.x * waves * 0.72 - phase),
    cos(p.x * waves + phase) * sin(p.y * waves * 0.85 + phase)
  );
  vec2 ripple = wiggle * (painting ? 0.031 : 0.057);
  ripple *= strength * (1.0 - 0.52 * guide.a);
  vec2 fine = vec2(sin(p.y * 73.0 + p.x * 17.0 - phase * 2.0),
                   cos(p.x * 69.0 - p.y * 14.0 + phase * 2.0));
  ripple += fine * brushwork * strength * (0.002 + 0.005 * (1.0 - guide.a));
  vec2 margin = min(coord, 1.0 - coord);
  float edge = smoothstep(0.0, painting ? 0.044 : 0.11, min(margin.x, margin.y));
  float mobility = painting ? guide.b : mix(1.0, guide.b, protection);
  return (base * pulse + ripple) * mobility * edge;
}

void main() {
  if (strength == 0.0) {
    color = sampleColor(uv);
    return;
  }
  vec2 start = (uv - 0.5) * aspect;
  vec2 p = start;
  float travel = strength * mix(0.66, 1.77, scale);
  if (painting) travel *= mix(0.63, 0.91, strength);
  else travel *= mix(0.55, 0.83, strength);
  float stepSize = travel * 0.2;
  for (int i = 0; i < 5; i++) {
    vec2 halfStep = p - current(p) * stepSize * 0.5;
    vec2 candidate = p - current(halfStep) * stepSize;
    if (painting) {
      // Keep paths out of the silhouetted layers, including behind the tree.
      float clearance = texture(flowMap, candidate / aspect + 0.5).b;
      candidate = mix(p, candidate, smoothstep(0.0, 0.44, clearance));
    }
    p = candidate;
  }

  vec2 warped = p / aspect + 0.5;
  color = sampleColor(warped);
  if (brushwork > 0.0 && color.a > 0.0) {
    vec4 guide = texture(flowMap, warped);
    vec2 tangent = guideVector(guide);
    tangent /= max(length(tangent), 0.01);
    vec2 normal = vec2(-tangent.y, tangent.x);
    float radius = mix(0.0017, 0.0045, scale);
    vec2 across = normal * radius / aspect;
    vec2 along = tangent * radius * 1.6 / aspect;
    vec3 parallel = (sampleColor(warped - along).rgb + sampleColor(warped + along).rgb) * 0.5;
    vec3 perpendicular = (sampleColor(warped - across).rgb + sampleColor(warped + across).rgb) * 0.5;
    vec3 detail = clamp(parallel - perpendicular, vec3(-0.18), vec3(0.18));
    float pigment = brushwork * strength * guide.b * (0.24 + guide.a * 0.76);
    color.rgb = clamp(color.rgb + pigment * detail * 0.77, 0.0, 1.0);
  }
}`;

function compileShader(gl, type, sourceCode) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, sourceCode);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(message);
  }
  return shader;
}

function createRenderer(canvas) {
  const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: false, antialias: false });
  if (!gl || gl.isContextLost()) throw new Error("A browser with WebGL 2 is required for effects.");

  const vertex = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);

  const locations = {};
  for (const name of ["aspect", "strength", "scale", "brushwork", "stylization", "protection", "time",
    "source", "flowMap", "styledSource", "painting"]) {
    locations[name] = gl.getUniformLocation(program, name);
  }
  function bindTexture(unit) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  bindTexture(0);
  bindTexture(1);
  bindTexture(2);
  gl.uniform1i(locations.source, 0);
  gl.uniform1i(locations.flowMap, 1);
  gl.uniform1i(locations.styledSource, 2);

  const viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
  const maxSide = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), ...viewport, 8192);

  return {
    maxSide,
    setImage(image, flowMap, painted) {
      gl.activeTexture(gl.TEXTURE0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.activeTexture(gl.TEXTURE1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, flowMap.width, flowMap.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, flowMap.data);
      gl.uniform1i(locations.painting, Number(flowMap.isPainting));
      this.setStyle(painted);
      if (gl.getError() !== gl.NO_ERROR) throw new Error("The image could not be opened by the graphics driver.");
    },
    setStyle(painted) {
      gl.activeTexture(gl.TEXTURE2);
      if (painted) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, painted);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      }
    },
    draw(width, height, image, settings, time) {
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      if (gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height) {
        throw new Error("This device cannot render at that size.");
      }
      const shortSide = Math.min(image.width, image.height);
      gl.viewport(0, 0, width, height);
      gl.uniform2f(locations.aspect, image.width / shortSide, image.height / shortSide);
      gl.uniform1f(locations.strength, settings.turbulence);
      gl.uniform1f(locations.scale, settings.scale);
      gl.uniform1f(locations.brushwork, settings.brushwork);
      gl.uniform1f(locations.stylization, image.flowMap.isPainting ? 0 : settings.stylization);
      gl.uniform1f(locations.protection, settings.protection);
      gl.uniform1f(locations.time, time);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}
