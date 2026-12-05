" Vim settings for this repository. They are not loaded by themselves: add
" to your own vimrc, after `filetype plugin indent on`,
"
"   augroup project_vimrc
"     autocmd!
"     autocmd BufNewFile,BufRead /path/to/repo/*
"           \ if filereadable(expand('/path/to/repo/.vimrc'))
"           \ |   source /path/to/repo/.vimrc
"           \ | endif
"   augroup END
"
" It runs for each file opened under the repo; everything here is local to
" that buffer, so the rest of your settings stay as they are.
"
" - Indents are 2 spaces, except Python (tools/, tests/), which keeps 4.
" - In JS and GLSL, brackets get a space inside: f( a, b ), [ 1, 2 ],
"   { x: 1 }. An empty pair stays empty, f(), and brackets next to each
"   other get no space between them: f({ x: 1 }), g( h( x )). A control
"   keyword takes its parenthesis directly: `if (` becomes if(. Enter drops
"   the trailing space left by `{ ` or `= `. The mappings also fire in
"   strings and comments; Ctrl-V ( inserts a bare bracket.

if &filetype !=# 'python'
  setlocal shiftwidth=2 softtabstop=2 expandtab
endif

" The text before the cursor on this line.
function! ProjectBeforeCursor() abort
  return strpart(getline('.'), 0, col('.') - 1)
endfunction

" An opening bracket and a space, but no space after another opener or
" after a control keyword: `( ` + { -> ({ , `if ` + ( -> if( .
function! ProjectOpen(c) abort
  let before = ProjectBeforeCursor()
  if before =~# '[([{] $'
        \ || (a:c ==# '(' && before =~# '\<\(if\|for\|while\|switch\|catch\) $')
    return "\<BS>" . a:c . ' '
  endif
  return a:c . ' '
endfunction

" A closing bracket: `( ` + ) -> (), `a` + ) -> a ), and after another
" closer or a space just ): `}` + ) -> }).
function! ProjectClose(c) abort
  let before = ProjectBeforeCursor()
  if before =~# '[([{] $'
    return "\<BS>" . a:c
  elseif before =~# '[^ \t)\]}]$'
    return ' ' . a:c
  endif
  return a:c
endfunction

" Remove the whitespace just before the cursor, unless the line holds
" nothing else (autoindent deals with that).
function! ProjectTrimBeforeCursor() abort
  let line = getline('.')
  let col = col('.') - 1
  let before = substitute(strpart(line, 0, col), '\s\+$', '', '')
  if strlen(before) < col && before =~# '\S'
    call setline('.', before . strpart(line, col))
    call cursor(line('.'), strlen(before) + 1)
  endif
endfunction

if index(['javascript', 'glsl'], &filetype) >= 0
  inoremap <buffer> <expr> ( ProjectOpen('(')
  inoremap <buffer> <expr> [ ProjectOpen('[')
  inoremap <buffer> <expr> { ProjectOpen('{')
  inoremap <buffer> <expr> ) ProjectClose(')')
  inoremap <buffer> <expr> ] ProjectClose(']')
  inoremap <buffer> <expr> } ProjectClose('}')
  " The trim is a <Cmd> call: an <expr> mapping may not change the text.
  inoremap <buffer> <expr> <CR> pumvisible() ? "\<C-y>"
        \ : "\<Cmd>call ProjectTrimBeforeCursor()\<CR>\<CR>"
endif
