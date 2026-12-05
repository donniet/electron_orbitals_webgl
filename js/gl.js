// Minimal WebGL2 helpers.

export function createContext( canvas ) {
  const gl = canvas.getContext( 'webgl2', {
    antialias: false, preserveDrawingBuffer: true 
  });

  if( !gl ) 
    throw new Error( 'WebGL2 is not available in this browser.' );

  return gl;
}

// A shader is { source, files } (js/shaders.js; files[n] names GLSL source
// string n) or a plain source string.
function compile( gl, type, shader, defines ) {
  const { source, files = []} = typeof shader === 'string' ? { source: shader } : shader;
  const sh = gl.createShader( type );
  gl.shaderSource( sh, withDefines( source, defines ));
  gl.compileShader( sh );
  if( !gl.getShaderParameter( sh, gl.COMPILE_STATUS )) {
    const log = namedLog( gl.getShaderInfoLog( sh ), files );
    gl.deleteShader( sh );
    throw new Error( 'Shader compile error:\n' + log );
  }
  return sh;
}

// Compiler messages say "ERROR: <string>:<line>: ..."; name the file instead
// of the source-string number.
export function namedLog( log, files ) {
  return log.replace( /\b(ERROR|WARNING): (\d+):(\d+):/g,
    ( m, kind, n, line ) => ( files[ +n ] ? `${ kind }: ${ files[ +n ]}:${ line }:` : m ));
}

// Insert `#define NAME value` lines right after the first line (which must
// stay `#version ...`), then `#line 2` so compiler errors still report the
// line numbers of the .glsl file.
export function withDefines( src, defines = {}) {
  const entries = Object.entries( defines );
  if( entries.length === 0 ) 
    return src;
    
  const nl = src.indexOf( '\n' );
  const head = src.slice( 0, nl + 1 ), body = src.slice( nl + 1 );
  if( !/^\s*#version/.test( head )) 
    throw new Error( 'Shader source must start with #version' );

  const lines = entries.map(([ k, v ]) => `#define ${ k } ${ v }` ).join( '\n' );
  return `${ head }${ lines }\n#line 2\n${ body }`;
}

export function createProgram( gl, vert, frag, { defines = {}} = {}) {
  const prog = gl.createProgram();
  gl.attachShader( prog, compile( gl, gl.VERTEX_SHADER, vert, defines ));
  gl.attachShader( prog, compile( gl, gl.FRAGMENT_SHADER, frag, defines ));
  gl.linkProgram( prog );
  if( !gl.getProgramParameter( prog, gl.LINK_STATUS )) {
    throw new Error( 'Program link error:\n' + gl.getProgramInfoLog( prog ));
  }
  // Cache uniform locations by name (arrays are looked up as "name[0]").
  const uniforms = {};
  const n = gl.getProgramParameter( prog, gl.ACTIVE_UNIFORMS );
  for( let i = 0; i < n; i++ ) {
    const info = gl.getActiveUniform( prog, i );
    const name = info.name.replace( /\[0\]$/, '' );
    uniforms[ name ] = gl.getUniformLocation( prog, info.name );
  }
  return { prog, uniforms };
}

// Upload float tables as an N x rows RGBA32F texture (or R32F with
// { channels: 1 }). Sampled with texelFetch + manual lerp, so NEAREST
// filtering is all that is required.
export function createTableTexture( gl, data, n, 
  rows = 1, { channels = 4 } = {}) 
{
  const tex = gl.createTexture();
  gl.bindTexture( gl.TEXTURE_2D, tex );
  gl.pixelStorei( gl.UNPACK_ALIGNMENT, 1 );

  const [ internal, format ] = channels === 1 ? 
    [ gl.R32F, gl.RED ] : [ gl.RGBA32F, gl.RGBA ];

  gl.texImage2D( gl.TEXTURE_2D, 0, internal, n, rows, 0, format, gl.FLOAT, data );
  gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST );
  gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST );
  gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE );
  gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE );
  return tex;
}

// Render target with one texture per color attachment: specs[i] =
// { internal, format, type, unit } (e.g. gl.RGBA32F, gl.RGBA, gl.FLOAT)
// is attachment i, written by `layout(location = i) out` in the shader, and
// stays bound to texture unit `unit` for the passes that read it (texelFetch:
// NEAREST, clamped). Sized by resizeTextureTarget.
export function createTextureTarget( gl, specs ) {
  const texs = specs.map(({ unit }) => {
    const tex = gl.createTexture();
    gl.activeTexture( gl.TEXTURE0 + unit );
    gl.bindTexture( gl.TEXTURE_2D, tex );
    gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST );
    gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST );
    gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE );
    gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE );
    return tex;
  });
  gl.activeTexture( gl.TEXTURE0 );
  return { fbo: gl.createFramebuffer(), texs, specs, w: 0, h: 0 };
}

// (Re)allocate the target's textures at w x h, if its size changed. Leaves
// its framebuffer bound.
export function resizeTextureTarget( gl, target, w, h ) {
  gl.bindFramebuffer( gl.FRAMEBUFFER, target.fbo );
  if( target.w === w && target.h === h ) return;
  target.specs.forEach(({ internal, format, type, unit }, i ) => {
    gl.activeTexture( gl.TEXTURE0 + unit );
    gl.bindTexture( gl.TEXTURE_2D, target.texs[ i ]);
    gl.texImage2D( gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, null );
    gl.framebufferTexture2D( gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, target.texs[ i ], 0 );
  });
  gl.activeTexture( gl.TEXTURE0 );
  gl.drawBuffers( target.specs.map(( s, i ) => gl.COLOR_ATTACHMENT0 + i ));
  const status = gl.checkFramebufferStatus( gl.FRAMEBUFFER );
  if( status !== gl.FRAMEBUFFER_COMPLETE ) throw new Error( `Render target incomplete (0x${ status.toString( 16 )})` );
  target.w = w;
  target.h = h;
}

// Full-screen triangle uses gl_VertexID; WebGL2 still wants a bound VAO.
export function createEmptyVAO( gl ) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray( vao );
  return vao;
}
