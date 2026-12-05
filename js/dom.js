// DOM helpers shared by the page's modules.

export const $ = sel => document.querySelector( sel );

/**
 * Create an element: h('button', { class: 'vt', title: '…', onclick: f }, child, …).
 * Attributes: class, html (innerHTML), on<event> (a listener), anything else
 * as an attribute (true: present and empty; false or null: left out).
 * Children: nodes or strings, nested arrays flattened, null skipped.
 */
export function h( tag, attrs = {}, ...children ) {
  const el = document.createElement( tag );

  for( const [ k, v ] of Object.entries( attrs )) {
    if( v == null || v === false ) 
      continue;

    if( k === 'class' ) 
      el.className = v;
    else if( k === 'html' ) 
      el.innerHTML = v;
    else if( k.startsWith( 'on' ) && typeof v === 'function' ) 
      el.addEventListener( k.slice( 2 ), v );
    else 
      el.setAttribute( k, v === true ? '' : v );

  }

  for( const c of children.flat()) 
    if( c != null ) 
      el.append( c );
  return el;
}

