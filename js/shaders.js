// Loads the GLSL ES 3.00 sources from shaders/ and resolves their #include
// lines.
//
// Each shader is { source, files }: `source` is ready for the compiler and
// `files` names its source strings (index = GLSL source-string number, 0 =
// the top-level file), so js/gl.js can report compile errors by file name.
//
// #include "path"  (alone on its line; path relative to the including file)
// is replaced by that file's text, between #line directives that give each
// file its own source-string number and keep its own line numbers. A file
// is included at most once per shader (later includes of it are skipped, so
// no include guards are needed); a cycle, or #version in an included file,
// is an error. Includes are resolved here, when the files are loaded, so
// the defines that js/gl.js createProgram() injects after #version also
// apply inside included files. For the same reason an #include inside #if
// is expanded anyway: keep includes unconditional.

import { NUM_ORBITALS } from './orbitals.js';

export { NUM_ORBITALS };

export const SHADER_DEFINES = { NUM_ORBITALS };

// Momentum streaks (prototype): longest streak half-length in render-buffer
// pixels. The streak path's draw pass reads (2 STREAK_R + 1)^2 texels per
// pixel.
export const STREAK_R = 4;

const INCLUDE = /^[ \t]*#[ \t]*include[ \t]+"([^"]+)"[ \t]*$/;

// Expand the includes of the file at `url` (a URL string); `readText(url)`
// returns a file's text. Returns { source, files } with file names relative
// to `base` (a URL string ending in /).
export async function expandIncludes( url, readText, base = new URL( '.', url ).href ) {
  const files = [];
  const name = u => ( u.startsWith( base ) ? u.slice( base.length ) : u );

  async function expand( u, stack ) {
    const n = files.length;
    files.push( name( u ));
    const lines = ( await readText( u )).split( '\n' );
    if( n > 0 && lines.some( l => /^\s*#\s*version\b/.test( l ))) {
      throw new Error( `${ name( u )}: an included file must not have #version` );
    }
    const out = [];
    for( let i = 0; i < lines.length; i++ ) {
      const m = INCLUDE.exec( lines[ i ]);
      if( !m ) { out.push( lines[ i ]); continue; }
      const inc = new URL( m[ 1 ], u ).href;
      if( stack.includes( inc )) {
        throw new Error( `${ name( u )}:${ i + 1 }: #include cycle: ${[ ...stack, inc ].map( name ).join( ' -> ' )}` );
      }
      if( files.includes( name( inc ))) {
        out.push( `// ${ lines[ i ].trim()} (already included)` );
        continue;
      }
      const body = await expand( inc, [ ...stack, inc ]);
      // GLSL ES 3.00 #line: the next line is numbered `line` in string `n`.
      out.push( `#line 1 ${ files.indexOf( name( inc ))}`, body, `#line ${ i + 2 } ${ n }` );
    }
    return out.join( '\n' );
  }

  const source = await expand( url, [ url ]);
  return { source, files };
}

async function fetchText( url ) {
  const res = await fetch( url );
  if( !res.ok ) throw new Error( `Could not load shader ${ new URL( url ).pathname } (${ res.status })` );
  return res.text();
}

const SHADERS = new URL( '../shaders/', import.meta.url ).href;

// Load shaders/<rel> with its includes.
export function loadShader( rel ) {
  return expandIncludes( new URL( rel, SHADERS ).href, fetchText, SHADERS );
}

// VERT: the per-pixel rays; IMAGE: the image path (colors);
// STREAK_DETECT, STREAK_DRAW: the streak path's two passes, the second
// drawn with FULLSCREEN.
export const [ VERT, FULLSCREEN, IMAGE, STREAK_DETECT, STREAK_DRAW ] = await Promise.all([
  loadShader( 'vertex.glsl' ),
  loadShader( 'fullscreen.glsl' ),
  loadShader( 'image.glsl' ),
  loadShader( 'streaks/detect.glsl' ),
  loadShader( 'streaks/draw.glsl' ),
]);
